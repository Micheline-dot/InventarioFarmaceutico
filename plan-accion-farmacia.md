# Plataforma Inteligente de Gestión Farmacéutica — Plan de acción

**Grupo 9** · Ingeniería de Software II · FICCT–UAGRM
**Docente:** Ing. Rolando Antonio Martínez Canedo
**Integrantes:** Erick Caballero · Micheline Cleare Villagómez Castro · Pablo Cesar Villalobos Ancasi
**Actualizado:** 10 de noviembre de 2026

---

## 0. Cómo leer este documento

Está ordenado **por prioridad, no por fechas**. Cada bloque tiene un criterio de cierre verificable: si el criterio no se cumple, no se avanza al siguiente. Si el calendario aprieta, se recorta desde abajo según el orden del punto 9, nunca a la mitad de un bloque.

Tres partes, en este orden:

- **Qué debe contener el sistema** (punto 2) — el alcance, separado en lo obligatorio y lo opcional.
- **En qué orden construirlo** (puntos 3 y 4) — los bloques y quién toma cada uno.
- **Qué hay que hacer** (puntos 5 a 7) — el backlog concreto, la documentación y la demo.

**Estado al 10 de noviembre de 2026:** los Bloques 0, A y E están cerrados y verificados (stack completo en Docker, 21 pruebas e2e en verde). Se trabaja sobre lo que falta de los Bloques B, C, D, F y G; el detalle está en `docs/ESTADO-IMPLEMENTACION.md`. **Pendiente de confirmar:** la fecha exacta de entrega.

---

## 1. Decisiones cerradas

Estas ya no se discuten. Si alguna cambia, cambia el documento.

| Decisión | Valor | Nota |
| --- | --- | --- |
| MS Inventario | Java + Spring Boot · PostgreSQL · **Hexagonal** | Medicamentos, lotes, existencias, reservas, movimientos |
| MS Ventas | **PHP 8.3 sin framework** (graphql-php) · MongoDB · **Clean Architecture** | Ventas, detalle, estados, comprobantes. Laravel descartado: ver ADR-008 |
| MS Compras | **Node.js + Express + TypeScript** · DynamoDB · **DDD** | Órdenes de compra, proveedores, sagas, claves de idempotencia. NestJS descartado: ver ADR-008 |
| Tercera arquitectura | DDD (Domain-Driven Design) | Confirmado: lo que se leyó como «dead» era DDD |
| Entrada unificada | API Gateway + GraphQL federado | Única puerta a los tres servicios |
| Mensajería | RabbitMQ | Eventos entre servicios y orquestación de la saga |
| Offline web | PWA + IndexedDB | Cola local de operaciones |
| Offline móvil | React Native + SQLite | Cola local + cámara + inferencia en el dispositivo |
| Automatización | n8n | Alertas primero, WhatsApp después |
| Metodología | ICONIX iterativo por caso de uso | No se dibuja todo antes de programar |
| Reportes por voz | **Obligatorio**, no ampliación | El requisito lo pide por nombre; son ~2 días sobre el campo de texto |
| Saga y Compras | Compras entra con **orden en borrador** compensable | Ver punto 8.3 |

---

## 2. Qué debe contener el sistema

El alcance está en tres niveles. El **Nivel 1 es el piso**: sin él no hay proyecto que defender. El Nivel 2 completa los requisitos del docente. El Nivel 3 son propuestas propias del grupo y se construyen **hasta donde se avance**.

### 2.1 Nivel 1 — Núcleo (obligatorio, nada se recorta de aquí)

| Componente | Qué incluye |
| --- | --- |
| Tres microservicios | Inventario, Ventas y Compras, cada uno dueño exclusivo de su base |
| Gateway GraphQL | Un solo esquema federado sobre los tres subgrafos |
| Saga orquestada | Venta → reserva de stock → borrador de orden, con compensaciones |
| Transactional Outbox | En los tres servicios y en la app móvil |
| Idempotencia | Clave única por operación, verificada en el servidor |
| Modo offline | Cola local en web y móvil, con sincronización controlada |
| Catálogo e inventario | Medicamentos, lotes, vencimientos, stock mínimo |
| Ventas | Registro, detalle, validación de disponibilidad, estados |
| Compras | Proveedores, órdenes, recepción de mercadería ✅ |
| Comprobante académico | Generación del comprobante de venta ✅ |
| Documentación ICONIX | Modelo de dominio, casos de uso, robustez, secuencia, clases |

