import type { APIRoute } from "astro";
import catalog from "../../../../../../seed/catalog.json";
import { getGuidesBucket } from "../../../lib/cloudflare.ts";

export const prerender = false;

const SAFE_SLUG_RE = /^[a-z0-9-]+$/;

export const GET: APIRoute = async ({ params, locals, redirect }) => {
  const slug = params.slug ?? "";
  if (!SAFE_SLUG_RE.test(slug)) {
    return new Response("Invalid book slug.", { status: 400 });
  }

  const entry = catalog.find((item) => item.slug === slug);
  if (!entry) {
    return new Response("Guide not found.", { status: 404 });
  }

  const bucket = getGuidesBucket(locals);
  if (bucket) {
    const version = entry.revision?.pipelineVersion ?? "v2.2";
    const key = `guides/${entry.slug}/${version}/guide.epub`;
    const obj = await bucket.get(key);
    if (obj) {
      return new Response(obj.body, {
        status: 200,
        headers: {
          "Content-Type": obj.httpMetadata?.contentType ?? "application/epub+zip",
          "Content-Disposition": `attachment; filename="${entry.slug}-${version}-illustrated-study-guide.epub"`,
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      });
    }
  }

  return redirect(`/books/${entry.slug}/download.epub`, 302);
};
