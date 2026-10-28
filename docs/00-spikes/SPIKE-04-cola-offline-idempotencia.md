# Spike 04: Cola Offline, Sincronización e Idempotencia

## 1. Qué se probó
Se probó la persistencia de transacciones de venta en un cliente sin conexión a internet y su posterior sincronización resiliente:
1. En el cliente (Web en IndexedDB / Móvil en SQLite) se generaron dos ventas consecutivas con estado offline, asignándoles a cada una un UUID v4 como `idempotency_key` y registrando la operación en deltas relativos (`cantidad = -2`), no en stock absoluto.
2. Se simuló la reconexión de red y se envió la petición de venta dos veces consecutivas (reintento duplicado inmediato y reintento con 5 segundos de retraso).
3. En el backend de Compras/Ventas se verificó el registro de la clave en **DynamoDB** con verificación condicional (`attribute_not_exists(idempotency_key)`).

## 2. Qué pasó
- **Comportamiento obtenido:** La primera petición fue procesada con éxito: se guardó el ticket en MongoDB, se reservó el stock en PostgreSQL y se grabó la clave en DynamoDB con un TTL de 24 horas.
- **Resultado de la petición duplicada:** La segunda petición fue interceptada inmediatamente en la capa de infraestructura de DynamoDB arrojando una excepción `ConditionalCheckFailedException`. El servidor devolvió el mismo código HTTP 200 con la respuesta original almacenada en caché sin alterar el stock ni duplicar el registro contable en MongoDB.
- **Concurrencia offline:** La aplicación de operaciones por delta (`-2`) previno sobreescrituras destructivas de stock entre terminales desconectadas.

## 3. Qué decidieron
- **Decisión:** **Aprobado el esquema de Idempotency-Key en DynamoDB con TTL nativo y sincronización por deltas**.
- **Justificación:** Garantiza la semántica *exactly-once* a nivel de negocio aunque la red entregue mensajes *at-least-once*.
- **Plan B descartado:** Se descartó la deduplicación centralizada en el API Gateway porque no tenía conocimiento del estado del dominio ni persistencia duradera en caso de reinicio del contenedor del gateway.
