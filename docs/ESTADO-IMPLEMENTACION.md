# Estado de Implementación

> **Actualizado:** 10 de noviembre de 2026
> **Informe anterior:** 2 de noviembre (Inventario compilaba por primera vez; pruebas, Angular e IA seguían simulados).

---

## 1. Resumen

| Dimensión | 2 de noviembre | Ahora |
| --- | --- | --- |
| Saga de venta | ❌ No arrancaba: el outbox de Ventas no se drenaba y nadie ejecutaba su consumidor | ✅ Orquestada por Compras, con los tres servicios compensables: venta → reserva → borrador de reposición. Un proveedor caído ya no anula ventas |
| Tolerancia a fallos | ❌ Sin Circuit Breaker | ✅ Circuit Breaker en el proveedor (Compras) y en la sincronización offline del POS (ADR-009) |
| Fallo de reserva | ❌ `reserva_fallida` se borraba con el rollback | ✅ Se publica en una transacción propia |
| Reserva multi-ítem | ❌ No atómica, sin idempotencia, un solo lote por producto | ✅ Todo o nada, idempotente por `ventaId`, FEFO repartido entre lotes, ignora vencidos |
| Pruebas | ❌ 7 scripts `console.log` que siempre pasaban | ✅ 111 unitarias/integración por servicio + 21 e2e contra el stack + CI |
| Microfrontend Angular | ❌ No existía (HTMLElement con `innerHTML`) | ✅ Angular 18 standalone, signals, **sin zone.js**, como Custom Element |
| Punto de venta | ❌ Nunca registraba la venta en Ventas | ✅ Outbox en IndexedDB → `registrarVentaOffline` → seguimiento de la saga |
| IA | ❌ JSON fijo en MCP, models-service y móvil | ✅ Herramientas sobre el gateway, pronóstico Holt-Winters, visión clásica y few-shot, agente con Claude opcional |
| Fallbacks engañosos | ❌ Tablas y reportes inventados si algo fallaba | ✅ Se muestra el error real y qué levantar |
| Federación | 🟡 Supergrafo compuesto, sin entidades compartidas | ✅ `Producto` es entidad: Ventas y Compras lo referencian y el gateway lo completa |

---

## 2. Qué se hizo, por área

### Inventario (Spring Boot · hexagonal)
- `ParticipanteSagaVenta` separa la reserva (transacción 1) de la notificación de rechazo (transacción 2).
- `AsignadorFefo` (servicio de dominio puro): reparte entre lotes, del que vence antes; los vencidos no cuentan como stock vendible.
- Reserva en dos fases (validar todo, luego aplicar), con bloqueos en orden de id para evitar interbloqueos.
- Comandos `saga.reservar.stock`, `saga.compensar.inventario`, `saga.confirmar.venta`; evento `stock.liberado`.
- Consumidor con reintentos y backoff, y dead-letter queue: antes capturaba toda excepción y confirmaba el mensaje.
- Bug corregido: `liberarReserva(reservaId)` pasaba el id como `ventaId`.
- `Producto @key` con resolver `_entities`; consultas `reservasPorVenta` y `productosBajoStockMinimo`.
- `eventId` y `timestamp` en todos los eventos del outbox; reloj inyectable; Maven Wrapper.

### Compras (Node · DDD) — orquestador
- Agregado `SagaVenta` persistido en DynamoDB (`SagasVenta`) con historial de pasos.
- Reentregas: el estado se guarda antes de publicar y un evento repetido reenvía el comando del estado actual.
- Paso 3 de la saga: la orden de reposición nace en **BORRADOR** (id derivado de la venta, sin duplicados tras una caída). Si falla, se compensan los tres servicios y el borrador se anula.
- La compra real se aprueba fuera de la saga (`aprobarOrdenCompra`): si el proveedor falla, la orden sigue en BORRADOR con su error y la venta no se toca (plan de acción 8.3).
- Circuit Breaker + timeout en la llamada al proveedor, observable con `estadoProveedor` (ADR-009).
- CU-02 separado de la saga (`GenerarOrdenReposicionHandler`), idempotente por `eventId`.
- `forzarFallo` eliminado del evento de dominio: la inyección de fallos vive en el adaptador del proveedor y solo con `FAULT_INJECTION_ENABLED=true`.
- Publisher confirms, `prefetch(1)`, reconexión automática.

### Ventas (PHP · Clean)
- Outbox **embebido** en el documento de la venta: estado y evento en un solo `updateOne` atómico.
- `PublicarEventosPendientesUseCase` (relay) y `bin/worker.php` en un contenedor propio.
- Transiciones protegidas e idempotentes; estado `RECHAZADA`; campo `motivo`.
- El servidor recalcula el total; los errores de negocio llegan legibles al cliente.
- Carrera de reintentos simultáneos: el índice único deja entrar uno y el resto recibe la venta ganadora.

### Infraestructura y contratos
- Topología RabbitMQ con dead-letter, coherente entre `definitions.json` y lo que declara cada servicio.
- Seeds con fechas relativas (la demo no caduca), `id` en las ventas de Mongo, lote para Losartán.
- `scripts/graphql-sync.js`: el SDL de cada servicio es la fuente de verdad; `contracts/` es una copia verificada.
- Dockerfiles reproducibles (`composer.lock`) y `.dockerignore` en cada servicio.

