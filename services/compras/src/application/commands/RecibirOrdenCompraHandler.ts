import { LoteRecibido, OrdenDeCompra } from "../../domain/aggregates/OrdenDeCompra";
import { IOrdenCompraRepository } from "../../domain/repositories/IOrdenCompraRepository";
import { Comandos } from "../orchestrator/SagaOrchestrator";
import { ISagaPublisher } from "../ports/ISagaPublisher";
import { SolicitudInvalidaError } from "./ProveedoresHandler";

/**
 * Recepción de mercadería de una orden APROBADA.
 *
 * Compras registra qué llegó (lote, vencimiento, cantidad) y publica
 * `orden.recibida`; Inventario la consume y crea los lotes. Ningún servicio
 * llama al otro: el stock entra por evento, igual que en la saga.
 *
 * Si el proceso cae entre guardar y publicar, repetir la recepción reenvía el
 * evento (la orden ya está ENTREGADA) e Inventario es idempotente por lote.
 */
export class RecibirOrdenCompraHandler {
  constructor(
    private readonly ordenes: IOrdenCompraRepository,
    private readonly publisher: ISagaPublisher,
    private readonly reloj: () => Date = () => new Date()
  ) {}

  public async execute(ordenId: string, lotes: LoteRecibido[]): Promise<OrdenDeCompra> {
    const orden = await this.ordenes.findById(ordenId);
    if (!orden) throw new SolicitudInvalidaError(`La orden ${ordenId} no existe`);

    const ahora = this.reloj();
    let nueva: boolean;
    try {
      nueva = orden.registrarRecepcion(lotes, ahora.toISOString().slice(0, 10), ahora);
    } catch (err) {
      throw new SolicitudInvalidaError(err instanceof Error ? err.message : String(err));
    }
    if (nueva) await this.ordenes.save(orden);

    await this.publisher.publish(Comandos.ORDEN_RECIBIDA, {
      ordenId,
      proveedorId: orden.getProveedorId(),
      ventaOrigenId: orden.getVentaOrigenId(),
      lotes: orden.getLotesRecibidos()
    });
    return orden;
  }
}
