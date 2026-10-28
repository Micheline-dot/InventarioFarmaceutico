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

export class CrearOrdenCompraHandler {
  constructor(private readonly ordenRepo: IOrdenCompraRepository) {}

  public async execute(dto: ICrearOrdenDTO): Promise<OrdenDeCompra> {
    const ordenId = `ORD-${uuidv4().substring(0, 8).toUpperCase()}`;
    const orden = new OrdenDeCompra(
      ordenId,
      dto.proveedorId,
      dto.proveedorNombre
    );

    for (const d of dto.detalles) {
      orden.agregarDetalle(
        d.productoId,
        new Cantidad(d.cantidad),
        new PrecioUnitario(d.costoUnitario)
      );
    }

    orden.aprobar();
    await this.ordenRepo.save(orden);
    return orden;
  }
}
