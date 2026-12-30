import type { APIRoute } from "astro";
import { renderGuideEpub } from "@marginalia/pipeline/epub";
import { loadAllBooks, loadBookBySlug } from "../../../lib/guides.ts";

export function getStaticPaths() {
  return loadAllBooks().map(({ entry }) => ({
    params: { slug: entry.slug },
  }));
}

export const GET: APIRoute = async ({ params }) => {
  const slug = params.slug;
  const loaded = slug ? loadBookBySlug(slug) : null;
  if (!loaded) {
    return new Response("Guide not found", { status: 404 });
  }

  const epubBuffer = await renderGuideEpub(loaded.guide);
  const bytes = new Uint8Array(epubBuffer);

  return new Response(bytes, {
    status: 200,
    headers: {
      "Content-Type": "application/epub+zip",
      "Content-Disposition": `attachment; filename="${loaded.entry.slug}-${loaded.revision.pipelineVersion}-study-guide.epub"`,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
};
