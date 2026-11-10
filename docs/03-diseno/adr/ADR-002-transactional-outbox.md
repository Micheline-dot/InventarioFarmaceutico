# ADR 002: Patrón Transactional Outbox para Publicación Confiable de Eventos

## Estado
Aprobado

## Contexto
En arquitecturas orientadas a microservicios con eventos, un problema recurrente es el "dual-write": si un servicio guarda un registro en su base de datos local y luego publica un evento en el broker RabbitMQ, una caída del proceso o de la red en ese milisegundo exacto produce inconsistencia silenciosa (el dato quedó en la base, pero el resto de los microservicios nunca se enteraron).

## Decisión
Implementar el patrón **Transactional Outbox** en los tres microservicios:
1. En **Inventario (PostgreSQL)**: Se utiliza una tabla `outbox_events` que se actualiza dentro de la misma transacción local ACID de Hibernate/JPA. Un worker poller (o CDC) lee eventos no publicados y los despacha a RabbitMQ.
2. En **Ventas (MongoDB)**: Se incluye una colección `outbox` que se graba en la misma sesión o como array embebido de eventos pendientes.
3. En la **App Móvil / Web**: Se utiliza una cola offline en SQLite/IndexedDB que actúa como un Outbox cliente con reintentos exponenciales.

## Consecuencias
- **Positivas:**
  - Garantiza entrega de eventos del tipo *at-least-once* sin pérdida accidental por fallos transitorios.
  - La saga transaccional no pierde mensajes entre el commit local y la publicación al broker.
- **Negativas / Mitigaciones:**
  - Los consumidores pueden recibir eventos duplicados si la red falla tras la entrega; se resuelve obligatoriamente mediante consumidores idempotentes (ADR-003).

## Implementación (noviembre de 2026)

| Servicio | Dónde vive el outbox | Relay |
| --- | --- | --- |
| Inventario | Tabla `outbox_events`, escrita en la misma transacción JPA | `OutboxRelay` (`@Scheduled`, cada 2 s) |
| Ventas | Array `outbox` dentro del documento de la venta: un solo `updateOne` atómico guarda el estado y su evento, sin transacciones multi-documento ni replica set | `PublicarEventosPendientesUseCase`, ejecutado por `bin/worker.php` |
| Compras | Sin outbox: guarda el estado de la saga antes de publicar con publisher confirms y, ante una reentrega, reenvía el comando del estado actual | — |

El `eventId` de cada evento viaja también como `messageId` AMQP para que los consumidores puedan deduplicar.
