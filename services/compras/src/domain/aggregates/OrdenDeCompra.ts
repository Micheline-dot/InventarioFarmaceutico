import { Cantidad } from "../value-objects/Cantidad";
import { EstadoOrden } from "../value-objects/EstadoOrden";
import { PrecioUnitario } from "../value-objects/PrecioUnitario";

export interface IDetalleOrden {
  productoId: string;
  cantidad: Cantidad;
  costoUnitario: PrecioUnitario;
}

export interface DatosOrden {
  ordenId: string;
  proveedorId: string;
  proveedorNombre: string;
  estado: EstadoOrden;
  detalles: IDetalleOrden[];
  fechaEmision: Date;
  /** Venta cuya saga generó el borrador (ausente en órdenes manuales o de CU-02). */
  ventaOrigenId?: string;
  motivoAnulacion?: string;
  confirmacionProveedor?: string;
  /** Último intento de aprobación fallido; la orden sigue en BORRADOR. */
  ultimoError?: string;
  fechaRecepcion?: Date;
  lotesRecibidos?: LoteRecibido[];
}

/** Mercadería que llegó del proveedor: se convierte en un lote de Inventario. */
export interface LoteRecibido {
  productoId: string;
  numeroLote: string;
  /** AAAA-MM-DD */
  fechaVencimiento: string;
  cantidad: number;
}

/**
 * Agregado Orden de Compra. Las transiciones devuelven `false` cuando ya se
 * habían aplicado (reentregas de RabbitMQ, doble clic en "Aprobar") y lanzan
 * error cuando son inválidas.
 */
export class OrdenDeCompra {
  private constructor(private readonly d: DatosOrden) {}

  public static crearBorrador(datos: {
    ordenId: string;
    proveedorId: string;
    proveedorNombre: string;
    ventaOrigenId?: string;
    fechaEmision?: Date;
  }): OrdenDeCompra {
    if (!datos.ordenId) throw new Error("La orden necesita un id");
    if (!datos.proveedorId) throw new Error("La orden necesita un proveedor");
    return new OrdenDeCompra({
      ordenId: datos.ordenId,
      proveedorId: datos.proveedorId,
      proveedorNombre: datos.proveedorNombre,
      estado: EstadoOrden.BORRADOR,
      detalles: [],
      fechaEmision: datos.fechaEmision ?? new Date(),
      ventaOrigenId: datos.ventaOrigenId
    });
  }

  public static rehidratar(datos: DatosOrden): OrdenDeCompra {
    return new OrdenDeCompra({ ...datos, detalles: [...datos.detalles] });
  }

  public agregarDetalle(productoId: string, cantidad: Cantidad, costoUnitario: PrecioUnitario): void {
    this.exigir(EstadoOrden.BORRADOR, "agregar detalles a");
    this.d.detalles.push({ productoId, cantidad, costoUnitario });
  }

  /** El proveedor aceptó la orden. Solo un borrador se aprueba. */
  public aprobar(confirmacionProveedor: string): boolean {
    if (this.d.estado === EstadoOrden.APROBADA) return false;
    this.exigir(EstadoOrden.BORRADOR, "aprobar");
    if (this.d.detalles.length === 0) throw new Error(`La orden ${this.d.ordenId} no tiene detalles`);
    this.d.estado = EstadoOrden.APROBADA;
    this.d.confirmacionProveedor = confirmacionProveedor;
    this.d.ultimoError = undefined;
    return true;
  }

  /** El proveedor falló: la orden sigue en BORRADOR y puede reintentarse. */
  public registrarIntentoFallido(motivo: string): void {
    this.exigir(EstadoOrden.BORRADOR, "registrar un intento fallido en");
    this.d.ultimoError = motivo;
  }

  /** Compensación de la saga: un borrador se anula. Una orden aprobada ya no. */
  public anular(motivo: string): boolean {
    if (this.d.estado === EstadoOrden.ANULADA) return false;
    this.exigir(EstadoOrden.BORRADOR, "anular");
    this.d.estado = EstadoOrden.ANULADA;
    this.d.motivoAnulacion = motivo;
    return true;
  }

