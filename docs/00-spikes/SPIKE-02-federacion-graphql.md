# Spike 02: Federación GraphQL Multi-Lenguaje

## 1. Qué se probó
Se probó la composición de un Supergraph unificado mediante **Apollo Router (v1.x)** integrando tres subgrafos con especificación Apollo Federation v2:
1. **Spring Boot (Java)** para el subgrafo de `Inventario` (usando `spring-graphql`).
2. **PHP 8.3 sin framework** para el subgrafo de `Ventas` (usando `webonyx/graphql-php`, con `_service { sdl }` y `@key` declarados a mano).
3. **Node.js · Express · TypeScript** para el subgrafo de `Compras` (usando `@apollo/subgraph`).

Se ejecutó una única consulta federada transversal que requirió resolver la entidad `Producto` desde Inventario, sus órdenes asociadas desde Compras y las métricas de ticket desde Ventas.

## 2. Qué pasó
- **Comportamiento obtenido:** La composición del supergraph mediante Rover CLI (`rover supergraph compose`) compiló satisfactoriamente los esquemas con directivas Federation v2 (`@key(fields: "id")`).
- **Resolución de entidades:** Apollo Router ejecutó el plan de consulta distribuido (Query Plan) dividiendo la petición en 3 llamadas HTTP paralelas/secuenciales hacia los servicios internos y consolidando el JSON final en menos de 45ms en red local.
- **Punto crítico detectado:** `graphql-php` no trae soporte nativo de Federation, así que el subgrafo de Ventas expone `_service { sdl }` y declara `Producto @key(fields: "id", resolvable: false)` a mano; Inventario es quien resuelve la entidad vía `_entities`.

## 3. Qué decidieron
- **Decisión:** **Aprobado el esquema de Federación v2 con Apollo Router nativo**.
- **Justificación:** Centraliza el acceso cliente en un único endpoint (`/graphql`), elimina la necesidad de múltiples conexiones desde la web/móvil y preserva el ownership de los esquemas en cada microservicio.
- **Plan B descartado:** Se descartó el schema stitching manual o un BFF REST monolítico intermedio porque generaba acoplamiento centralizado en el equipo del gateway y duplicación de modelos de datos.
