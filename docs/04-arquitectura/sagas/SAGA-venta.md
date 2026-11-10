# Especificación de la Saga de Venta (CU-01) y Reposición Automática (CU-02)

## 1. Por qué una saga

Registrar una venta modifica tres agregados en tres bases distintas:

| Agregado | Servicio | Base |
| --- | --- | --- |
| `Venta` | Ventas | MongoDB |
| `Producto` / `Lote` / `ReservaStock` | Inventario | PostgreSQL |
| `SagaVenta` / `OrdenDeCompra` | Compras | DynamoDB |

Una transacción local abarca un solo agregado (DDD) y no hay 2PC entre PostgreSQL, MongoDB y DynamoDB. Se usa una **saga orquestada** (ADR-001): Compras conoce el flujo completo; Inventario y Ventas solo ejecutan comandos y anuncian resultados.

## 2. Mensajes (exchange `farmacia.events`)

| Routing key | Tipo | Publica | Consume | Contenido |
| --- | --- | --- | --- | --- |
| `venta.iniciada` | evento | Ventas (outbox) | Compras | ventaId, items |
| `saga.reservar.stock` | comando | Compras | Inventario | ventaId, items |
| `stock.reservado` | evento | Inventario (outbox) | Compras | ventaId, items por lote, productosBajoMinimo |
| `stock.reserva_fallida` | evento | Inventario | Compras | ventaId, productoId, solicitadas, disponibles, motivo |
| `saga.confirmar.venta` | comando | Compras | Ventas, Inventario | ventaId |
| `saga.compensar.inventario` | comando | Compras | Inventario | ventaId, motivo |
| `saga.compensar.venta` | comando | Compras | Ventas | ventaId, motivo |
| `saga.rechazar.venta` | comando | Compras | Ventas | ventaId, motivo |
| `stock.liberado` | evento | Inventario | Compras | ventaId, reservasLiberadas |
| `stock.bajo_minimo` | evento | Inventario | Compras (solo si no trae ventaId), n8n | producto, stock, mínimo, sugerido |
| `orden.generada` / `orden.fallida` | evento | Compras | (alertas) | orden |

Todo mensaje lleva `eventId` (también como `messageId` AMQP) y `timestamp`. Las colas tienen dead-letter hacia `farmacia.dlx` → `farmacia.dead-letter`.

## 3. Estados

```
SagaVenta (Compras):   INICIADA ─▶ STOCK_RESERVADO ─┬─▶ CONFIRMADA
                          │                         └─▶ COMPENSANDO ─▶ COMPENSADA
                          └─▶ RECHAZADA

Venta (Ventas):        SINCRONIZANDO ─┬─▶ CONFIRMADA
                                      ├─▶ COMPENSADA   (con motivo)
                                      └─▶ RECHAZADA    (con motivo)

ReservaStock (Inv.):   PENDIENTE ─┬─▶ CONFIRMADA
                                  └─▶ LIBERADA
```

Todas las transiciones son idempotentes y protegidas: una venta compensada no puede confirmarse después, ni una reserva confirmada liberarse.

## 4. Pasos

### Paso 1 — Reserva (Inventario, una transacción ACID)
1. Si la venta ya tiene reservas, no se repite nada (reentrega del comando).
2. Por cada producto, en orden de id (evita interbloqueos entre ventas concurrentes): `SELECT … FOR UPDATE` sobre el producto y sus lotes vigentes.
3. **Fase de validación**: el `AsignadorFefo` reparte la cantidad entre lotes no vencidos, del que vence antes al que vence después. Si alguna línea no alcanza, falla antes de tocar ningún lote.
4. **Fase de aplicación**: descuenta lotes, crea una `ReservaStock` por lote y escribe `stock.reservado` en `outbox_events` en la misma transacción.
5. Si falla por stock, la transacción revierte y **en una transacción nueva** se escribe `stock.reserva_fallida` (si se escribiera en la misma, el rollback lo borraría).

### Paso 2 — Reposición (Compras)
- Si ningún producto quedó bajo el mínimo → `CONFIRMADA`.
- Si alguno quedó bajo el mínimo → se crea la orden `ORD-V-<ventaId>` y se solicita al proveedor (`IProveedorGateway`, con timeout).
  - Respuesta OK → orden `APROBADA`, `orden.generada`, saga `CONFIRMADA`.
  - Fallo o timeout → orden `CANCELADA`, saga `COMPENSANDO`, se envían ambas compensaciones.

### Compensación
Inventario libera las reservas `PENDIENTE` de la venta (devuelve las unidades a cada lote y al producto) y publica `stock.liberado`; Ventas marca el ticket `COMPENSADA` con el motivo. Compras cierra la saga en `COMPENSADA`.

## 5. Garantías frente a fallos

| Riesgo | Mitigación |
| --- | --- |
| Commit hecho pero evento no enviado | Outbox: Inventario en tabla `outbox_events` + relay; Ventas embebido en el documento de la venta + worker |
| Mensaje duplicado | Idempotencia en cada participante (por `ventaId` y por estado) |
| Orquestador cae entre guardar y publicar | El estado se guarda antes de publicar; un evento reentregado reenvía el comando del estado actual |
| Orquestador cae a mitad del paso 2 | La orden tiene id determinista; si ya está `APROBADA`/`CANCELADA` se respeta sin volver a llamar al proveedor |
| Fallo técnico al consumir | Reintentos con backoff (Inventario) o un reintento (Compras, Ventas) y luego dead-letter |
| Dos ventas sobre las mismas unidades | Bloqueo pesimista; probado con dos hilos concurrentes contra PostgreSQL real |

## 6. Demostración de la compensación

La inyección de fallos vive en el adaptador del proveedor y solo existe con `FAULT_INJECTION_ENABLED=true` (habilitado en docker-compose):

```bash
curl -X PUT localhost:3000/admin/fallos/proveedor -H 'Content-Type: application/json' -d '{"fallos":1}'
# vender una cantidad que deje un producto bajo el mínimo y consultar:
#   { sagaVenta(ventaId: "...") { estado motivo historial { paso resultado detalle } } }
```

La prueba automatizada equivalente es `tests/e2e/saga.e2e.test.js`.

## 7. CU-02: reposición fuera de una venta

Un ajuste manual (`actualizarStockDelta`) que deja un producto bajo el mínimo emite `stock.bajo_minimo` **sin** `ventaId`. Compras genera la orden (idempotente por `eventId`) sin saga: no hay reservas que compensar. Si el proveedor falla, la orden queda `CANCELADA` y se publica `orden.fallida`.