  /** El responsable puede cambiar de droguería mientras la orden es un borrador. */
  public asignarProveedor(proveedorId: string, proveedorNombre: string): void {
    this.exigir(EstadoOrden.BORRADOR, "cambiar el proveedor de");
    this.d.proveedorId = proveedorId;
    this.d.proveedorNombre = proveedorNombre;
  }

  /**
   * Recepción de mercadería: solo de una orden APROBADA, solo de productos que
   * la orden pidió, y cada línea con su lote, vencimiento futuro y cantidad.
   * La orden pasa a ENTREGADA (idempotente si se repite con la misma recepción).
   */
  public registrarRecepcion(lotes: LoteRecibido[], hoy: string, ahora: Date = new Date()): boolean {
    if (this.d.estado === EstadoOrden.ENTREGADA) return false;
    this.exigir(EstadoOrden.APROBADA, "recibir la mercadería de");
    if (!lotes?.length) throw new Error("La recepción necesita al menos un lote");

    const pedidos = new Set(this.d.detalles.map(x => x.productoId));
    const vistos = new Set<string>();
    for (const l of lotes) {
      if (!pedidos.has(l.productoId)) throw new Error(`El producto ${l.productoId} no figura en la orden ${this.d.ordenId}`);
      if (!l.numeroLote?.trim()) throw new Error("Cada línea recibida necesita un número de lote");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(l.fechaVencimiento)) throw new Error(`Fecha de vencimiento inválida: ${l.fechaVencimiento}`);
      if (l.fechaVencimiento <= hoy) throw new Error(`El lote ${l.numeroLote} ya está vencido o vence hoy`);
      if (!Number.isInteger(l.cantidad) || l.cantidad <= 0) throw new Error(`Cantidad inválida para el lote ${l.numeroLote}`);
      const clave = `${l.productoId}|${l.numeroLote.trim().toUpperCase()}`;
      if (vistos.has(clave)) throw new Error(`El lote ${l.numeroLote} está repetido`);
      vistos.add(clave);
    }

    this.d.estado = EstadoOrden.ENTREGADA;
    this.d.fechaRecepcion = ahora;
    this.d.lotesRecibidos = lotes.map(l => ({ ...l, numeroLote: l.numeroLote.trim() }));
    return true;
  }

  public calcularMontoTotal(): number {
    const total = this.d.detalles.reduce((acc, x) => acc + x.cantidad.getValor() * x.costoUnitario.getMonto(), 0);
    return Math.round(total * 100) / 100;
  }

  private exigir(esperado: EstadoOrden, accion: string): void {
    if (this.d.estado !== esperado) {
      throw new Error(`No se puede ${accion} la orden ${this.d.ordenId}: está ${this.d.estado} (se requiere ${esperado})`);
    }
  }

  public getOrdenId(): string { return this.d.ordenId; }
  public getProveedorId(): string { return this.d.proveedorId; }
  public getProveedorNombre(): string { return this.d.proveedorNombre; }
  public getEstado(): EstadoOrden { return this.d.estado; }
  public getFechaEmision(): Date { return this.d.fechaEmision; }
  public getVentaOrigenId(): string | undefined { return this.d.ventaOrigenId; }
  public getMotivoAnulacion(): string | undefined { return this.d.motivoAnulacion; }
  public getConfirmacionProveedor(): string | undefined { return this.d.confirmacionProveedor; }
  public getUltimoError(): string | undefined { return this.d.ultimoError; }
  public getFechaRecepcion(): Date | undefined { return this.d.fechaRecepcion; }
  public getLotesRecibidos(): ReadonlyArray<LoteRecibido> { return this.d.lotesRecibidos ?? []; }
  public getDetalles(): ReadonlyArray<IDetalleOrdenSafe> {
    return this.d.detalles.map(x => ({
      productoId: x.productoId,
      cantidad: x.cantidad.getValor(),
      costoUnitario: x.costoUnitario.getMonto(),
      subtotal: Math.round(x.cantidad.getValor() * x.costoUnitario.getMonto() * 100) / 100
    }));
  }
}

export interface IDetalleOrdenSafe {
  productoId: string;
  cantidad: number;
  costoUnitario: number;
  subtotal: number;
}
