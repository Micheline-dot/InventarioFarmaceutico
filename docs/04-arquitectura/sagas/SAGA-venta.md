# Especificación de la Saga de Venta (CU-01) y Reposición (CU-02)

## 1. Por qué una saga

Registrar una venta modifica tres agregados en tres bases distintas:

| Agregado | Servicio | Base |
| --- | --- | --- |
| `Venta` | Ventas | MongoDB |
| `Producto` / `Lote` / `ReservaStock` | Inventario | PostgreSQL |
| `SagaVenta` / `OrdenDeCompra` | Compras | DynamoDB |

Una transacción local abarca un solo agregado (DDD) y no hay 2PC entre PostgreSQL, MongoDB y DynamoDB. Se usa una **saga orquestada** (ADR-001): Compras conoce el flujo completo; Inventario y Ventas solo ejecutan comandos y anuncian resultados.

## 2. Los tres pasos y sus compensaciones

Cada uno de los tres servicios ejecuta un paso con su propia compensación (plan de acción, punto 8.3):

| # | Servicio | Paso | Compensación |
| --- | --- | --- | --- |
| 1 | Ventas | Registra la venta en `SINCRONIZANDO` | La venta pasa a `COMPENSADA` con su motivo |
| 2 | Inventario | Reserva el stock por FEFO (transacción ACID) | Libera las reservas y devuelve las unidades a cada lote |
| 3 | Compras | Si algún producto quedó bajo el mínimo, registra la orden de reposición en **BORRADOR** | **Anula** el borrador |

**La orden real no es parte de la saga.** El responsable de compras aprueba el borrador después, y recién entonces se contacta al proveedor (sección 6). Así:

- hay tres servicios en la saga, cada uno con su compensación;
- **una compra fallida nunca tumba una venta ya cobrada**: si el proveedor falla al aprobar, la orden sigue en BORRADOR con su error y la venta queda CONFIRMADA.

## 3. Mensajes (exchange `farmacia.events`)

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
| `orden.borrador_creada` | evento | Compras | (alertas) | orden pendiente de aprobación |
| `orden.generada` / `orden.fallida` | evento | Compras, al aprobar | (alertas) | orden, confirmación o motivo |
| `orden.recibida` | evento | Compras, al recibir la mercadería | Inventario | ordenId, lotes (producto, número, vencimiento, cantidad) |

Todo mensaje lleva `eventId` (también como `messageId` AMQP) y `timestamp`. Las colas tienen dead-letter hacia `farmacia.dlx` → `farmacia.dead-letter`.

## 4. Estados

```
SagaVenta (Compras):   INICIADA ─▶ STOCK_RESERVADO ─┬─▶ CONFIRMADA            (borrador OK o no hacía falta)
                          │                         └─▶ COMPENSANDO ─▶ COMPENSADA   (falló el borrador)
                          └─▶ RECHAZADA                                 (falló la reserva)

Venta (Ventas):        SINCRONIZANDO ─┬─▶ CONFIRMADA
                                      ├─▶ COMPENSADA   (con motivo)
                                      └─▶ RECHAZADA    (con motivo)

ReservaStock (Inv.):   PENDIENTE ─┬─▶ CONFIRMADA
                                  └─▶ LIBERADA

OrdenDeCompra (Compras): BORRADOR ─┬─▶ APROBADA ─▶ ENTREGADA   (aprobación del responsable + proveedor OK)
                                   └─▶ ANULADA                 (compensación de la saga)
                         (si el proveedor falla al aprobar, sigue en BORRADOR con `ultimoError`)
```

Todas las transiciones son idempotentes y protegidas: una venta compensada no puede confirmarse después, una reserva confirmada no se libera y una orden aprobada no se anula.

## 5. Pasos en detalle

### Paso 2: reserva (Inventario, una transacción ACID)
1. Si la venta ya tiene reservas, no se repite nada (reentrega del comando).
2. Por cada producto, en orden de id (evita interbloqueos entre ventas concurrentes): `SELECT … FOR UPDATE` sobre el producto y sus lotes vigentes.
3. **Fase de validación**: el `AsignadorFefo` reparte la cantidad entre lotes no vencidos, del que vence antes al que vence después. Si alguna línea no alcanza, falla antes de tocar ningún lote.
4. **Fase de aplicación**: descuenta lotes, crea una `ReservaStock` por lote y escribe `stock.reservado` en `outbox_events` en la misma transacción.
5. Si falla por stock, la transacción revierte y **en una transacción nueva** se escribe `stock.reserva_fallida` (si se escribiera en la misma, el rollback lo borraría).

