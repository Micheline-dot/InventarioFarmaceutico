import amqp, { Channel, ChannelModel, ConsumeMessage } from "amqplib";
import { GenerarOrdenReposicionHandler } from "../../application/commands/GenerarOrdenReposicionHandler";
import { SagaOrchestrator } from "../../application/orchestrator/SagaOrchestrator";

export const COLA_ORQUESTADOR = "compras.saga-orchestrator";
export const DEAD_LETTER_EXCHANGE = "farmacia.dlx";

/** Eventos que escucha el orquestador. Deben coincidir con rabbitmq-definitions.json. */
export const BINDINGS_ORQUESTADOR = [
  "venta.iniciada",
  "stock.reservado",
  "stock.reserva_fallida",
  "stock.liberado",
  "stock.bajo_minimo"
] as const;

/**
 * Adaptador de entrada AMQP del orquestador.
 *
 * - `prefetch(1)`: los eventos se procesan de uno en uno. Así dos eventos de la
 *   misma saga nunca se ejecutan en paralelo sobre el mismo estado en DynamoDB.
 * - Fallo técnico: se reintenta una vez reencolando; si vuelve a fallar se
 *   rechaza sin reencolar y RabbitMQ lo envía a `farmacia.dead-letter`.
 * - Reconexión automática si el broker se reinicia.
 */
export class RabbitMQSagaConsumer {
  private conn: ChannelModel | null = null;
  private detenido = false;

  constructor(
    private readonly orchestrator: SagaOrchestrator,
    private readonly reposicion: GenerarOrdenReposicionHandler,
    private readonly rabbitUrl: string = process.env.RABBITMQ_URL || "amqp://guest:guest@localhost:5672",
    private readonly exchange: string = process.env.RABBITMQ_EXCHANGE || "farmacia.events"
  ) {}

  public async start(): Promise<void> {
    while (!this.detenido) {
      try {
        await this.conectar();
        return;
      } catch (err) {
        console.error(`[Compras] RabbitMQ no disponible (${(err as Error).message}); reintento en 5 s`);
        await new Promise(r => setTimeout(r, 5000));
      }
    }
  }

  public async stop(): Promise<void> {
    this.detenido = true;
    await this.conn?.close().catch(() => undefined);
  }

  private async conectar(): Promise<void> {
    const conn = await amqp.connect(this.rabbitUrl);
    const ch = await conn.createChannel();
    this.conn = conn;

    await ch.assertExchange(this.exchange, "topic", { durable: true });
    await ch.assertExchange(DEAD_LETTER_EXCHANGE, "topic", { durable: true });
    await ch.assertQueue(COLA_ORQUESTADOR, {
      durable: true,
      arguments: { "x-dead-letter-exchange": DEAD_LETTER_EXCHANGE }
    });
    for (const rk of BINDINGS_ORQUESTADOR) {
      await ch.bindQueue(COLA_ORQUESTADOR, this.exchange, rk);
    }
    await ch.prefetch(1);

    conn.on("close", () => {
      this.conn = null;
      if (!this.detenido) {
        console.warn("[Compras] Conexión con RabbitMQ cerrada; reconectando…");
        void this.start();
      }
    });
    conn.on("error", err => console.error("[Compras] Error de conexión RabbitMQ:", err.message));

    await ch.consume(COLA_ORQUESTADOR, msg => { if (msg) void this.procesar(ch, msg); });
    console.log(`[Compras] Orquestador escuchando ${BINDINGS_ORQUESTADOR.join(", ")} en ${COLA_ORQUESTADOR}`);
  }

  private async procesar(ch: Channel, msg: ConsumeMessage): Promise<void> {
    const routingKey = msg.fields.routingKey;
    let payload: any;
    try {
      payload = JSON.parse(msg.content.toString("utf8"));
    } catch {
      console.error(`[Compras] Mensaje con JSON inválido en ${routingKey}; va a la dead-letter queue`);
      ch.nack(msg, false, false);
      return;
    }

    try {
      await this.despachar(routingKey, payload);
      ch.ack(msg);
    } catch (err) {
      const reintentar = !msg.fields.redelivered;
      console.error(
        `[Compras] Error procesando ${routingKey} (venta ${payload?.ventaId ?? "-"}): ${(err as Error).message}. ` +
        (reintentar ? "Se reintenta una vez." : "Se envía a la dead-letter queue.")
      );
      ch.nack(msg, false, reintentar);
    }
  }

  private async despachar(routingKey: string, payload: any): Promise<void> {
    switch (routingKey) {
      case "venta.iniciada":
        await this.orchestrator.onVentaIniciada(payload);
        return;
      case "stock.reservado":
        await this.orchestrator.onStockReservado(payload);
        return;
      case "stock.reserva_fallida":
        await this.orchestrator.onReservaFallida(payload);
        return;
      case "stock.liberado":
        await this.orchestrator.onStockLiberado(payload);
        return;
      case "stock.bajo_minimo":
        await this.reposicion.execute(payload);
        return;
      default:
        console.warn(`[Compras] Routing key sin manejador: ${routingKey}; se descarta`);
    }
  }
}
