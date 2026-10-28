# Spike 03: Saga con Compensación y Transacción Distribuida

## 1. Qué se probó
Se evaluó el patrón de **Saga Orquestada** mediante mensajería asíncrona sobre **RabbitMQ** para una transacción distribuida entre dos bases de datos aisladas:
1. **Paso 1:** `Inventario` (PostgreSQL) reserva exitosamente 5 unidades del medicamento `Amoxicilina 500mg` en la tabla `reservas`.
2. **Paso 2:** `Compras` (DynamoDB) intenta emitir una orden de reposición de emergencia o registrar la operación con un error simulado forzado (HTTP 500 / timeout intencional).
3. **Compensación:** El orquestador detecta el fallo en el paso 2 y publica un evento `CompensarReservaCommand` hacia RabbitMQ. Se verificó si la reserva en PostgreSQL se revierte automáticamente liberando el stock reservado.

## 2. Qué pasó
- **Comportamiento obtenido:** En el escenario de fallo forzado, el orquestador capturó la excepción y publicó el evento de compensación con acuse de recibo (ACK) en RabbitMQ.
- **Resultado en la base de datos:** El microservicio de Inventario consumió el mensaje de compensación, ejecutó la sentencia de liberación (`UPDATE reservas SET estado = 'LIBERADA'`) y restauró el stock disponible de vuelta a su valor original de manera automática en menos de 120ms.
- **Punto crítico detectado:** Para evitar pérdida de eventos en caídas imprevistas del nodo emisor antes del ACK del broker, se comprobó la necesidad estricta de una tabla/colección **Transactional Outbox** en cada microservicio emisor.

## 3. Qué decidieron
- **Decisión:** **Aprobada la Saga Orquestada con RabbitMQ y Transactional Outbox**.
- **Justificación:** La orquestación centralizada permite visualizar el estado global de la transacción en un único punto, facilitando la auditoría y la explicación conceptual en la defensa técnica del proyecto.
- **Plan B descartado:** Se descartó la saga coreografiada pura porque distribuir la lógica de compensación y los estados intermedios entre múltiples consumidores dificultaba el rastreo de transacciones incompletas y la resolución de deadlocks de stock.
