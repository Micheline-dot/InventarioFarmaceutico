# Estado de Implementación

> **Fecha del informe:** 2 de noviembre de 2026
> **Alcance:** Fase 1 (adaptadores de salida de Inventario) y Fase 2 (bloqueantes de arranque)
> **Cambios:** 19 archivos modificados · 25 archivos nuevos (19 de ellos Java)

---

## 1. Resumen ejecutivo

El proyecto partía de una base documental muy sólida (traza ICONIX completa) sobre una implementación que **no podía arrancar**: el servicio de Inventario no compilaba, el seed de PostgreSQL abortaba, el gateway rechazaba su propia configuración y Ventas no era federable.

Tras este trabajo:

| Dimensión | Antes | Ahora |
| --- | --- | --- |
| Inventario compila | ❌ No (faltaban 4 puertos de salida) | ✅ Sí, + 3/3 tests ArchUnit |
| Seed de PostgreSQL | ❌ Abortaba por violación de FK | ✅ Carga completa |
| Supergrafo GraphQL | ❌ 0 directivas `join__` (no era supergrafo) | ✅ 53 directivas, 3 subgrafos federados |
| Subgrafo de Ventas | ❌ `str_contains` sobre el texto de la query | ✅ Motor GraphQL real + `_service { sdl }` |
| Config del router | ❌ YAML inválido, clave inexistente | ✅ Válida |
| Reglas de arquitectura | ❌ No podían ejecutarse | ✅ ArchUnit 3/3 · Deptrac 0 · depcruise 0 |
| Levantar el stack | ❌ Imposible | ⏳ Bloqueado solo por falta de Docker Desktop |

**Lo que sigue pendiente** se concentra en tres frentes: las pruebas siguen siendo simulaciones de consola, el microfrontend de Angular no existe, y los componentes de IA devuelven datos fijos.

---

## 2. Lo realizado

### 2.1 Fase 1 — Adaptadores de salida de Inventario

Era el hueco más grande del proyecto. `InventarioApplicationService` importaba cuatro puertos de salida que **no existían en el repositorio**, de modo que el módulo no compilaba y su imagen Docker nunca podía construirse.

#### Puertos de salida creados (`domain/port/out/`)

Java puro, sin una sola referencia a Spring o JPA, para no violar la regla hexagonal 1 que verifica ArchUnit.

| Archivo | Contrato |
| --- | --- |
| `ProductoRepositoryPort.java` | `findAll`, `findById`, `findByIdForUpdate`, `findByCodigoBarras`, `existsByCodigoBarras`, `save`, `deleteById` |
| `LoteRepositoryPort.java` | `findByProductoId`, `findLotesExpiringWithin`, `findFirstAvailableLote`, `save` |
| `ReservaRepositoryPort.java` | `save`, `findById`, `findByVentaId` |
| `EventPublisherPort.java` | `publish(routingKey, payload)` |

#### Adaptadores creados (`infrastructure/adapter/out/`)

| Capa | Archivos |
| --- | --- |
| Entidades JPA | `ProductoEntity`, `LoteEntity`, `ReservaEntity`, `OutboxEventEntity` |
| Repositorios Spring Data | `SpringDataProductoRepository`, `SpringDataLoteRepository`, `SpringDataReservaRepository`, `SpringDataOutboxRepository` |
| Adaptadores de puerto | `ProductoRepositoryAdapter`, `LoteRepositoryAdapter`, `ReservaRepositoryAdapter` |
| Traducción | `InventarioPersistenceMapper` |
| Mensajería | `OutboxEventPublisher`, `OutboxRelay` |
| Configuración | `config/RabbitMQConfig` |

Las entidades están mapeadas **columna por columna** contra `infra/seed/postgres-init.sql`, porque `application.yml` usa `ddl-auto: validate` y Hibernate compara el mapeo contra la tabla real al arrancar.

#### Tres decisiones de diseño relevantes para la defensa

**a) Bloqueo pesimista real.** El README justifica PostgreSQL por «consistencia fuerte ACID y bloqueos pesimistas», pero no había ninguno. Se añadió `findByIdForUpdate` (`SELECT … FOR UPDATE`) sobre producto y lote, y `reservar()` ahora lo usa:

