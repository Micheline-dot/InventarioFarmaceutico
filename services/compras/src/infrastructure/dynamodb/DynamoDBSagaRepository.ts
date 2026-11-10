import { DynamoDBClient, GetItemCommand, PutItemCommand, ScanCommand } from "@aws-sdk/client-dynamodb";
import { marshall, unmarshall } from "@aws-sdk/util-dynamodb";
import { SagaVenta } from "../../domain/aggregates/SagaVenta";
import { ISagaVentaRepository } from "../../domain/repositories/ISagaVentaRepository";
import { EstadoSaga } from "../../domain/value-objects/EstadoSaga";

export const TABLA_SAGAS = "SagasVenta";

/**
 * Estado persistente de las sagas de venta. Clave primaria: venta_id, de modo
 * que localizar la saga de un evento es una lectura O(1) por clave.
 */
export class DynamoDBSagaRepository implements ISagaVentaRepository {
  constructor(private readonly client: DynamoDBClient) {}

  public async save(saga: SagaVenta): Promise<void> {
    await this.client.send(new PutItemCommand({
      TableName: TABLA_SAGAS,
      Item: marshall({
        venta_id: saga.getVentaId(),
        estado: saga.getEstado(),
        items: saga.getItems(),
        historial: saga.getHistorial(),
        productos_bajo_minimo: saga.getProductosBajoMinimo(),
        orden_reposicion_id: saga.getOrdenReposicionId(),
        motivo: saga.getMotivo(),
        creada_en: saga.getCreadaEn().toISOString(),
        actualizada_en: saga.getActualizadaEn().toISOString()
      }, { removeUndefinedValues: true })
    }));
  }

  public async findById(ventaId: string): Promise<SagaVenta | null> {
    const res = await this.client.send(new GetItemCommand({
      TableName: TABLA_SAGAS,
      Key: marshall({ venta_id: ventaId }),
      ConsistentRead: true
    }));
    return res.Item ? this.aDominio(unmarshall(res.Item)) : null;
  }

  public async findRecent(limite: number): Promise<SagaVenta[]> {
    const res = await this.client.send(new ScanCommand({ TableName: TABLA_SAGAS }));
    return (res.Items ?? [])
      .map(i => this.aDominio(unmarshall(i)))
      .sort((a, b) => b.getActualizadaEn().getTime() - a.getActualizadaEn().getTime())
      .slice(0, limite);
  }

  private aDominio(d: Record<string, any>): SagaVenta {
    return SagaVenta.rehidratar({
      ventaId: d.venta_id,
      estado: d.estado as EstadoSaga,
      items: d.items ?? [],
      historial: d.historial ?? [],
      productosBajoMinimo: d.productos_bajo_minimo ?? [],
      ordenReposicionId: d.orden_reposicion_id,
      motivo: d.motivo,
      creadaEn: new Date(d.creada_en),
      actualizadaEn: new Date(d.actualizada_en)
    });
  }
}
