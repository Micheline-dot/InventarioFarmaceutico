# Caso de Uso CU-01: Registrar Venta (con o sin conexión)

> **Trazabilidad ICONIX:** este caso de uso → [robustez](../../02-analisis/robustez/CU-01-robustez.puml) → [secuencia](../../03-diseno/secuencia/CU-01-secuencia.puml) → clases ([Ventas](../../03-diseno/clases/ventas-clases.puml), [Inventario](../../03-diseno/clases/inventario-clases.puml), [Compras](../../03-diseno/clases/compras-clases.puml)) → código y pruebas (tabla al final).

## Descripción
El cajero registra una venta de medicamentos en el punto de venta web (o en la app móvil), tenga o no conexión. La venta se guarda primero en el dispositivo y se envía cuando hay red. Una saga orquestada la confirma en los tres servicios, o la deshace si algún paso falla. Reenviar la misma venta nunca la duplica ni descuenta el stock dos veces.

## Actores
- **Primario:** Cajero / Farmacéutico.
- **Secundarios (sistema):** Ventas (MongoDB), Inventario (PostgreSQL), Compras, orquestador de la saga (DynamoDB), RabbitMQ.

## Precondiciones
- El catálogo se cargó al menos una vez en el POS.
- Para que la venta se confirme, el stack debe estar disponible en algún momento. Mientras no lo esté, la venta espera en la cola local.

## Postcondiciones
- **Éxito:** venta `CONFIRMADA` en MongoDB, reservas `CONFIRMADA` en PostgreSQL (stock descontado por FEFO), saga `CONFIRMADA` en DynamoDB y, si algún producto quedó bajo el mínimo, una orden de reposición en `BORRADOR`.
- **Fallo:** la venta queda `RECHAZADA` o `COMPENSADA` con su motivo, y el stock queda exactamente como antes.

## Flujo básico

| Acción del cajero | Respuesta del sistema |
| --- | --- |
| 1. Busca el medicamento por nombre, principio activo, código de barras o N° de lote, o lo escanea. | 2. El POS filtra el catálogo (cuadrícula 5 × 5) y muestra foto, stock vendible (solo lotes no vencidos) y el lote que coincide. |
| 3. Toca el producto (o presiona Enter) y ajusta la cantidad. | 4. El POS lo agrega al ticket sin superar el stock vendible y recalcula el total. Si el producto requiere receta, pide la matrícula del médico. |
| 5. Presiona **Cobrar** y elige cómo paga el cliente: **efectivo** (monto recibido), **QR** (referencia de la transacción) o **mixto** (parte por QR y parte en efectivo). | 6. El POS valida que el cobro cuadre con el total, muestra el cambio, genera una `idempotencyKey` (UUID v4), guarda la venta con sus pagos en la cola offline (IndexedDB) y emite el ticket provisional. |
| | 7. El sincronizador envía la venta al gateway (`registrarVentaOffline`) con su `idempotencyKey`. Si no hay red, la venta espera en la cola (FA-4). |
| | 8. **Ventas** valida la venta (recalcula el total en el servidor), la guarda en MongoDB en estado `SINCRONIZANDO` con el evento `venta.iniciada` en su outbox embebido (una sola escritura atómica) y responde con el número de ticket. El POS la saca de la cola. |
| | 9. El worker de Ventas publica `venta.iniciada` en RabbitMQ y marca el evento como publicado. |
| | 10. **Compras** (orquestador) crea la `SagaVenta` en DynamoDB y envía `saga.reservar.stock`. |
| | 11. **Inventario**, en una transacción ACID, bloquea los productos y lotes (`SELECT … FOR UPDATE`), reparte cada cantidad entre los lotes no vencidos (FEFO), crea las reservas y escribe `stock.reservado` en su outbox. |
| | 12. **Compras** ejecuta el paso 3. Si algún producto quedó bajo el mínimo, crea la orden de reposición en `BORRADOR` (no llama al proveedor). Marca la saga `CONFIRMADA` y envía `saga.confirmar.venta`. |
| | 13. **Ventas** marca la venta `CONFIRMADA`; **Inventario** marca sus reservas `CONFIRMADA`. |
| 14. Ve la venta en verde y abre su detalle desde la pestaña **Ventas**. | 15. El POS muestra los productos, el total y el recorrido de la saga paso a paso. |

