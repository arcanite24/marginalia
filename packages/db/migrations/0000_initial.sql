-- Marginalia D1 Initial Schema (0000_initial.sql)
-- Zero-EPUB-hosting rule: this database stores only book metadata, pipeline specs,
-- immutable guide revision pointers (R2 keys), wishlist votes, sponsorships, and errata.

CREATE TABLE IF NOT EXISTS books (
  id TEXT PRIMARY KEY NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  series_name TEXT,
  series_index REAL,
  published_year INTEGER,
  genre_tags_json TEXT NOT NULL DEFAULT '[]',
  isbn13 TEXT,
  openlibrary_key TEXT,
  hardcover_id TEXT,
  spine_color TEXT NOT NULL DEFAULT '#c42e20',
  source_word_count INTEGER NOT NULL DEFAULT 0,
  chapter_count INTEGER NOT NULL DEFAULT 0,
  default_revision_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pipeline_versions (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  released_at TEXT NOT NULL,
  default_model TEXT NOT NULL,
  context_model TEXT NOT NULL,
  summary_md TEXT NOT NULL,
  architecture_json TEXT NOT NULL DEFAULT '{}',
  benchmarks_json TEXT NOT NULL DEFAULT '[]',
  git_tag TEXT,
  prompt_hash TEXT
);

CREATE TABLE IF NOT EXISTS guide_revisions (
  id TEXT PRIMARY KEY NOT NULL,
  book_id TEXT NOT NULL REFERENCES books(id),
  pipeline_version_id TEXT NOT NULL REFERENCES pipeline_versions(id),
  schema_version INTEGER NOT NULL DEFAULT 1,
  preset TEXT NOT NULL DEFAULT 'balanced',
  model TEXT NOT NULL,
  context_model TEXT NOT NULL,
  service_tier TEXT NOT NULL DEFAULT 'standard',
  r2_json_key TEXT NOT NULL,
  r2_epub_key TEXT,
  cost_usd REAL NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  cached_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  thought_tokens INTEGER NOT NULL DEFAULT 0,
  api_calls INTEGER NOT NULL DEFAULT 0,
  duration_sec REAL NOT NULL DEFAULT 0,
  chapters_expected INTEGER NOT NULL DEFAULT 0,
  chapters_covered INTEGER NOT NULL DEFAULT 0,
  quotes_total INTEGER NOT NULL DEFAULT 0,
  quotes_verified INTEGER NOT NULL DEFAULT 0,
  grounded_sources_count INTEGER NOT NULL DEFAULT 0,
  source_type TEXT NOT NULL DEFAULT 'maintainer',
  contributor_handle TEXT,
  sponsor_handle TEXT,
  notes TEXT,
  is_published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wishlist_items (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  series_name TEXT,
  openlibrary_key TEXT,
  estimated_words INTEGER,
  estimated_cost_usd REAL,
  vote_count INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'open',
  published_book_id TEXT REFERENCES books(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wishlist_votes (
  id TEXT PRIMARY KEY NOT NULL,
  wishlist_item_id TEXT NOT NULL REFERENCES wishlist_items(id),
  voter_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS wishlist_votes_unique_voter
  ON wishlist_votes (wishlist_item_id, voter_hash);

CREATE TABLE IF NOT EXISTS sponsorships (
  id TEXT PRIMARY KEY NOT NULL,
  wishlist_item_id TEXT REFERENCES wishlist_items(id),
  book_id TEXT REFERENCES books(id),
  target_pipeline_version_id TEXT NOT NULL REFERENCES pipeline_versions(id),
  sponsor_name TEXT NOT NULL,
  amount_usd REAL NOT NULL,
  payment_ref TEXT,
  status TEXT NOT NULL DEFAULT 'pledged',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chapter_errata (
  id TEXT PRIMARY KEY NOT NULL,
  revision_id TEXT NOT NULL REFERENCES guide_revisions(id),
  chapter_id TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  reporter_handle TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL
);
