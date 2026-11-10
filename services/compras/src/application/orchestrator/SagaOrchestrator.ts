import { OrdenDeCompra } from "../../domain/aggregates/OrdenDeCompra";
import { ProductoBajoMinimo, SagaVenta } from "../../domain/aggregates/SagaVenta";
import { IOrdenCompraRepository } from "../../domain/repositories/IOrdenCompraRepository";
import { ISagaVentaRepository } from "../../domain/repositories/ISagaVentaRepository";
import { Cantidad } from "../../domain/value-objects/Cantidad";
import { EstadoOrden } from "../../domain/value-objects/EstadoOrden";
import { EstadoSaga } from "../../domain/value-objects/EstadoSaga";
import { PrecioUnitario } from "../../domain/value-objects/PrecioUnitario";
import { IProveedorGateway } from "../ports/IProveedorGateway";
import { ISagaPublisher } from "../ports/ISagaPublisher";


export const PROVEEDOR_ID = "PROV-DROGUERIA-CENTRAL";
export const PROVEEDOR_NOMBRE = "Droguería Central Farmacéutica";
export const COSTO_UNITARIO_REFERENCIA = 3.5;

/** Comandos que el orquestador envía a los participantes. */
export const Comandos = {
  RESERVAR_STOCK: "saga.reservar.stock",
  COMPENSAR_INVENTARIO: "saga.compensar.inventario",
  COMPENSAR_VENTA: "saga.compensar.venta",
  CONFIRMAR_VENTA: "saga.confirmar.venta",
  RECHAZAR_VENTA: "saga.rechazar.venta",
  ORDEN_GENERADA: "orden.generada"
} as const;

export interface VentaIniciadaEvent {
  ventaId: string;
  items: Array<{ productoId: string; cantidad: number; precioUnitario?: number }>;
}

export interface StockReservadoEvent {
  ventaId: string;
  productosBajoMinimo?: ProductoBajoMinimo[];
}

export interface ReservaFallidaEvent {
  ventaId: string;
  productoId?: string;
  cantidadSolicitada?: number;
  cantidadDisponible?: number;
  motivo?: string;
}

export interface StockLiberadoEvent {
  ventaId: string;
  reservasLiberadas?: number;
}

/**
 * Orquestador de la saga de venta (ADR-001).
 *
 * Es el único componente que conoce el flujo completo. Los participantes
 * (Inventario, Ventas) solo ejecutan comandos y anuncian resultados; nunca se
 * hablan entre sí.
 *
 * Garantías ante la entrega "al menos una vez" de RabbitMQ:
 *  - El estado de la saga se guarda en DynamoDB ANTES de enviar cada comando.
 *  - Si llega un evento repetido, el orquestador no repite el trabajo pero sí
 *    reenvía el comando correspondiente al estado actual. Así, si el proceso
 *    murió entre guardar y publicar, la reentrega del evento completa el envío.
 *    Los participantes son idempotentes, por lo que un comando duplicado es inocuo.
 */
export class SagaOrchestrator {
  constructor(
    private readonly sagaRepo: ISagaVentaRepository,
    private readonly ordenRepo: IOrdenCompraRepository,
    private readonly proveedor: IProveedorGateway,
    private readonly publisher: ISagaPublisher,
    private readonly reloj: () => Date = () => new Date()
  ) {}

  /** Disparador: Ventas registró una venta (venta.iniciada). */
  public async onVentaIniciada(evento: VentaIniciadaEvent): Promise<SagaVenta> {
    let saga = await this.sagaRepo.findById(evento.ventaId);
    if (!saga) {
      saga = SagaVenta.iniciar(
        evento.ventaId,
        evento.items.map(i => ({ productoId: i.productoId, cantidad: i.cantidad })),
        this.reloj()
      );
      await this.sagaRepo.save(saga);
    }

    if (saga.getEstado() === EstadoSaga.INICIADA) {
      await this.publisher.publish(Comandos.RESERVAR_STOCK, {
        ventaId: saga.getVentaId(),
        items: saga.getItems()
      });
    }
    return saga;
  }

  /** Paso 1 OK. Se ejecuta el paso 2: reposición de lo que quedó bajo el mínimo. */
  public async onStockReservado(evento: StockReservadoEvent): Promise<SagaVenta | null> {
    const saga = await this.sagaRepo.findById(evento.ventaId);
    if (!saga) {
      console.warn(`[Saga] stock.reservado para una venta desconocida (${evento.ventaId}); se ignora`);
      return null;
    }

    if (saga.registrarStockReservado(evento.productosBajoMinimo ?? [], this.reloj())) {
      await this.sagaRepo.save(saga);
    }

    if (saga.getEstado() === EstadoSaga.STOCK_RESERVADO) {
      await this.ejecutarPaso2(saga);
    }
    await this.reenviarComandoDeCierre(saga);
    return saga;
  }

