import { sqliteTable, text, integer, real, uniqueIndex } from "drizzle-orm/sqlite-core";

export const books = sqliteTable("books", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  author: text("author").notNull(),
  seriesName: text("series_name"),
  seriesIndex: real("series_index"),
  publishedYear: integer("published_year"),
  genreTagsJson: text("genre_tags_json").notNull().default("[]"),
  isbn13: text("isbn13"),
  openlibraryKey: text("openlibrary_key"),
  hardcoverId: text("hardcover_id"),
  spineColor: text("spine_color").notNull().default("#c42e20"),
  sourceWordCount: integer("source_word_count").notNull().default(0),
  chapterCount: integer("chapter_count").notNull().default(0),
  defaultRevisionId: text("default_revision_id"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const pipelineVersions = sqliteTable("pipeline_versions", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  status: text("status").notNull().default("active"), // active | legacy | experimental
  releasedAt: text("released_at").notNull(),
  defaultModel: text("default_model").notNull(),
  contextModel: text("context_model").notNull(),
  summaryMd: text("summary_md").notNull(),
  architectureJson: text("architecture_json").notNull().default("{}"),
  benchmarksJson: text("benchmarks_json").notNull().default("[]"),
  gitTag: text("git_tag"),
  promptHash: text("prompt_hash"),
});

export const guideRevisions = sqliteTable("guide_revisions", {
  id: text("id").primaryKey(),
  bookId: text("book_id")
    .notNull()
    .references(() => books.id),
  pipelineVersionId: text("pipeline_version_id")
    .notNull()
    .references(() => pipelineVersions.id),
  schemaVersion: integer("schema_version").notNull().default(1),
  preset: text("preset").notNull().default("balanced"),
  model: text("model").notNull(),
  contextModel: text("context_model").notNull(),
  serviceTier: text("service_tier").notNull().default("standard"),
  r2JsonKey: text("r2_json_key").notNull(),
  r2EpubKey: text("r2_epub_key"),
  costUsd: real("cost_usd").notNull().default(0),
  inputTokens: integer("input_tokens").notNull().default(0),
  cachedTokens: integer("cached_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  thoughtTokens: integer("thought_tokens").notNull().default(0),
  apiCalls: integer("api_calls").notNull().default(0),
  durationSec: real("duration_sec").notNull().default(0),
  chaptersExpected: integer("chapters_expected").notNull().default(0),
  chaptersCovered: integer("chapters_covered").notNull().default(0),
  quotesTotal: integer("quotes_total").notNull().default(0),
  quotesVerified: integer("quotes_verified").notNull().default(0),
  groundedSourcesCount: integer("grounded_sources_count").notNull().default(0),
  sourceType: text("source_type").notNull().default("maintainer"), // maintainer | cli-pr | sponsored
  contributorHandle: text("contributor_handle"),
  sponsorHandle: text("sponsor_handle"),
  notes: text("notes"),
  isPublished: integer("is_published", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull(),
});

export const wishlistItems = sqliteTable("wishlist_items", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  author: text("author").notNull(),
  seriesName: text("series_name"),
  openlibraryKey: text("openlibrary_key"),
  estimatedWords: integer("estimated_words"),
  estimatedCostUsd: real("estimated_cost_usd"),
  voteCount: integer("vote_count").notNull().default(1),
  status: text("status").notNull().default("open"), // open | sponsored | in_progress | published
  publishedBookId: text("published_book_id").references(() => books.id),
  createdAt: text("created_at").notNull(),
});

export const wishlistVotes = sqliteTable(
  "wishlist_votes",
  {
    id: text("id").primaryKey(),
    wishlistItemId: text("wishlist_item_id")
      .notNull()
      .references(() => wishlistItems.id),
    voterHash: text("voter_hash").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [uniqueIndex("wishlist_votes_unique_voter").on(table.wishlistItemId, table.voterHash)],
);

export const sponsorships = sqliteTable("sponsorships", {
  id: text("id").primaryKey(),
  wishlistItemId: text("wishlist_item_id").references(() => wishlistItems.id),
  bookId: text("book_id").references(() => books.id),
  targetPipelineVersionId: text("target_pipeline_version_id")
    .notNull()
    .references(() => pipelineVersions.id),
  sponsorName: text("sponsor_name").notNull(),
  amountUsd: real("amount_usd").notNull(),
  paymentRef: text("payment_ref"),
  status: text("status").notNull().default("pledged"), // pledged | paid | running | completed | refunded
  createdAt: text("created_at").notNull(),
});

export const chapterErrata = sqliteTable("chapter_errata", {
  id: text("id").primaryKey(),
  revisionId: text("revision_id")
    .notNull()
    .references(() => guideRevisions.id),
  chapterId: text("chapter_id").notNull(),
  category: text("category").notNull(), // factual_error | sequel_spoiler_leak | quote_mismatch | appendix_erratum | missing_beat
  description: text("description").notNull(),
  reporterHandle: text("reporter_handle"),
  status: text("status").notNull().default("open"), // open | verified | fixed_in_next_version | dismissed
  createdAt: text("created_at").notNull(),
});
