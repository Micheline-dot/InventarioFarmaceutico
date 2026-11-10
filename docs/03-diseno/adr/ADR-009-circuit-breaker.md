# ADR 009: Circuit Breaker en el proveedor y en la sincronización offline

## Estado
Aprobado — 10 de noviembre de 2026.

## Contexto
El plan de acción exige tolerancia a fallos: Circuit Breaker, timeouts y reintentos con espera creciente. Había dos puntos expuestos:

1. **La llamada al proveedor** (droguería externa). Con el proveedor caído, cada aprobación esperaba su timeout completo y seguía martillando un servicio que no responde.
2. **La sincronización de la cola offline del POS**. Solo se reintentaba al volver el evento `online` del navegador. Con internet disponible pero el gateway caído, las ventas quedaban en cola hasta que el cajero pulsara "Sincronizar".

## Decisión
Implementar el patrón en ambos puntos, sin librerías externas: es corto, se prueba con un reloj inyectado y se puede explicar línea por línea en la defensa.

| | Proveedor (Compras) | Sincronización (POS web) |
| --- | --- | --- |
| Dónde | `infrastructure/resiliencia/CircuitBreaker.ts` + decorador `ProveedorConCircuitBreaker` | `web/mf-ventas/src/circuitoSincronizacion.mjs` |
| Abre tras | 3 fallos seguidos (`CB_UMBRAL_FALLOS`) | 3 fallos de red seguidos |
| Espera abierto | 10 s en docker-compose (`CB_ESPERA_MS`) | 5 s, 10 s, 20 s… hasta 60 s (exponencial) |
| Timeout por llamada | 3 s (`CB_TIMEOUT_MS`); excederlo cuenta como fallo | El de `fetch` |
| Semiabierto | Una sola llamada de prueba | Un solo intento de prueba |
| Qué cuenta como fallo | Cualquier error o timeout del proveedor | Solo errores de red / HTTP 5xx. Un rechazo de negocio prueba que hay conexión |
| Visible en | `{ estadoProveedor { … } }` y `/health` | Aviso naranja en el POS con la cuenta regresiva |

El circuito del proveedor vive en **infraestructura** como decorador del puerto `IProveedorGateway`: la aplicación no sabe que existe y solo recibe `ProveedorNoDisponibleError` con código `CIRCUITO_ABIERTO` o `TIMEOUT`. dependency-cruiser lo verifica.

## Consecuencias
- **Positivas:**
  - Con el proveedor caído, los intentos fallan al instante sin cargarlo más, y se recupera solo.
  - El POS reintenta por su cuenta sin saturar el gateway cuando vuelve.
  - Como la aprobación de órdenes está fuera de la saga (ADR-001, plan 8.3), un circuito abierto nunca compensa una venta.
- **Negativas / Mitigaciones:**
  - El estado del circuito está en memoria: con varias instancias de Compras, cada una tiene el suyo. Es aceptable para el alcance académico; en producción se compartiría (Redis) o se usaría la malla de servicios.
  - El botón "Sincronizar" del POS fuerza un intento aunque el circuito esté abierto, para que el cajero no quede bloqueado.
