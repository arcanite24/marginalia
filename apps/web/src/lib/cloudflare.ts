export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatement;
}

export interface R2ObjectBodyLike {
  body: ReadableStream;
  httpMetadata?: { contentType?: string };
}

export interface R2BucketLike {
  get(key: string): Promise<R2ObjectBodyLike | null>;
}

export function getD1(locals: App.Locals): D1DatabaseLike | null {
  return locals.runtime?.env?.DB ?? null;
}

export function getGuidesBucket(locals: App.Locals): R2BucketLike | null {
  return locals.runtime?.env?.GUIDES_BUCKET ?? null;
}

/**
 * Transparent v2.1 balanced preset estimate from estimated word count.
 * Grounded in Mistborn (210k words: ~$1.50 to $1.90 standard hot-cache)
 * and Fires of December (110k words: ~$0.80 to $1.05).
 */
export function estimateGuideCostUsd(estimatedWords: number | null | undefined): number {
  const words = estimatedWords && estimatedWords > 0 ? estimatedWords : 110_000;
  const raw = (words / 100_000) * 0.88;
  return Math.max(0.45, Math.round(raw * 100) / 100);
}

export async function computeVoterHash(request: Request): Promise<string> {
  const ip =
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "local-dev";
  const ua = request.headers.get("user-agent") ?? "unknown";
  const data = new TextEncoder().encode(`marginalia-vote-v1:${ip}:${ua}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
}

export function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}
