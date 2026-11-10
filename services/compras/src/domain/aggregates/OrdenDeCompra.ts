import { Cantidad } from "../value-objects/Cantidad";
import { EstadoOrden } from "../value-objects/EstadoOrden";
import { PrecioUnitario } from "../value-objects/PrecioUnitario";

export interface IDetalleOrden {
  productoId: string;
  cantidad: Cantidad;
  costoUnitario: PrecioUnitario;
}

export class OrdenDeCompra {
  private readonly ordenId: string;
  private readonly proveedorId: string;
  private readonly proveedorNombre: string;
  private estado: EstadoOrden;
  private detalles: IDetalleOrden[];
  private readonly fechaEmision: Date;
  private motivoCancelacion?: string;

  constructor(
    ordenId: string,
    proveedorId: string,
    proveedorNombre: string,
    estado: EstadoOrden = EstadoOrden.SOLICITADA,
    detalles: IDetalleOrden[] = [],
    fechaEmision: Date = new Date(),
    motivoCancelacion?: string
  ) {
    this.ordenId = ordenId;
    this.proveedorId = proveedorId;
    this.proveedorNombre = proveedorNombre;
    this.estado = estado;
    this.detalles = [...detalles];
    this.fechaEmision = fechaEmision;
    this.motivoCancelacion = motivoCancelacion;
  }

  public agregarDetalle(productoId: string, cantidad: Cantidad, costoUnitario: PrecioUnitario): void {
    if (this.estado !== EstadoOrden.SOLICITADA) {
      throw new Error("No se pueden agregar detalles a una orden que no esté en estado SOLICITADA");
    }
    this.detalles.push({ productoId, cantidad, costoUnitario });
  }

  public aprobar(): void {
    if (this.estado !== EstadoOrden.SOLICITADA) {
      throw new Error(`Solo órdenes en estado SOLICITADA pueden ser aprobadas, actual: ${this.estado}`);
    }
    this.estado = EstadoOrden.APROBADA;
  }

  public cancelarPorCompensacion(motivo: string): void {
    if (this.estado === EstadoOrden.ENTREGADA) {
      throw new Error("No se puede compensar una orden que ya fue entregada físicamente");
    }
    this.estado = EstadoOrden.CANCELADA;
    this.motivoCancelacion = motivo;
  }

  public marcarEntregada(): void {
    if (this.estado !== EstadoOrden.APROBADA) {
      throw new Error("Solo órdenes aprobadas pueden marcarse como entregadas");
    }
    this.estado = EstadoOrden.ENTREGADA;
  }

  public calcularMontoTotal(): number {
    const total = this.detalles.reduce((acc, d) => {
      return acc + (d.cantidad.getValor() * d.costoUnitario.getMonto());
    }, 0);
    return Math.round(total * 100) / 100;
  }

  public getOrdenId(): string { return this.ordenId; }
  public getProveedorId(): string { return this.proveedorId; }
  public getProveedorNombre(): string { return this.proveedorNombre; }
  public getEstado(): EstadoOrden { return this.estado; }
  public getDetalles(): ReadonlyArray<IDetalleOrdenSafe> {
    return this.detalles.map(d => ({
      productoId: d.productoId,
      cantidad: d.cantidad.getValor(),
      costoUnitario: d.costoUnitario.getMonto(),
      subtotal: Math.round(d.cantidad.getValor() * d.costoUnitario.getMonto() * 100) / 100
    }));
  }
  public getFechaEmision(): Date { return this.fechaEmision; }
  public getMotivoCancelacion(): string | undefined { return this.motivoCancelacion; }
}

export interface IDetalleOrdenSafe {
  productoId: string;
  cantidad: number;
  costoUnitario: number;
  subtotal: number;
}
