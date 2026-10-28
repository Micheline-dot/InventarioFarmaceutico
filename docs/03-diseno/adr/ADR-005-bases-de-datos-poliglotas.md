# ADR 005: Persistencia Políglota Justificada por Dominio (PostgreSQL, MongoDB, DynamoDB)

## Estado
Aprobado

## Contexto
El sistema requiere justificar rigurosamente la elección de tres motores de base de datos distintos sin incurrir en decisiones arbitrarias o redundantes. Cada microservicio debe ser dueño exclusivo de su persistencia.

## Decisión
Asignar la persistencia según los requisitos intrínsecos de cada dominio:
1. **Inventario -> PostgreSQL (Relacional ACID):** El control de stock físico, fechas de caducidad por lote y reservas exige consistencia estricta, restricciones `CHECK (stock >= 0)`, transacciones locales ACID y soporte para bloqueos pesimistas (`SELECT FOR UPDATE`) para evitar sobreventas de medicamentos.
2. **Ventas -> MongoDB (Documental NoSQL):** Un ticket o factura de venta farmacéutica es un documento inmutable cerrado con ítems anidados (descuentos, impuestos, recetas retenidas). Permite que el ticket generado en modo offline por el cliente móvil viaje e ingrese intacto como un documento BSON.
3. **Compras -> DynamoDB (Key-Value / Documental con TTL):** Las operaciones críticas de este servicio son la verificación ultrarrápida de claves de idempotencia por Primary Key (O(1)) y la consulta de órdenes de compra. La capacidad de expiración automática mediante TTL de DynamoDB purga claves viejas sin intervención de cronjobs.

## Consecuencias
- **Positivas:**
  - Máxima optimización de modelo de datos por caso de uso.
  - Sólido respaldo argumental para la evaluación y defensa del proyecto.
- **Negativas / Mitigaciones:**
  - Mayor complejidad operacional en despliegue; se unifica completamente a través de Docker Compose local (`infra/docker-compose.yml`).
