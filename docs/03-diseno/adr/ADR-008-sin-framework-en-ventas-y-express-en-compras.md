# ADR 008: PHP sin framework en Ventas y Express en Compras (se descartan Laravel y NestJS)

## Estado
Aprobado — 10 de noviembre de 2026. Reemplaza lo indicado en el plan de acción preliminar (Laravel para Ventas, NestJS para Compras).

## Contexto
El plan preliminar asignaba Laravel a Ventas y NestJS a Compras. Al implementar, ambos servicios se construyeron sin esos frameworks y hoy están completos y verificados: pruebas unitarias, pruebas de arquitectura, contratos GraphQL y 21 pruebas e2e contra el stack. Reescribirlos no agrega ningún requisito cumplido y pone en riesgo lo que ya funciona.

## Decisión
1. **Ventas: PHP 8.3 sin framework** + `webonyx/graphql-php` + driver oficial de MongoDB.
   - En Clean Architecture el framework es un detalle de la capa exterior. Sin Laravel no existe la tentación de que el dominio dependa de Eloquent o de facades: `Domain` y `Application` son PHP puro.
   - La regla se verifica con **Deptrac** (0 violaciones). Las dependencias hacia adentro no dependen de la buena voluntad.
   - El outbox va embebido en el documento de la venta, con una sola escritura atómica (`updateOne`), algo que un ORM relacional como Eloquent ocultaría.
2. **Compras: Node.js 20 + Express + TypeScript** + `@apollo/subgraph` + AWS SDK v3 (DynamoDB).
   - DDD no requiere un framework: agregados (`SagaVenta`, `OrdenDeCompra`), objetos de valor (`EstadoSaga`, `ClaveIdempotencia`) y puertos (`IProveedorGateway`, `ISagaPublisher`) son clases TypeScript puras.
   - El aislamiento de capas se verifica con **dependency-cruiser** (0 violaciones), que cumple el papel que tendrían los módulos de NestJS.
   - Express es una capa delgada solo en `infrastructure/`, así que migrar a NestJS en el futuro solo tocaría esa capa.

## Consecuencias
- **Positivas:**
  - Se conserva el sistema verificado; cero retrabajo.
  - Cada arquitectura se ve explícita en carpetas y en pruebas automáticas, no oculta tras convenciones de un framework. Es un argumento más fuerte en la defensa.
  - Imágenes más livianas y arranque más rápido.
- **Negativas / Mitigaciones:**
  - Hay que escribir a mano lo que el framework daría (enrutado, inyección de dependencias, soporte de Federation en PHP). Se mitiga con composición manual en `public/index.php` y `server.ts`, cubierta por pruebas.
  - Si el docente exige un framework por nombre, el costo de adoptarlo se limita a la capa de infraestructura, gracias a la misma arquitectura.
