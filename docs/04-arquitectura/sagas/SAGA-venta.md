# Especificación de la Saga: Venta, Reserva de Stock y Reposición Automática

## 1. Definición y Justificación
En el sistema de farmacia, registrar una venta y reponer stock involucra tres agregados situados en tres microservicios distintos con bases de datos aisladas:
- Agregado `Venta` en **Ventas** (MongoDB).
- Agregado `Lote` / `Producto` en **Inventario** (PostgreSQL).
- Agregado `OrdenDeCompra` y `ClaveIdempotencia` en **Compras** (DynamoDB).

Siguiendo las reglas de Domain-Driven Design (DDD), **una transacción local abarca únicamente un agregado**. Por ende, la operación transversal no puede resolverse con transacciones ACID distribuidas clásicas (2PC), sino mediante una **Saga Transaccional con Compensación**.

---

## 2. Diagrama de Estados de la Venta en la Saga

```
 [Cliente Offline/Online]
            |
            v
       [BORRADOR]
            |
            |-- (Sincronización con Idempotency-Key)
            v
     [SINCRONIZANDO]
            |
            +---------------------------------------+
            |                                       |
    (Paso 1: OK)                            (Paso 1: Fallo Stock)
            v                                       v
    [STOCK_RESERVADO]                      [RECHAZADA / AGOTADO]
            |
            +---------------------------------------+
            |                                       |
    (Paso 2: Compra OK)                    (Paso 2: Fallo Proveedor)
            v                                       v
      [CONFIRMADA]                       [INICIA COMPENSACIÓN]
                                                    |
                                                    v
                                           [STOCK_LIBERADO]
                                                    |
                                                    v
                                         [VENTA_COMPENSADA]
```

---

## 3. Detalle de Pasos (Paso a Paso)

### Paso 1: Reserva de Stock en Inventario
- **Disparador:** El cliente confirma la venta. Ventas almacena el borrador y publica `VentaIniciadaEvent`.
- **Transacción Local:** Inventario (PostgreSQL) abre transacción ACID:
  ```sql
  SELECT * FROM lotes WHERE producto_id = ? AND stock_disponible >= ? FOR UPDATE;
  INSERT INTO reservas (id, venta_id, producto_id, cantidad, estado) VALUES (?, ?, ?, ?, 'PENDIENTE');
  UPDATE lotes SET stock_disponible = stock_disponible - ? WHERE id = ?;
  INSERT INTO outbox_events (tipo, payload) VALUES ('StockReservadoEvent', '...');
  ```
- **Evento Emitido:** `StockReservadoEvent`.
- **Condición de Alerta:** Si `stock_total <= stock_minimo`, Inventario emite en el mismo Outbox el evento `StockBajoMinimoEvent`.

### Paso 2: Generación de Orden de Reposición en Compras
- **Consumidor:** El componente `SagaOrchestrator` en Compras (Next.js) recibe `StockBajoMinimoEvent`.
- **Transacción Local:** Inserta en DynamoDB una nueva entidad `OrdenDeCompra`:
  - `PK: ORD#<UUID>`
  - `Estado: SOLICITADA`
  - `Detalle: [ProductoId, CantidadSugerida]`
- **Invocación Externa:** Se envía orden a la API externa del proveedor farmacéutico.
- **Evento Emitido:** `OrdenCompraGeneradaEvent` (la saga concluye con éxito).

---

## 4. Flujo de Compensación ante Fallos

### Escenario A: Fallo Forzado en el Paso 2 (Proveedor no responde / Error de crédito)
1. Compras intenta contactar al proveedor; se produce un timeout o error HTTP 500.
2. `SagaOrchestrator` detecta el fallo y actualiza la orden en DynamoDB a estado `CANCELADA`.
3. `SagaOrchestrator` publica en RabbitMQ el comando de compensación:
   - **Evento:** `CompensacionReservaStockEvent`
   - **Payload:** `{ ventaId: "...", productoId: "...", cantidad: 2, motivo: "FALLO_PROVEEDOR" }`
4. **Ejecución del Rollback en Inventario:**
   El consumidor en Spring Boot procesa el evento y ejecuta:
   ```sql
   UPDATE reservas SET estado = 'LIBERADA' WHERE venta_id = ?;
   UPDATE lotes SET stock_disponible = stock_disponible + ? WHERE id = ?;
   ```
5. **Resultado Verificable:** El stock disponible vuelve a su valor original exacto.
6. **Notificación en Ventas:** Ventas actualiza el estado del ticket en MongoDB a `COMPENSADA` y avisa al cajero.

---

## 5. Resiliencia ante Cortes de Red y Transactional Outbox
Si la red se cae en el instante en que Inventario ejecutó su commit en PostgreSQL pero antes de enviar el paquete a RabbitMQ:
1. El evento no se pierde porque reside en la tabla `outbox_events` dentro de PostgreSQL.
2. Al reiniciar el servicio o restablecerse el enlace, el `TransactionalOutboxRelay` lee los registros con `publicado = FALSE` y los despacha al exchange de RabbitMQ.
3. El orquestador recibe el mensaje y, gracias al consumidor idempotente en DynamoDB, procesa la saga exactamente una vez.
