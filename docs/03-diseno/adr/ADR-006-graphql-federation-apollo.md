# ADR 006: Entrada Única Mediante Apollo Router y GraphQL Federation v2

## Estado
Aprobado

## Contexto
El frontend web, la aplicación móvil y el servidor MCP del Agente de IA necesitan interactuar con los tres microservicios (Java, PHP y TypeScript). Exponer endpoints REST heterogéneos generaría sobrecarga de peticiones cliente (*over-fetching* y *under-fetching*) y acoplaría los clientes a la topología interna de red.

## Decisión
Desplegar **Apollo Router** como el API Gateway unificado utilizando **Apollo Federation v2**:
- Los tres microservicios exponen subgrafos GraphQL con entidades compartidas decoradas con `@key(fields: "id")`.
- Apollo Router compone el Supergraph y procesa planes de consulta distribuidos.
- Se establece como regla estricta de arquitectura que ningún cliente externo ni UI puede comunicarse directamente con un microservicio interno; toda interacción pasa obligatoriamente por el Gateway GraphQL.

## Consecuencias
- **Positivas:**
  - Una sola query GraphQL permite traer el producto (Inventario), su última orden (Compras) y su histórico de ventas (Ventas).
  - Facilita la creación de herramientas concisas en el Servidor MCP de IA.
- **Negativas / Mitigaciones:**
  - Requiere componer el supergraph ante cambios de esquema; se automatiza en el repositorio mediante scripts de Rover CLI en `contracts/graphql/`.