### 2.2 Nivel 2 — Requisitos del docente (se completan todos)

| Componente | Qué incluye |
| --- | --- |
| Microfrontends | Shell React como anfitrión + un módulo Angular independiente |
| IA local | Modelo de visión corriendo en el dispositivo, sin red |
| Deep Learning | Detección de envases o etiquetas en imagen; video como ampliación |
| ML supervisado | Estimación de demanda a partir de ventas históricas |
| Agente de IA | Consulta el sistema en lenguaje natural con datos reales |
| Protocolo MCP | Servidor que expone herramientas controladas al agente |
| Reportes generativos | Pregunta en lenguaje natural → tabla y gráfico, **con entrada por voz** |
| Automatización n8n | Alertas de vencimiento y de stock bajo |
| Tolerancia a fallos | Circuit Breaker, timeouts, reintentos con espera creciente |

### 2.3 Nivel 3 — Propuestas del grupo (hasta donde se avance)

Ninguna de estas estaba en los requisitos originales. Son mejora propia, y se construyen en este orden si sobra tiempo:

1. **Alertas de n8n por WhatsApp** usando sandbox o número de prueba — barato y vistoso.
2. **ML no supervisado** (K-Means para agrupar patrones de venta) — es una pantalla y un notebook.
3. **Pedidos por WhatsApp de punta a punta** — lo más caro: la verificación de Meta para WhatsApp Business puede tardar semanas. Si no se arranca el trámite ya, no entra.
4. **SSO con OpenID Connect** — sustituible por JWT propio sin perder puntos.
5. **Tres agentes separados** (inventario, pedidos, reportes) — con uno solo multiherramienta se cumple el requisito; separarlos es cosmético.
6. **Exportación de reportes a archivo** y **análisis de video de estante**.

> **Regla:** nada del Nivel 3 se empieza mientras quede algo pendiente del Nivel 1 o 2.

---

## 3. Plan de acción por bloques

### Bloque 0 — Cimientos

**Objetivo:** que cualquiera de los tres pueda levantar el sistema completo con un comando.

- Monorepo con la estructura del punto 8.1.
- `infra/docker-compose.yml` con PostgreSQL, MongoDB, DynamoDB Local, RabbitMQ y n8n.
- `infra/seed/` con datos de prueba: ~50 medicamentos, lotes con vencimientos variados, 3 proveedores, un mes de ventas históricas.
- `contracts/` con los esquemas GraphQL y los contratos de eventos **antes** de escribir los servicios.
- Spikes pendientes, dos días máximo cada uno: microfrontend React + Angular, federación GraphQL entre Java/PHP/Node, DynamoDB Local sin cuenta de AWS, modelo de visión en el móvil.

**Cierre:** `docker compose up` levanta todo y hay datos con los que trabajar.

### Bloque A — Núcleo transaccional

**Objetivo:** que una venta cruce los tres servicios y se deshaga sola si algo falla.

- Esqueleto de los tres servicios con las carpetas de su arquitectura asignada.
- Prueba de arquitectura por servicio que falle la compilación si una dependencia apunta hacia afuera (ArchUnit en Java, Deptrac en PHP, dependency-cruiser en TypeScript).
- Subgrafo GraphQL por servicio + gateway federado.
- Outbox en los tres servicios.
- Saga orquestada desde Compras, con compensaciones.
- Tabla de claves de idempotencia en DynamoDB, con TTL para que expiren solas.

**Cierre, las tres cosas:** una venta desde el cliente GraphQL toca las tres bases; forzar un fallo en el tercer paso dispara la compensación y el stock vuelve a su valor; reenviar la misma venta dos veces descuenta stock una sola vez.

