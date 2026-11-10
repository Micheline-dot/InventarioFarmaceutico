import { IProveedorGateway, ProveedorNoDisponibleError } from "../src/application/ports/IProveedorGateway";
import { ISagaPublisher } from "../src/application/ports/ISagaPublisher";
import { OrdenDeCompra } from "../src/domain/aggregates/OrdenDeCompra";
import { SagaVenta } from "../src/domain/aggregates/SagaVenta";
import { IIdempotenciaRepository } from "../src/domain/repositories/IIdempotenciaRepository";
import { IOrdenCompraRepository } from "../src/domain/repositories/IOrdenCompraRepository";
import { ISagaVentaRepository } from "../src/domain/repositories/ISagaVentaRepository";
import { ClaveIdempotencia } from "../src/domain/value-objects/ClaveIdempotencia";
import { DatosProveedor, Proveedor } from "../src/domain/aggregates/Proveedor";
import { IProveedorRepository } from "../src/domain/repositories/IProveedorRepository";
import { Cantidad } from "../src/domain/value-objects/Cantidad";
import { EstadoOrden } from "../src/domain/value-objects/EstadoOrden";
import { PrecioUnitario } from "../src/domain/value-objects/PrecioUnitario";

/**
 * Dobles en memoria de los puertos. Los repositorios guardan copias
 * rehidratadas, no la referencia viva, para comportarse como una base de datos
 * real: un cambio en memoria que no se guarda con save() no persiste.
 */
export class SagasEnMemoria implements ISagaVentaRepository {
  public readonly filas = new Map<string, ReturnType<typeof volcarSaga>>();

  async save(saga: SagaVenta): Promise<void> { this.filas.set(saga.getVentaId(), volcarSaga(saga)); }
  async findById(id: string): Promise<SagaVenta | null> {
    const f = this.filas.get(id);
    return f ? SagaVenta.rehidratar(structuredClone(f)) : null;
  }
  async findRecent(limite: number): Promise<SagaVenta[]> {
    return [...this.filas.values()].slice(0, limite).map(f => SagaVenta.rehidratar(structuredClone(f)));
  }
}

function volcarSaga(s: SagaVenta) {
  return {
    ventaId: s.getVentaId(),
    estado: s.getEstado(),
    items: [...s.getItems()],
    historial: [...s.getHistorial()],
    productosBajoMinimo: [...s.getProductosBajoMinimo()],
    ordenReposicionId: s.getOrdenReposicionId(),
    motivo: s.getMotivo(),
    creadaEn: s.getCreadaEn(),
    actualizadaEn: s.getActualizadaEn()
  };
}

export class OrdenesEnMemoria implements IOrdenCompraRepository {
  public readonly filas = new Map<string, OrdenDeCompra>();
  /** Si es true, el próximo save de un BORRADOR escribe pero lanza error (timeout tras confirmar). */
  public fallarProximoBorrador = false;
  async save(o: OrdenDeCompra): Promise<void> {
    this.filas.set(o.getOrdenId(), copiarOrden(o));
    if (this.fallarProximoBorrador && o.getEstado() === EstadoOrden.BORRADOR) {
      this.fallarProximoBorrador = false;
      throw new Error("timeout de DynamoDB");
    }
  }
  async findById(id: string): Promise<OrdenDeCompra | null> {
    const o = this.filas.get(id);
    return o ? copiarOrden(o) : null;
  }
  async findRecent(): Promise<OrdenDeCompra[]> { return [...this.filas.values()].map(copiarOrden); }
  async findAll(): Promise<OrdenDeCompra[]> { return [...this.filas.values()].map(copiarOrden); }
}

function copiarOrden(o: OrdenDeCompra): OrdenDeCompra {
  return OrdenDeCompra.rehidratar({
    ordenId: o.getOrdenId(), proveedorId: o.getProveedorId(), proveedorNombre: o.getProveedorNombre(),
    estado: o.getEstado(), fechaEmision: o.getFechaEmision(), ventaOrigenId: o.getVentaOrigenId(),
    motivoAnulacion: o.getMotivoAnulacion(), confirmacionProveedor: o.getConfirmacionProveedor(),
    ultimoError: o.getUltimoError(), fechaRecepcion: o.getFechaRecepcion(), lotesRecibidos: [...o.getLotesRecibidos()],
    detalles: o.getDetalles().map(d => ({
      productoId: d.productoId, cantidad: new Cantidad(d.cantidad), costoUnitario: new PrecioUnitario(d.costoUnitario)
    }))
  });
}

export class IdempotenciaEnMemoria implements IIdempotenciaRepository {
  public readonly claves = new Map<string, string>();
  async registrarSiNoExiste(clave: ClaveIdempotencia, payload: string): Promise<boolean> {
    if (this.claves.has(clave.getValor())) return false;
    this.claves.set(clave.getValor(), payload);
    return true;
  }
  async obtenerRespuestaPrevia(clave: string): Promise<string | null> { return this.claves.get(clave) ?? null; }
}

export class PublisherEspia implements ISagaPublisher {
  public readonly mensajes: Array<{ routingKey: string; payload: Record<string, unknown> }> = [];
  async publish(routingKey: string, payload: Record<string, unknown>): Promise<void> {
    this.mensajes.push({ routingKey, payload });
  }
  con(rk: string) { return this.mensajes.filter(m => m.routingKey === rk); }
  claves() { return this.mensajes.map(m => m.routingKey); }
}

export class ProveedorFalso implements IProveedorGateway {
  public llamadas = 0;
  public falla = false;
  async solicitarReposicion(orden: OrdenDeCompra): Promise<string> {
    this.llamadas++;
    if (this.falla) throw new ProveedorNoDisponibleError("HTTP_503", "servicio no disponible");
    return `CONF-${orden.getOrdenId()}`;
  }
}

export class ProveedoresEnMemoria implements IProveedorRepository {
  public readonly filas = new Map<string, DatosProveedor>();
  async save(p: Proveedor): Promise<void> { this.filas.set(p.getId(), { ...p.datos() }); }
  async findById(id: string): Promise<Proveedor | null> {
    const d = this.filas.get(id);
    return d ? Proveedor.rehidratar({ ...d }) : null;
  }
  async findAll(): Promise<Proveedor[]> { return [...this.filas.values()].map(d => Proveedor.rehidratar({ ...d })); }
}
