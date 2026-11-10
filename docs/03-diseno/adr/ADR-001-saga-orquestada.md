# ADR 001: Adopción del Patrón Saga Orquestada para Transacciones Distribuidas

## Estado
Aprobado

## Contexto
El sistema de farmacia se compone de tres microservicios con bases de datos heterogéneas: Inventario (PostgreSQL), Ventas (MongoDB) y Compras (DynamoDB). Registrar una venta o disparar una reposición automática requiere modificar el estado en múltiples bases de datos. Debido a que el protocolo Two-Phase Commit (2PC) bloquea recursos, introduce latencia inaceptable y no es soportado de forma homogénea entre PostgreSQL, MongoDB y DynamoDB, se requiere un mecanismo para garantizar consistencia eventual con capacidad de compensación ante fallos de red o de negocio.

## Decisión
Implementar el patrón **Saga Orquestada**, centralizando el flujo transaccional en el microservicio de **Compras** (mediante el componente `SagaOrchestrator`) coordinado a través del broker de mensajería **RabbitMQ**. Los tres servicios participan, cada uno con su compensación:
1. Paso 1: Ventas registra la venta en `SINCRONIZANDO` (MongoDB). Compensación: venta `COMPENSADA`.
2. Paso 2: Inventario reserva el stock por FEFO (PostgreSQL). Compensación: liberar las reservas.
3. Paso 3: si algún producto quedó bajo el mínimo, Compras registra la orden de reposición en **BORRADOR** (DynamoDB). Compensación: anular el borrador.
4. Si el paso 3 falla, el orquestador envía `saga.compensar.inventario` y `saga.compensar.venta` y anula su propio borrador.

### Revisión del 10 de noviembre de 2026 (plan de acción, punto 8.3)
La versión anterior llamaba al proveedor **dentro** de la saga: si la droguería fallaba, se compensaba una venta ya cobrada. Ahora la compra real se confirma **fuera** de la saga, cuando el responsable aprueba el borrador (`aprobarOrdenCompra`, con Circuit Breaker según ADR-009). Una compra fallida deja la orden en BORRADOR para reintentar y **nunca tumba una venta**. Detalle completo: `docs/04-arquitectura/sagas/SAGA-venta.md`.

## Consecuencias
- **Positivas:**
  - Punto centralizado de observación del estado de la transacción (fácil trazabilidad y depuración).
  - Se explica de manera clara en un diagrama de secuencia para la defensa técnica.
  - Evita ciclos de dependencia y "ping-pong" de eventos distribuidos.
- **Negativas / Mitigaciones:**
  - Riesgo de punto único de falla en el orquestador; se mitiga persistiendo el estado de cada paso de la saga en DynamoDB y reanudando tras reinicios.
