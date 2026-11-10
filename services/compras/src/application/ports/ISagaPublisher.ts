/**
 * Puerto de salida hacia el bus de eventos. La implementación espera la
 * confirmación del broker (publisher confirms) antes de resolver: si la promesa
 * se resuelve, RabbitMQ tiene el mensaje.
 */
export interface ISagaPublisher {
  publish(routingKey: string, payload: Record<string, unknown>): Promise<void>;
}