```java
// Bloqueo pesimista: dos ventas concurrentes del mismo producto deben
// serializarse aquí, o la segunda sobrescribiría el descuento de la primera.
Producto producto = productoRepo.findByIdForUpdate(productoId)
```

**b) Política FEFO (First Expired, First Out).** `findFirstAvailableLote` ordena por fecha de vencimiento ascendente. En farmacia es obligatorio: despachar un lote de caducidad lejana antes que uno próximo a vencer genera merma.

**c) Transactional Outbox en lugar de publicación directa (ADR-002).** El código publicaba a RabbitMQ *dentro* de `@Transactional`, que es exactamente el *dual write* que el ADR-002 pretendía eliminar: si el commit fallaba tras publicar, el evento ya había salido. Ahora:

1. `OutboxEventPublisher` inserta el evento en `outbox_events` **en la misma transacción de negocio**. Si esa transacción revierte, el evento desaparece con ella.
2. `OutboxRelay` (`@Scheduled`, cada 2 s) drena la tabla hacia RabbitMQ **después** del commit, con entrega *al menos una vez* y el id del evento como `messageId` para que los consumidores dedupliquen (ADR-003).

Esto además da uso por fin a la tabla `outbox_events`, que se creaba en el seed y nunca se tocaba.

#### Corrección adicional de conversión de mensajes

`InventarioRabbitMQConsumer` recibía `String messagePayload`, pero Ventas (PHP) publica con `content_type: application/json`, que el convertidor por defecto de Spring AMQP entrega como `byte[]`, **no** como `String`. Todo mensaje habría fallado en conversión. Ahora los listeners reciben `Message` y leen el cuerpo en UTF-8, quedando indiferentes al content type del publicador.

---

### 2.2 Causa raíz: por qué los adaptadores no estaban en el repositorio

`.gitignore` contenía en su línea 9:

```
out/
```

En Git ese patrón coincide con **cualquier** directorio llamado `out` a cualquier profundidad. En arquitectura hexagonal ese es justamente el nombre del paquete de puertos y adaptadores de salida:

```
domain/port/out/                 ← ignorado silenciosamente
infrastructure/adapter/out/      ← ignorado silenciosamente
```

Los archivos originales con toda probabilidad **sí se escribieron**: compilaban en la máquina del autor, y Git los descartó sin aviso al subir. Eso explica que el repositorio contuviera un servicio que importa clases inexistentes.

Git no permite re-incluir con `!` lo que está dentro de un directorio excluido, así que la única solución es que el patrón no coincida. Se anclaron a la raíz (`/out/`, `/build/`) y el motivo quedó documentado en el propio `.gitignore`.

> Los 18 archivos creados en la Fase 1 estaban siendo ignorados por la misma regla. Ya son visibles para Git.

---

### 2.3 Fase 2 — Bloqueantes de arranque

| # | Bloqueante | Estado | Qué se hizo |
| --- | --- | --- | --- |
| 1 | Inventario no compila | ✅ | Fase 1 |
| 2 | Seed de PostgreSQL aborta | ✅ | UUID de FK corregido |
| 3 | `router.yaml` inválido | ✅ | Reescrito + supergrafo real |
| 4 | Ventas no federable | ✅ | Motor GraphQL real |
| 5 | Supergrafo sin componer | ✅ | `rover` + script npm |

#### Bloqueante 2 — Seed de PostgreSQL

`infra/seed/postgres-init.sql` insertaba el lote `LT-PAR-2026-05` con `producto_id = c2eebc99-…-380b00`, pero el Paracetamol registrado era `c2eebc99-…-380a33`. La violación de clave ajena abortaba **el script completo**, dejando la base sin datos semilla. Corregido.

#### Bloqueante 3 — El supergrafo no era un supergrafo

El diagnóstico inicial apuntaba a la indentación de `router.yaml`, pero el problema de fondo era mayor: `gateway/supergraph.graphql` tenía **0 directivas `join__`**. No era un supergrafo compuesto, sino un esquema con forma de subgrafo. Apollo Router lo rechaza de plano.

Se compuso uno real con `rover supergraph compose` (Federation v2.7):

