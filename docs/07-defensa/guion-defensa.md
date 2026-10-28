# Guion de Defensa Técnica y Matriz de los 11 Requisitos

Este documento constituye la guía definitiva para la defensa oral del proyecto ante el docente evaluador. Cada requisito está diseñado para ser demostrado en vivo en menos de 2 minutos mediante comandos precisos y trazabilidad directa al código.

---

## Matriz de Trazabilidad y Criterios de Aceptación

| # | Requisito | Qué se muestra en vivo (< 2 min) | Dónde está el código / Evidencia | Comando / Demostración en Vivo |
|---|---|---|---|---|
| **1** | **Microservicios con transacciones transversales** | Una venta que afecta atómicamente a PostgreSQL (Inventario), MongoDB (Ventas) y DynamoDB (Compras). | `services/inventario/`<br>`services/ventas/`<br>`services/compras/`<br>`docs/04-arquitectura/sagas/` | Ejecutar script de venta distribuida: `npm run test:saga:success`. Se visualiza la reserva en Postgres, el ticket en Mongo y la clave en DynamoDB. |
| **2** | **Microfrontends (Module Federation)** | En DevTools del navegador, demostrar que la pantalla de stock es un paquete Angular cargado dinámicamente dentro del host React. | `web/shell/`<br>`web/mf-inventario/`<br>`docs/03-diseno/adr/ADR-004...` | Abrir DevTools -> Network -> Filtrar `remoteEntry.js` de Angular y el tag `<mf-inventario-element>` en el DOM inspeccionado. |
| **3** | **Federación GraphQL** | Una sola consulta GraphQL que trae Producto, última Venta y última Orden de Compra desde los tres servicios. | `gateway/router.yaml`<br>`contracts/graphql/` | Abrir Sandbox Apollo (`http://localhost:4000`) y ejecutar la query federada `QueryProductoCompleto`. |
| **4** | **Agente de IA** | Pedirle en lenguaje natural *"¿Cuáles fueron las compras de la semana?"* y que responda con datos reales de DynamoDB. | `ai/mcp-server/`<br>`docs/06-ia/` | Enviar prompt al chat: el agente invoca `listar_ordenes_compra_recientes` y muestra las órdenes reales. |
| **5** | **IA Local y Offline** | En modo avión (sin red), enfocar una caja con la cámara del móvil e identificarla en < 300ms. | `mobile/src/services/TFLiteVisionService.ts`<br>`docs/00-spikes/SPIKE-05...` | Activar Modo Avión en el teléfono/emulador -> Abrir escáner -> Reconoce "Amoxicilina 500mg" (96% conf). |
| **6** | **Consumidor Idempotente** | Reenviar la misma venta dos veces consecutivas; el stock baja una sola vez. | `services/compras/src/infrastructure/dynamodb/`<br>`docs/00-spikes/SPIKE-04...` | Ejecutar `npm run test:idempotency`. La primera llamada devuelve HTTP 201, la segunda devuelve HTTP 200 Cached y el stock en Postgres no se duplica. |
| **7** | **Saga con Mala Conexión y Compensación** | Cortar la red o forzar fallo en el segundo paso de la saga y verificar que el stock vuelve automáticamente a su valor original. | `services/compras/src/application/orchestrator/SagaOrchestrator.ts`<br>`docs/00-spikes/SPIKE-03...` | Ejecutar `npm run test:saga:failure`. Se simula fallo en proveedor -> RabbitMQ despacha `CompensacionReservaStock` -> Postgres libera la reserva. |
| **8** | **Machine Learning & Deep Learning** | Identificación de medicamento por foto y estimación de conteo de cajas en estantería. | `ai/vision/`<br>`ai/models-service/main.py` | Ejecutar endpoint `/vision/classify` con imagen de prueba -> Retorna JSON con etiqueta y bounding box. |
| **9** | **Automatización con n8n** | Un workflow programado que detecta lotes próximos a vencer (< 30 días) y envía un correo electrónico de alerta. | `automation/n8n/workflows/alerta-lotes-vencidos.json` | Ejecutar manualmente el trigger en n8n (`http://localhost:5678`) -> Se recibe el email con la lista de lotes en riesgo. |
| **10** | **Reportes Generativos por Voz** | Presionar el micrófono, pedir verbalmente *"Dame el reporte semanal de ventas"* y obtener el informe renderizado al instante. | `web/shell/src/components/VoiceReporter.tsx`<br>`services/ventas/app/UseCases/` | Presionar ícono de micrófono -> Hablar -> Transcribe -> Consulta GraphQL -> Despliega tabla visual de ventas. |
| **11** | **Protocolo MCP (Model Context Protocol)** | El servidor MCP lista sus herramientas disponibles y el Agente las ejecuta vía protocolo estándar. | `ai/mcp-server/index.js`<br>`docs/06-ia/especificacion-ia.md` | Ejecutar `node ai/mcp-server/test-client.js`: se listan las 4 tools y se ejecuta un `CallTool` mostrando el JSON RPC estandarizado. |

---

## Guion Paso a Paso de la Presentación Oral

### Minuto 0 a 3: Arquitectura y Spikes de Validación
1. Explicar la regla de oro: *"Hacia abajo nadie habla con un microservicio salvo a través del gateway Apollo; hacia los lados nadie se llama directamente, publican eventos en RabbitMQ donde vive la saga con sus compensaciones"*.
2. Destacar que antes de programar negocio, los **6 Spikes** fueron superados y documentados en `/docs/00-spikes/`.
3. Justificar la persistencia políglota: **PostgreSQL** (ACID para stock y restricciones de lotes), **MongoDB** (documentos de tickets y recetas offline), **DynamoDB** (búsqueda O(1) de idempotencia y TTL automático).

### Minuto 3 a 7: Demostración en Vivo
1. **Prueba de Idempotencia y Offline (Req 5 y 6):** Mostrar la cola offline sincronizando y descartando duplicados con DynamoDB.
2. **Prueba de la Saga con Fallo y Compensación (Req 1 y 7):** Disparar venta con proveedor caído; mostrar en la base de datos de PostgreSQL que el stock se recompuso solo.
3. **Prueba de Microfrontends y GraphQL (Req 2 y 3):** Mostrar en pantalla el shell React con el componente Angular de lotes y la query unificada en Apollo Router.
4. **Prueba de IA, Voz y Servidor MCP (Req 4, 10 y 11):** Hablar por micrófono pidiendo un reporte gerencial y mostrar el log de llamadas del Servidor MCP.

### Minuto 7 a 10: Defensa Arquitectural y Tests de Arquitectura
1. Mostrar los tests que verifican que las dependencias apuntan hacia adentro:
   - Java: Test de **ArchUnit** (`ArchitectureTest.java`).
   - PHP: Archivo de **Deptrac** (`deptrac.yaml`).
   - TypeScript: Reglas de **dependency-cruiser** (`.dependency-cruiser.js`).
2. Demostrar que un `docker compose up` levanta toda la infraestructura de forma reproducible.