### Bloque B — Offline y sincronización

**Objetivo:** vender sin internet y que al reconectar no se duplique ni se pierda nada.

- Cola local: IndexedDB en web, SQLite en móvil.
- UUID generado en el cliente como clave de idempotencia.
- Stock sincronizado como **movimientos** (`-2 unidades`), nunca como valores absolutos (`quedan 8`).
- Reintentos con espera creciente y Circuit Breaker en el cliente de sincronización.
- Estrategia de conflictos y límite explícito para ventas offline del mismo lote.

**Cierre:** modo avión, tres ventas, reconectar, reenviar una de ellas a mano: el inventario queda exacto.

### Bloque C — Interfaces

**Objetivo:** que se vea y que el microfrontend sea demostrable.

- Shell React con Module Federation.
- Módulo remoto en Angular (sugerido: el panel de inventario y lotes).
- Pantallas mínimas: punto de venta, inventario, compras, reportes.
- PWA instalable con indicador visible de estado de conexión y de operaciones pendientes.

**Cierre:** en las herramientas del navegador se ve que el panel de inventario es un paquete Angular dentro de la aplicación React.

### Bloque D — Inteligencia

**Objetivo:** los modelos, corriendo sobre datos del sistema.

- Servicio de modelos en Python con FastAPI (no es un cuarto microservicio: no tiene reglas de negocio ni base propia).
- Dataset de envases: fotografiar cajas reales de farmacia. **Empezar esto el primer día del bloque**, es lo que más se atrasa.
- Deep Learning: modelo preentrenado ajustado para detectar envases o localizar etiquetas.
- IA local: el mismo modelo exportado a TensorFlow Lite (móvil) y a formato de navegador (web).
- ML supervisado: estimación de demanda, evaluada con datos de prueba separados de los de entrenamiento.
- Confirmación humana obligatoria antes de que un dato leído por imagen entre al inventario.

**Cierre:** en modo avión, la cámara identifica un envase y propone el producto.

### Bloque E — Agente, MCP y reportes

**Objetivo:** preguntarle al sistema y que responda con datos reales.

- Servidor MCP que expone herramientas acotadas: consultar stock, consultar lotes por vencer, ventas por periodo, generar reporte.
- Cada herramienta valida permisos y parámetros antes de ejecutar; ninguna hace SQL libre.
- Agente que encadena herramientas y arma la respuesta.
- Reporte en pantalla con tabla, indicadores y gráfico, siempre desde la base.
- **Entrada por voz** encima del campo de texto que ya funciona.

**Cierre:** se le pide hablando el reporte de ventas de la semana y aparece, con números que coinciden con la base.

### Bloque F — Automatización

**Objetivo:** que el sistema actúe solo.

- Flujo de n8n: lotes por vencer → notificación.
- Flujo de n8n: stock bajo mínimo → aviso al responsable.
- Reportes programados.
- *(Nivel 3)* Pedidos por WhatsApp, con identificador de mensaje para no procesar dos veces.

**Cierre:** llega la alerta de un lote próximo a vencer sin que nadie la pida.

### Bloque G — Documentación y defensa

**Objetivo:** que lo construido se pueda demostrar y explicar.

- Completar los artefactos ICONIX pendientes (punto 6).
- Un ADR de una página por decisión importante.
- Guion de demo y matriz de cumplimiento (punto 7).
- Grabar la demo completa en video como respaldo.
- Ensayar el recorrido entero dos veces, con cronómetro.

**Cierre:** la demo corre entera sin que nadie toque el teclado fuera del guion.

---

## 4. Reparto del equipo

Son tres personas, así que los bloques se agrupan en tres frentes. Cada frente tiene un dueño, pero nadie debería ser el único capaz de levantar su parte.

| Frente | Bloques | Qué entrega |
| --- | --- | --- |
| **Núcleo y datos** | 0, A | Los tres servicios, el gateway federado, la saga, el outbox y la idempotencia |
| **Clientes** | B, C | Web con microfrontends, app móvil, cola offline y sincronización |
| **Inteligencia y automatización** | D, E, F | Modelos de visión y demanda, agente, servidor MCP, reportes y n8n |

