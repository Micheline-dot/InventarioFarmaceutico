import { DynamoDBClient, PutItemCommand, GetItemCommand, ScanCommand, AttributeValue } from "@aws-sdk/client-dynamodb";
import { IOrdenCompraRepository } from "../../domain/repositories/IOrdenCompraRepository";
import { OrdenDeCompra, IDetalleOrden } from "../../domain/aggregates/OrdenDeCompra";
import { estadoOrdenDesde } from "../../domain/value-objects/EstadoOrden";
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

    const opcionales: Record<string, AttributeValue> = {};
    const agregar = (clave: string, valor?: string) => { if (valor) opcionales[clave] = { S: valor }; };
    agregar("venta_origen_id", orden.getVentaOrigenId());
    agregar("motivo_anulacion", orden.getMotivoAnulacion());
    agregar("confirmacion_proveedor", orden.getConfirmacionProveedor());
    agregar("ultimo_error", orden.getUltimoError());
    agregar("fecha_recepcion", orden.getFechaRecepcion()?.toISOString());
    if (orden.getLotesRecibidos().length > 0) {
      opcionales.lotes_recibidos = { S: JSON.stringify(orden.getLotesRecibidos()) };
    }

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
        ...opcionales
      }
    }));
  }

  public async findById(id: string): Promise<OrdenDeCompra | null> {
    const res = await this.client.send(new GetItemCommand({
      TableName: this.tableName,
      Key: { orden_id: { S: id } },
      ConsistentRead: true
    }));
    return res.Item ? this.mapToDomain(res.Item) : null;
  }

  public async findRecent(dias: number = 7): Promise<OrdenDeCompra[]> {
    const all = await this.findAll();
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - dias);
    return all.filter(o => o.getFechaEmision() >= cutoff);
  }

  public async findAll(): Promise<OrdenDeCompra[]> {
    const res = await this.client.send(new ScanCommand({ TableName: this.tableName }));
    return (res.Items ?? [])
      .map(item => this.mapToDomain(item))
      .sort((a, b) => b.getFechaEmision().getTime() - a.getFechaEmision().getTime());
  }

  private mapToDomain(item: Record<string, any>): OrdenDeCompra {
    const detalles: IDetalleOrden[] = [];
    for (const d of item.detalles?.L ?? []) {
      if (d.M) {
        detalles.push({
          productoId: d.M.producto_id.S || "",
          cantidad: new Cantidad(parseInt(d.M.cantidad.N || "1", 10)),
          costoUnitario: new PrecioUnitario(parseFloat(d.M.costo_unitario.N || "0"))
        });
      }
    }

    return OrdenDeCompra.rehidratar({
      ordenId: item.orden_id.S || "",
      proveedorId: item.proveedor_id.S || "",
      proveedorNombre: item.proveedor_nombre?.S || "Proveedor Desconocido",
      estado: estadoOrdenDesde(item.estado?.S),
      detalles,
      fechaEmision: item.fecha_emision?.S ? new Date(item.fecha_emision.S) : new Date(),
      ventaOrigenId: item.venta_origen_id?.S,
      // motivo_cancelacion: nombre usado por versiones anteriores.
      motivoAnulacion: item.motivo_anulacion?.S ?? item.motivo_cancelacion?.S,
      confirmacionProveedor: item.confirmacion_proveedor?.S,
      ultimoError: item.ultimo_error?.S,
      fechaRecepcion: item.fecha_recepcion?.S ? new Date(item.fecha_recepcion.S) : undefined,
      lotesRecibidos: item.lotes_recibidos?.S ? JSON.parse(item.lotes_recibidos.S) : undefined
    });
  }
}