```graphql
enum join__Graph {
  COMPRAS    @join__graph(name: "compras",    url: "http://service-compras:3000/api/graphql")
  INVENTARIO @join__graph(name: "inventario", url: "http://service-inventario:8081/graphql")
  VENTAS     @join__graph(name: "ventas",     url: "http://service-ventas:8082/graphql")
}
```

Resultado: **218 líneas, 53 directivas `join__`**, con la `Query` raíz federando los tres subgrafos. La query de demostración del requisito 3 ya tiene dónde resolverse.

`router.yaml` se reescribió con configuración válida: se eliminó la clave inexistente `supergraph.subgraphs` (las URLs viajan en el supergrafo), se corrigió el CORS a `allow_any_origin`, se habilitó el exportador Prometheus y se añadió un `health_check` para que `docker-compose` sepa cuándo el gateway está listo.

#### Bloqueante 4 — Subgrafo de Ventas

La implementación anterior decidía qué ejecutar con `str_contains` sobre el texto de la query: no validaba nada, ignoraba qué campos se pedían y no podía responder `_service`, sin lo cual Apollo Router no puede federar un servicio.

Se reemplazó por un subgrafo real con `webonyx/graphql-php` ^15.9:

| Archivo | Rol |
| --- | --- |
| `app/Infrastructure/Http/GraphQL/schema/ventas.graphql` | SDL publicado, servido verbatim por `_service { sdl }` |
| `app/Infrastructure/Http/GraphQL/VentasSchemaFactory.php` | Construye el esquema ejecutable y añade el tipo `_Service` de Federation |
| `app/Infrastructure/Http/GraphQL/VentasGraphQLController.php` | Reescrito: parsea, valida y resuelve con mapa de resolvers |
| `app/UseCases/ConsultarVentasUseCase.php` | **Nuevo.** Las queries `ventas` y `venta(id)` estaban declaradas en el contrato sin implementación |
| `public/index.php` | Reescrito: enrutado (`/`, `/graphql`, `/health`) y manejo de errores con forma GraphQL |

#### Bloqueante 5 — Sin paso de composición

No existía ningún script que compusiera el supergrafo: `contracts/graphql/supergraph.yaml` estaba definido pero nunca se ejecutaba, de modo que el supergrafo y los subgrafos podían divergir sin que nada lo detectara. Se añadió:

```bash
npm run graphql:compose   # regenera gateway/supergraph.graphql
npm run graphql:check     # valida que los 3 subgrafos componen
```

con `@apollo/rover` como `devDependency`.

#### Alineación de contratos con la implementación

Los contratos prometían lo que nadie resolvía. Un supergrafo compuesto sobre contratos falsos promete al cliente campos que ningún resolver puede satisfacer:

| Contrato | Declaraba de más | Acción |
| --- | --- | --- |
| `inventario.graphql` | `Producto.reservasActivas`, `Lote.estaVencido`, `ReservaStock.fechaCreacion`, `@key` sin resolver de entidades | Retirados; tipos de argumento alineados a `schema.graphqls` |
| `compras.graphql` | tipo `Proveedor`, query `proveedores`, mutation `cancelarOrdenCompra` | Retirados; añadido `proveedorNombre` que sí implementa |
| `ventas.graphql` | — | Sincronizado desde el SDL real del servicio |

---

### 2.4 Correcciones adicionales de infraestructura

| Área | Problema | Solución |
| --- | --- | --- |
| **RabbitMQ** | `RABBITMQ_SERVER_ADDITIONAL_ERL_ARGS` no carga definiciones en 3.13 (requiere escapado Erlang); quedaba ignorado en silencio | `load_definitions` vía `infra/seed/rabbitmq.conf` montado en `conf.d/` |
| **RabbitMQ** | `password_hash: "gNcf0aF7x2r4c1kM"` no es un hash SHA-256 válido: si las definiciones llegaban a cargar, dejaban a `guest` inutilizable | Secciones `users`/`permissions` retiradas; el entrypoint de la imagen crea `guest` desde las variables de entorno |
| **RabbitMQ** | Nada declaraba el exchange ni las colas si las definiciones fallaban | `RabbitMQConfig` declara el exchange y las dos colas que Inventario posee (declaración idempotente) |
| **DynamoDB** | El paso 2 del README (`node infra/seed/init-dynamo.js`) no podía funcionar: requiere `@aws-sdk`, ausente en la raíz | `DynamoDBBootstrap.ts` crea las tablas al arrancar Compras. **El paso manual desaparece** |
| **Healthchecks** | Los 3 microservicios no tenían ninguno; el gateway arrancaba antes de que los subgrafos respondieran | Healthcheck en los 3 + `condition: service_healthy` en el gateway. Añadido `spring-boot-starter-actuator` y endpoints `/health` en Ventas y Compras |
| **Deptrac** | `qossmic/deptrac` 1.0.3 está abandonado y no instala binario: la regla de arquitectura no podía ejecutarse | Cambiado a `deptrac/deptrac` ^2.0 |
| **package.json** | Script `"run": "npm ci --only=production"`, sin sentido | Retirado; añadidos `graphql:compose`, `graphql:check`, `infra:build`, `infra:reset`, `infra:ps` |

