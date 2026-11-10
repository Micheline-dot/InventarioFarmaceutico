import amqp, { ChannelModel, ConfirmChannel } from "amqplib";
import { randomUUID } from "crypto";
import { ISagaPublisher } from "../../application/ports/ISagaPublisher";

/**
 * Publica en el exchange `farmacia.events` usando un canal con publisher
 * confirms: `publish` solo se resuelve cuando RabbitMQ confirma que tiene el
 * mensaje. Sin confirms, un mensaje podía perderse en el buffer del cliente si
 * la conexión caía, y el orquestador creía haberlo enviado.
 *
 * Cada mensaje lleva eventId + timestamp (contratos de contracts/events/) y el
 * eventId también como messageId AMQP, para que los consumidores deduplican.
 */
export class RabbitMQSagaPublisher implements ISagaPublisher {
  private connection: ChannelModel | null = null;
  private channel: ConfirmChannel | null = null;
  private conectando: Promise<ConfirmChannel> | null = null;

  private readonly exchange = process.env.RABBITMQ_EXCHANGE || "farmacia.events";

  constructor(
    private readonly rabbitUrl: string = process.env.RABBITMQ_URL || "amqp://guest:guest@localhost:5672"
  ) {}

  private async getChannel(): Promise<ConfirmChannel> {
    if (this.channel) return this.channel;
    if (!this.conectando) {
      this.conectando = (async () => {
        const conn = await amqp.connect(this.rabbitUrl);
        const ch = await conn.createConfirmChannel();
        await ch.assertExchange(this.exchange, "topic", { durable: true });

        // Si la conexión cae, se descarta el canal para reconectar en el próximo publish.
        const reiniciar = () => { this.channel = null; this.connection = null; this.conectando = null; };
        conn.on("close", reiniciar);
        conn.on("error", reiniciar);

        this.connection = conn;
        this.channel = ch;
        return ch;
      })().catch(err => { this.conectando = null; throw err; });
    }
    return this.conectando;
  }

  public async publish(routingKey: string, payload: Record<string, unknown>): Promise<void> {
    const ch = await this.getChannel();
    const eventId = randomUUID();
    const cuerpo = { eventId, timestamp: new Date().toISOString(), ...payload };

    await new Promise<void>((resolve, reject) => {
      ch.publish(
        this.exchange,
        routingKey,
        Buffer.from(JSON.stringify(cuerpo)),
        { persistent: true, contentType: "application/json", messageId: eventId },
        err => (err ? reject(err) : resolve())
      );
    });
  }

  public async close(): Promise<void> {
    await this.connection?.close().catch(() => undefined);
  }
}
