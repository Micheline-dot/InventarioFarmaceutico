# ADR 001: Adopción del Patrón Saga Orquestada para Transacciones Distribuidas

## Estado
Aprobado

## Contexto
El sistema de farmacia se compone de tres microservicios con bases de datos heterogéneas: Inventario (PostgreSQL), Ventas (MongoDB) y Compras (DynamoDB). Registrar una venta o disparar una reposición automática requiere modificar el estado en múltiples bases de datos. Debido a que el protocolo Two-Phase Commit (2PC) bloquea recursos, introduce latencia inaceptable y no es soportado de forma homogénea entre PostgreSQL, MongoDB y DynamoDB, se requiere un mecanismo para garantizar consistencia eventual con capacidad de compensación ante fallos de red o de negocio.

## Decisión
Implementar el patrón **Saga Orquestada**, centralizando el flujo transaccional en el microservicio de **Compras** (mediante el componente `SagaOrchestrator`) coordinado a través del broker de mensajería **RabbitMQ**:
1. Paso 1: Reserva de stock en Inventario (PostgreSQL).
2. Paso 2: Creación de orden de reposición / confirmación contable en Compras (DynamoDB).
3. Si el Paso 2 falla (ej. timeout de proveedor o caída de red), el orquestador publica inmediatamente el evento de compensación `CompensarReservaStock`, forzando la liberación del stock reservado en Inventario.

## Consecuencias
- **Positivas:**
  - Punto centralizado de observación del estado de la transacción (fácil trazabilidad y depuración).
  - Se explica de manera clara en un diagrama de secuencia para la defensa técnica.
  - Evita ciclos de dependencia y "ping-pong" de eventos distribuidos.
- **Negativas / Mitigaciones:**
  - Riesgo de punto único de falla en el orquestador; se mitiga persistiendo el estado de cada paso de la saga en DynamoDB y reanudando tras reinicios.
