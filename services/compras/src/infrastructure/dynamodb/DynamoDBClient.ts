import { DynamoDBClient } from "@aws-sdk/client-dynamodb";

export function getDynamoDBClient(): DynamoDBClient {
  const endpoint = process.env.DYNAMODB_ENDPOINT || "http://localhost:8000";
  const region = process.env.AWS_REGION || "us-east-1";

  return new DynamoDBClient({
    region,
    endpoint,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID || "dummyKeyId",
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "dummySecretKey"
    }
  });
}
