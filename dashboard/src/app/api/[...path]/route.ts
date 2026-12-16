import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HOP_BY_HOP_REQ_HEADERS = new Set([
  "host",
  "connection",
  "content-length",
  "transfer-encoding",
  "accept-encoding",
]);

const HOP_BY_HOP_RES_HEADERS = new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "content-encoding",
]);

function getUpstreamBase(): string {
  const internal = (process.env.TIO_INTERNAL_API_URL || "").trim().replace(/\/$/, "");
  if (internal) {
    return internal;
  }
  const port = (process.env.TIO_API_PORT || process.env.NEXT_PUBLIC_API_PORT || "8010").trim();
  return `http://127.0.0.1:${port}`;
}

async function proxyRequest(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
): Promise<Response> {
  const { path } = await context.params;
  const upstreamBase = getUpstreamBase();
  const joinedPath = (path || []).map((seg) => encodeURIComponent(seg)).join("/");
  const targetUrl = `${upstreamBase}/api/${joinedPath}${req.nextUrl.search || ""}`;

  const headers = new Headers();
  req.headers.forEach((value, key) => {
    if (!HOP_BY_HOP_REQ_HEADERS.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  });

  let body: ArrayBuffer | undefined;
  if (req.method !== "GET" && req.method !== "HEAD") {
    const rawBody = await req.arrayBuffer();
    if (rawBody.byteLength > 0) {
      body = rawBody;
    }
  }

  try {
    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers,
      body,
      cache: "no-store",
      redirect: "manual",
      signal: req.signal,
    });

    const resHeaders = new Headers();
    upstream.headers.forEach((value, key) => {
      if (!HOP_BY_HOP_RES_HEADERS.has(key.toLowerCase())) {
        resHeaders.set(key, value);
      }
    });

    const contentType = (upstream.headers.get("content-type") || "").toLowerCase();
    if (contentType.includes("text/event-stream")) {
      resHeaders.set("Cache-Control", "no-cache, no-transform");
      resHeaders.set("Connection", "keep-alive");
      resHeaders.set("X-Accel-Buffering", "no");
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: resHeaders,
    });
  } catch (err) {
    if (req.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
      return new Response(null, { status: 499 });
    }
    const detail = err instanceof Error ? err.message : "network error";
    return Response.json(
      {
        detail: `Backend Agent Tio tidak dapat dijangkau di ${upstreamBase} (${detail})`,
      },
      { status: 502 }
    );
  }
}

export const GET = proxyRequest;
export const POST = proxyRequest;
export const PUT = proxyRequest;
export const PATCH = proxyRequest;
export const DELETE = proxyRequest;
export const OPTIONS = proxyRequest;
