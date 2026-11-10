import { OrdenDeCompra } from "../../domain/aggregates/OrdenDeCompra";
import { ProductoBajoMinimo, SagaVenta } from "../../domain/aggregates/SagaVenta";
import { IOrdenCompraRepository } from "../../domain/repositories/IOrdenCompraRepository";
import { ISagaVentaRepository } from "../../domain/repositories/ISagaVentaRepository";
import { Cantidad } from "../../domain/value-objects/Cantidad";
import { EstadoOrden } from "../../domain/value-objects/EstadoOrden";
import { EstadoSaga } from "../../domain/value-objects/EstadoSaga";
import { PrecioUnitario } from "../../domain/value-objects/PrecioUnitario";
import { ISagaPublisher } from "../ports/ISagaPublisher";


export const PROVEEDOR_ID = "PROV-DROGUERIA-CENTRAL";
export const PROVEEDOR_NOMBRE = "Droguería Central Farmacéutica";
export const COSTO_UNITARIO_REFERENCIA = 3.5;

/** Comandos y eventos que publica Compras. */
export const Comandos = {
  RESERVAR_STOCK: "saga.reservar.stock",
  COMPENSAR_INVENTARIO: "saga.compensar.inventario",
  COMPENSAR_VENTA: "saga.compensar.venta",
  CONFIRMAR_VENTA: "saga.confirmar.venta",
  RECHAZAR_VENTA: "saga.rechazar.venta",
  ORDEN_BORRADOR_CREADA: "orden.borrador_creada",
  ORDEN_GENERADA: "orden.generada",
  ORDEN_FALLIDA: "orden.fallida",
  ORDEN_RECIBIDA: "orden.recibida"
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
 * Orquestador de la saga de venta (ADR-001, plan de acción 8.3).
 *
 * Tres servicios, tres pasos compensables:
 *   1. Ventas registra la venta (SINCRONIZANDO)        → compensación: venta COMPENSADA
 *   2. Inventario reserva el stock por FEFO            → compensación: liberar reservas
 *   3. Compras registra el BORRADOR de reposición      → compensación: anular el borrador
 *      (solo si algún producto quedó bajo el mínimo)
 *
 * La orden real se aprueba DESPUÉS, fuera de la saga (AprobarOrdenCompraHandler).
 * Por eso un proveedor caído nunca anula una venta ya cobrada.
 *
 * Garantías ante la entrega "al menos una vez" de RabbitMQ:
 *  - El estado de la saga se guarda en DynamoDB ANTES de enviar cada comando.
 *  - Un evento repetido no repite trabajo pero reenvía el comando del estado
 *    actual; los participantes son idempotentes.
 */
export class SagaOrchestrator {
  constructor(
    private readonly sagaRepo: ISagaVentaRepository,
    private readonly ordenRepo: IOrdenCompraRepository,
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

  /** Paso 2 OK. Se ejecuta el paso 3: borrador de reposición en Compras. */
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
      await this.ejecutarPasoBorrador(saga);
    }
    await this.reenviarComandoDeCierre(saga);
    return saga;
  }

  /** Paso 2 falló: no hay nada reservado, la venta se rechaza sin compensación. */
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

  private async ejecutarPasoBorrador(saga: SagaVenta): Promise<void> {
    const bajoMinimo = saga.getProductosBajoMinimo();
    if (bajoMinimo.length === 0) {
      saga.confirmar("Ningún producto quedó bajo el mínimo: no se requiere orden de reposición", this.reloj());
      await this.sagaRepo.save(saga);
      return;
    }

    // Id derivado de la venta: si el paso se reintenta tras una caída, se
    // reutiliza el mismo borrador en lugar de crear uno duplicado.
    const ordenId = `ORD-V-${saga.getVentaId()}`;
    let orden: OrdenDeCompra;
    try {
      const existente = await this.ordenRepo.findById(ordenId);
      if (existente?.getEstado() === EstadoOrden.ANULADA) {
        throw new Error(existente.getMotivoAnulacion() ?? `el borrador ${ordenId} ya estaba anulado`);
      }
      orden = existente ?? crearBorradorReposicion(ordenId, bajoMinimo, this.reloj(), saga.getVentaId());
      if (!existente) await this.ordenRepo.save(orden);
    } catch (err) {
      // El paso 3 falló: se compensan los tres servicios. El borrador se anula
      // en reenviarComandoDeCierre (puede haber quedado escrito aunque la
      // escritura haya reportado error, p. ej. un timeout tras confirmar).
      const motivo = `No se pudo registrar el borrador de reposición: ${err instanceof Error ? err.message : String(err)}`;
      saga.iniciarCompensacion(motivo, ordenId, this.reloj());
      await this.sagaRepo.save(saga);
      return;
    }

    saga.registrarBorradorReposicion(ordenId, this.reloj());
    saga.confirmar(`Venta confirmada; la orden ${ordenId} queda en BORRADOR hasta que el responsable la apruebe`, this.reloj());
    await this.sagaRepo.save(saga);

    await this.publisher.publish(Comandos.ORDEN_BORRADOR_CREADA, {
      ordenId,
      ventaId: saga.getVentaId(),
      proveedorId: orden.getProveedorId(),
      montoTotal: orden.calcularMontoTotal(),
      detalles: orden.getDetalles()
    });
  }

  /** Reenvía el comando que corresponde al estado final o de compensación. */
  private async reenviarComandoDeCierre(saga: SagaVenta): Promise<void> {
    const ventaId = saga.getVentaId();
    if (saga.getEstado() === EstadoSaga.CONFIRMADA) {
      await this.publisher.publish(Comandos.CONFIRMAR_VENTA, { ventaId });
    } else if (saga.getEstado() === EstadoSaga.COMPENSANDO) {
      await this.anularBorrador(saga);
      const motivo = saga.getMotivo() ?? "Compensación de saga";
      await this.publisher.publish(Comandos.COMPENSAR_INVENTARIO, { ventaId, motivo });
      await this.publisher.publish(Comandos.COMPENSAR_VENTA, { ventaId, motivo });
    }
  }

  /** Compensación propia de Compras. Idempotente: se reintenta en cada reentrega. */
  private async anularBorrador(saga: SagaVenta): Promise<void> {
    const ordenId = saga.getOrdenReposicionId();
    if (!ordenId) return;
    const orden = await this.ordenRepo.findById(ordenId);
    if (orden && orden.anular(saga.getMotivo() ?? "Compensación de saga")) {
      await this.ordenRepo.save(orden);
    }
    if (orden && saga.registrarBorradorAnulado(ordenId, this.reloj())) {
      await this.sagaRepo.save(saga);
    }
  }
}

export function crearBorradorReposicion(
  ordenId: string,
  productos: ReadonlyArray<ProductoBajoMinimo>,
  ahora: Date,
  ventaOrigenId?: string
): OrdenDeCompra {
  const orden = OrdenDeCompra.crearBorrador({
    ordenId, proveedorId: PROVEEDOR_ID, proveedorNombre: PROVEEDOR_NOMBRE, ventaOrigenId, fechaEmision: ahora
  });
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
