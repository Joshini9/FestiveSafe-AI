import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";
import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import { MAX_JSON_BODY_BYTES, MAX_UPLOAD_BYTES } from "./domain/validation.js";
import { handler as authHandler } from "./handlers/auth.js";
import { handler as eventsHandler } from "./handlers/events.js";
import { handler as healthHandler } from "./handlers/health.js";
import { handler as incidentsHandler } from "./handlers/incidents.js";
import { handler as publicHandler } from "./handlers/public.js";
import { handler as respondersHandler } from "./handlers/responders.js";

const PORT = Number(process.env.PORT || 3001);
const LOCAL_UPLOADS_DIR = path.resolve(process.cwd(), ".local-data", "uploads");

function readRequestBody(req: http.IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("PAYLOAD_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sendResult(
  res: http.ServerResponse,
  result: APIGatewayProxyStructuredResultV2
): void {
  const statusCode = result.statusCode ?? 200;
  const headers: Record<string, string> = {};
  if (result.headers) {
    for (const [k, v] of Object.entries(result.headers)) {
      if (v !== undefined) headers[k] = String(v);
    }
  }
  res.writeHead(statusCode, headers);
  res.end(result.body ?? "");
}

function toApiGatewayEvent(
  req: http.IncomingMessage,
  urlObj: URL,
  bodyStr: string
): APIGatewayProxyEventV2 {
  const queryStringParameters: Record<string, string> = {};
  urlObj.searchParams.forEach((value, key) => {
    queryStringParameters[key] = value;
  });

  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v === "string") headers[k] = v;
  }

  return {
    version: "2.0",
    routeKey: `${req.method ?? "GET"} ${urlObj.pathname}`,
    rawPath: urlObj.pathname,
    rawQueryString: urlObj.search.replace(/^\?/, ""),
    headers,
    queryStringParameters:
      Object.keys(queryStringParameters).length > 0
        ? queryStringParameters
        : undefined,
    requestContext: {
      accountId: "local",
      apiId: "local",
      domainName: "localhost",
      domainPrefix: "localhost",
      http: {
        method: req.method ?? "GET",
        path: urlObj.pathname,
        protocol: "HTTP/1.1",
        sourceIp: "127.0.0.1",
        userAgent: headers["user-agent"] ?? "",
      },
      requestId: `local-${Date.now()}`,
      routeKey: `${req.method ?? "GET"} ${urlObj.pathname}`,
      stage: "$default",
      time: new Date().toISOString(),
      timeEpoch: Date.now(),
    },
    body: bodyStr,
    isBase64Encoded: false,
  };
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const method = (req.method ?? "GET").toUpperCase();

  // CORS preflight
  if (method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "authorization,content-type",
      "access-control-allow-methods": "GET,POST,PATCH,PUT,OPTIONS",
    });
    res.end();
    return;
  }

  // Local dev image upload & preview routes
  if (urlObj.pathname.startsWith("/local-uploads/")) {
    const encodedKey = urlObj.pathname.slice("/local-uploads/".length);
    const safeKey = decodeURIComponent(encodedKey).replace(/[^a-zA-Z0-9/_\-.]/g, "");
    const targetPath = path.resolve(LOCAL_UPLOADS_DIR, safeKey);
    if (!targetPath.startsWith(LOCAL_UPLOADS_DIR + path.sep)) {
      res.writeHead(400);
      res.end("Invalid key");
      return;
    }

    if (method === "PUT") {
      try {
        const buf = await readRequestBody(req, MAX_UPLOAD_BYTES);
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, buf);
        res.writeHead(200, { "access-control-allow-origin": "*" });
        res.end("OK");
      } catch {
        res.writeHead(413, { "access-control-allow-origin": "*" });
        res.end("File too large");
      }
      return;
    }

    if (method === "GET") {
      if (!fs.existsSync(targetPath)) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(targetPath).toLowerCase();
      const mime =
        ext === ".png"
          ? "image/png"
          : ext === ".webp"
            ? "image/webp"
            : "image/jpeg";
      res.writeHead(200, {
        "content-type": mime,
        "access-control-allow-origin": "*",
      });
      fs.createReadStream(targetPath).pipe(res);
      return;
    }
  }

  let bodyStr = "";
  try {
    const buf = await readRequestBody(req, MAX_JSON_BODY_BYTES + 1024);
    bodyStr = buf.toString("utf8");
  } catch {
    res.writeHead(413, {
      "content-type": "application/json",
      "access-control-allow-origin": "*",
    });
    res.end(
      JSON.stringify({
        error: { code: "PAYLOAD_TOO_LARGE", message: "Request body too large" },
      })
    );
    return;
  }

  const event = toApiGatewayEvent(req, urlObj, bodyStr);

  if (urlObj.pathname === "/health") {
    sendResult(res, await healthHandler());
    return;
  }

  if (urlObj.pathname.startsWith("/auth/")) {
    sendResult(res, await authHandler(event));
    return;
  }

  if (urlObj.pathname.startsWith("/public/")) {
    sendResult(res, await publicHandler(event));
    return;
  }

  if (
    urlObj.pathname.match(/^\/events\/[^/]+\/responders$/) ||
    urlObj.pathname.startsWith("/responders/") ||
    urlObj.pathname.startsWith("/assignments/")
  ) {
    sendResult(res, await respondersHandler(event));
    return;
  }

  if (
    urlObj.pathname.match(/^\/events\/[^/]+\/(incidents|audit)$/) ||
    urlObj.pathname.startsWith("/incidents/")
  ) {
    sendResult(res, await incidentsHandler(event));
    return;
  }

  if (urlObj.pathname === "/events" || urlObj.pathname.startsWith("/events/")) {
    sendResult(res, await eventsHandler(event));
    return;
  }

  res.writeHead(404, {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
  });
  res.end(JSON.stringify({ error: { code: "NOT_FOUND", message: "Not found" } }));
});

server.listen(PORT, () => {
  console.log(
    `[festivesafe-backend] Local dev server listening on http://localhost:${PORT} (PERSISTENCE_MODE=${process.env.PERSISTENCE_MODE || "local"})`
  );
});