### Nivel 1 completado (10 de noviembre)
- **Proveedores** (Compras): agregado `Proveedor` con NIT, contacto y días de entrega; alta, edición, baja lógica; tres proveedores de demostración. Solo un proveedor activo recibe órdenes.
- **Recepción de mercadería**: `recibirOrdenCompra` pasa una orden APROBADA a ENTREGADA con sus lotes y publica `orden.recibida`; Inventario la consume y crea los lotes (idempotente por número de lote). El stock entra por evento, sin llamadas entre servicios.
- **Comprobante de venta** (Ventas): `comprobanteVenta` para ventas CONFIRMADAS, con IVA 13 % incluido, total en letras y código de control (académico, sin validez fiscal). Se ve e imprime desde el detalle de la venta en el POS.
- **Pantalla de Compras** (shell → pestaña 🛒 Compras): órdenes por estado, cambio de proveedor y aprobación de borradores, recepción con formulario de lotes, proveedores y estado del Circuit Breaker.
- El gateway propaga los mensajes de las reglas de negocio de los subgrafos (`include_subgraph_errors`), en lugar de "Subgraph errors redacted".

### Cobro y caja del día
- **Forma de pago** (sin integración bancaria): cada venta registra sus pagos — EFECTIVO (con lo recibido y el cambio), QR (con la referencia de la transacción) o MIXTO (parte y parte). El servidor valida que la suma sea exactamente el total, que el efectivo alcance y que el QR tenga referencia. Funciona offline: los pagos viajan en la cola junto con la venta.
- **Caja del día** (`resumenDelDia(fecha)`): día calendario en hora de Bolivia (no "últimas 24 h"); ventas confirmadas, total por efectivo y por QR, ventas por forma de pago, efectivo recibido, cambio entregado y lo que debe haber en caja; rechazadas, compensadas y en proceso aparte; ventas por hora; más vendidos y referencias QR para conciliar.
- POS: ventana de cobro con montos sugeridos y cálculo de cambio; pestaña 📊 Caja; forma de pago en la lista, el detalle y el comprobante. Móvil: cobro en efectivo o QR.
- Agente: herramienta MCP `caja_del_dia` («¿cuánto se vendió hoy en QR?», «cierre de caja de ayer»).
- Las ventas anteriores a esta función figuran como «sin forma de pago registrada».

### Frontends y móvil
- POS: catálogo real, receta médica, outbox en IndexedDB, sincronización automática, seguimiento de la saga; degrada sin IndexedDB.
- Shell: carga los tres remotos por Module Federation con límites de error explícitos.
- Móvil: app Expo ejecutable, escaneo de código de barras offline, cola en SQLite que sí registra la venta.

### IA
- MCP: 10 herramientas sobre el supergrafo y models-service; protocolo 2025-06-18; transporte HTTP y **stdio**.
- Agente: intérprete por reglas (siempre disponible) o Claude `claude-opus-5-5` con tool use si hay credenciales.
- models-service: promedio / Holt / Holt-Winters con búsqueda de parámetros, stock de seguridad z·σ·√L; conteo de cajas por segmentación; reconocimiento few-shot por histograma HSV (503 si no hay catálogo).
- `export_tflite.py` entrena y cuantiza de verdad (requiere TensorFlow y dataset).

---

## 3. Qué está verificado y dónde

| Verificación | En esta máquina | En CI |
| --- | --- | --- |
| Inventario: 43 tests + ArchUnit | ✅ | ✅ |
| Inventario: 3 tests con PostgreSQL real (mapeo JPA, rollback, concurrencia) | ⏭️ se omiten (sin Docker) | ✅ |
| Compras: 51 tests + dependency-cruiser (0 violaciones) | ✅ | ✅ |
| POS: 15 tests (búsqueda, paginación 5 × 5, cobro, Circuit Breaker de sincronización) | ✅ | — |
| Ventas: 47 tests + Deptrac (0 violaciones) | ✅ | ✅ |
| MCP 17 tests · models-service 17 tests | ✅ | ✅ |
| Supergrafo compone y contratos sincronizados | ✅ | ✅ |
| Builds de los 4 frontends · typecheck Angular y móvil | ✅ | — |
| Shell monta los 3 remotos (jsdom contra los dev servers) | ✅ | — |
| e2e contra el stack (33 pruebas: saga, idempotencia, federación, tolerancia, cobro y caja del día, compras y recepción, comprobante, ADM, IA) | ✅ (Docker en WSL) | ✅ |

El stack corre localmente con Docker Engine dentro de WSL (`docker compose -f infra/docker-compose.yml up -d --wait` y luego `npm run test:e2e`). Es el ensayo recomendado antes de la defensa.

---

## 4. Limitaciones conocidas

1. **Visión:** el conteo por segmentación clásica funciona con fondo uniforme y une cajas que se tocan; el reconocimiento por histograma de color confunde envases de colores parecidos. Un detector entrenado (YOLO) y el clasificador TFLite requieren un dataset de fotos que el proyecto no tiene.
2. **IA en el dispositivo:** la identificación offline es por código de barras, no por imagen. El script de TFLite está listo, pero falta el dataset.
3. **Precios:** Inventario no gestiona precios; el POS usa una lista de referencia editable.
4. **Escalado:** los relays de outbox asumen una instancia por servicio; con varias haría falta `FOR UPDATE SKIP LOCKED` (Inventario) y `findOneAndUpdate` con reclamo (Ventas).
5. **Seguridad:** no hay autenticación en el gateway ni en los servicios; el endpoint de inyección de fallos debe quedar deshabilitado fuera de la demo.
6. **SPIKEs:** las notas de `docs/00-spikes/` reflejan las pruebas de la semana 0. Su verificación vigente son las pruebas e2e equivalentes (`npm run test:spike:N`).
