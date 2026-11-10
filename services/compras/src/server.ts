import express from "express";
import cors from "cors";
import { expressMiddleware } from "@apollo/server/express4";
import { getDynamoDBClient } from "./infrastructure/dynamodb/DynamoDBClient";
import { asegurarEsquemaDynamoDB } from "./infrastructure/dynamodb/DynamoDBBootstrap";
import { DynamoDBOrdenRepository } from "./infrastructure/dynamodb/DynamoDBOrdenRepository";
import { DynamoDBIdempotenciaRepository } from "./infrastructure/dynamodb/DynamoDBIdempotenciaRepository";
import { RabbitMQSagaPublisher } from "./infrastructure/messaging/RabbitMQSagaPublisher";
import { RabbitMQSagaConsumer } from "./infrastructure/messaging/RabbitMQSagaConsumer";
import { SagaOrchestrator } from "./application/orchestrator/SagaOrchestrator";
import { createComprasSubgraphServer } from "./infrastructure/graphql/ComprasSubgraph";
import { ClaveIdempotencia } from "./domain/value-objects/ClaveIdempotencia";

async function main() {
  const app = express();
  app.use(cors());
  app.use(express.json());

  const dynamoClient = getDynamoDBClient();

  // El esquema se asegura antes de aceptar tráfico: si DynamoDB Local aún no
  // está listo, es mejor fallar aquí que servir errores por cada petición.
  await asegurarEsquemaDynamoDB(dynamoClient);

  const ordenRepo = new DynamoDBOrdenRepository(dynamoClient);
  const idempotenciaRepo = new DynamoDBIdempotenciaRepository(dynamoClient);
  const publisher = new RabbitMQSagaPublisher();
  const orchestrator = new SagaOrchestrator(ordenRepo, publisher);

  // Iniciar consumidor de eventos para la saga
  const consumer = new RabbitMQSagaConsumer(orchestrator);
  consumer.start().catch(err => console.error("Error iniciando consumidor de compras:", err));

  // Healthcheck para docker-compose y para el gateway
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

  // Apollo Subgraph
  const apollo = createComprasSubgraphServer(ordenRepo, idempotenciaRepo);
  await apollo.start();
  app.use("/api/graphql", expressMiddleware(apollo));

  const port = process.env.PORT || 3000;
  app.listen(port, () => {
    console.log(`[Compras] Servidor ejecutándose en http://localhost:${port}`);
    console.log(`[Compras] Subgrafo GraphQL listo en http://localhost:${port}/api/graphql`);
  });
}

main().catch(err => {
  console.error("Error fatal iniciando Compras:", err);
  process.exit(1);
});
