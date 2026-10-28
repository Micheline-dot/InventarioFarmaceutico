# ADR 003: Consumidor Idempotente con Deduplicación en DynamoDB

## Estado
Aprobado

## Contexto
Tanto en la reconexión de terminales offline (que reenvían ventas) como en la entrega *at-least-once* del broker RabbitMQ, los microservicios reciben mensajes repetidos. Si el microservicio de Inventario o de Ventas procesara ciegamente dos veces la misma venta, el stock caería el doble y la facturación se duplicaría.

## Decisión
Implementar el patrón **Consumidor Idempotente** combinando dos técnicas:
1. **Idempotency-Key en DynamoDB:** Cada comando o evento originado en un cliente incluye un UUID v4 (`idempotency_key`). Compras almacena esta clave en DynamoDB con un TTL de 24 horas mediante escrituras condicionales atómicas (`attribute_not_exists`). Si la clave ya existe, se aborta la re-ejecución y se devuelve la respuesta original almacenada en caché.
2. **Sincronización por Deltas:** Los eventos de ajuste de inventario transmiten operaciones relativas (`delta: -2`) junto con el ID único de la transacción, evitando que dos cajas simultáneas sobreescriban valores absolutos de stock.

## Consecuencias
- **Positivas:**
  - Tolerancia total a fallos de red y reintentos automáticos del cliente móvil/web.
  - La purga automática por TTL de DynamoDB evita el crecimiento indefinido de la tabla de deduplicación sin necesidad de cronjobs manuales.
- **Negativas / Mitigaciones:**
  - Requiere una llamada de baja latencia previa a DynamoDB; con DynamoDB Local / In-Memory esto añade menos de 3ms por transacción.