**Lo que evita que dos queden bloqueados esperando al tercero:** los contratos van primero. En el Bloque 0 se publican los esquemas GraphQL y los contratos de eventos en `contracts/`, y los frentes de Clientes e Inteligencia trabajan contra datos simulados hasta que el gateway esté arriba. Sin eso, el proyecto se vuelve secuencial y no alcanza el tiempo.

**La documentación no es de una persona.** Cada frente documenta lo suyo, y uno rota cada semana como editor para verificar que lo escrito coincida con lo que está corriendo. Un documentador que no programa termina dibujando diagramas que no describen el sistema real, y eso se nota en la primera pregunta del docente.

---

## 5. Backlog de tareas

### Bloque 0 — Cimientos

- [ ] Crear el monorepo con la estructura del punto 8.1
- [ ] Escribir `infra/docker-compose.yml` con las cinco dependencias
- [ ] Armar el seed de datos de prueba
- [ ] Publicar los esquemas GraphQL de los tres subgrafos en `contracts/`
- [ ] Publicar los contratos de eventos en `contracts/`
- [ ] Spike: montar un componente Angular dentro del shell React
- [x] Spike: federar un subgrafo de Spring Boot, uno de PHP (graphql-php) y uno de Express
- [x] Spike: DynamoDB Local en Docker, leído y escrito desde Compras (Express)
- [ ] Spike: modelo de visión corriendo en el móvil sin red
- [ ] Escribir una nota de media página por spike en `docs/00-spikes/`

### Bloque A — Núcleo transaccional

- [ ] Esqueleto de Inventario con capas hexagonales
- [ ] Esqueleto de Ventas con capas Clean
- [x] Esqueleto de Compras con agregados DDD
- [ ] Prueba de arquitectura en cada servicio (ArchUnit / Deptrac / dependency-cruiser)
- [ ] Subgrafo GraphQL en cada servicio
- [ ] Gateway federado levantado y consultable
- [ ] Tabla de outbox + publicador en cada servicio
- [x] Orquestador de la saga en Compras
- [x] Compensación: liberar reserva de stock
- [x] Compensación: dejar la venta en estado `COMPENSADA` con su motivo
- [x] Compensación: anular el borrador de reposición en Compras (punto 8.3)
- [ ] Tabla de claves de idempotencia en DynamoDB con TTL
- [ ] Consumidor idempotente en los tres servicios
- [x] Prueba automatizada: venta duplicada no descuenta stock dos veces
- [x] Prueba automatizada: fallo en el tercer paso revierte los dos primeros

### Bloque B — Offline y sincronización

- [x] Cola local en IndexedDB (web)
- [ ] Cola local en SQLite (móvil)
- [x] Generación de UUID en el cliente como clave de idempotencia
- [ ] Movimientos de stock relativos, nunca absolutos
- [ ] Envío controlado de la cola al recuperar conexión
- [x] Reintentos con espera creciente
- [x] Circuit Breaker en el cliente de sincronización (y en la llamada al proveedor, ADR-009)
- [ ] Estrategia de resolución de conflictos documentada
- [ ] Límite de ventas offline por lote
- [x] Indicador visible de operaciones pendientes

### Bloque C — Interfaces

- [x] Shell React con Module Federation
- [x] Módulo Angular remoto: panel de inventario y lotes
- [x] Pantalla de punto de venta: búsqueda por nombre/lote, cuadrícula 5 × 5 con foto por producto, detalle de cada venta
- [x] Pantalla de compras y proveedores (órdenes por estado, aprobación, recepción de mercadería, proveedores)
- [ ] Pantalla de reportes
- [ ] PWA instalable con indicador de conexión
- [ ] Pantallas equivalentes en la app móvil

### Bloque D — Inteligencia

