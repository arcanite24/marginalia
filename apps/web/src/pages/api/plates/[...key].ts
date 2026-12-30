import type { APIRoute } from "astro";
import { getGuidesBucket } from "../../../lib/cloudflare.ts";

export const prerender = false;

const SAFE_PLATE_KEY_RE = /^guides\/[a-z0-9-]+\/[a-z0-9.-]+\/plates\/[a-z0-9._-]+\.(?:webp|png|jpe?g|avif)$/i;

function contentTypeForKey(key: string): string {
  if (key.endsWith(".webp")) return "image/webp";
  if (key.endsWith(".avif")) return "image/avif";
  if (key.endsWith(".png")) return "image/png";
  return "image/jpeg";
}

export const GET: APIRoute = async ({ params, locals }) => {
  const rawKey = (params.key ?? "").replace(/^\/+/, "");
  if (!SAFE_PLATE_KEY_RE.test(rawKey)) {
    return new Response("Invalid plate key.", { status: 400 });
  }

  const bucket = getGuidesBucket(locals);
  if (!bucket) {
    return new Response("R2 bucket unavailable in local preview.", { status: 404 });
  }

  const obj = await bucket.get(rawKey);
  if (!obj) {
    return new Response("Plate not found.", { status: 404 });
  }

  return new Response(obj.body, {
    status: 200,
    headers: {
      "Content-Type": obj.httpMetadata?.contentType ?? contentTypeForKey(rawKey),
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
};