### Paso 3: borrador de reposición (Compras)
- Si ningún producto quedó bajo el mínimo → `CONFIRMADA`.
- Si alguno quedó bajo el mínimo → se crea la orden `ORD-V-<ventaId>` en `BORRADOR`, se publica `orden.borrador_creada` y la saga queda `CONFIRMADA`. **No se llama al proveedor.**
- Si el borrador no se puede registrar (DynamoDB no confirma la escritura) → saga `COMPENSANDO`:
  1. Compras anula el borrador (puede haber quedado escrito aunque la escritura reportara error) y registra `BORRADOR_ANULADO`.
  2. Envía `saga.compensar.inventario` y `saga.compensar.venta`.
  3. Inventario libera las reservas y publica `stock.liberado`; Ventas marca el ticket `COMPENSADA`.
  4. Con `stock.liberado`, la saga cierra en `COMPENSADA`.

Historial de una compensación: `INICIO → RESERVA_STOCK → BORRADOR_REPOSICION ✗ → COMPENSACION → BORRADOR_ANULADO → STOCK_LIBERADO`.

## 6. Aprobación de la orden (fuera de la saga)

`aprobarOrdenCompra(id)` (GraphQL) → `AprobarOrdenCompraHandler`:

| Resultado del proveedor | Orden | Evento | Venta |
| --- | --- | --- | --- |
| OK | `APROBADA` con su número de confirmación | `orden.generada` | No cambia |
| Falla o timeout | Sigue en `BORRADOR` con `ultimoError`; se puede reintentar | `orden.fallida` | **No cambia** |

La llamada pasa por un **Circuit Breaker** (ADR-009). Tras 3 fallos seguidos el circuito se abre y los intentos siguientes fallan al instante con `CIRCUITO_ABIERTO`, sin llamar al proveedor. A los 10 s se permite una llamada de prueba: si funciona, el circuito se cierra. El estado se consulta con `{ estadoProveedor { estado fallosConsecutivos reabreEn } }`.

## 7. Garantías frente a fallos

| Riesgo | Mitigación |
| --- | --- |
| Commit hecho pero evento no enviado | Outbox: Inventario en tabla `outbox_events` + relay; Ventas embebido en el documento de la venta + worker |
| Mensaje duplicado | Idempotencia en cada participante (por `ventaId` y por estado) |
| Orquestador cae entre guardar y publicar | El estado se guarda antes de publicar; un evento reentregado reenvía el comando del estado actual |
| Orquestador cae a mitad del paso 3 | El borrador tiene id determinista; si ya existe se reutiliza en lugar de duplicarlo |
| Escritura del borrador confirmada pero sin respuesta | La compensación busca el borrador y lo anula si existe |
| Proveedor caído | No afecta a la saga. Al aprobar: Circuit Breaker + timeout, y la orden queda en BORRADOR para reintentar |
| Fallo técnico al consumir | Reintentos con backoff (Inventario) o un reintento (Compras, Ventas) y luego dead-letter |
| Dos ventas sobre las mismas unidades | Bloqueo pesimista; probado con dos hilos concurrentes contra PostgreSQL real |

## 8. Demostración

La inyección de fallos solo existe con `FAULT_INJECTION_ENABLED=true` (habilitado en docker-compose). En PowerShell:

```powershell
# Compensación en los tres servicios: falla la escritura del próximo borrador
Invoke-RestMethod -Method Put -Uri http://127.0.0.1:3000/admin/fallos/borrador -ContentType 'application/json' -Body '{"fallos":1}'
# …vender una cantidad que deje un producto bajo el mínimo → venta COMPENSADA, orden ANULADA, stock restaurado

# Circuit Breaker: el proveedor falla en las próximas 3 llamadas
Invoke-RestMethod -Method Put -Uri http://127.0.0.1:3000/admin/fallos/proveedor -ContentType 'application/json' -Body '{"fallos":3}'
# …aprobar un borrador 4 veces (Sandbox del gateway) → la 4.ª responde CIRCUITO_ABIERTO al instante
```

Pruebas automatizadas equivalentes: `npm run test:saga` y `npm run test:tolerancia`.

## 9. Recepción de mercadería (fuera de la saga)

`recibirOrdenCompra(id, lotes)` exige una orden `APROBADA`, solo productos que la orden pidió, lotes no vencidos y sin repetir. La orden pasa a `ENTREGADA` y Compras publica `orden.recibida`; Inventario crea un lote por línea y suma el stock en una transacción. Es idempotente: si el evento se reentrega, un lote con el mismo número para el mismo producto no se vuelve a sumar.

## 10. CU-02: reposición fuera de una venta

Un ajuste manual (`actualizarStockDelta`) que deja un producto bajo el mínimo emite `stock.bajo_minimo` **sin** `ventaId`. Compras crea un BORRADOR (idempotente por `eventId`) sin saga, porque no hay reservas que compensar. Igual que en la venta, el responsable lo aprueba con `aprobarOrdenCompra`.