- [ ] Servicio de modelos en Python con FastAPI
- [ ] **Fotografiar el dataset de envases** (empezar el primer día)
- [ ] Ajustar el modelo de detección de envases
- [ ] Exportar a TensorFlow Lite para móvil
- [ ] Exportar a formato de navegador para web
- [ ] Inferencia funcionando sin conexión en el móvil
- [ ] Modelo de estimación de demanda con evaluación sobre datos separados
- [ ] Confirmación humana antes de guardar datos leídos por imagen
- [ ] Documentar métricas del modelo en `docs/06-ia/`

### Bloque E — Agente, MCP y reportes

- [ ] Servidor MCP con las herramientas acotadas
- [ ] Validación de permisos y parámetros en cada herramienta
- [ ] Agente que encadena herramientas
- [ ] Reporte en pantalla con tabla, indicadores y gráfico
- [ ] Consulta en lenguaje natural por texto
- [ ] Entrada por voz sobre el campo de texto
- [ ] Verificar que ningún número del reporte lo invente el modelo

### Bloque F — Automatización

- [ ] Flujo n8n: lotes por vencer
- [ ] Flujo n8n: stock bajo mínimo
- [ ] Flujo n8n: reportes programados
- [ ] Exportar los workflows a JSON en el repositorio
- [ ] *(Nivel 3)* Iniciar el trámite de verificación de WhatsApp Business
- [ ] *(Nivel 3)* Flujo de pedidos por WhatsApp con deduplicación de mensajes

### Bloque G — Documentación y defensa

- [ ] Completar los artefactos ICONIX del punto 6
- [ ] Un ADR por decisión importante
- [ ] Llenar la matriz de cumplimiento del punto 7
- [ ] Escribir el guion de la demo
- [ ] Grabar la demo en video
- [ ] Ensayar dos veces con cronómetro

---

## 6. Documentación ICONIX

Cada artefacto se construye a partir del anterior, nunca desde cero. Esa cadena es la trazabilidad que ICONIX pide y que el docente puede seguir desde un requisito hasta una línea de código.

| Artefacto | Fase | Se construye a partir de |
| --- | --- | --- |
| Glosario y modelo de dominio | Requisitos | El vocabulario del negocio: Medicamento, Lote, Venta, Pedido, Proveedor, Orden de compra |
| Prototipo de pantallas | Requisitos | El modelo de dominio |
| Requisitos funcionales y no funcionales | Requisitos | Con identificador único cada uno |
| Casos de uso | Requisitos | Prototipo y dominio; texto en dos columnas, usuario frente a sistema |
| Diagrama de robustez | Análisis | Un caso de uso, uno por uno |
| Diagrama de secuencia | Diseño | El diagrama de robustez |
| Diagrama de clases | Diseño | Uno por microservicio, respetando su arquitectura |
| Pruebas | Implementación | Los diagramas de secuencia |

**Los cuatro casos de uso que se documentan primero**, elegidos por cuánto requisito arrastran, no por cuán fáciles son:

1. **Registrar venta offline** — arrastra saga, offline, idempotencia y sincronización. Es el más valioso del proyecto.
2. **Sincronizar operación pendiente** — arrastra la cola, los reintentos y la resolución de conflictos.
3. **Reponer stock** — arrastra la saga completa entre los tres servicios y su compensación.
4. **Generar reporte en lenguaje natural** — arrastra el agente, MCP, GraphQL y los reportes.

Con esos cuatro documentados a fondo, el resto son variaciones y salen rápido.

### Estructura de `docs/`

```
docs/
├── 00-spikes/            notas de los spikes, media página cada una
├── 01-requisitos/
│   ├── glosario.md
│   ├── modelo-dominio.puml
│   ├── requisitos.md         con identificadores únicos
│   ├── casos-de-uso/         CU-01-registrar-venta-offline.md
│   └── prototipos/
├── 02-analisis/
│   └── robustez/             CU-01-robustez.puml
├── 03-diseno/
│   ├── secuencia/            CU-01-secuencia.puml
│   ├── clases/               uno por microservicio
│   └── adr/                  ADR-001-saga-orquestada.md
├── 04-arquitectura/
│   ├── c4-contexto.puml
│   ├── c4-contenedores.puml
│   └── sagas/                SAGA-venta.md: pasos y compensaciones
├── 05-datos/             modelo de cada base y por qué esa base
├── 06-ia/                dataset, métricas, herramientas MCP
└── 07-defensa/           guion de demo y matriz de cumplimiento
```

