import type { APIRoute } from "astro";
import { z } from "zod";
import { getD1, jsonResponse } from "../../lib/cloudflare.ts";

export const prerender = false;

const ErrataSchema = z.object({
  revisionId: z.string().trim().min(1).max(120),
  chapterId: z.string().trim().min(1).max(120),
  category: z.enum([
    "factual_error",
    "sequel_spoiler_leak",
    "quote_mismatch",
    "appendix_erratum",
    "missing_beat",
  ]),
  description: z.string().trim().min(5).max(2000),
  reporterHandle: z.string().trim().max(80).nullable().optional(),
});

export const POST: APIRoute = async ({ request, locals }) => {
  const db = getD1(locals);
  if (!db) {
    return jsonResponse(
      {
        error: "Cloudflare D1 database is not bound in this environment yet.",
        dbBound: false,
      },
      503,
    );
  }

  let parsed;
  try {
    parsed = ErrataSchema.safeParse(await request.json());
  } catch {
    return jsonResponse({ error: "Invalid JSON body." }, 400);
  }
  if (!parsed.success) {
    return jsonResponse({ error: "Invalid erratum submission.", details: parsed.error.issues }, 400);
  }

  const input = parsed.data;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  try {
    await db
      .prepare(
        `INSERT INTO chapter_errata
          (id, revision_id, chapter_id, category, description, reporter_handle, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`,
      )
      .bind(
        id,
        input.revisionId,
        input.chapterId,
        input.category,
        input.description,
        input.reporterHandle ?? null,
        now,
      )
      .run();

    return jsonResponse({ ok: true, id, status: "open" }, 201);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Failed to save erratum." },
      500,
    );
  }
};
