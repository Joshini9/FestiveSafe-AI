import type { APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { getRepository } from "../repositories/index.js";
import { jsonResponse } from "./http.js";

export async function handler(): Promise<APIGatewayProxyStructuredResultV2> {
  const repo = getRepository();
  return jsonResponse(200, {
    status: "ok",
    service: "festivesafe-api",
    persistenceMode: repo.mode,
    region: process.env.AWS_REGION ?? "ap-south-1",
    timestamp: new Date().toISOString(),
  });
}
