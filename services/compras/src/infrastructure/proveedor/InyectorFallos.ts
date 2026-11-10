/**
 * Inyección de fallos controlada para demostrar la compensación de la saga.
 *
 * Sustituye al antiguo `forzarFallo` que viajaba dentro del payload del evento
 * de dominio: cualquiera que pudiera publicar en el broker podía activar un
 * interruptor de pruebas en producción, y el contrato del evento quedaba
 * contaminado con un campo que no es de negocio.
 *
 * Ahora el fallo se activa en el adaptador del proveedor, que es donde ocurre
 * de verdad, y solo si el servicio arrancó con FAULT_INJECTION_ENABLED=true
 * (docker-compose lo habilita para la demo; en producción no existe el endpoint).
 */
export interface EstadoFallos {
  /** Cuántas de las próximas llamadas al proveedor deben fallar. -1 = todas. */
  fallosPendientes: number;
  /** Código de error simulado. */
  codigo: string;
}

export class InyectorFallos {
  private estado: EstadoFallos = { fallosPendientes: 0, codigo: "HTTP_503" };

  constructor(public readonly habilitado: boolean) {}

  public configurar(fallos: number, codigo = "HTTP_503"): EstadoFallos {
    if (!this.habilitado) {
      throw new Error("La inyección de fallos está deshabilitada (FAULT_INJECTION_ENABLED != true)");
    }
    if (!Number.isInteger(fallos) || fallos < -1) {
      throw new Error("fallos debe ser un entero >= -1");
    }
    this.estado = { fallosPendientes: fallos, codigo };
    return this.consultar();
  }

  public consultar(): EstadoFallos {
    return { ...this.estado };
  }

  /** Consume un fallo pendiente. @returns el código de error si esta llamada debe fallar. */
  public siguienteFallo(): string | null {
    if (!this.habilitado || this.estado.fallosPendientes === 0) return null;
    if (this.estado.fallosPendientes > 0) this.estado.fallosPendientes--;
    return this.estado.codigo;
  }
}
