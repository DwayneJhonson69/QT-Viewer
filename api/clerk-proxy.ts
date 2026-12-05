import type { IncomingMessage, ServerResponse } from "node:http";

const CLERK_FAPI_ORIGIN = "https://frontend-api.clerk.dev";
const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "content-length",
  "host",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

function readRequestBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer | string) => {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function firstHeaderValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const secretKey = process.env.CLERK_SECRET_KEY?.trim();
  if (!secretKey) {
    res.statusCode = 500;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "CLERK_SECRET_KEY is not configured." }));
    return;
  }

  const host = firstHeaderValue(req.headers["x-forwarded-host"]) || firstHeaderValue(req.headers.host) || "twixies.vercel.app";
  const proto = firstHeaderValue(req.headers["x-forwarded-proto"]) || "https";
  const incomingUrl = new URL(req.url || "/", `${proto}://${host}`);
  const clerkPath = incomingUrl.searchParams.get("__clerk_path") ?? "";
  incomingUrl.searchParams.delete("__clerk_path");

  const cleanPath = clerkPath.replace(/^\/+/, "");
  const targetUrl = `${CLERK_FAPI_ORIGIN}/${cleanPath}${incomingUrl.search}`;

  const forwardHeaders = new Headers();
  for (const [key, rawValue] of Object.entries(req.headers)) {
    if (rawValue === undefined || HOP_BY_HOP_HEADERS.has(key.toLowerCase())) continue;
    if (Array.isArray(rawValue)) {
      for (const item of rawValue) forwardHeaders.append(key, item);
    } else {
      forwardHeaders.set(key, rawValue);
    }
  }

  forwardHeaders.set("Clerk-Proxy-Url", `${proto}://${host}/__clerk`);
  forwardHeaders.set("Clerk-Secret-Key", secretKey);
  const clientIp = firstHeaderValue(req.headers["x-forwarded-for"]) || req.socket?.remoteAddress || "";
  if (clientIp) {
    forwardHeaders.set("X-Forwarded-For", clientIp);
  }

  const method = (req.method || "GET").toUpperCase();
  const body = method === "GET" || method === "HEAD" ? undefined : await readRequestBody(req);

  const upstream = await fetch(targetUrl, {
    method,
    headers: forwardHeaders,
    body: body ? new Uint8Array(body) : undefined,
    redirect: "manual",
  });

  res.statusCode = upstream.status;
  upstream.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower === "set-cookie" || lower === "content-encoding" || lower === "content-length") return;
    res.setHeader(key, value);
  });

  const setCookies = typeof upstream.headers.getSetCookie === "function" ? upstream.headers.getSetCookie() : [];
  if (setCookies.length > 0) {
    res.setHeader("set-cookie", setCookies);
  }

  const payload = Buffer.from(await upstream.arrayBuffer());
  res.end(payload);
}
