import { OrdenDeCompra } from "../../domain/aggregates/OrdenDeCompra";
import { IOrdenCompraRepository } from "../../domain/repositories/IOrdenCompraRepository";
import { IProveedorRepository } from "../../domain/repositories/IProveedorRepository";
import { EstadoOrden } from "../../domain/value-objects/EstadoOrden";
import { Comandos } from "../orchestrator/SagaOrchestrator";
import { IProveedorGateway, ProveedorNoDisponibleError } from "../ports/IProveedorGateway";
import { ISagaPublisher } from "../ports/ISagaPublisher";

export interface ResultadoAprobacion {
  orden: OrdenDeCompra;
  aprobada: boolean;
  /** Motivo del fallo cuando el proveedor no aceptó la orden. */
  error?: string;
}

export class OrdenNoAprobableError extends Error {}

/**
 * El responsable de compras aprueba un borrador y recién entonces se contacta
 * al proveedor. Ocurre FUERA de la saga de venta (plan de acción 8.3):
 *
 *  - Proveedor OK      → orden APROBADA y `orden.generada`.
 *  - Proveedor falla   → la orden sigue en BORRADOR con su último error y
 *                        `orden.fallida` para alertas; se puede reintentar.
 *                        La venta que la originó NO se toca.
 *
 * La llamada al proveedor pasa por un Circuit Breaker (infraestructura): con el
 * proveedor caído, los siguientes intentos fallan al instante con
 * CIRCUITO_ABIERTO en lugar de esperar cada timeout.
 */
export class AprobarOrdenCompraHandler {
  constructor(
    private readonly ordenRepo: IOrdenCompraRepository,
    private readonly proveedor: IProveedorGateway,
    private readonly publisher: ISagaPublisher,
    private readonly proveedores?: IProveedorRepository
  ) {}

  public async execute(ordenId: string): Promise<ResultadoAprobacion> {
    const orden = await this.ordenRepo.findById(ordenId);
    if (!orden) throw new OrdenNoAprobableError(`La orden ${ordenId} no existe`);

    // Idempotente: aprobar dos veces no llama dos veces al proveedor.
    if (orden.getEstado() === EstadoOrden.APROBADA) return { orden, aprobada: true };
    if (orden.getEstado() !== EstadoOrden.BORRADOR) {
      throw new OrdenNoAprobableError(`Solo un borrador puede aprobarse; la orden ${ordenId} está ${orden.getEstado()}`);
    }
    const proveedor = await this.proveedores?.findById(orden.getProveedorId());
    if (proveedor && !proveedor.estaActivo()) {
      throw new OrdenNoAprobableError(`El proveedor ${proveedor.getNombre()} está inactivo: asigne otro antes de aprobar`);
    }

    let confirmacion: string;
    try {
      confirmacion = await this.proveedor.solicitarReposicion(orden);
    } catch (err) {
      const codigo = err instanceof ProveedorNoDisponibleError ? err.codigo : "ERROR";
      const motivo = `Proveedor no disponible (${codigo}): ${err instanceof Error ? err.message : String(err)}`;
      orden.registrarIntentoFallido(motivo);
      await this.ordenRepo.save(orden);
      await this.publisher.publish(Comandos.ORDEN_FALLIDA, {
        ordenId,
        ventaId: orden.getVentaOrigenId(),
        codigo,
        motivo
      });
      return { orden, aprobada: false, error: motivo };
    }

    orden.aprobar(confirmacion);
    await this.ordenRepo.save(orden);
    await this.publisher.publish(Comandos.ORDEN_GENERADA, {
      ordenId,
      ventaId: orden.getVentaOrigenId(),
      proveedorId: orden.getProveedorId(),
      montoTotal: orden.calcularMontoTotal(),
      detalles: orden.getDetalles(),
      confirmacionProveedor: confirmacion
    });
    return { orden, aprobada: true };
  }
}
