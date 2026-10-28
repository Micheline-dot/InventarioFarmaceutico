/**
import amqp, { Connection, Channel } from "amqplib";
import { SagaOrchestrator } from "../../application/orchestrator/SagaOrchestrator";

export class RabbitMQSagaConsumer {
  private readonly queue = "compras.saga-orchestrator";

  constructor(
    private readonly orchestrator: SagaOrchestrator,
    private readonly rabbitUrl: string = process.env.RABBITMQ_URL || "amqp://guest:guest@localhost:5672"
  ) {}

  public async start(): Promise<void> {
    try {
      const conn: Connection = await amqp.connect(this.rabbitUrl);
      const ch: Channel = await conn.createChannel();
      await ch.assertQueue(this.queue, { durable: true });

      console.log(`[Compras] Escuchando eventos de saga en cola: ${this.queue}`);

      ch.consume(this.queue, async (msg) => {
        if (!msg) return;
        try {
          const payload = JSON.parse(msg.content.toString());
          console.log(`[Compras] Evento recibido para orquestar:`, payload);

          await this.orchestrator.procesarStockBajoMinimo(payload);
          ch.ack(msg);
        } catch (err) {
          console.error(`[Compras] Error en saga:`, err);
          ch.nack(msg, false, false); // No reencolar si falló compensado
        }
      });
    } catch (err) {
      console.error("[Compras] Error conectando consumidor RabbitMQ:", err);
    }
  }
}
**/


import amqp, { Channel, ChannelModel } from "amqplib";
import { SagaOrchestrator } from "../../application/orchestrator/SagaOrchestrator";

export class RabbitMQSagaConsumer {
  private readonly queue = "compras.saga-orchestrator";

  constructor(
    private readonly orchestrator: SagaOrchestrator,
    private readonly rabbitUrl: string =
      process.env.RABBITMQ_URL || "amqp://guest:guest@localhost:5672"
  ) { }

  public async start(): Promise<void> {
    try {
      const conn: ChannelModel = await amqp.connect(this.rabbitUrl);
      const ch: Channel = await conn.createChannel();

      await ch.assertQueue(this.queue, { durable: true });

      console.log(
        `[Compras] Escuchando eventos de saga en cola: ${this.queue}`
      );

      await ch.consume(this.queue, async (msg) => {
        if (!msg) return;

        try {
          const payload = JSON.parse(msg.content.toString());
          console.log(
            "[Compras] Evento recibido para orquestar:",
            payload
          );

          await this.orchestrator.procesarStockBajoMinimo(payload);
          ch.ack(msg);
        } catch (err) {
          console.error("[Compras] Error en saga:", err);
          ch.nack(msg, false, false);
        }
      });
    } catch (err) {
      console.error(
        "[Compras] Error conectando consumidor RabbitMQ:",
        err
      );
    }
  }
}
