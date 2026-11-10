/**
 * Inyección de fallos controlada para las demos de compensación y de
 * tolerancia a fallos. Hay un inyector por punto de fallo:
 *
 *  - `proveedor`: la llamada al proveedor al APROBAR una orden (fuera de la
 *    saga). Sirve para mostrar el Circuit Breaker y que la venta no se toca.
 *  - `borrador`: la escritura del BORRADOR en el paso 3 de la saga. Sirve para
 *    mostrar la compensación en los tres servicios.
 *
 * Sustituye al antiguo `forzarFallo` que viajaba dentro del payload del evento
 * de dominio. Solo existe si el servicio arrancó con FAULT_INJECTION_ENABLED=true
 * (docker-compose lo habilita para la demo; en producción no hay endpoint).
 */
export interface EstadoFallos {
  /** Cuántas de las próximas operaciones deben fallar. -1 = todas. */
  fallosPendientes: number;
  /** Código de error simulado. */
  codigo: string;
}

export class InyectorFallos {
  private estado: EstadoFallos;

  constructor(public readonly habilitado: boolean, private readonly codigoPorDefecto = "HTTP_503") {
    this.estado = { fallosPendientes: 0, codigo: codigoPorDefecto };
  }

  public configurar(fallos: number, codigo?: string): EstadoFallos {
    if (!this.habilitado) {
      throw new Error("La inyección de fallos está deshabilitada (FAULT_INJECTION_ENABLED != true)");
    }
    if (!Number.isInteger(fallos) || fallos < -1) {
      throw new Error("fallos debe ser un entero >= -1");
    }
    this.estado = { fallosPendientes: fallos, codigo: codigo || this.codigoPorDefecto };
    return this.consultar();
  }

  public consultar(): EstadoFallos {
    return { ...this.estado };
  }

  /** Consume un fallo pendiente. @returns el código de error si esta operación debe fallar. */
  public siguienteFallo(): string | null {
    if (!this.habilitado || this.estado.fallosPendientes === 0) return null;
    if (this.estado.fallosPendientes > 0) this.estado.fallosPendientes--;
    return this.estado.codigo;
  }
}
