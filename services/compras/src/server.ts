import express from "express";
import cors from "cors";
import { expressMiddleware } from "@apollo/server/express4";
import { getDynamoDBClient } from "./infrastructure/dynamodb/DynamoDBClient";
import { asegurarEsquemaDynamoDB } from "./infrastructure/dynamodb/DynamoDBBootstrap";
import { DynamoDBOrdenRepository } from "./infrastructure/dynamodb/DynamoDBOrdenRepository";
import { DynamoDBIdempotenciaRepository } from "./infrastructure/dynamodb/DynamoDBIdempotenciaRepository";
import { DynamoDBSagaRepository } from "./infrastructure/dynamodb/DynamoDBSagaRepository";
import { RabbitMQSagaPublisher } from "./infrastructure/messaging/RabbitMQSagaPublisher";
import { RabbitMQSagaConsumer } from "./infrastructure/messaging/RabbitMQSagaConsumer";
import { InyectorFallos } from "./infrastructure/fallos/InyectorFallos";
import { OrdenRepositoryConFallos } from "./infrastructure/fallos/OrdenRepositoryConFallos";
import { HttpProveedorGateway, ProveedorSimuladoGateway } from "./infrastructure/proveedor/ProveedorGateways";
import { ProveedorConCircuitBreaker } from "./infrastructure/proveedor/ProveedorConCircuitBreaker";
import { CircuitBreaker } from "./infrastructure/resiliencia/CircuitBreaker";
import { SagaOrchestrator } from "./application/orchestrator/SagaOrchestrator";
import { GenerarOrdenReposicionHandler } from "./application/commands/GenerarOrdenReposicionHandler";
import { AprobarOrdenCompraHandler } from "./application/commands/AprobarOrdenCompraHandler";
import { ProveedoresHandler } from "./application/commands/ProveedoresHandler";
import { RecibirOrdenCompraHandler } from "./application/commands/RecibirOrdenCompraHandler";
import { DynamoDBProveedorRepository } from "./infrastructure/dynamodb/DynamoDBProveedorRepository";
import { IProveedorGateway } from "./application/ports/IProveedorGateway";
import { createComprasSubgraphServer } from "./infrastructure/graphql/ComprasSubgraph";
import { ClaveIdempotencia } from "./domain/value-objects/ClaveIdempotencia";

const entero = (valor: string | undefined, porDefecto: number) => {
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? n : porDefecto;
};

