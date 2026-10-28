import { DynamoDBClient, PutItemCommand, GetItemCommand } from "@aws-sdk/client-dynamodb";
import { IIdempotenciaRepository } from "../../domain/repositories/IIdempotenciaRepository";
import { ClaveIdempotencia } from "../../domain/value-objects/ClaveIdempotencia";

export class DynamoDBIdempotenciaRepository implements IIdempotenciaRepository {
  private readonly tableName = "IdempotencyKeys";

  constructor(private readonly client: DynamoDBClient) {}

  public async registrarSiNoExiste(clave: ClaveIdempotencia, responsePayloadJson: string): Promise<boolean> {
    try {
      // Escritura atómica condicional: falla si la clave ya existe en DynamoDB
      await this.client.send(new PutItemCommand({
        TableName: this.tableName,
        Item: {
          idempotency_key: { S: clave.getValor() },
          response_payload: { S: responsePayloadJson },
          expires_at: { N: clave.getExpiresAt().toString() },
          created_at: { S: new Date().toISOString() }
        },
        ConditionExpression: "attribute_not_exists(idempotency_key)"
      }));

      return true; // Clave nueva aceptada
    } catch (err: unknown) {
      if (err && typeof err === "object" && (err as { name?: string }).name === "ConditionalCheckFailedException") {
        // La clave ya existía: petición duplicada detectada
        return false;
      }
      throw err;
    }
  }

  public async obtenerRespuestaPrevia(claveValor: string): Promise<string | null> {
    const res = await this.client.send(new GetItemCommand({
      TableName: this.tableName,
      Key: {
        idempotency_key: { S: claveValor }
      }
    }));

    if (res.Item && res.Item.response_payload && res.Item.response_payload.S) {
      return res.Item.response_payload.S;
    }
    return null;
  }
}
