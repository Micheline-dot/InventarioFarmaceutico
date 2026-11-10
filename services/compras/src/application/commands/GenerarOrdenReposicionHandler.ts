import { OrdenDeCompra } from "../../domain/aggregates/OrdenDeCompra";
import { IIdempotenciaRepository } from "../../domain/repositories/IIdempotenciaRepository";
import { IOrdenCompraRepository } from "../../domain/repositories/IOrdenCompraRepository";
import { ClaveIdempotencia } from "../../domain/value-objects/ClaveIdempotencia";
import { crearOrdenReposicion } from "../orchestrator/SagaOrchestrator";
import { IProveedorGateway } from "../ports/IProveedorGateway";
import { ISagaPublisher } from "../ports/ISagaPublisher";

export interface StockBajoMinimoEvent {
  eventId?: string;
  ventaId?: string;
  productoId: string;
  nombreComercial?: string;
  stockActual?: number;
  stockMinimo?: number;
  cantidadSugeridaReposicion: number;
}

/**
 * CU-02: reposición automática cuando un producto cae bajo el stock mínimo
 * fuera de una venta (por ejemplo, un ajuste manual de inventario).
 *
 * No es una saga: no hay nada reservado que compensar. Si el proveedor falla,
 * la orden queda CANCELADA y se anuncia `orden.fallida` para alertas (n8n).
 *
 * Antes este flujo y la saga de venta estaban mezclados: un fallo del proveedor
 * en una reposición publicaba `saga.compensar.inventario` sin ventaId, y
 * Inventario no tenía ninguna reserva que liberar.
 */
export class GenerarOrdenReposicionHandler {
  constructor(
    private readonly ordenRepo: IOrdenCompraRepository,
    private readonly idempotencia: IIdempotenciaRepository,
    private readonly proveedor: IProveedorGateway,
    private readonly publisher: ISagaPublisher,
    private readonly reloj: () => Date = () => new Date()
  ) {}

  /** @returns la orden creada, o null si el evento se ignoró. */
  public async execute(evento: StockBajoMinimoEvent): Promise<OrdenDeCompra | null> {
    if (evento.ventaId) {
      // Dentro de una venta, la reposición la decide la saga (paso 2).
      return null;
    }

    // Consumidor idempotente (ADR-003): el eventId del outbox de Inventario es
    // la clave. Una reentrega no genera una segunda orden al proveedor.
    if (evento.eventId) {
      const nueva = await this.idempotencia.registrarSiNoExiste(
        new ClaveIdempotencia(`stock.bajo_minimo:${evento.eventId}`),
        JSON.stringify({ productoId: evento.productoId })
      );
      if (!nueva) return null;
    }

    const ahora = this.reloj();
    const orden = crearOrdenReposicion(`ORD-R-${ahora.getTime()}`, [evento], ahora);
    await this.ordenRepo.save(orden);

    try {
      const confirmacion = await this.proveedor.solicitarReposicion(orden);
      orden.aprobar();
      await this.ordenRepo.save(orden);
      await this.publisher.publish("orden.generada", {
        ordenId: orden.getOrdenId(),
        proveedorId: orden.getProveedorId(),
        montoTotal: orden.calcularMontoTotal(),
        detalles: orden.getDetalles(),
        confirmacionProveedor: confirmacion
      });
    } catch (err) {
      const motivo = err instanceof Error ? err.message : String(err);
      orden.cancelarPorCompensacion(`Proveedor no disponible: ${motivo}`);
      await this.ordenRepo.save(orden);
      await this.publisher.publish("orden.fallida", {
        ordenId: orden.getOrdenId(),
        productoId: evento.productoId,
        nombreComercial: evento.nombreComercial,
        motivo
      });
    }
    return orden;
  }
}
