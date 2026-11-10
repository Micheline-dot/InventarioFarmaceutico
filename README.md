# 💊 Sistema Integral de Farmacia (Monorepo Distribuido)

[![CI](https://github.com/erickjavier/2doExPSw2-InventarioFarmaceutico/actions/workflows/ci.yml/badge.svg)](.github/workflows/ci.yml)
[![Metodología](https://img.shields.io/badge/Metodología-ICONIX-orange.svg)](docs/01-requisitos/)

Plataforma distribuida para la gestión de farmacias, diseñada con **ICONIX**: microservicios políglotas, microfrontends con Module Federation, una **saga orquestada con compensación** sobre RabbitMQ, GraphQL Federation y un agente de IA expuesto por **MCP**.

---

## 🏛️ Arquitectura

Dos reglas gobiernan el sistema:

1. **Hacia abajo:** los clientes solo hablan con el **API Gateway** (Apollo Router, GraphQL Federation v2).
2. **Hacia los lados:** los microservicios nunca se invocan entre sí; intercambian **comandos y eventos por RabbitMQ**. El orquestador de la saga vive en Compras.

```
        Web Shell (React) ── MF Ventas (React) ── MF Inventario (Angular 18, Web Component) ── MF Productos (React)
        App Móvil (Expo)      Agente IA / MCP                                     │
                    └──────────────────────────────┬──────────────────────────────┘
                                                   ▼  GraphQL
                                     Apollo Router · supergrafo federado
                     ┌─────────────────────────────┼─────────────────────────────┐
                     ▼                             ▼                             ▼
             INVENTARIO                        VENTAS                        COMPRAS
         Spring Boot · Java              PHP 8.3 (sin framework)       Node.js · Express · TS
         Hexagonal · PostgreSQL          Clean · MongoDB               DDD · DynamoDB Local
         outbox en tabla + relay         outbox embebido + worker      ORQUESTADOR DE LA SAGA
                     └─────────────────────────────┼─────────────────────────────┘
                                                   ▼
                              RabbitMQ (farmacia.events + dead-letter farmacia.dlx)
```

| Microservicio | Stack | Base de datos | Arquitectura | Dueño de | Por qué esa base |
| --- | --- | --- | --- | --- | --- |
| **Inventario** | Spring Boot 3 · Java 21 | PostgreSQL | Hexagonal (ArchUnit) | Productos, lotes, reservas | ACID, `SELECT … FOR UPDATE`, `CHECK (stock_disponible >= 0)` |
| **Ventas** | PHP 8.3 + webonyx/graphql-php | MongoDB | Clean (Deptrac) | Ventas, tickets, recetas | Documento cerrado con ítems y receta embebidos; el outbox va en el mismo documento (escritura atómica) |
| **Compras** | Node 20 · Express · Apollo Subgraph | DynamoDB Local | DDD (dependency-cruiser) | Órdenes, sagas, idempotencia | Acceso O(1) por clave, escrituras condicionales y TTL para claves de idempotencia |

### La saga de venta (CU-01)

```
Ventas ──venta.iniciada──▶ Compras (crea SagaVenta) ──saga.reservar.stock──▶ Inventario
Inventario ──stock.reservado──▶ Compras · paso 2: reponer lo que quedó bajo el mínimo
   ├─ proveedor OK ────▶ saga.confirmar.venta ──▶ Ventas CONFIRMADA · reservas CONFIRMADA
   └─ proveedor falla ─▶ saga.compensar.inventario + saga.compensar.venta ──▶ stock.liberado ──▶ COMPENSADA
Inventario ──stock.reserva_fallida──▶ Compras ──saga.rechazar.venta──▶ Ventas RECHAZADA
```

Detalle completo, estados y garantías: [`docs/04-arquitectura/sagas/SAGA-venta.md`](docs/04-arquitectura/sagas/SAGA-venta.md).

---

## 🚀 Puesta en marcha

Requisitos: Docker Desktop, Node 20+, y para desarrollo JDK 21, PHP 8.3 y Python 3.11.

```bash
npm install                 # rover (composición del supergrafo)
npm run infra:up            # stack completo: bases, broker, servicios, gateway, IA, n8n
npm run test:e2e            # pruebas end-to-end contra el stack levantado

# Microfrontends (cada uno en su terminal)
cd web/mf-inventario && npm install && npm start      # :4200
cd web/mf-ventas && npm install && npm start          # :3002
cd web/mf-admin-productos && npm install && npm start # :3003
cd web/shell && npm install && npm start              # :3001  ← abrir este
```

DynamoDB no requiere script de inicialización: Compras crea sus tablas al arrancar.

> **Ruta con `#` en Windows:** algunas herramientas de Node (webpack-cli, dependency-cruiser) fallan si la ruta del proyecto contiene `#`. Solución: `subst R: "<ruta del repo>"` y trabajar desde `R:\`.

### Puertos

| Componente | URL |
| --- | --- |
| API Gateway (Apollo Router + Sandbox) | http://localhost:4000/graphql |
| Shell web | http://localhost:3001 |
| Servidor MCP (JSON-RPC) / agente | http://localhost:3333/mcp · `POST /agente/consulta` |
| models-service (FastAPI, docs en `/docs`) | http://localhost:8085 |
| RabbitMQ (guest / guest) | http://localhost:15672 |
| n8n | http://localhost:5678 |
| Inventario · Ventas · Compras | :8081 · :8082 · :3000 |

---

## 🧪 Pruebas

| Comando | Qué prueba | Necesita el stack |
| --- | --- | --- |
| `npm run test:inventario` | 43 tests JUnit: dominio (FEFO), saga, recepción de mercadería, GraphQL + Federation, consumidor AMQP, ArchUnit; 3 de integración con PostgreSQL real (Testcontainers, se omiten sin Docker) | No |
| `npm run test:compras` | 51 tests: agregados `SagaVenta`, `OrdenDeCompra` y `Proveedor`, recepción de mercadería, orquestador (borrador, compensación en los tres servicios, rechazo, reentregas, recuperación tras caída), aprobación fuera de la saga, Circuit Breaker, CU-02, subgrafo | No |
| `npm run test:ventas` | 47 tests PHPUnit: transiciones, outbox, relay, comandos de la saga, carrera de reintentos, cobro (efectivo/QR/mixto), caja del día, comprobante y total en letras, GraphQL | No |
| `npm run test:ia` | 17 tests del servidor MCP (protocolo, herramientas, agente, stdio) + 17 de models-service | No |
| `npm run test:arquitectura` | dependency-cruiser (Compras) y Deptrac (Ventas) | No |
| `npm run graphql:check` | Los SDL de los servicios coinciden con `contracts/` y el supergrafo compone | No |
| `npm run test:e2e` | Saga real (éxito, reposición, **compensación**, rechazo, caducidad, atomicidad), idempotencia, federación, ADM, IA | **Sí** |

La CI de GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) ejecuta todo lo anterior, incluido el e2e con `docker compose`.

---

## 📂 Estructura

```
├── docs/                 # ICONIX: spikes, requisitos, robustez, diseño, ADRs, arquitectura, defensa
├── infra/                # docker-compose y seeds (PostgreSQL, MongoDB, RabbitMQ)
├── contracts/            # SDL de los subgrafos (copia sincronizada) y contratos de eventos JSON
├── gateway/              # Apollo Router: router.yaml y supergraph.graphql compuesto
├── services/
│   ├── inventario/       # Spring Boot · PostgreSQL · Hexagonal       (./mvnw test)
│   ├── ventas/           # PHP · MongoDB · Clean · bin/worker.php      (vendor/bin/phpunit)
│   └── compras/          # Express · DynamoDB · DDD · orquestador      (npm test)
├── web/                  # shell React + remotos (ventas, inventario Angular, productos)
├── mobile/               # App Expo: escaneo offline, cola SQLite
├── ai/
│   ├── mcp-server/       # Servidor MCP (HTTP + stdio) y agente en lenguaje natural
│   ├── models-service/   # FastAPI: pronóstico de demanda y visión
│   ├── demanda/          # CLI de pronóstico (mismo modelo)
│   └── vision/           # Entrenamiento y exportación TFLite int8
├── automation/n8n/       # Alertas de vencimiento y de stock
├── tests/e2e/            # Pruebas end-to-end contra el stack
└── scripts/              # graphql-sync (contratos ↔ servicios)
```

---

## 🎯 Los 11 requisitos

| # | Requisito | Dónde | Cómo se demuestra |
|---|---|---|---|
| 1 | Microservicios con transacciones | `services/*` | `npm run test:saga` — una venta toca PostgreSQL, MongoDB y DynamoDB |
| 2 | Microfrontends | `web/shell`, `web/mf-inventario` | Componente Angular 18 **sin zone.js** dentro del host React (`<mf-inventario-element>`) |
| 3 | GraphQL Federation | `gateway/supergraph.graphql` | `Producto` es entidad federada: `venta { items { producto { nombreComercial stockTotal } } }` |
| 4 | Agente de IA | `ai/mcp-server/src/agente.js` | Pestaña de voz o `POST /agente/consulta`; con `ANTHROPIC_API_KEY` usa Claude con tool use |
| 5 | IA local y offline | `mobile/` | Escaneo de código de barras en el teléfono contra el catálogo local, en modo avión |
| 6 | Idempotencia | Ventas (índice único), Compras (DynamoDB), Inventario (por `ventaId`) | `npm run test:idempotency` — 5 reintentos simultáneos, una venta, un descuento |
| 7 | Saga con compensación | `services/compras/src/application/orchestrator/` | `PUT :3000/admin/fallos/borrador {"fallos":1}` y vender bajo el mínimo → venta COMPENSADA, borrador ANULADO, stock restaurado. Un proveedor caído **no** tumba la venta: la orden queda en BORRADOR |
| — | Tolerancia a fallos | `services/compras/src/infrastructure/resiliencia/`, `web/mf-ventas/src/circuitoSincronizacion.mjs` | `npm run test:tolerancia` — Circuit Breaker del proveedor (se abre tras 3 fallos, corta sin llamar, se recupera solo) y de la sincronización offline del POS |
| 8 | ML / visión | `ai/models-service/` | Holt-Winters para demanda; conteo de cajas y reconocimiento few-shot por imagen |
| 9 | Automatización n8n | `automation/n8n/workflows/` | Alerta diaria de lotes por vencer; alerta horaria de stock crítico |
| 10 | Reportes por voz | `web/shell/src/components/VoiceReporter.jsx` | Hablar → transcripción → agente → herramienta MCP → reporte |
| 11 | Protocolo MCP | `ai/mcp-server/` | `claude mcp add farmacia -- node ai/mcp-server/index.js --stdio` |

Guion de la defensa: [`docs/07-defensa/guion-defensa.md`](docs/07-defensa/guion-defensa.md) · Estado detallado: [`docs/ESTADO-IMPLEMENTACION.md`](docs/ESTADO-IMPLEMENTACION.md).