---

### 2.5 Verificaciones ejecutadas

Todas con resultado real, no simulado:

| Verificación | Comando | Resultado |
| --- | --- | --- |
| Compilación de Inventario | `mvn package` | ✅ `BUILD SUCCESS` → `inventario-1.0.0.jar` (el nombre exacto que espera el Dockerfile) |
| Reglas hexagonales | ArchUnit (en `mvn test`) | ✅ **3/3** tests, 0 fallos |
| Compilación de Compras | `npm run build` (`tsc`) | ✅ Sin errores → `dist/server.js` |
| Reglas DDD de Compras | `depcruise` | ✅ 26 módulos, 49 dependencias, **0 violaciones** |
| Reglas Clean de Ventas | `deptrac analyze` | ✅ **0 violaciones**, 49 permitidas, 0 errores |
| Esquema de Ventas | `assertValid()` + `_service { sdl }` | ✅ Construye, valida y publica 1.301 bytes de SDL con `@link` |
| Rechazo de query inválida | `{ campoQueNoExiste }` | ✅ Rechazada por validación (antes pasaba inadvertida) |
| Composición del supergrafo | `npm run graphql:compose` | ✅ 53 directivas `join__`, 3 subgrafos |

---

## 3. Lo que falta por realizar

### 3.1 🛑 Bloqueante de entorno (acción del usuario)

**Docker Desktop no está instalado en la máquina.** Todo `infra/docker-compose.yml` depende de él: sin Docker no hay PostgreSQL, MongoDB, DynamoDB Local ni RabbitMQ.

```
https://www.docker.com/products/docker-desktop
```

Requiere WSL2 (el instalador lo activa en Windows 11) y reiniciar.

### 3.2 ⏳ Pendiente de verificación en runtime

Dos cosas solo pueden confirmarse con los contenedores levantados:

1. **`ddl-auto: validate`** compara las entidades JPA contra las tablas reales al arrancar. El mapeo se hizo columna por columna, pero el `payload JSONB` de `OutboxEventEntity` (anotado con `@JdbcTypeCode(SqlTypes.JSON)`) es el punto donde Hibernate puede ser quisquilloso. Si se queja, es un ajuste de una línea (o `ddl-auto: none`).
2. **El arranque de Apollo Router** con el `router.yaml` nuevo y el supergrafo compuesto.

### 3.3 🔴 Alta prioridad para la defensa

Son los puntos donde un tribunal presiona.

#### 1. Las pruebas siguen siendo teatro de consola

Los 7 scripts de `scripts/` no abren red, ni base de datos, ni broker. Imprimen `console.log` con valores fijos y **siempre** terminan en ✅:

```js
// scripts/spike-03-saga-compensation-check.js:23
const falloForzado = true;          // el "fallo" está hardcodeado
stockDisponible += cantidadVenta;   // el "rollback" es una suma

// scripts/spike-04-idempotency-check.js:20
const dynamoTable = new Set();      // "DynamoDB" es un Set en memoria
```

Además `npm run test:saga:success` ejecuta el script de **federación GraphQL**, no una saga (`package.json`).

Ahora que el sistema puede levantarse de verdad, estos scripts pueden hablar con los servicios reales y **fallar** cuando algo esté roto. Es la tarea de mayor valor pendiente.