## Flujos alternos y de excepción

- **FA-1: reenvío duplicado.** La red parpadea y la misma venta llega dos o más veces, incluso en paralelo. El índice único de `idempotencyKey` en MongoDB deja entrar solo una; el resto recibe la venta ya registrada. Inventario es idempotente por `ventaId`: el stock se descuenta una sola vez.
- **FA-2: stock insuficiente o lote vencido (paso 11).** La transacción de Inventario revierte sin tocar ningún lote y, en una transacción aparte, publica `stock.reserva_fallida`. Compras marca la saga `RECHAZADA` y Ventas marca la venta `RECHAZADA` con el motivo («solicitadas X, disponibles Y»). Si la venta tiene varios ítems, no se descuenta ninguno.
- **FA-3: falla el paso 3 (borrador de reposición).** Compras compensa los tres servicios: anula su borrador, envía `saga.compensar.inventario` (Inventario libera las reservas y devuelve las unidades a cada lote) y `saga.compensar.venta` (la venta queda `COMPENSADA` con su motivo). Con `stock.liberado`, la saga cierra en `COMPENSADA`.
- **FA-4: sin red o gateway caído (paso 7).** La venta queda en la cola offline y el POS reintenta solo. Tras 3 fallos seguidos se abre el Circuit Breaker de sincronización: espera 5 s, 10 s, 20 s… (hasta 60 s) y muestra la cuenta regresiva. El cajero puede forzar un intento.
- **FA-5: rechazo de negocio (paso 8).** Por ejemplo, un total que no coincide con los ítems. Ventas responde con un error legible; la venta sale de la cola y el POS lo informa. Reintentar no lo arreglaría.
- **FA-6: el proveedor falla (fuera del caso de uso).** La aprobación de la orden de reposición ocurre después y aparte (`aprobarOrdenCompra`). Si el proveedor falla, la orden sigue en `BORRADOR` y **la venta no se toca**.

## Reglas de negocio
- **RN-1:** solo se venden unidades de lotes no vencidos, del que vence antes al que vence después (FEFO).
- **RN-2:** un medicamento con receta exige la matrícula del médico.
- **RN-3:** el servidor recalcula el total; no confía en el que envía el cliente.
- **RN-4:** una venta compensada o rechazada nunca pasa a confirmada.
- **RN-5:** la suma de los pagos es exactamente el total; el efectivo recibido cubre su parte; un pago QR lleva su referencia. No hay integración bancaria: el sistema solo registra cómo se cobró.
- **RN-6:** la caja del día cuenta solo las ventas CONFIRMADAS del día calendario (hora de Bolivia).

## Trazabilidad a código y pruebas

| Paso | Código | Prueba |
| --- | --- | --- |
| 1–7 | `web/mf-ventas/src/PosApp.jsx`, `catalogo.mjs`, `offlineQueue.js`, `circuitoSincronizacion.mjs` | `web/mf-ventas/test/*.test.mjs` |
| 8–9 | `RegistrarVentaOfflineUseCase.php`, `MongoVentaRepository.php`, `PublicarEventosPendientesUseCase.php`, `bin/worker.php` | `services/ventas/tests/` |
| 10, 12 | `SagaOrchestrator.ts`, `SagaVenta.ts`, `OrdenDeCompra.ts` | `services/compras/test/SagaOrchestrator.test.ts` |
| 11, 13 | `ParticipanteSagaVenta.java`, `InventarioApplicationService.java`, `AsignadorFefo.java` | `ReservaStockTest`, `SagaVentaInventarioTest`, `InventarioPostgresIntegrationTest` |
| FA-1 | Índice único + `VentaDuplicadaException` | `tests/e2e/idempotencia.e2e.test.js` |
| FA-2, FA-3, FA-6 | Orquestador y participantes | `tests/e2e/saga.e2e.test.js` |
| FA-4 | Circuit Breaker (ADR-009) | `circuitoSincronizacion.test.mjs`, `tests/e2e/tolerancia.e2e.test.js` |