Tres convenciones que ahorran discusiones:

- **Diagramas en PlantUML, no en imágenes.** Son texto, se versionan, muestran diferencias en Git y nadie queda esperando a que aparezca el dueño del archivo.
- **Un mismo identificador recorre todo el flujo.** `CU-01` aparece en el caso de uso, en el de robustez y en el de secuencia.
- **Un ADR por decisión.** Cuando pregunten por qué MongoDB en Ventas, la respuesta es un archivo con fecha, no una explicación improvisada.

---

## 7. Matriz de cumplimiento y demo

Un requisito se da por cumplido solo si se puede mostrar funcionando en menos de dos minutos. Esta tabla es a la vez control de avance y guion de la defensa.

| Requisito | Qué se muestra en vivo | Estado |
| --- | --- | --- |
| Tres microservicios y tres lenguajes | Una venta que toca PostgreSQL, MongoDB y DynamoDB en un solo flujo | ☐ |
| Microfrontends | En el navegador, el panel Angular dentro de la app React | ☐ |
| GraphQL | Una sola consulta que trae datos de los tres servicios | ☐ |
| Agente de IA | Pedirle las compras de la semana y que responda con datos de la base | ☐ |
| IA local y offline | En modo avión, la cámara identifica un envase | ☐ |
| Idempotencia | Reenviar la misma venta y que el stock baje una sola vez | ☐ |
| Saga con mala conexión | Cortar la red a mitad de la saga, mostrar la compensación y la recuperación | ☐ |
| ML supervisado | Estimación de demanda sobre datos históricos del seed | ☐ |
| ML no supervisado | Agrupamiento de patrones de venta *(Nivel 3)* | ☐ |
| Deep Learning | Identificar un producto por foto; video de estante como ampliación | ☐ |
| Automatización n8n | La alerta de vencimiento que llegó sola | ☐ |
| Reportes generativos por voz | Pedir hablando el reporte y que aparezca | ☐ |
| Protocolo MCP | El servidor listando sus herramientas y el agente invocando una | ☐ |
| Tres bases de datos | Cada servicio escribiendo solo en la suya | ☐ |
| Tres arquitecturas | La prueba de arquitectura fallando al introducir una dependencia prohibida | ☐ |
| Tolerancia a fallos | Apagar un servicio y mostrar el Circuit Breaker actuando | ✅ `npm run test:tolerancia` |
| ICONIX | La cadena CU-01 completa: caso de uso, robustez, secuencia, código | ✅ CU-01 → robustez → secuencia → clases → código y pruebas |

**Orden del recorrido en la defensa.** Empezar por la venta offline: deja montado el escenario para la saga, la idempotencia y la sincronización, y esos tres se defienden solos a partir de ahí. Terminar con el reporte por voz, que es lo que mejor impresiona.

**Grabar el video igual.** La red de la universidad falla el día que no debe.

---

## 8. Reglas técnicas no negociables

### 8.1 Estructura del repositorio

Un solo monorepo. Con seis tecnologías, tener seis repositorios significa que nadie logra levantar el sistema completo, y la defensa depende de que un comando levante todo.

```
farmacia/
├── docs/                 documentación ICONIX
├── infra/
│   ├── docker-compose.yml
│   └── seed/
├── contracts/            esquemas GraphQL y contratos de eventos
├── services/
│   ├── inventario/           Spring Boot · PostgreSQL · Hexagonal
│   ├── ventas/               PHP 8.3 · MongoDB · Clean
│   └── compras/              Express · DynamoDB · DDD
├── gateway/              Apollo Router y supergraph
├── web/
│   ├── shell/                host React con Module Federation
│   ├── mf-ventas/            remoto React: punto de venta
│   └── mf-inventario/        remoto Angular: stock y lotes
├── mobile/               React Native · SQLite · TFLite
├── ai/
│   ├── mcp-server/
│   ├── vision/
│   └── demanda/
└── automation/n8n/       workflows exportados en JSON
```

