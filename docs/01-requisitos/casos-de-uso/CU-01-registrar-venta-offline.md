# Caso de Uso CU-01: Registrar Venta sin Conexión (Modo Offline e Idempotencia)

## Descripción
Permite a un cajero o farmacéutico registrar una venta de medicamentos en una terminal web o dispositivo móvil aun cuando se pierde la conexión de red local o internet. Al reconectar, la venta se sincroniza garantizando que no se dupliquen cobros ni bajas de stock.

## Actores
- **Cajero / Farmacéutico** (Primario)
- **Sistema Local Offline** (IndexedDB en navegador o SQLite en móvil)
- **API Gateway / Apollo Router**
- **Servicios:** Ventas (MongoDB), Compras (DynamoDB - Idempotencia), Inventario (PostgreSQL - Stock)

## Flujo Básico (Dos Columnas)

| Acción del Usuario | Respuesta del Sistema |
| --- | --- |
| 1. El usuario escanea el código de barras o busca el medicamento en la pantalla de Ventas. | 2. El sistema recupera el producto desde la réplica local de catálogo en IndexedDB/SQLite y muestra precio y disponibilidad estimada. |
| 3. El usuario indica la cantidad vendida (ej. 2 unidades) y presiona "Cobrar / Confirmar Venta". | 4. El sistema detecta ausencia de conexión (`navigator.onLine === false`). Genera una `idempotency_key` (UUID v4) y guarda la venta en la cola local de pendientes con estado `PENDIENTE_SYNC`. Emite ticket temporal. |
| 5. Se restablece la conectividad de red. | 6. El worker de sincronización en segundo plano toma las ventas en cola y envía la petición de sincronización con la `idempotency_key` y la operación por delta (`delta: -2`). |
| 7. (Automático / Sistema). | 8. El servicio de Compras verifica en DynamoDB si la `idempotency_key` ya fue procesada. Al ser nueva, la registra con TTL de 24h. |
| 9. (Automático / Sistema). | 10. El servicio de Ventas persiste el ticket final en MongoDB y emite el evento `VentaIniciada`. |
| 11. (Automático / Sistema). | 12. Inventario aplica el descuento por delta en PostgreSQL (`stock = stock - 2`) y publica `StockReservado`. La venta pasa a `CONFIRMADA` y se notifica al usuario. |

## Flujos Alternos y de Excepción

- **FA-1 (Reenvío duplicado por inestabilidad de red):** La conexión parpadea y la misma venta se transmite dos veces. En la segunda transmisión, Compras detecta la clave en DynamoDB, frena la operación y devuelve la respuesta anterior sin volver a restar stock en Inventario ni duplicar en MongoDB.
- **FA-2 (Stock insuficiente al reconectar):** Si otra terminal consumió el stock disponible mientras la terminal estuvo desconectada, Inventario rechaza la operación, se emite una compensación, la venta pasa a estado `PENDIENTE_REVISION` y se notifica al farmacéutico para reasignación de lote.
