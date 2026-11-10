import { DatosProveedor, Proveedor } from "../../domain/aggregates/Proveedor";
import { OrdenDeCompra } from "../../domain/aggregates/OrdenDeCompra";
import { IOrdenCompraRepository } from "../../domain/repositories/IOrdenCompraRepository";
import { IProveedorRepository } from "../../domain/repositories/IProveedorRepository";

export class SolicitudInvalidaError extends Error {}

export type DatosNuevoProveedor = Omit<DatosProveedor, "activo" | "proveedorId"> & { proveedorId?: string };

/** Alta, edición y baja lógica de proveedores, y asignación a un borrador. */
export class ProveedoresHandler {
  constructor(
    private readonly proveedores: IProveedorRepository,
    private readonly ordenes: IOrdenCompraRepository
  ) {}

  public async registrar(datos: DatosNuevoProveedor): Promise<Proveedor> {
    const proveedor = this.validar(() => Proveedor.registrar(datos));
    if (await this.proveedores.findById(proveedor.getId())) {
      throw new SolicitudInvalidaError(`Ya existe el proveedor ${proveedor.getId()}`);
    }
    await this.proveedores.save(proveedor);
    return proveedor;
  }

  public async actualizar(id: string, cambios: Partial<DatosNuevoProveedor>): Promise<Proveedor> {
    const proveedor = await this.obtener(id);
    const { proveedorId: _ignorado, ...resto } = cambios;
    this.validar(() => proveedor.actualizar(resto));
    await this.proveedores.save(proveedor);
    return proveedor;
  }

  public async cambiarEstado(id: string, activo: boolean): Promise<Proveedor> {
    const proveedor = await this.obtener(id);
    if (activo) proveedor.activar(); else proveedor.desactivar();
    await this.proveedores.save(proveedor);
    return proveedor;
  }

  public async asignarAOrden(ordenId: string, proveedorId: string): Promise<OrdenDeCompra> {
    const orden = await this.ordenes.findById(ordenId);
    if (!orden) throw new SolicitudInvalidaError(`La orden ${ordenId} no existe`);
    const proveedor = await this.obtener(proveedorId);
    this.validar(() => {
      proveedor.exigirActivo();
      orden.asignarProveedor(proveedor.getId(), proveedor.getNombre());
    });
    await this.ordenes.save(orden);
    return orden;
  }

  private async obtener(id: string): Promise<Proveedor> {
    const proveedor = await this.proveedores.findById(id);
    if (!proveedor) throw new SolicitudInvalidaError(`El proveedor ${id} no existe`);
    return proveedor;
  }

  /** Las reglas del dominio lanzan Error; aquí se traducen a errores de solicitud. */
  private validar<T>(fn: () => T): T {
    try {
      return fn();
    } catch (err) {
      throw new SolicitudInvalidaError(err instanceof Error ? err.message : String(err));
    }
  }
}
