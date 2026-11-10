# Caso de Uso CU-02: Reponer Stock Automáticamente al Bajar del Mínimo (Saga Completa con Compensación)

## Descripción
Al confirmarse una venta que hace caer el stock de un medicamento por debajo del umbral de seguridad (`stockMinimo`), el sistema inicia automáticamente una saga orquestada para emitir una orden de compra hacia el proveedor en Compras. Si el paso de compras o proveedor falla, se dispara la compensación hacia atrás.

## Actores
- **Servicio Inventario** (Spring Boot · PostgreSQL)
- **Orquestador de Saga / Compras** (Node · Express · DynamoDB)
- **Servicio Ventas** (PHP 8.3 · MongoDB)
- **Broker de Eventos** (RabbitMQ)
- **Encargado de Farmacia / Proveedor**

## Flujo Básico (Dos Columnas)

| Acción del Usuario / Evento Inicial | Respuesta del Sistema |
| --- | --- |
| 1. Se confirma la venta de medicamentos en Ventas. | 2. Inventario descuenta las unidades de los lotes correspondientes y recalcula el `stockTotal`. |
| 3. (Automático / Sistema). | 4. Inventario evalúa la regla de negocio: si `stockTotal <= stockMinimo`, emite el evento `StockBajoMinimoEvent` con el ID de producto y la cantidad sugerida de reposición. |
| 5. (Automático / Broker). | 6. El orquestador de la saga (en Compras) recibe el evento y crea una `OrdenDeCompra` en estado `SOLICITADA` en DynamoDB. |
| 7. (Automático / Integración). | 8. Compras contacta la API del proveedor o genera el pedido automático y pasa la orden a estado `APROBADA`. |
| 9. (Automático / Notificación). | 10. Se emite evento `OrdenCompraGeneradaEvent`, registrando el ID de la orden y notificando al módulo de inventario y al panel n8n de compras. |

## Flujos Alternos y de Compensación

- **FC-1 (Fallo forzado en Compras / Proveedor no disponible):**
  - En el paso 8, el servicio del proveedor responde con error de crédito o indisponibilidad total.
  - El orquestador de la saga captura el error, marca la orden en DynamoDB como `CANCELADA` y publica el evento de compensación `CompensacionVentaEvent` o `AlertaReposicionFallidaEvent`.
  - El sistema revierte la reserva de stock si la venta dependía de reposición inmediata, la venta queda en estado `PENDIENTE` y se genera una alerta prioritaria en n8n para intervención manual del director técnico de farmacia.
