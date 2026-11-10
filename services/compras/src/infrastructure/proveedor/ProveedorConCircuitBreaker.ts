import { IProveedorGateway, ProveedorNoDisponibleError } from "../../application/ports/IProveedorGateway";
import { OrdenDeCompra } from "../../domain/aggregates/OrdenDeCompra";
import { CircuitBreaker, CircuitoAbiertoError, TimeoutError } from "../resiliencia/CircuitBreaker";

/**
 * Decorador del puerto del proveedor: misma interfaz, con Circuit Breaker y
 * timeout. La aplicación no sabe que existe; solo ve ProveedorNoDisponibleError
 * con el código CIRCUITO_ABIERTO o TIMEOUT.
 */
export class ProveedorConCircuitBreaker implements IProveedorGateway {
  constructor(
    private readonly interno: IProveedorGateway,
    public readonly circuito: CircuitBreaker
  ) {}

  public async solicitarReposicion(orden: OrdenDeCompra): Promise<string> {
    try {
      return await this.circuito.ejecutar(() => this.interno.solicitarReposicion(orden));
    } catch (err) {
      if (err instanceof CircuitoAbiertoError) throw new ProveedorNoDisponibleError("CIRCUITO_ABIERTO", err.message);
      if (err instanceof TimeoutError) throw new ProveedorNoDisponibleError("TIMEOUT", err.message);
      throw err;
    }
  }
}