No existe ninguna prueba unitaria real: sin JUnit funcional más allá de ArchUnit, sin PHPUnit, sin Jest, sin CI.

#### 2. El microfrontend de Angular no existe

`web/mf-inventario/package.json` declara `@angular/core`, `@angular/elements` y `zone.js`, pero `src/bootstrap.js` es un `HTMLElement` con `innerHTML`: **cero imports de Angular**, y webpack no tiene loader de TypeScript ni compilador Angular.

Y el shell nunca lo carga: `web/shell/src/App.jsx:200` escribe `<mf-inventario-element>` sin importar `mf_inventario/web-component`, así que el custom element nunca se registra. Lo que se ve en pantalla es la **tabla de fallback hardcodeada** de `App.jsx:204-240`.

> Esto invalida el requisito 2 del checklist de defensa, que propone mostrar el tag de Angular en DevTools.

#### 3. Los componentes de IA devuelven datos fijos

| Componente | Realidad |
| --- | --- |
| `ai/mcp-server/index.js:134-221` | `switch` con JSON fijo. `GATEWAY_URL` se define en la línea 8 y **nunca se usa** |
| `ai/models-service/main.py` | Clasificaciones y bounding boxes hardcoded, sin modelo cargado |
| `mobile/src/services/TFLiteVisionService.ts:38-40` | `setTimeout(180)` + `return this.clases[0]`. No existe archivo `.tflite` ni dataset |

El protocolo MCP en sí está bien formado (JSON-RPC, `tools/list`, `tools/call`, `inputSchema` correctos) — es la parte defendible del bloque. Pero ninguna herramienta consulta datos reales.

#### 4. Fallbacks que ocultan fallos en la demostración

`web/shell/src/components/VoiceReporter.jsx:48-60` pinta un reporte inventado si el servidor MCP no responde. En la defensa «todo funciona» aunque nada esté levantado — hasta que alguien pregunte.

### 3.4 🟡 Deuda menor

| # | Problema | Ubicación |
| --- | --- | --- |
| 1 | `liberarReserva(reservaId)` pasa un `reservaId` a `liberarReservaPorVenta`: lo trata como `ventaId`. Bug de una línea | `InventarioGraphQLController.java:76` |
| 2 | La saga mezcla CU-01 (venta) y CU-02 (reposición): `saga.compensar.inventario` no lleva `ventaId`, así que no hay reservas que liberar. Se dejó registrando un warning explícito, pero el diseño necesita separarse | `SagaOrchestrator.ts` + `InventarioRabbitMQConsumer` |
| 3 | `forzarFallo` viaja en el payload del evento de dominio: un interruptor de pruebas expuesto en producción | `SagaOrchestrator.ts:24` |
| 4 | El outbox de Ventas escribe en Mongo pero **nadie lo drena** (en Inventario sí quedó completo) | `MongoVentaRepository::recordEvent` |
| 5 | `Producto` no es entidad federada (`@key`): no hay resolver `_entities`. La demo actual no lo necesita, pero impide unir `Producto` con `ItemVenta`/`DetalleOrden` por federación | `FederationConfig.java` |
| 6 | README desalineado: dice «Laravel» (es PHP plano) y «Next.js» (es Express) | `README.md` |
| 7 | Mobile no es ejecutable: `main: index.js` no existe, sin `App.tsx` ni `app.json` de Expo | `mobile/` |
| 8 | Falta Maven Wrapper (`mvnw`): compilar exige Maven global, ausente en esta máquina | `services/inventario/` |
| 9 | El relay del outbox necesitaría `FOR UPDATE SKIP LOCKED` si se escalara Inventario a más de una instancia | `OutboxRelay.java` |

---

## 4. Checklist de los 11 requisitos — estado real

