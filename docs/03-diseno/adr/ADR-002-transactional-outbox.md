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
