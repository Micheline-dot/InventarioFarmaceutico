import { DynamoDBClient, PutItemCommand, GetItemCommand, ScanCommand } from "@aws-sdk/client-dynamodb";
import { IOrdenCompraRepository } from "../../domain/repositories/IOrdenCompraRepository";
import { OrdenDeCompra, IDetalleOrden } from "../../domain/aggregates/OrdenDeCompra";
import { EstadoOrden } from "../../domain/value-objects/EstadoOrden";
import { Cantidad } from "../../domain/value-objects/Cantidad";
import { PrecioUnitario } from "../../domain/value-objects/PrecioUnitario";

export class DynamoDBOrdenRepository implements IOrdenCompraRepository {
  private readonly tableName = "OrdenesCompra";

  constructor(private readonly client: DynamoDBClient) {}

  public async save(orden: OrdenDeCompra): Promise<void> {
    const detallesList = orden.getDetalles().map(d => ({
      M: {
        producto_id: { S: d.productoId },
        cantidad: { N: d.cantidad.toString() },
        costo_unitario: { N: d.costoUnitario.toString() }
      }
    }));

    await this.client.send(new PutItemCommand({
      TableName: this.tableName,
      Item: {
        orden_id: { S: orden.getOrdenId() },
        proveedor_id: { S: orden.getProveedorId() },
        proveedor_nombre: { S: orden.getProveedorNombre() },
        estado: { S: orden.getEstado() },
        monto_total: { N: orden.calcularMontoTotal().toString() },
        fecha_emision: { S: orden.getFechaEmision().toISOString() },
        detalles: { L: detallesList },
        ...(orden.getMotivoCancelacion() ? { motivo_cancelacion: { S: orden.getMotivoCancelacion()! } } : {})
      }
    }));
  }

  public async findById(id: string): Promise<OrdenDeCompra | null> {
    const res = await this.client.send(new GetItemCommand({
      TableName: this.tableName,
      Key: {
        orden_id: { S: id }
      }
    }));

    if (!res.Item) return null;
    return this.mapToDomain(res.Item);
  }

  public async findRecent(dias: number = 7): Promise<OrdenDeCompra[]> {
    const all = await this.findAll();
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - dias);
    return all.filter(o => o.getFechaEmision() >= cutoff);
  }

  public async findAll(): Promise<OrdenDeCompra[]> {
    const res = await this.client.send(new ScanCommand({
      TableName: this.tableName
    }));

    if (!res.Items) return [];
    return res.Items.map(item => this.mapToDomain(item));
  }

  private mapToDomain(item: Record<string, any>): OrdenDeCompra {
    const detalles: IDetalleOrden[] = [];
    if (item.detalles && item.detalles.L) {
      for (const d of item.detalles.L) {
        if (d.M) {
          detalles.push({
            productoId: d.M.producto_id.S || "",
            cantidad: new Cantidad(parseInt(d.M.cantidad.N || "1", 10)),
            costoUnitario: new PrecioUnitario(parseFloat(d.M.costo_unitario.N || "0"))
          });
        }
      }
    }

    return new OrdenDeCompra(
      item.orden_id.S || "",
      item.proveedor_id.S || "",
      item.proveedor_nombre?.S || "Proveedor Desconocido",
      (item.estado.S as EstadoOrden) || EstadoOrden.SOLICITADA,
      detalles,
      item.fecha_emision?.S ? new Date(item.fecha_emision.S) : new Date(),
      item.motivo_cancelacion?.S
    );
  }
}