async function main() {
  const app = express();
  app.use(cors());
  app.use(express.json());

  const dynamoClient = getDynamoDBClient();

  // El esquema se asegura antes de aceptar tráfico: si DynamoDB Local aún no
  // está listo, es mejor fallar aquí (docker reinicia el contenedor) que servir
  // errores por cada petición.
  await asegurarEsquemaDynamoDB(dynamoClient);

  const inyeccionHabilitada = process.env.FAULT_INJECTION_ENABLED === "true";
  const fallos = {
    proveedor: new InyectorFallos(inyeccionHabilitada, "HTTP_503"),
    borrador: new InyectorFallos(inyeccionHabilitada, "TIMEOUT")
  };

  const ordenRepo = new OrdenRepositoryConFallos(new DynamoDBOrdenRepository(dynamoClient), fallos.borrador);
  const idempotenciaRepo = new DynamoDBIdempotenciaRepository(dynamoClient);
  const sagaRepo = new DynamoDBSagaRepository(dynamoClient);
  const proveedorRepo = new DynamoDBProveedorRepository(dynamoClient);

  // Proveedor (real por HTTP o simulado) envuelto en un Circuit Breaker (ADR-009).
  const circuitoProveedor = new CircuitBreaker({
    nombre: "proveedor",
    umbralFallos: entero(process.env.CB_UMBRAL_FALLOS, 3),
    esperaMs: entero(process.env.CB_ESPERA_MS, 15000),
    timeoutMs: entero(process.env.CB_TIMEOUT_MS, 3000)
  });
  const proveedorBase: IProveedorGateway = process.env.PROVEEDOR_URL
    ? new HttpProveedorGateway(process.env.PROVEEDOR_URL, fallos.proveedor)
    : new ProveedorSimuladoGateway(fallos.proveedor);
  const proveedor = new ProveedorConCircuitBreaker(proveedorBase, circuitoProveedor);

  const publisher = new RabbitMQSagaPublisher();
  const orchestrator = new SagaOrchestrator(sagaRepo, ordenRepo, publisher);
  const reposicion = new GenerarOrdenReposicionHandler(ordenRepo, idempotenciaRepo, publisher);
  const aprobarOrden = new AprobarOrdenCompraHandler(ordenRepo, proveedor, publisher, proveedorRepo);
  const proveedores = new ProveedoresHandler(proveedorRepo, ordenRepo);
  const recibirOrden = new RecibirOrdenCompraHandler(ordenRepo, publisher);

  const consumer = new RabbitMQSagaConsumer(orchestrator, reposicion);
  void consumer.start();

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "compras", circuitoProveedor: circuitoProveedor.instantanea().estado });
  });

  // Endpoint REST de verificación de idempotencia para la cola offline
  app.post("/api/idempotency/check", async (req, res) => {
    try {
      const { key, payload } = req.body;
      if (!key) return res.status(400).json({ error: "key requerida" });

      const clave = new ClaveIdempotencia(key);
      const isNew = await idempotenciaRepo.registrarSiNoExiste(clave, JSON.stringify(payload || {}));

      if (!isNew) {
        const cached = await idempotenciaRepo.obtenerRespuestaPrevia(key);
        return res.status(200).json({ status: "DUPLICATED", cached: cached ? JSON.parse(cached) : null });
      }

      return res.status(201).json({ status: "ACCEPTED", key });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Inyección de fallos para las demos (compensación y Circuit Breaker).
  // Solo existe si el servicio arrancó con FAULT_INJECTION_ENABLED=true.
  if (inyeccionHabilitada) {
    const punto = (nombre: string) => (fallos as Record<string, InyectorFallos>)[nombre];
    app.get("/admin/fallos/:punto", (req, res) => {
      const inyector = punto(req.params.punto);
      return inyector ? res.json(inyector.consultar()) : res.status(404).json({ error: "punto desconocido (proveedor | borrador)" });
    });
    app.put("/admin/fallos/:punto", (req, res) => {
      const inyector = punto(req.params.punto);
      if (!inyector) return res.status(404).json({ error: "punto desconocido (proveedor | borrador)" });
      try {
        const { fallos: n, codigo } = req.body ?? {};
        return res.json(inyector.configurar(Number(n), codigo));
      } catch (err: any) {
        return res.status(400).json({ error: err.message });
      }
    });
    app.delete("/admin/circuito/proveedor", (_req, res) => {
      circuitoProveedor.reiniciar();
      res.json(circuitoProveedor.instantanea());
    });
    console.warn("[Compras] Inyección de fallos HABILITADA en /admin/fallos/{proveedor|borrador} (solo para demo/pruebas)");
  }

  const apollo = createComprasSubgraphServer({
    ordenRepo, idempotenciaRepo, sagaRepo, aprobarOrden,
    circuitoProveedor: () => circuitoProveedor.instantanea(),
    proveedorRepo, proveedores, recibirOrden
  });
  await apollo.start();
  app.use("/api/graphql", expressMiddleware(apollo));

  const port = process.env.PORT || 3000;
  const server = app.listen(port, () => {
    console.log(`[Compras] Servidor ejecutándose en http://localhost:${port}`);
    console.log(`[Compras] Subgrafo GraphQL listo en http://localhost:${port}/api/graphql`);
  });

  const apagar = async () => {
    console.log("[Compras] Apagando…");
    server.close();
    await consumer.stop();
    await publisher.close();
    await apollo.stop();
    process.exit(0);
  };
  process.on("SIGTERM", apagar);
  process.on("SIGINT", apagar);
}

main().catch(err => {
  console.error("Error fatal iniciando Compras:", err);
  process.exit(1);
});
