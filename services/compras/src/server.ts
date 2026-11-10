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
import { InyectorFallos } from "./infrastructure/proveedor/InyectorFallos";
import { HttpProveedorGateway, ProveedorSimuladoGateway } from "./infrastructure/proveedor/ProveedorGateways";
import { SagaOrchestrator } from "./application/orchestrator/SagaOrchestrator";
import { GenerarOrdenReposicionHandler } from "./application/commands/GenerarOrdenReposicionHandler";
import { IProveedorGateway } from "./application/ports/IProveedorGateway";
import { createComprasSubgraphServer } from "./infrastructure/graphql/ComprasSubgraph";
import { ClaveIdempotencia } from "./domain/value-objects/ClaveIdempotencia";

async function main() {
  const app = express();
  app.use(cors());
  app.use(express.json());

  const dynamoClient = getDynamoDBClient();

  // El esquema se asegura antes de aceptar tráfico: si DynamoDB Local aún no
  // está listo, es mejor fallar aquí (docker reinicia el contenedor) que servir
  // errores por cada petición.
  await asegurarEsquemaDynamoDB(dynamoClient);

  const ordenRepo = new DynamoDBOrdenRepository(dynamoClient);
  const idempotenciaRepo = new DynamoDBIdempotenciaRepository(dynamoClient);
  const sagaRepo = new DynamoDBSagaRepository(dynamoClient);

  const fallos = new InyectorFallos(process.env.FAULT_INJECTION_ENABLED === "true");
  const proveedor: IProveedorGateway = process.env.PROVEEDOR_URL
    ? new HttpProveedorGateway(process.env.PROVEEDOR_URL, fallos)
    : new ProveedorSimuladoGateway(fallos);

  const publisher = new RabbitMQSagaPublisher();
  const orchestrator = new SagaOrchestrator(sagaRepo, ordenRepo, proveedor, publisher);
  const reposicion = new GenerarOrdenReposicionHandler(ordenRepo, idempotenciaRepo, proveedor, publisher);

  const consumer = new RabbitMQSagaConsumer(orchestrator, reposicion);
  void consumer.start();

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "compras" });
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

  // Inyección de fallos del proveedor para demostrar la compensación (SPIKE-03).
  // Solo existe si el servicio arrancó con FAULT_INJECTION_ENABLED=true.
  if (fallos.habilitado) {
    app.get("/admin/fallos/proveedor", (_req, res) => res.json(fallos.consultar()));
    app.put("/admin/fallos/proveedor", (req, res) => {
      try {
        const { fallos: n, codigo } = req.body ?? {};
        res.json(fallos.configurar(Number(n), codigo));
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    });
    console.warn("[Compras] Inyección de fallos HABILITADA en /admin/fallos/proveedor (solo para demo/pruebas)");
  }

  const apollo = createComprasSubgraphServer(ordenRepo, idempotenciaRepo, sagaRepo);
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