| # | Requisito | Estado | Observación |
| --- | --- | --- | --- |
| 1 | Microservicios con transacciones | 🟡 | Inventario completo y verificado. Ventas y Compras implementados, sin verificar en runtime |
| 2 | Microfrontends | 🔴 | El remoto de Angular no existe y el shell no lo carga |
| 3 | GraphQL Federation | 🟢 | Supergrafo real compuesto (53 `join__`); pendiente arranque del router |
| 4 | Agente de IA | 🔴 | El servidor MCP devuelve datos fijos |
| 5 | IA local y offline | 🔴 | `setTimeout` simulado; sin modelo `.tflite` |
| 6 | Idempotencia | 🟡 | Código real con escritura condicional en DynamoDB + TTL; la prueba es simulada |
| 7 | Saga con compensación | 🟡 | Outbox y compensación de Inventario completos; el diseño mezcla CU-01 y CU-02 |
| 8 | ML & Deep Learning | 🔴 | Respuestas hardcoded, sin modelo |
| 9 | Automatización n8n | 🟡 | Workflows JSON presentes, sin verificar |
| 10 | Reportes por voz | 🟡 | Web Speech API real, pero datos de fallback inventados |
| 11 | Protocolo MCP | 🟡 | JSON-RPC correcto y bien formado; datos fijos |

**Genuinamente funcional y no simulado:** la cola offline con IndexedDB (`web/mf-ventas/src/offlineQueue.js`), el repositorio de MongoDB (`MongoVentaRepository`), el subgrafo de Compras (`buildSubgraphSchema` con `__resolveReference`), y ahora todo el lado de persistencia y mensajería de Inventario.

---

## 5. Cómo levantar el sistema

Una vez instalado Docker Desktop:

```bash
cd "ruta/al/proyecto"

npm run infra:build      # construye las 5 imágenes (la primera vez tarda)
npm run infra:up
npm run infra:ps         # todos los servicios deben reportar 'healthy'
```

Ya **no** hace falta el paso manual de inicialización de DynamoDB: Compras crea sus tablas al arrancar.

Verificación de que la federación está viva:

```bash
curl -X POST http://localhost:4000/graphql \
  -H "Content-Type: application/json" \
  -d '{"query":"{ productos { nombreComercial stockTotal } ordenesRecientes(dias:7){ id montoTotal } }"}'
```

Si algo falla:

```bash
npm run infra:logs       # seguir logs de todos los servicios
npm run infra:reset      # bajar y borrar volúmenes (vuelve a ejecutar los seeds)
```

### Puertos

| Servicio | URL |
| --- | --- |
| API Gateway (Apollo Router) | http://localhost:4000/graphql |
| Métricas Prometheus | http://localhost:9090/metrics |
| Inventario (subgrafo) | http://localhost:8081/graphql |
| Ventas (subgrafo) | http://localhost:8082/graphql |
| Compras (subgrafo) | http://localhost:3000/api/graphql |
| RabbitMQ Dashboard | http://localhost:15672 (guest / guest) |
| n8n | http://localhost:5678 |
| Servidor MCP | http://localhost:3333/mcp/jsonrpc |
| Models Service (FastAPI) | http://localhost:8085 |

---

## 6. Notas de entorno

Restricciones verificadas en la máquina de desarrollo:

- **Sin Docker Desktop** — bloqueante para levantar el stack.
- **Sin Maven en el PATH.** Hay JDK 22, Node 22, PHP 8.2.12 (XAMPP) y Composer. Para compilar Inventario se usó Maven 3.9.9 descargado a un directorio temporal. Conviene añadir un Maven Wrapper al repositorio.
- **El PHP de XAMPP carece de `ext-mongodb` y `ext-sockets`.** Para instalar dependencias en local:
  ```bash
  composer install --ignore-platform-req=ext-mongodb --ignore-platform-req=ext-sockets
  ```
  La imagen Docker de Ventas sí instala ambas.
- **La ruta del proyecto contiene `#`** (`D:\#UNIVERSIDAD\…\PARCIAL#2\…`), lo que rompe la resolución de módulos ES de Node: `dependency-cruiser` falla con `Directory import 'D:\ ' is not supported`. El código está correcto — pasa limpio (26 módulos, 0 violaciones) al ejecutarse desde una ruta sin `#`. Ante errores de ruta extraños en herramientas Node, sospechar primero del `#`.

---

## 7. Siguiente paso recomendado

Convertir los 7 scripts de `scripts/` en pruebas reales contra los servicios levantados. Es lo que más valor aporta a la defensa: hoy los badges del README (`Spikes 6/6 Aprobados`, `Defensa 11/11 Listos`) se apoyan en scripts que no pueden fallar, y eso es lo primero que un tribunal detecta.
