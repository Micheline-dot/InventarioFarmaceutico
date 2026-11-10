// Circuit Breaker del cliente de sincronización del POS (plan de acción,
// Bloque B; ADR-009).
//
// Con el gateway caído, reintentar cada pocos segundos solo satura la red y al
// servidor cuando vuelve. El circuito:
//   CERRADO     → se sincroniza normalmente; cada fallo de red suma uno.
//   ABIERTO     → tras N fallos seguidos no se intenta nada durante una espera
//                 que crece exponencialmente (5 s, 10 s, 20 s… hasta 60 s).
//   SEMIABIERTO → vencida la espera se permite UN intento de prueba: si funciona
//                 se cierra; si falla, se vuelve a abrir con una espera mayor.
//
// Solo cuentan los fallos de RED (sin conexión, HTTP 5xx). Un rechazo de negocio
// del servidor prueba que hay conexión, así que cuenta como éxito del circuito.

export function crearCircuitoSincronizacion({
  umbralFallos = 3,
  esperaBaseMs = 5000,
  esperaMaxMs = 60000,
  reloj = Date.now
} = {}) {
  let estado = "CERRADO";
  let fallos = 0;
  let aperturas = 0;
  let abiertoHasta = 0;
  let ultimoError = null;

  return {
    /** ¿Se puede intentar sincronizar ahora? Pasa a SEMIABIERTO si venció la espera. */
    puedeIntentar() {
      if (estado === "ABIERTO") {
        if (reloj() < abiertoHasta) return false;
        estado = "SEMIABIERTO";
      }
      return true;
    },

    registrarExito() {
      estado = "CERRADO";
      fallos = 0;
      aperturas = 0;
      ultimoError = null;
    },

    registrarFallo(error) {
      fallos++;
      ultimoError = error instanceof Error ? error.message : String(error);
      if (estado === "SEMIABIERTO" || fallos >= umbralFallos) {
        aperturas++;
        const espera = Math.min(esperaBaseMs * 2 ** (aperturas - 1), esperaMaxMs);
        abiertoHasta = reloj() + espera;
        estado = "ABIERTO";
      }
    },

    instantanea() {
      const reintentoEnMs = estado === "ABIERTO" ? Math.max(0, abiertoHasta - reloj()) : 0;
      return { estado, fallos, aperturas, reintentoEnMs, ultimoError };
    }
  };
}
