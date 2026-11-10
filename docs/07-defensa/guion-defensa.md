# Guion de Defensa Técnica y Matriz de los 11 Requisitos

Cada requisito se demuestra en vivo en menos de 2 minutos. Todo lo que se muestra consulta el sistema real: no hay respuestas de respaldo ni datos fijos en pantalla, y si un componente no está levantado la interfaz lo dice.

**Antes de la defensa:** `npm run infra:up`, levantar los cuatro microfrontends y ejecutar `npm run test:e2e` como ensayo general.

---

## Matriz de trazabilidad

| # | Requisito | Qué se muestra | Código | Cómo |
|---|---|---|---|---|
| **1** | Microservicios con transacciones | Una venta pasa por MongoDB, DynamoDB y PostgreSQL y termina confirmada | `services/*` · `SAGA-venta.md` | En el POS cobrar un ticket y ver cómo pasa de SINCRONIZANDO a CONFIRMADA con sus pasos. Alternativa: `npm run test:saga` |
| **2** | Microfrontends | Pantalla de lotes hecha en Angular dentro del host React | `web/shell`, `web/mf-inventario` | DevTools → Network: `localhost:4200/remoteEntry.js`. Elements: `<mf-inventario-element>`. Consola: `typeof Zone` → `"undefined"` (Angular 18 zoneless) |
| **3** | GraphQL Federation | Una query que une los tres subgrafos | `gateway/supergraph.graphql` | Sandbox en `:4000`: `venta(id) { items { producto { nombreComercial stockTotal lotes { numeroLote } } } } sagaVenta(ventaId) { estado }`. El nombre y el stock no están en Mongo: los aporta Inventario vía `_entities` |
| **4** | Agente de IA | Pregunta en lenguaje natural respondida con datos reales | `ai/mcp-server/src/agente.js` | Pestaña de voz: «¿Qué órdenes de compra hubo esta semana?». Se muestra qué herramienta MCP usó. Con `ANTHROPIC_API_KEY` el intérprete es Claude (tool use) |
| **5** | IA local y offline | Identificar un medicamento sin conexión | `mobile/src/services/TFLiteVisionService.ts` | Modo avión → escanear el código de barras de la caja → se reconoce desde el catálogo guardado en el teléfono; la venta queda en la cola SQLite y se sincroniza al volver la red |
| **6** | Idempotencia | Reintentos que no duplican | Ventas (índice único), Compras (DynamoDB), Inventario (por `ventaId`) | `npm run test:idempotency`: 5 reintentos simultáneos con la misma clave → una venta y un solo descuento de stock |
| **7** | Saga con compensación | Falla el paso 3 y se deshacen los tres servicios | `SagaOrchestrator.ts`, `ParticipanteSagaVenta.java` | `PUT :3000/admin/fallos/borrador {"fallos":1}`, vender hasta dejar un producto bajo el mínimo → venta COMPENSADA, borrador ANULADO y stock en su valor exacto. Contraste: con el proveedor caído la venta sigue CONFIRMADA y la orden queda en BORRADOR. `npm run test:saga` lo automatiza |
| **—** | Tolerancia a fallos | Circuit Breaker abriéndose y recuperándose | `CircuitBreaker.ts`, `circuitoSincronizacion.mjs` | `PUT :3000/admin/fallos/proveedor {"fallos":3}` y aprobar un borrador 4 veces en el Sandbox: la 4.ª responde `CIRCUITO_ABIERTO` sin llamar al proveedor; `{ estadoProveedor { estado reabreEn } }`; a los 10 s se cierra solo. En el POS: apagar el gateway con ventas en cola → aviso de circuito abierto con cuenta regresiva. `npm run test:tolerancia` |
| **8** | Machine Learning | Pronóstico y visión sobre datos | `ai/models-service/` | Agente: «pronóstico de demanda de paracetamol» (Holt-Winters con estacionalidad semanal, stock de seguridad y punto de reorden). `/docs` de FastAPI: `/vision/count-shelf` con una foto de estante |
| **9** | Automatización n8n | Alertas programadas | `automation/n8n/workflows/` | Ejecutar manualmente «Alerta de lotes por vencer»: el seed tiene un lote de Amoxicilina que vence en 5 días |
| **10** | Reportes por voz | Hablar y obtener el reporte | `VoiceReporter.jsx` | «Dame el reporte de ventas de la semana» → transcripción → agente → `reporte_ventas_semanales` → tarjetas y tabla |
| **11** | Protocolo MCP | Un cliente MCP real usa las herramientas | `ai/mcp-server/` | `claude mcp add farmacia -- node ai/mcp-server/index.js --stdio` y preguntarle a Claude por el stock. `npm test` en `ai/mcp-server` valida el protocolo |

---

## Guion de la presentación

### Minutos 0–3 · Arquitectura
1. Regla de oro: hacia abajo solo por el gateway; hacia los lados solo por eventos en RabbitMQ, con el orquestador en Compras.
2. Persistencia políglota: PostgreSQL para stock (ACID, bloqueos, `CHECK`), MongoDB para tickets cerrados con su outbox embebido, DynamoDB para sagas e idempotencia con TTL.
3. Mostrar la CI en verde: tests de los tres servicios, reglas de arquitectura, contratos GraphQL y e2e con el stack completo.

### Minutos 3–7 · Demostración
1. **Venta feliz (1, 2, 3):** POS → cobrar → CONFIRMADA. Abrir la pestaña de lotes (Angular) y ver el stock descontado por FEFO.
2. **Compensación (7):** activar el fallo del borrador, vender bajo el mínimo, ver COMPENSADA, la orden ANULADA y el stock restaurado. Luego activar el fallo del proveedor y aprobar un borrador: la venta sigue CONFIRMADA (*una compra fallida nunca tumba una venta*) y el Circuit Breaker se abre al tercer intento.
3. **Rechazo:** intentar vender Omeprazol (8 en stock total, lote vencido): RECHAZADA, «disponibles 0».
4. **Offline (5, 6):** desconectar la red del navegador, cobrar dos tickets, reconectar: se sincronizan una sola vez.
5. **IA (4, 8, 10, 11):** consulta por voz y pronóstico de demanda.

### Minutos 7–10 · Defensa del diseño
1. Tests de arquitectura: ArchUnit (Java), Deptrac (PHP), dependency-cruiser (TypeScript).
2. Problemas reales encontrados y resueltos (ver `docs/ESTADO-IMPLEMENTACION.md`): el rollback que borraba `reserva_fallida`, el outbox de Ventas que nadie drenaba, `out/` en `.gitignore` que ocultaba los adaptadores.
3. Limitaciones conocidas y honestas: ver la sección 4 del estado de implementación.
