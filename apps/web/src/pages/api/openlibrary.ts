import type { APIRoute } from "astro";
import { estimateGuideCostUsd, jsonResponse } from "../../lib/cloudflare.ts";

export const prerender = false;

interface OpenLibraryDoc {
  key?: string;
  title?: string;
  author_name?: string[];
  first_publish_year?: number;
  number_of_pages_median?: number;
  edition_count?: number;
}

export const GET: APIRoute = async ({ url }) => {
  const q = (url.searchParams.get("q") ?? "").trim();
  if (q.length < 2) {
    return jsonResponse({ results: [] });
  }

  const endpoint = new URL("https://openlibrary.org/search.json");
  endpoint.searchParams.set("q", q);
  endpoint.searchParams.set("limit", "8");
  endpoint.searchParams.set(
    "fields",
    "key,title,author_name,first_publish_year,number_of_pages_median,edition_count",
  );

  try {
    const res = await fetch(endpoint.toString(), {
      headers: {
        "User-Agent": "Marginalia/1.0 (https://marginalia.deimos.studio)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(6000),
    });

    if (!res.ok) {
      return jsonResponse({ error: `Open Library returned HTTP ${res.status}`, results: [] }, 502);
    }

    const payload = (await res.json()) as { docs?: OpenLibraryDoc[] };
    const results = (payload.docs ?? [])
      .filter((d) => d.title && d.key)
      .map((d) => {
        const pages =
          typeof d.number_of_pages_median === "number" && d.number_of_pages_median > 20
            ? d.number_of_pages_median
            : null;
        const estimatedWords = pages ? pages * 280 : null;
        return {
          openlibraryKey: d.key!,
          title: d.title!,
          author: d.author_name?.[0] ?? "Unknown Author",
          firstPublishYear: d.first_publish_year ?? null,
          medianPages: pages,
          estimatedWords,
          estimatedCostUsd: estimateGuideCostUsd(estimatedWords),
        };
      });

    return jsonResponse(
      { results },
      200,
      { "Cache-Control": "public, max-age=300" },
    );
  } catch (err) {
    return jsonResponse(
      {
        error: err instanceof Error ? err.message : "Open Library lookup failed",
        results: [],
      },
      502,
    );
  }
};