  /** Paso 1 falló: no hay nada reservado, la venta se rechaza sin compensación. */
  public async onReservaFallida(evento: ReservaFallidaEvent): Promise<SagaVenta | null> {
    const saga = await this.sagaRepo.findById(evento.ventaId);
    if (!saga) {
      console.warn(`[Saga] stock.reserva_fallida para una venta desconocida (${evento.ventaId}); se ignora`);
      return null;
    }

    const motivo = describirRechazo(evento);
    if (saga.getEstado() === EstadoSaga.INICIADA && saga.rechazar(motivo, this.reloj())) {
      await this.sagaRepo.save(saga);
    }

    if (saga.getEstado() === EstadoSaga.RECHAZADA) {
      await this.publisher.publish(Comandos.RECHAZAR_VENTA, {
        ventaId: saga.getVentaId(),
        motivo: saga.getMotivo() ?? motivo,
        productoId: evento.productoId,
        cantidadSolicitada: evento.cantidadSolicitada,
        cantidadDisponible: evento.cantidadDisponible
      });
    }
    return saga;
  }

  /** Inventario confirmó la compensación: la saga termina. */
  public async onStockLiberado(evento: StockLiberadoEvent): Promise<SagaVenta | null> {
    const saga = await this.sagaRepo.findById(evento.ventaId);
    if (!saga) return null;
    if (saga.marcarCompensada(evento.reservasLiberadas ?? 0, this.reloj())) {
      await this.sagaRepo.save(saga);
    }
    return saga;
  }

  private async ejecutarPaso2(saga: SagaVenta): Promise<void> {
    const bajoMinimo = saga.getProductosBajoMinimo();
    if (bajoMinimo.length === 0) {
      saga.confirmar("Ningún producto quedó bajo el mínimo: no se requiere reposición", this.reloj());
      await this.sagaRepo.save(saga);
      return;
    }

    // El id de la orden se deriva de la venta: si este paso se reintenta tras
    // una caída, se reutiliza la misma orden en lugar de crear una duplicada.
    const ordenId = `ORD-V-${saga.getVentaId()}`;
    const orden = (await this.ordenRepo.findById(ordenId))
      ?? crearOrdenReposicion(ordenId, bajoMinimo, this.reloj());
    await this.ordenRepo.save(orden);
    saga.asociarOrdenReposicion(ordenId);

    // Reintento tras una caída: la orden ya tuvo respuesta del proveedor en el
    // intento anterior, así que se respeta ese resultado sin volver a llamarlo.
    if (orden.getEstado() === EstadoOrden.APROBADA) {
      saga.confirmar(`Orden ${ordenId} ya aceptada por el proveedor en un intento previo`, this.reloj());
      await this.sagaRepo.save(saga);
      return;
    }
    if (orden.getEstado() === EstadoOrden.CANCELADA) {
      saga.iniciarCompensacion(orden.getMotivoCancelacion() ?? "Orden de reposición cancelada", this.reloj());
      await this.sagaRepo.save(saga);
      return;
    }

    try {
      const confirmacion = await this.proveedor.solicitarReposicion(orden);
      orden.aprobar();
      await this.ordenRepo.save(orden);

      saga.confirmar(`Orden ${ordenId} aceptada por el proveedor (confirmación ${confirmacion})`, this.reloj());
      await this.sagaRepo.save(saga);

      await this.publisher.publish(Comandos.ORDEN_GENERADA, {
        ordenId,
        ventaId: saga.getVentaId(),
        proveedorId: orden.getProveedorId(),
        montoTotal: orden.calcularMontoTotal(),
        detalles: orden.getDetalles(),
        confirmacionProveedor: confirmacion
      });
    } catch (err) {
      const motivo = `Proveedor no disponible: ${err instanceof Error ? err.message : String(err)}`;
      orden.cancelarPorCompensacion(motivo);
      await this.ordenRepo.save(orden);

      saga.iniciarCompensacion(motivo, this.reloj());
      await this.sagaRepo.save(saga);
    }
  }

  /** Reenvía el comando que corresponde al estado final o de compensación. */
  private async reenviarComandoDeCierre(saga: SagaVenta): Promise<void> {
    const ventaId = saga.getVentaId();
    if (saga.getEstado() === EstadoSaga.CONFIRMADA) {
      await this.publisher.publish(Comandos.CONFIRMAR_VENTA, { ventaId });
    } else if (saga.getEstado() === EstadoSaga.COMPENSANDO) {
      const motivo = saga.getMotivo() ?? "Compensación de saga";
      await this.publisher.publish(Comandos.COMPENSAR_INVENTARIO, { ventaId, motivo });
      await this.publisher.publish(Comandos.COMPENSAR_VENTA, { ventaId, motivo });
    }
  }
}

export function crearOrdenReposicion(ordenId: string, productos: ReadonlyArray<ProductoBajoMinimo>, ahora: Date): OrdenDeCompra {
  const orden = new OrdenDeCompra(ordenId, PROVEEDOR_ID, PROVEEDOR_NOMBRE, undefined, [], ahora);
  for (const p of productos) {
    orden.agregarDetalle(
      p.productoId,
      new Cantidad(Math.max(Math.trunc(p.cantidadSugeridaReposicion || 0), 1)),
      new PrecioUnitario(COSTO_UNITARIO_REFERENCIA)
    );
  }
  return orden;
}

function describirRechazo(evento: ReservaFallidaEvent): string {
  const base = evento.motivo ?? "RESERVA_RECHAZADA";
  if (evento.productoId && evento.cantidadSolicitada !== undefined) {
    return `${base}: producto ${evento.productoId}, solicitadas ${evento.cantidadSolicitada}, ` +
      `disponibles ${evento.cantidadDisponible ?? 0}`;
  }
  return base;
}
