import { IProveedorGateway, ProveedorNoDisponibleError } from "../../application/ports/IProveedorGateway";
import { OrdenDeCompra } from "../../domain/aggregates/OrdenDeCompra";
import { InyectorFallos } from "../fallos/InyectorFallos";

/**
 * Proveedor simulado: responde tras una latencia realista y emite un número de
 * confirmación. Es el adaptador por defecto, porque la droguería no ofrece un
 * entorno de pruebas.
 */
export class ProveedorSimuladoGateway implements IProveedorGateway {
  constructor(
    private readonly fallos: InyectorFallos,
    private readonly latenciaMs = 150
  ) {}

  public async solicitarReposicion(orden: OrdenDeCompra): Promise<string> {
    await new Promise(r => setTimeout(r, this.latenciaMs));

    const codigo = this.fallos.siguienteFallo();
    if (codigo) {
      throw new ProveedorNoDisponibleError(codigo, `el proveedor respondió ${codigo} para la orden ${orden.getOrdenId()}`);
    }
    return `CONF-${orden.getOrdenId().slice(-8).toUpperCase()}`;
  }
}

/**
 * Proveedor real por HTTP (se activa definiendo PROVEEDOR_URL). Aplica timeout
 * para que un proveedor colgado no bloquee la aprobación: el timeout cuenta como
 * fallo, la orden sigue en BORRADOR y suma un fallo al Circuit Breaker (ADR-009).
 */
export class HttpProveedorGateway implements IProveedorGateway {
  constructor(
    private readonly url: string,
    private readonly fallos: InyectorFallos,
    private readonly timeoutMs = 5000
  ) {}

  public async solicitarReposicion(orden: OrdenDeCompra): Promise<string> {
    const codigoForzado = this.fallos.siguienteFallo();
    if (codigoForzado) {
      throw new ProveedorNoDisponibleError(codigoForzado, `fallo inyectado (${codigoForzado})`);
    }

    const controlador = new AbortController();
    const temporizador = setTimeout(() => controlador.abort(), this.timeoutMs);
    try {
      const res = await fetch(this.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": orden.getOrdenId() },
        body: JSON.stringify({
          ordenId: orden.getOrdenId(),
          proveedorId: orden.getProveedorId(),
          detalles: orden.getDetalles()
        }),
        signal: controlador.signal
      });
      if (!res.ok) {
        throw new ProveedorNoDisponibleError(`HTTP_${res.status}`, `el proveedor respondió HTTP ${res.status}`);
      }
      const cuerpo = await res.json() as { confirmacion?: string };
      return cuerpo.confirmacion ?? "SIN-CONFIRMACION";
    } catch (err) {
      if (err instanceof ProveedorNoDisponibleError) throw err;
      const timeout = err instanceof Error && err.name === "AbortError";
      throw new ProveedorNoDisponibleError(
        timeout ? "TIMEOUT" : "RED",
        timeout ? `sin respuesta en ${this.timeoutMs} ms` : String(err)
      );
    } finally {
      clearTimeout(temporizador);
    }
  }
}
