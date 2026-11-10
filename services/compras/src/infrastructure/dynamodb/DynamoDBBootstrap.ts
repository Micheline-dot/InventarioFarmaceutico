import {
  CreateTableCommand,
  DynamoDBClient,
  DescribeTableCommand,
  UpdateTimeToLiveCommand
} from "@aws-sdk/client-dynamodb";
import { Proveedor } from "../../domain/aggregates/Proveedor";
import { DynamoDBProveedorRepository, PROVEEDORES_SEMILLA, TABLA_PROVEEDORES } from "./DynamoDBProveedorRepository";

/**
 * Crea las tablas que Compras necesita si todavía no existen.
 *
 * DynamoDB Local arranca vacío y pierde el esquema cuando se recrea su volumen,
 * así que el servicio se encarga de su propio esquema en lugar de depender de
 * que alguien ejecute a mano infra/seed/init-dynamo.js. Es idempotente: si la
 * tabla ya está, no hace nada.
 */

const TABLA_IDEMPOTENCIA = "IdempotencyKeys";
const TABLA_ORDENES = "OrdenesCompra";
const TABLA_SAGAS = "SagasVenta";

async function existeTabla(client: DynamoDBClient, nombre: string): Promise<boolean> {
  try {
    await client.send(new DescribeTableCommand({ TableName: nombre }));
    return true;
  } catch (err: unknown) {
    if (err && typeof err === "object" && (err as { name?: string }).name === "ResourceNotFoundException") {
      return false;
    }
    throw err;
  }
}

async function crearTablaIdempotencia(client: DynamoDBClient): Promise<void> {
  await client.send(new CreateTableCommand({
    TableName: TABLA_IDEMPOTENCIA,
    KeySchema: [{ AttributeName: "idempotency_key", KeyType: "HASH" }],
    AttributeDefinitions: [{ AttributeName: "idempotency_key", AttributeType: "S" }],
    BillingMode: "PAY_PER_REQUEST"
  }));

  // El TTL es la razón por la que se eligió DynamoDB para idempotencia:
  // las claves caducan solas y la tabla no crece sin límite.
  await client.send(new UpdateTimeToLiveCommand({
    TableName: TABLA_IDEMPOTENCIA,
    TimeToLiveSpecification: { Enabled: true, AttributeName: "expires_at" }
  }));

  console.log(`[Compras] Tabla ${TABLA_IDEMPOTENCIA} creada con TTL en 'expires_at'.`);
}

async function crearTablaOrdenes(client: DynamoDBClient): Promise<void> {
  await client.send(new CreateTableCommand({
    TableName: TABLA_ORDENES,
    KeySchema: [{ AttributeName: "orden_id", KeyType: "HASH" }],
    AttributeDefinitions: [{ AttributeName: "orden_id", AttributeType: "S" }],
    BillingMode: "PAY_PER_REQUEST"
  }));

  console.log(`[Compras] Tabla ${TABLA_ORDENES} creada.`);
}

async function crearTablaSagas(client: DynamoDBClient): Promise<void> {
  await client.send(new CreateTableCommand({
    TableName: TABLA_SAGAS,
    KeySchema: [{ AttributeName: "venta_id", KeyType: "HASH" }],
    AttributeDefinitions: [{ AttributeName: "venta_id", AttributeType: "S" }],
    BillingMode: "PAY_PER_REQUEST"
  }));

  console.log(`[Compras] Tabla ${TABLA_SAGAS} creada.`);
}

async function crearTablaProveedores(client: DynamoDBClient): Promise<void> {
  await client.send(new CreateTableCommand({
    TableName: TABLA_PROVEEDORES,
    KeySchema: [{ AttributeName: "proveedor_id", KeyType: "HASH" }],
    AttributeDefinitions: [{ AttributeName: "proveedor_id", AttributeType: "S" }],
    BillingMode: "PAY_PER_REQUEST"
  }));
  // Datos de demostración: la tabla recién creada arranca con tres droguerías.
  const repo = new DynamoDBProveedorRepository(client);
  for (const datos of PROVEEDORES_SEMILLA) await repo.save(Proveedor.registrar(datos));
  console.log(`[Compras] Tabla ${TABLA_PROVEEDORES} creada con ${PROVEEDORES_SEMILLA.length} proveedores de demostración.`);
}

export async function asegurarEsquemaDynamoDB(client: DynamoDBClient): Promise<void> {
  if (!await existeTabla(client, TABLA_IDEMPOTENCIA)) {
    await crearTablaIdempotencia(client);
  }
  if (!await existeTabla(client, TABLA_ORDENES)) {
    await crearTablaOrdenes(client);
  }
  if (!await existeTabla(client, TABLA_SAGAS)) {
    await crearTablaSagas(client);
  }
  if (!await existeTabla(client, TABLA_PROVEEDORES)) {
    await crearTablaProveedores(client);
  }
  console.log("[Compras] Esquema de DynamoDB verificado.");
}
