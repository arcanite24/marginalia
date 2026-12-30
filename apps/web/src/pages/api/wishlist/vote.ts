import type { APIRoute } from "astro";
import { z } from "zod";
import { computeVoterHash, getD1, jsonResponse } from "../../../lib/cloudflare.ts";

export const prerender = false;

const VoteSchema = z.object({
  wishlistItemId: z.string().min(1),
});

export const POST: APIRoute = async ({ request, locals }) => {
  const db = getD1(locals);
  if (!db) {
    return jsonResponse({ error: "Cloudflare D1 database is not bound.", dbBound: false }, 503);
  }

  let parsed;
  try {
    parsed = VoteSchema.safeParse(await request.json());
  } catch {
    return jsonResponse({ error: "Invalid JSON body." }, 400);
  }
  if (!parsed.success) {
    return jsonResponse({ error: "Missing wishlistItemId." }, 400);
  }

  const voterHash = await computeVoterHash(request);
  const now = new Date().toISOString();
  const { wishlistItemId } = parsed.data;

  try {
    await db
      .prepare(
        "INSERT INTO wishlist_votes (id, wishlist_item_id, voter_hash, created_at) VALUES (?, ?, ?, ?)",
      )
      .bind(crypto.randomUUID(), wishlistItemId, voterHash, now)
      .run();

    await db
      .prepare("UPDATE wishlist_items SET vote_count = vote_count + 1 WHERE id = ?")
      .bind(wishlistItemId)
      .run();

    const updated = await db
      .prepare("SELECT vote_count FROM wishlist_items WHERE id = ?")
      .bind(wishlistItemId)
      .first<{ vote_count: number }>();

    return jsonResponse({ ok: true, alreadyVoted: false, voteCount: updated?.vote_count ?? 1 });
  } catch {
    const existing = await db
      .prepare("SELECT vote_count FROM wishlist_items WHERE id = ?")
      .bind(wishlistItemId)
      .first<{ vote_count: number }>();

    return jsonResponse(
      { ok: true, alreadyVoted: true, voteCount: existing?.vote_count ?? 1 },
      200,
    );
  }
};
