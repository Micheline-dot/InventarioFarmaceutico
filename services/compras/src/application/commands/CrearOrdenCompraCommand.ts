import { Cantidad } from "../../domain/value-objects/Cantidad";
import { PrecioUnitario } from "../../domain/value-objects/PrecioUnitario";
import { OrdenDeCompra } from "../../domain/aggregates/OrdenDeCompra";
import { IOrdenCompraRepository } from "../../domain/repositories/IOrdenCompraRepository";
import { v4 as uuidv4 } from "uuid";

export interface ICrearOrdenDTO {
  proveedorId: string;
  proveedorNombre: string;
  detalles: Array<{
    productoId: string;
    cantidad: number;
    costoUnitario: number;
  }>;
}

/**
 * Orden manual: nace como BORRADOR, igual que las automáticas. Se envía al
 * proveedor solo cuando el responsable la aprueba (AprobarOrdenCompraHandler).
 */
export class CrearOrdenCompraHandler {
  constructor(private readonly ordenRepo: IOrdenCompraRepository) {}

  public async execute(dto: ICrearOrdenDTO): Promise<OrdenDeCompra> {
    if (!dto.detalles?.length) throw new Error("La orden necesita al menos un detalle");
    const orden = OrdenDeCompra.crearBorrador({
      ordenId: `ORD-${uuidv4().substring(0, 8).toUpperCase()}`,
      proveedorId: dto.proveedorId,
      proveedorNombre: dto.proveedorNombre
    });
    for (const d of dto.detalles) {
      orden.agregarDetalle(d.productoId, new Cantidad(d.cantidad), new PrecioUnitario(d.costoUnitario));
    }
    await this.ordenRepo.save(orden);
    return orden;
  }
}
