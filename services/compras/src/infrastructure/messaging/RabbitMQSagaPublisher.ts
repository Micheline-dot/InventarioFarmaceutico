/**
import amqp, { Connection, Channel } from "amqplib";
import { ISagaPublisher } from "../../application/orchestrator/SagaOrchestrator";

export class RabbitMQSagaPublisher implements ISagaPublisher {
  private channel: Channel | null = null;
  private readonly exchange = process.env.RABBITMQ_EXCHANGE || "farmacia.events";

  constructor(private readonly rabbitUrl: string = process.env.RABBITMQ_URL || "amqp://guest:guest@localhost:5672") {}

  private async getChannel(): Promise<Channel> {
    if (!this.channel) {
      const conn: Connection = await amqp.connect(this.rabbitUrl);
      this.channel = await conn.createChannel();
      await this.channel.assertExchange(this.exchange, "topic", { durable: true });
    }
    return this.channel;
  }

  public async publish(routingKey: string, payload: Record<string, unknown>): Promise<void> {
    try {
      const ch = await this.getChannel();
      ch.publish(this.exchange, routingKey, Buffer.from(JSON.stringify(payload)), {
        persistent: true,
        contentType: "application/json"
      });
    } catch (err) {
      console.error(`Error publicando en RabbitMQ [${routingKey}]:`, err);
    }
  }
}
**/

import amqp, { Channel, ChannelModel } from "amqplib";
import { ISagaPublisher } from "../../application/orchestrator/SagaOrchestrator";

export class RabbitMQSagaPublisher implements ISagaPublisher {
  private channel: Channel | null = null;
  private connection: ChannelModel | null = null;

  private readonly exchange =
    process.env.RABBITMQ_EXCHANGE || "farmacia.events";

  constructor(
    private readonly rabbitUrl: string =
      process.env.RABBITMQ_URL || "amqp://guest:guest@localhost:5672"
  ) { }

  private async getChannel(): Promise<Channel> {
    if (!this.channel) {
      this.connection = await amqp.connect(this.rabbitUrl);

      const ch = await this.connection.createChannel();

      await ch.assertExchange(this.exchange, "topic", {
        durable: true
      });

      this.channel = ch;
    }

    return this.channel;
  }

  public async publish(
    routingKey: string,
    payload: Record<string, unknown>
  ): Promise<void> {
    try {
      const ch = await this.getChannel();

      ch.publish(
        this.exchange,
        routingKey,
        Buffer.from(JSON.stringify(payload)),
        {
          persistent: true,
          contentType: "application/json"
        }
      );
    } catch (err) {
      console.error(
        `Error publicando en RabbitMQ [${routingKey}]:`,
        err
      );
      throw err;
    }
  }
}
