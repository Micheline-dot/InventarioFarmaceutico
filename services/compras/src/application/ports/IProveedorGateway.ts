import { OrdenDeCompra } from "../../domain/aggregates/OrdenDeCompra";

/**
 * Puerto hacia el sistema externo del proveedor (droguería).
 *
 * Es el punto donde el paso 2 de la saga puede fallar por causas ajenas al
 * sistema: timeout, HTTP 5xx, crédito rechazado. La aplicación no sabe si del
 * otro lado hay una API real o un simulador; solo que la llamada puede lanzar
 * {@link ProveedorNoDisponibleError}.
 */
export interface IProveedorGateway {
  /** @returns número de confirmación emitido por el proveedor. */
  solicitarReposicion(orden: OrdenDeCompra): Promise<string>;
}

export class ProveedorNoDisponibleError extends Error {
  constructor(public readonly codigo: string, mensaje: string) {
    super(mensaje);
    this.name = "ProveedorNoDisponibleError";
  }
}
