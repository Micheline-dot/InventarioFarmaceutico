import { OrdenDeCompra } from "../../domain/aggregates/OrdenDeCompra";
import { IIdempotenciaRepository } from "../../domain/repositories/IIdempotenciaRepository";
import { IOrdenCompraRepository } from "../../domain/repositories/IOrdenCompraRepository";
import { ClaveIdempotencia } from "../../domain/value-objects/ClaveIdempotencia";
import { Comandos, crearBorradorReposicion } from "../orchestrator/SagaOrchestrator";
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
 * CU-02: reposición cuando un producto cae bajo el stock mínimo fuera de una
 * venta (por ejemplo, un ajuste manual de inventario).
 *
 * No es una saga: no hay nada reservado que compensar. Igual que en la saga de
 * venta, se crea un BORRADOR y la compra real la confirma el responsable con
 * `aprobarOrdenCompra` (plan de acción 8.3).
 */
export class GenerarOrdenReposicionHandler {
  constructor(
    private readonly ordenRepo: IOrdenCompraRepository,
    private readonly idempotencia: IIdempotenciaRepository,
    private readonly publisher: ISagaPublisher,
    private readonly reloj: () => Date = () => new Date()
  ) {}

  /** @returns el borrador creado, o null si el evento se ignoró. */
  public async execute(evento: StockBajoMinimoEvent): Promise<OrdenDeCompra | null> {
    if (evento.ventaId) {
      // Dentro de una venta, el borrador lo crea la saga (paso 3).
      return null;
    }

    // Consumidor idempotente (ADR-003): el eventId del outbox de Inventario es
    // la clave. Una reentrega no genera un segundo borrador.
    if (evento.eventId) {
      const nueva = await this.idempotencia.registrarSiNoExiste(
        new ClaveIdempotencia(`stock.bajo_minimo:${evento.eventId}`),
        JSON.stringify({ productoId: evento.productoId })
      );
      if (!nueva) return null;
    }

    const ahora = this.reloj();
    const orden = crearBorradorReposicion(`ORD-R-${ahora.getTime()}`, [evento], ahora);
    await this.ordenRepo.save(orden);
    await this.publisher.publish(Comandos.ORDEN_BORRADOR_CREADA, {
      ordenId: orden.getOrdenId(),
      productoId: evento.productoId,
      nombreComercial: evento.nombreComercial,
      montoTotal: orden.calcularMontoTotal(),
      detalles: orden.getDetalles()
    });
    return orden;
  }
}
