import { IProveedorGateway, ProveedorNoDisponibleError } from "../src/application/ports/IProveedorGateway";
import { ISagaPublisher } from "../src/application/ports/ISagaPublisher";
import { OrdenDeCompra } from "../src/domain/aggregates/OrdenDeCompra";
import { SagaVenta } from "../src/domain/aggregates/SagaVenta";
import { IIdempotenciaRepository } from "../src/domain/repositories/IIdempotenciaRepository";
import { IOrdenCompraRepository } from "../src/domain/repositories/IOrdenCompraRepository";
import { ISagaVentaRepository } from "../src/domain/repositories/ISagaVentaRepository";
import { ClaveIdempotencia } from "../src/domain/value-objects/ClaveIdempotencia";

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
  async save(o: OrdenDeCompra): Promise<void> { this.filas.set(o.getOrdenId(), o); }
  async findById(id: string): Promise<OrdenDeCompra | null> { return this.filas.get(id) ?? null; }
  async findRecent(): Promise<OrdenDeCompra[]> { return [...this.filas.values()]; }
  async findAll(): Promise<OrdenDeCompra[]> { return [...this.filas.values()]; }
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
