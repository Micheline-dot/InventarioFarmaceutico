import { AttributeValue, DynamoDBClient, GetItemCommand, PutItemCommand, ScanCommand } from "@aws-sdk/client-dynamodb";
import { Proveedor } from "../../domain/aggregates/Proveedor";
import { IProveedorRepository } from "../../domain/repositories/IProveedorRepository";

export const TABLA_PROVEEDORES = "Proveedores";

export class DynamoDBProveedorRepository implements IProveedorRepository {
  constructor(private readonly client: DynamoDBClient) {}

  public async save(proveedor: Proveedor): Promise<void> {
    const d = proveedor.datos();
    const item: Record<string, AttributeValue> = {
      proveedor_id: { S: d.proveedorId },
      nombre: { S: d.nombre },
      nit: { S: d.nit },
      dias_entrega: { N: String(d.diasEntrega) },
      activo: { BOOL: d.activo }
    };
    if (d.contacto) item.contacto = { S: d.contacto };
    if (d.telefono) item.telefono = { S: d.telefono };
    if (d.email) item.email = { S: d.email };
    await this.client.send(new PutItemCommand({ TableName: TABLA_PROVEEDORES, Item: item }));
  }

  public async findById(id: string): Promise<Proveedor | null> {
    const res = await this.client.send(new GetItemCommand({
      TableName: TABLA_PROVEEDORES, Key: { proveedor_id: { S: id } }, ConsistentRead: true
    }));
    return res.Item ? aDominio(res.Item) : null;
  }

  public async findAll(): Promise<Proveedor[]> {
    const res = await this.client.send(new ScanCommand({ TableName: TABLA_PROVEEDORES }));
    return (res.Items ?? []).map(aDominio).sort((a, b) => a.getNombre().localeCompare(b.getNombre(), "es"));
  }
}

function aDominio(item: Record<string, any>): Proveedor {
  return Proveedor.rehidratar({
    proveedorId: item.proveedor_id.S,
    nombre: item.nombre?.S ?? "",
    nit: item.nit?.S ?? "",
    contacto: item.contacto?.S,
    telefono: item.telefono?.S,
    email: item.email?.S,
    diasEntrega: Number(item.dias_entrega?.N ?? 0),
    activo: item.activo?.BOOL ?? true
  });
}

/** Proveedores de demostración (datos ficticios), sembrados al crear la tabla. */
export const PROVEEDORES_SEMILLA = [
  { proveedorId: "PROV-DROGUERIA-CENTRAL", nombre: "Droguería Central Farmacéutica", nit: "1023456019",
    contacto: "Ana Rojas", telefono: "+591 3 3456789", email: "pedidos@drogueriacentral.test", diasEntrega: 2 },
  { proveedorId: "PROV-DISTRIBUIDORA-ANDINA", nombre: "Distribuidora Andina de Medicamentos", nit: "2098765012",
    contacto: "Luis Mamani", telefono: "+591 2 2789012", email: "ventas@andina.test", diasEntrega: 4 },
  { proveedorId: "PROV-FARMASUR", nombre: "FarmaSur Importaciones", nit: "3087654021",
    contacto: "Carla Vaca", telefono: "+591 3 3567890", email: "compras@farmasur.test", diasEntrega: 7 }
];
