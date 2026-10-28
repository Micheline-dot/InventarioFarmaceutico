// Script de inicialización de DynamoDB Local para Compras
const { 
  DynamoDBClient, 
  CreateTableCommand, 
  UpdateTimeToLiveCommand, 
  PutItemCommand 
} = require("@aws-sdk/client-dynamodb");

const client = new DynamoDBClient({
  region: "us-east-1",
  endpoint: process.env.DYNAMODB_ENDPOINT || "http://localhost:8000",
  credentials: {
    accessKeyId: "dummyKeyId",
    secretAccessKey: "dummySecretKey"
  }
});

async function initDynamo() {
  console.log("Inicializando tablas en DynamoDB Local...");

  // 1. Tabla IdempotencyKeys
  try {
    await client.send(new CreateTableCommand({
      TableName: "IdempotencyKeys",
      KeySchema: [
        { AttributeName: "idempotency_key", KeyType: "HASH" }
      ],
      AttributeDefinitions: [
        { AttributeName: "idempotency_key", AttributeType: "S" }
      ],
      BillingMode: "PAY_PER_REQUEST"
    }));
    console.log("Tabla IdempotencyKeys creada.");

    // Configuración de TTL
    await client.send(new UpdateTimeToLiveCommand({
      TableName: "IdempotencyKeys",
      TimeToLiveSpecification: {
        Enabled: true,
        AttributeName: "expires_at"
      }
    }));
    console.log("TTL configurado en IdempotencyKeys (atributo expires_at).");
  } catch (err) {
    if (err.name === "ResourceInUseException") {
      console.log("La tabla IdempotencyKeys ya existe.");
    } else {
      console.error("Error creando IdempotencyKeys:", err);
    }
  }

  // 2. Tabla OrdenesCompra
  try {
    await client.send(new CreateTableCommand({
      TableName: "OrdenesCompra",
      KeySchema: [
        { AttributeName: "orden_id", KeyType: "HASH" }
      ],
      AttributeDefinitions: [
        { AttributeName: "orden_id", AttributeType: "S" }
      ],
      BillingMode: "PAY_PER_REQUEST"
    }));
    console.log("Tabla OrdenesCompra creada.");

    // Insertar órdenes de prueba
    await client.send(new PutItemCommand({
      TableName: "OrdenesCompra",
      Item: {
        orden_id: { S: "ORD-2026-0001" },
        proveedor_id: { S: "PROV-DROGUERIA-CENTRAL" },
        proveedor_nombre: { S: "Droguería Central Farmacéutica" },
        estado: { S: "APROBADA" },
        monto_total: { N: "450.00" },
        fecha_emision: { S: "2026-10-17T09:00:00Z" },
        detalles: {
          L: [
            {
              M: {
                producto_id: { S: "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11" },
                cantidad: { N: "100" },
                costo_unitario: { N: "2.50" }
              }
            },
            {
              M: {
                producto_id: { S: "b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22" },
                cantidad: { N: "50" },
                costo_unitario: { N: "4.00" }
              }
            }
          ]
        }
      }
    }));
    console.log("Orden de compra semilla insertada.");
  } catch (err) {
    if (err.name === "ResourceInUseException") {
      console.log("La tabla OrdenesCompra ya existe.");
    } else {
      console.error("Error creando OrdenesCompra:", err);
    }
  }
}

if (require.main === module) {
  initDynamo().then(() => {
    console.log("DynamoDB Local configurado exitosamente.");
    process.exit(0);
  }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { initDynamo, client };
