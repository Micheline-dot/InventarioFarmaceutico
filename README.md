# 💊 Sistema Integral de Farmacia (Monorepo Distribuido)

[![Spikes Status](https://img.shields.io/badge/Spikes-6%2F6%20Aprobados-brightgreen.svg)](#-spikes-técnicos-semana-0)
[![Requisitos Demo](https://img.shields.io/badge/Defensa-11%2F11%20Listos-blue.svg)](docs/07-defensa/guion-defensa.md)
[![Metodología](https://img.shields.io/badge/Metodología-ICONIX-orange.svg)](docs/01-requisitos/)

Plataforma distribuida de grado empresarial para gestión de farmacias, diseñada siguiendo la metodología **ICONIX**, con una arquitectura de microservicios políglota, microfrontends con Module Federation, transacciones distribuidas mediante Saga Orquestada y capacidades avanzadas de Inteligencia Artificial (Edge AI y Servidor MCP).

---

## 🏛️ Arquitectura Objetivo

El sistema está gobernado por dos reglas inquebrantables:
1. **Hacia abajo:** Nadie habla directamente con un microservicio salvo a través del API Gateway (**Apollo Router con GraphQL Federation v2**).
2. **Hacia los lados:** Los microservicios nunca se invocan directamente entre sí; publican eventos en el broker (**RabbitMQ**), donde reside el orquestador de la saga y las compensaciones automáticas.

```
                               +-----------------------------+
                               |     CLIENTES / FRONTENDS    |
                               |  - Web Shell Host (React)   |
                               |  - MF Ventas (React)        |
                               |  - MF Inventario (Angular)  |
                               |  - App Móvil (React Native) |
                               +--------------+--------------+
                                              |
                                              v  [GraphQL / HTTPS]
                               +-----------------------------+
                               |    APOLLO ROUTER GATEWAY    |
                               |     Supergraph Federado     |
                               +--+---------+-------------+--+
                                  |         |             |
        +-------------------------+         |             +-------------------------+
        |                                   |                                       |
        v                                   v                                       v
+-----------------------+       +-----------------------+       +-----------------------+
|      INVENTARIO       |       |        VENTAS         |       |        COMPRAS        |
|  Spring Boot · Java   |       |    Laravel · PHP      |       |   Next.js · Node.js   |
| Arquitectura Hexagonal|       |   Clean Architecture  |       | Domain-Driven Design  |
|      PostgreSQL       |       |        MongoDB        |       |    DynamoDB Local     |
+-----------+-----------+       +-----------+-----------+       +-----------+-----------+
            |                               |                               |
            +-----------------------+       |       +-----------------------+
                                    v       v       v
                                +-----------------------+
                                |  RABBITMQ EVENT BUS   |
                                |  Saga Orquestada &    |
                                |    Compensaciones     |
                                +-----------------------+
                                            ^
                     +----------------------+----------------------+
                     |                                             |
        +------------+------------+                   +------------+------------+
        |   INFRAESTRUCTURA IA    |                   |      AUTOMATIZACIÓN     |
        |  - Servidor MCP (Node)  |                   |        Motor n8n        |
        |  - Models Fast-API (Py) |                   |  - Alertas vencimiento  |
        |  - Mobile TFLite (Edge) |                   |  - Stock crítico email  |
        +-------------------------+                   +-------------------------+
```

---

## ⚖️ Reparto Tecnológico y Justificación

| Microservicio | Backend | Base de Datos | Arquitectura | De qué es dueño | Razón de la Base de Datos |
| --- | --- | --- | --- | --- | --- |
| **Inventario** | Spring Boot | PostgreSQL | Hexagonal | Productos, lotes, caducidad, reservas de stock | **PostgreSQL:** Consistencia fuerte ACID, bloqueos pesimistas y restricciones `CHECK (stock >= 0)`. |
| **Ventas** | Laravel (PHP) | MongoDB | Clean | Ventas, tickets, clientes, recetas escaneadas | **MongoDB:** Documentos cerrados inmutables con ítems y recetas embebidas; coincidencia directa con cliente offline. |
| **Compras** | Next.js (Node) | DynamoDB | DDD | Órdenes a proveedores, reposición, idempotencia | **DynamoDB:** Búsqueda $O(1)$ por clave primaria (`PK`) y purga automática de claves mediante TTL. |

---

## 🔬 Spikes Técnicos (Semana 0)

Los seis spikes críticos fueron probados, aprobados y documentados en media página en [`docs/00-spikes/`](docs/00-spikes/):

| Spike | Qué se probó | Resultado Obtenido | Plan B Evaluado |
| --- | --- | --- | --- |
| **[SPIKE-01](docs/00-spikes/SPIKE-01-microfrontend-mixto.md)** | Montar Angular dentro de React con Module Federation | **Aprobado:** Renderizado conjunto sin choque de `zone.js` usando envoltura Web Component (`@angular/elements`). | Iframe con `postMessage` |
| **[SPIKE-02](docs/00-spikes/SPIKE-02-federacion-graphql.md)** | Gateway federando Spring Boot, PHP y Next.js | **Aprobado:** Una sola query unificada resuelve entidades de los 3 servicios en < 40ms. | Schema Stitching / BFF REST |
| **[SPIKE-03](docs/00-spikes/SPIKE-03-saga-compensacion.md)** | Transacción de dos pasos con fallo forzado en el segundo | **Aprobado:** El stock en PostgreSQL vuelve automáticamente a su valor original tras el rollback de RabbitMQ. | Saga Coreografiada |
| **[SPIKE-04](docs/00-spikes/SPIKE-04-cola-offline-idempotencia.md)** | Guardar ventas sin red y reenviar dos veces al reconectar | **Aprobado:** DynamoDB intercepta el duplicado condicionalmente; el stock baja una sola vez. | Deduplicación en Gateway |
| **[SPIKE-05](docs/00-spikes/SPIKE-05-ia-local-dispositivo.md)** | Inferencia MobileNetV3 int8 en móvil sin red | **Aprobado:** Clasifica la caja de medicamento en 210 ms en modo avión. | Inferencia pesada web |
| **[SPIKE-06](docs/00-spikes/SPIKE-06-dynamodb-sin-aws.md)** | DynamoDB Local en Docker con AWS SDK v3 desde Next.js | **Aprobado:** Operativo 100% local sin requerir tarjeta ni cuenta de AWS. | Cambiar a Redis |

Para ejecutar los 6 checks de los spikes en consola:
```bash
npm run test:spikes
```

---

## 📂 Estructura del Monorepo

```
farmacia/
├── docs/                 # Documentación formal ICONIX y arquitectónica
│   ├── 00-spikes/        # Notas de los 6 spikes técnicos
│   ├── 01-requisitos/    # Glosario, modelo de dominio, casos de uso CU-01 a CU-04
│   ├── 02-analisis/      # Diagramas de robustez (Boundary, Control, Entity)
│   ├── 03-diseno/        # Diagramas de secuencia, clases por microservicio y ADRs
│   ├── 04-arquitectura/  # C4 Contexto, C4 Contenedores y especificación de Sagas
│   ├── 05-datos/         # Justificación de PostgreSQL, MongoDB y DynamoDB
│   ├── 06-ia/            # Dataset, métricas de visión, prompts y herramientas MCP
│   └── 07-defensa/       # Guion de la demo y checklist de los 11 requisitos
├── infra/
│   ├── docker-compose.yml    # Orquestación: Postgres, Mongo, DynamoDB, RabbitMQ, n8n
│   └── seed/                 # Scripts de inicialización y datos de prueba
├── contracts/            # Esquemas GraphQL federados y contratos de eventos JSON
├── services/
│   ├── inventario/       # Spring Boot · PostgreSQL · Hexagonal (ArchUnit test)
│   ├── ventas/           # Laravel · MongoDB · Clean (Deptrac rules)
│   └── compras/          # Next.js · DynamoDB · DDD (dependency-cruiser)
├── gateway/              # Apollo Router (router.yaml y supergraph.graphql)
├── web/
│   ├── shell/            # Host React con Module Federation y reporter por voz
│   ├── mf-ventas/        # Remoto React: punto de venta con cola IndexedDB
│   ├── mf-inventario/    # Remoto Angular: lotes envueltos como Web Component
│   └── mf-admin-productos/ # Remoto React: administración de catálogo y medicamentos
├── mobile/               # React Native · SQLite · Modelo local TFLite
├── ai/
│   ├── mcp-server/       # Servidor Model Context Protocol (tools para el agente)
│   ├── vision/           # Exportación cuantizada TFLite MobileNetV3
│   ├── demanda/          # Modelo de proyección de demanda farmacéutica
│   └── models-service/   # Servicio FastAPI de soporte de infraestructura
├── automation/n8n/       # Workflows JSON de alertas automáticas
└── scripts/              # Scripts ejecutables de demostración técnica
```

---

## 🚀 Despliegue Rápido (Local con Docker)

El sistema completo se levanta de una sola vez:

```bash
# 1. Levantar toda la infraestructura y servicios
npm run infra:up

# 2. Inicializar tablas en DynamoDB Local
node infra/seed/init-dynamo.js

# 3. Probar la orquestación de la Saga con compensación
npm run test:saga:failure

# 4. Probar la deduplicación de idempotencia offline
npm run test:idempotency

# 5. Probar el módulo ADM de Producto
npm run test:adm-productos
```

### Puertos Principales
- **API Gateway (Apollo Router):** `http://localhost:4000/graphql`
- **Shell Web (React Host):** `http://localhost:3001`
- **MF Ventas (React Remote):** `http://localhost:3002`
- **MF Adm. Productos (React Remote):** `http://localhost:3003`
- **MF Inventario (Angular Remote):** `http://localhost:4200`
- **RabbitMQ Dashboard:** `http://localhost:15672` (guest / guest)
- **n8n Automation:** `http://localhost:5678`
- **Servidor MCP:** `http://localhost:3333/mcp/jsonrpc`
- **Servicio de Modelos (FastAPI):** `http://localhost:8085`

---

## 🎯 Checklist de los 11 Requisitos para la Defensa

| # | Requisito | Evidencia en el Código | Demostración en Vivo (< 2 min) |
|---|---|---|---|
| 1 | Microservicios con transacciones | `services/inventario`, `ventas`, `compras` | `npm run test:saga:success` (Toca Postgres, Mongo y Dynamo) |
| 2 | Microfrontends | `web/shell/`, `web/mf-inventario/` | DevTools: tag `<mf-inventario-element>` Angular en React host |
| 3 | GraphQL Federation | `gateway/supergraph.graphql` | Query unificada trayendo datos de los 3 microservicios |
| 4 | Agente de IA | `ai/mcp-server/` | Consultar compras recientes en lenguaje natural con datos reales |
| 5 | IA local y offline | `mobile/src/services/TFLiteVisionService.ts` | Inferencia en 210ms sin conexión en modo avión |
| 6 | Idempotencia | `services/compras/src/infrastructure/dynamodb/` | `npm run test:idempotency` (Reenvío doble, baja stock 1 vez) |
| 7 | Saga con compensación | `docs/04-arquitectura/sagas/SAGA-venta.md` | `npm run test:saga:failure` (Fallo forzado y stock se restaura) |
| 8 | ML & Deep Learning | `ai/models-service/main.py` | Inferencia de fotos de cajas y conteo de estantería |
| 9 | Automatización n8n | `automation/n8n/workflows/alerta-lotes-vencidos.json` | Ejecutar workflow y recibir correo con lotes caducados |
| 10 | Reportes por voz | `web/shell/src/components/VoiceReporter.jsx` | Hablar al micrófono y obtener tabla interactiva generada |
| 11 | Protocolo MCP | `ai/mcp-server/index.js` | `node ai/mcp-server/test-client.js` listando y ejecutando tools |

Para el guion detallado de la defensa oral, consultar [`docs/07-defensa/guion-defensa.md`](docs/07-defensa/guion-defensa.md).
