import type { APIRoute } from "astro";
import { z } from "zod";
import {
  computeVoterHash,
  estimateGuideCostUsd,
  getD1,
  jsonResponse,
} from "../../lib/cloudflare.ts";

export const prerender = false;

const CreateWishlistSchema = z.object({
  title: z.string().trim().min(1).max(200),
  author: z.string().trim().min(1).max(160),
  seriesName: z.string().trim().max(160).nullable().optional(),
  openlibraryKey: z.string().trim().max(120).nullable().optional(),
  estimatedWords: z.number().int().min(5000).max(2_000_000).nullable().optional(),
});

interface WishlistRow {
  id: string;
  title: string;
  author: string;
  series_name: string | null;
  openlibrary_key: string | null;
  estimated_words: number | null;
  estimated_cost_usd: number | null;
  vote_count: number;
  status: string;
  published_book_id: string | null;
  created_at: string;
}

export const GET: APIRoute = async ({ locals }) => {
  const db = getD1(locals);
  if (!db) {
    return jsonResponse({ dbBound: false, items: [] });
  }

  try {
    const { results } = await db
      .prepare(
        `SELECT id, title, author, series_name, openlibrary_key, estimated_words,
                estimated_cost_usd, vote_count, status, published_book_id, created_at
         FROM wishlist_items
         ORDER BY vote_count DESC, created_at DESC
         LIMIT 100`,
      )
      .all<WishlistRow>();

    return jsonResponse({
      dbBound: true,
      items: results.map((r) => ({
        id: r.id,
        title: r.title,
        author: r.author,
        seriesName: r.series_name,
        openlibraryKey: r.openlibrary_key,
        estimatedWords: r.estimated_words,
        estimatedCostUsd: r.estimated_cost_usd ?? estimateGuideCostUsd(r.estimated_words),
        voteCount: r.vote_count,
        status: r.status,
        publishedBookId: r.published_book_id,
        createdAt: r.created_at,
      })),
    });
  } catch (err) {
    return jsonResponse({
      dbBound: false,
      items: [],
      notice:
        err instanceof Error
          ? err.message
          : "D1 wishlist table is not initialized yet.",
    });
  }
};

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
    parsed = CreateWishlistSchema.safeParse(await request.json());
  } catch {
    return jsonResponse({ error: "Invalid JSON body." }, 400);
  }
  if (!parsed.success) {
    return jsonResponse({ error: "Invalid book request fields.", details: parsed.error.issues }, 400);
  }

  const input = parsed.data;
  const voterHash = await computeVoterHash(request);
  const now = new Date().toISOString();

  try {
    const existing = input.openlibraryKey
      ? await db
          .prepare("SELECT id, vote_count FROM wishlist_items WHERE openlibrary_key = ? LIMIT 1")
          .bind(input.openlibraryKey)
          .first<{ id: string; vote_count: number }>()
      : await db
          .prepare(
            "SELECT id, vote_count FROM wishlist_items WHERE lower(title) = lower(?) AND lower(author) = lower(?) LIMIT 1",
          )
          .bind(input.title, input.author)
          .first<{ id: string; vote_count: number }>();

    if (existing) {
      try {
        await db
          .prepare(
            "INSERT INTO wishlist_votes (id, wishlist_item_id, voter_hash, created_at) VALUES (?, ?, ?, ?)",
          )
          .bind(crypto.randomUUID(), existing.id, voterHash, now)
          .run();
        await db
          .prepare("UPDATE wishlist_items SET vote_count = vote_count + 1 WHERE id = ?")
          .bind(existing.id)
          .run();
        return jsonResponse({ id: existing.id, merged: true, voteCount: existing.vote_count + 1 }, 200);
      } catch {
        return jsonResponse({ id: existing.id, merged: true, alreadyVoted: true, voteCount: existing.vote_count }, 200);
      }
    }

    const id = crypto.randomUUID();
    const estCost = estimateGuideCostUsd(input.estimatedWords);

    await db
      .prepare(
        `INSERT INTO wishlist_items
          (id, title, author, series_name, openlibrary_key, estimated_words, estimated_cost_usd, vote_count, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'open', ?)`,
      )
      .bind(
        id,
        input.title,
        input.author,
        input.seriesName ?? null,
        input.openlibraryKey ?? null,
        input.estimatedWords ?? null,
        estCost,
        now,
      )
      .run();

    await db
      .prepare(
        "INSERT INTO wishlist_votes (id, wishlist_item_id, voter_hash, created_at) VALUES (?, ?, ?, ?)",
      )
      .bind(crypto.randomUUID(), id, voterHash, now)
      .run();

    return jsonResponse(
      {
        id,
        title: input.title,
        author: input.author,
        estimatedCostUsd: estCost,
        voteCount: 1,
        status: "open",
      },
      201,
    );
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Failed to save wishlist request." },
      500,
    );
  }
};