### 8.2 Reglas que valen para los tres servicios

1. **Cada servicio es dueño exclusivo de su base.** Nadie consulta la base de otro: se pide por GraphQL o se escucha un evento.
2. **Las dependencias apuntan hacia adentro.** El dominio no importa Spring, ni el driver de MongoDB, ni el SDK de DynamoDB. Verificado por prueba automatizada, no por buena voluntad.
3. **El stock se sincroniza como operaciones**, nunca como valores absolutos. Dos dispositivos que vendieron sin red no se pisan al reconectar.
4. **Ningún número de un reporte lo inventa el modelo generativo.** Todos salen de una consulta.
5. **Un contrato se cambia primero en `contracts/` y se avisa.** Así dejan de romperse entre frentes sin enterarse.

### 8.3 Por qué Compras entra a la saga con una orden en borrador

El documento preliminar tiene razón en que una orden de compra fallida no debe anular una venta ya confirmada: la reposición es una reacción posterior, no un paso compensable. Pero si Compras queda fuera, la saga compensable abarca dos servicios y el requisito pide una transacción transversal entre tres.

La salida que conserva ambas cosas: **Compras participa en la saga creando una orden en estado borrador**, cuya compensación es anular ese borrador. La orden real se confirma después, fuera de la transacción, cuando el responsable la aprueba. Así hay tres servicios en la saga, hay compensación en los tres, y una compra fallida nunca tumba una venta.

### 8.4 El argumento más fuerte para la defensa

DDD establece que una transacción abarca un solo agregado. Registrar la venta toca el agregado Venta; descontar el stock toca el agregado Lote, que además vive en otro servicio y en otra base. Por eso no pueden ir en la misma transacción, y por eso existe la saga.

**La saga no es un capricho del enunciado: es la consecuencia directa de haber modelado bien el dominio.** Tener esa frase lista vale más que memorizar nombres de patrones.

---

## 9. Riesgos y orden de recorte

### Los cuatro riesgos reales

| Riesgo | Por qué duele | Qué hacer ahora |
| --- | --- | --- |
| El dataset de envases | Es lo que más se atrasa y no se puede acelerar con más gente | Fotografiar cajas desde el primer día del Bloque D |
| Verificación de WhatsApp Business | El trámite de Meta puede tardar semanas y no depende de ustedes | Iniciarlo ya, o asumir sandbox desde el principio |
| Microfrontend Angular dentro de React | Si falla, hay que rehacer la capa web entera | Probarlo en el Bloque 0, antes de construir encima |
| Faltar el Outbox | La saga pierde mensajes de forma intermitente y el fallo aparece en la demo, no en las pruebas | Implementarlo en el Bloque A, no después |

### Si el tiempo no alcanza, se recorta en este orden

1. Pedidos por WhatsApp de punta a punta → queda solo la alerta por n8n
2. SSO con OpenID Connect → queda JWT propio
3. Tres agentes separados → queda uno solo multiherramienta
4. Análisis de video de estante → queda solo imagen fija
5. ML no supervisado → queda solo el supervisado
6. Exportación de reportes a archivo → queda el reporte en pantalla
7. Entidad Pedido separada de Venta → queda solo Venta

**Nada por debajo de este punto se recorta.** Si el calendario obliga a tocar el Nivel 1 o 2, el problema no es de alcance sino de fecha, y eso se habla con el docente antes y no después.

---

## 10. Lo que sigue

1. Confirmar la fecha de entrega y hacer el inventario de lo ya construido.
2. Reajustar este documento con esa información: puede que haya bloques enteros ya cerrados.
3. Repartir los tres frentes entre Erick, Micheline y Pablo.
4. Arrancar el Bloque 0, con los contratos primero.
