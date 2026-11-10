/**
 * Circuit Breaker (ADR-009) con timeout incorporado.
 *
 *   CERRADO ──N fallos seguidos──▶ ABIERTO ──pasa la espera──▶ SEMIABIERTO
 *      ▲                              ▲                           │
 *      └────────── prueba OK ─────────┼───────────────────────────┤
 *                                     └──────── prueba falla ─────┘
 *
 * - CERRADO: las llamadas pasan; cada fallo (o timeout) suma uno.
 * - ABIERTO: las llamadas fallan al instante con CircuitoAbiertoError, sin
 *   tocar al servicio caído. Evita encolar esperas de timeout y le da aire
 *   al proveedor para recuperarse.
 * - SEMIABIERTO: pasada la espera, se deja pasar UNA llamada de prueba. Si
 *   funciona, el circuito se cierra; si falla, vuelve a abrirse.
 */
export type EstadoCircuito = "CERRADO" | "ABIERTO" | "SEMIABIERTO";

export interface OpcionesCircuito {
  nombre: string;
  /** Fallos consecutivos que abren el circuito. */
  umbralFallos: number;
  /** Cuánto permanece abierto antes de permitir una llamada de prueba. */
  esperaMs: number;
  /** Tiempo máximo de cada llamada; excederlo cuenta como fallo. */
  timeoutMs: number;
  reloj?: () => number;
}

export interface InstantaneaCircuito {
  nombre: string;
  estado: EstadoCircuito;
  fallosConsecutivos: number;
  umbralFallos: number;
  esperaMs: number;
  timeoutMs: number;
  /** Momento a partir del cual se admite la llamada de prueba (si está abierto). */
  reabreEn: string | null;
  ultimoError: string | null;
  aperturas: number;
}

export class CircuitoAbiertoError extends Error {
  constructor(nombre: string, public readonly reintentarEnMs: number, public readonly ultimoError: string | null) {
    super(`circuito '${nombre}' abierto; se reintenta en ${Math.ceil(reintentarEnMs / 1000)} s` +
      (ultimoError ? ` (último error: ${ultimoError})` : ""));
    this.name = "CircuitoAbiertoError";
  }
}

export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`sin respuesta en ${ms} ms`);
    this.name = "TimeoutError";
  }
}

export class CircuitBreaker {
  private estado: EstadoCircuito = "CERRADO";
  private fallosConsecutivos = 0;
  private abiertoDesde = 0;
  private ultimoError: string | null = null;
  private aperturas = 0;
  private pruebaEnCurso = false;
  private readonly reloj: () => number;

  constructor(private readonly op: OpcionesCircuito) {
    if (op.umbralFallos < 1) throw new Error("umbralFallos debe ser >= 1");
    this.reloj = op.reloj ?? Date.now;
  }

  public async ejecutar<T>(llamada: () => Promise<T>): Promise<T> {
    this.admitir();
    const esPrueba = this.estado === "SEMIABIERTO";
    if (esPrueba) this.pruebaEnCurso = true;
    try {
      const resultado = await this.conTimeout(llamada);
      this.registrarExito();
      return resultado;
    } catch (err) {
      this.registrarFallo(err);
      throw err;
    } finally {
      if (esPrueba) this.pruebaEnCurso = false;
    }
  }

  public instantanea(): InstantaneaCircuito {
    const abierto = this.estado === "ABIERTO";
    const vencida = abierto && this.reloj() - this.abiertoDesde >= this.op.esperaMs;
    return {
      nombre: this.op.nombre,
      // Pasada la espera, la próxima llamada será de prueba: se informa SEMIABIERTO.
      estado: vencida ? "SEMIABIERTO" : this.estado,
      fallosConsecutivos: this.fallosConsecutivos,
      umbralFallos: this.op.umbralFallos,
      esperaMs: this.op.esperaMs,
      timeoutMs: this.op.timeoutMs,
      reabreEn: abierto ? new Date(this.abiertoDesde + this.op.esperaMs).toISOString() : null,
      ultimoError: this.ultimoError,
      aperturas: this.aperturas
    };
  }

  /** Vuelve a CERRADO. Solo para pruebas y demos. */
  public reiniciar(): void {
    this.estado = "CERRADO";
    this.fallosConsecutivos = 0;
    this.ultimoError = null;
    this.pruebaEnCurso = false;
  }

  private admitir(): void {
    if (this.estado === "ABIERTO") {
      const transcurrido = this.reloj() - this.abiertoDesde;
      if (transcurrido < this.op.esperaMs) {
        throw new CircuitoAbiertoError(this.op.nombre, this.op.esperaMs - transcurrido, this.ultimoError);
      }
      this.estado = "SEMIABIERTO";
    }
    if (this.estado === "SEMIABIERTO" && this.pruebaEnCurso) {
      // Ya hay una llamada de prueba en vuelo: el resto espera su resultado.
      throw new CircuitoAbiertoError(this.op.nombre, 0, this.ultimoError);
    }
  }

  private registrarExito(): void {
    this.estado = "CERRADO";
    this.fallosConsecutivos = 0;
  }

  private registrarFallo(err: unknown): void {
    this.fallosConsecutivos++;
    this.ultimoError = err instanceof Error ? err.message : String(err);
    if (this.estado === "SEMIABIERTO" || this.fallosConsecutivos >= this.op.umbralFallos) {
      this.estado = "ABIERTO";
      this.abiertoDesde = this.reloj();
      this.aperturas++;
    }
  }

  private conTimeout<T>(llamada: () => Promise<T>): Promise<T> {
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    const limite = new Promise<never>((_, rechazar) => {
      temporizador = setTimeout(() => rechazar(new TimeoutError(this.op.timeoutMs)), this.op.timeoutMs);
    });
    return Promise.race([llamada(), limite]).finally(() => clearTimeout(temporizador));
  }
}
