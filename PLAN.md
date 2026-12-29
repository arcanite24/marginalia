# Marginalia (`marginalia.deimos.studio`): Architecture & Build Plan

**Crowdsourced, radically transparent AI literary study guides.**

Marginalia publishes free, spoiler-complete, SuperSummary / LitCharts / Reactor Re-reads caliber study guides for fiction and speculative fiction, with every AI model, pipeline version, verification audit, and exact dollar cost disclosed openly on every guide.

> **Impeccable product truth lives in [PRODUCT.md](PRODUCT.md).**
> **Visual direction is intentionally NOT hardcoded here:** Phase 0 runs Impeccable's visual world discovery (`impeccable concept-seed`) so the site gets an authored editorial design system (`DESIGN.md`) rather than a generic AI template.

---

## 1. Core Pillars

1. **Radical AI & Cost Transparency (Production Colophon):**
   Every published guide includes a visible Production Colophon showing:
   - Pipeline version (e.g., `v2.1-helium-recency`) and commit/spec link
   - Exact models and tiers used per pass (e.g., `gemini-helium` Standard for Passes 1 to 4)
   - Exact token accounting (input, cached input + cache hit %, output, thinking tokens)
   - Exact API cost in USD (e.g., `$2.58` for *Mistborn: The Final Empire*, 210k words)
   - Programmatic verification audit (chapter coverage `41/41`, verbatim anchor quotes `80/81 = 98.8%`, grounded web sources `15`, zero slop/em-dash lints)
   - Sponsor or contributor attribution (GitHub handle or anonymous)
2. **First-Class Versioned Summaries:**
   AI models and prompt pipelines improve fast. Books are never frozen at one generation:
   - A single book can hold multiple immutable `guide_revisions` (`v1.0`, `v2.0`, `v2.1`, future `v3.0`).
   - The newest verified revision is the default canonical URL (`/books/mistborn-the-final-empire`), while older revisions remain browsable (`/books/mistborn-the-final-empire?v=v2.0`) and comparable side-by-side (`/books/mistborn-the-final-empire/compare?a=v2.0&b=v2.1`) across cost, quote accuracy, chapter depth, and prose excerpts.
3. **Open Pipeline Showcase (`/pipelines`):**
   A dedicated public engineering section showcasing our current production pipeline and historical releases:
   - Interactive pass-by-pass diagram (EPUB Parse -> Whole-Book Seed + Story Bible + Foreshadowing Ledger -> Parallel Hindsight Chapter Batches with Recency-Echo -> 2-Step Search Grounding -> Uncoupled Overview -> Deterministic Verification)
   - Published prompt engineering rules (anti-slop constraints, hindsight foreshadowing, Book-N spoiler boundaries, appendix errata handling)
   - Real calibration benchmarks (e.g., our 15-point Coppermind / SuperSummary / LitCharts calibration on *Mistborn: The Final Empire* and 3-way `gemini-helium` vs `gemini-3.8-flash` vs `gemini-4-neon` empirical test on *The Fires of December*)
   - Real cost curves per 100k words across presets (`eco`, `balanced`, `flagship`)
4. **Hybrid Crowdsourcing (Zero Piracy / Zero Hosted EPUBs):**
   - **Wishlist & Upvotes:** Anyone can request a book (resolved via Open Library / Hardcover metadata) and upvote existing requests.
   - **Local CLI / GitHub PR Contributions (BYOK):** Anyone who legally owns an EPUB can run our open-source `@marginalia/pipeline` CLI locally with their own API key and submit the resulting guide JSON + verifiable receipt via PR or contributor token.
   - **At-Cost Sponsorship Queue:** Readers without a local setup can sponsor a wishlist book at transparent pass-through API cost; generation runs ephemerally from a legally owned copy and discards source text immediately in memory.
   - **Hard rule:** The public server, R2 buckets, D1 database, and git repo NEVER store, cache, or redistribute copyrighted source EPUBs or full book text.

---

## 2. Stack & Infrastructure (`marginalia.deimos.studio`)

| Layer | Choice | Why |
|---|---|---|
| **Web Framework** | **Astro 5 + React 19 islands** | Pre-rendered, crawlable HTML for every book overview, chapter, and `/pipelines` doc (instant TTFB, strong SEO), with React islands only where rich interactivity earns its weight (side-by-side theme filter, heatmap, version diff, wishlist voting). |
| **Hosting & Edge API** | **Cloudflare Pages + Workers** | Zero-ops edge deployment under `marginalia.deimos.studio`, native bindings to D1 and R2, cheap at high read traffic. |
| **Metadata DB** | **Cloudflare D1 (SQLite) + Drizzle ORM** | Clean relational model for books, pipeline versions, guide revisions, wishlist votes, sponsorships, and chapter errata. |
| **Artifact Storage** | **Cloudflare R2** | Stores immutable versioned `guide.json` and downloadable e-ink `guide.epub` blobs (`guides/<book-slug>/<revision-id>/guide.json` and `guide.epub`) with aggressive immutable cache headers. |
| **Pipeline Package** | **`packages/pipeline` (`@marginalia/pipeline`)** | Ported directly from `prime-radiant/packages/book-guide` (TypeScript, Node 24, `@google/genai`, `zod`, `jszip`, `fast-xml-parser`), usable both as a standalone open-source contributor CLI and as an automated worker package. |
| **Styling & Design System** | **CSS Custom Properties + Impeccable Design Tokens** | Clean semantic token layer defined in `DESIGN.md`, self-hosted typography via `impeccable font-fetch`, Paper (light) + Ink (dark) reading modes, zero bloated UI kits. |

### Monorepo Layout

```text
marginalia/
  PRODUCT.md                 # Impeccable durable product truth (schema v1)
  DESIGN.md                  # Created in Phase 0 via Impeccable visual-world discovery
  PLAN.md                    # This architectural and build plan
  AGENTS.md                  # Repo rules (Impeccable, modern-web-guidance, writing style)
  .impeccable/               # Committed Impeccable config, surface briefs, design.json
  apps/
    web/                     # Astro + React islands (Cloudflare Pages/Workers)
      src/
        pages/               # /, /books/[slug], /books/[slug]/read, /pipelines, /wishlist, /contribute
        components/          # Astro shells + React interactive islands (reader, theme bar, colophon, diff)
        styles/              # tokens.css, base.css, reader.css
        lib/                 # D1/R2 loaders, metadata formatting, EPUB streaming
  packages/
    pipeline/                # Open-source CLI & multi-pass Gemini engine (ported from prime-radiant/packages/book-guide)
    schema/                  # Shared Zod schemas (BookGuide v2, PipelineSpec, CostReceipt, SubmissionBundle)
    db/                      # Drizzle schema & D1 migrations
  pipelines/                 # Versioned human-readable pipeline specs & benchmark logs (v1.0.md, v2.0.md, v2.1.md)
  seed/                      # Real calibration guides (Mistborn 1, Fires of December JSONs for local dev)
```

---

## 3. Information Architecture & Impeccable Surface Modes

Each route declares its Impeccable mode so visual expression never fights reading comprehension:

| Route | Impeccable Mode | Primary Job |
|---|---|---|
| `/` | **Persuade + Read** | Immediately proves what Marginalia is using real books on the shelf (live search, series/genre filters, transparent cost tags, and a working preview of the side-by-side reader) rather than generic marketing copy. |
| `/books/[slug]` | **Read** | Book Hub: title/author/series metadata, prominent **Production Colophon** (pipeline version, model, exact cost, quote accuracy, version selector), Executive Overview, honest "Read the Full Book If / Guide Is Enough If" verdict, Structural Plot Arc, Themes, Story Bible, External Context, and EPUB3 download. |
| `/books/[slug]/read` & `/books/[slug]/[chapter]` | **Read** | Flagship **LitCharts-style Side-by-Side Reader**: calm Plot & POV Summary column beside Hindsight Literary Analysis column, color-coded theme filter bar and chapter heatmap, clickable Foreshadowing & Payoffs cross-links, verified verbatim quote badges, Paper/Ink toggle, keyboard navigation (`j`/`k`), and a quiet "Flag erratum" control per chapter. |
| `/books/[slug]/compare` | **Read / Operate** | Side-by-side version comparison (`v2.0` vs `v2.1` vs future `v3.0`): compare cost, token/cache efficiency, quote verification %, middle-chapter depth, and actual chapter prose diffs. |
| `/pipelines` & `/pipelines/[version]` | **Read** | Open **Pipeline Showcase**: visual architecture diagram of the current production pipeline (`v2.1`), prompt guardrails, anti-slop discipline, calibration scorecards (*Mistborn*, *Fires of December*), cost table across presets, and release changelog. |
| `/wishlist` | **Operate** | Community book request queue: search Open Library/Hardcover to add a book, upvote requests, view transparent estimated generation cost (computed from page/word estimate), sponsor at cost, or click "Contribute via CLI". |
| `/contribute` | **Read** | Contributor guide: install `@marginalia/pipeline`, run on a legally owned EPUB, inspect the local HTML/EPUB preview and cost receipt, and open a PR or submit via API token. |
| `/about` & `/legal` | **Read** | AI transparency pledge, copyright & fair-use posture, zero-EPUB-hosting guarantee, author/publisher opt-out and takedown contact. |

---

## 4. Data Model & Versioning Schema (D1 + R2)

### D1 Tables (`packages/db`)

1. **`books`**
   - `id`, `slug` (unique), `title`, `author`, `series_name`, `series_index`, `published_year`, `genre_tags_json`, `isbn13`, `openlibrary_key`, `hardcover_id`, `cover_url` (or `r2_cover_key`), `source_word_count`, `chapter_count`, `default_revision_id`, `created_at`, `updated_at`
2. **`pipeline_versions`**
   - `id` (e.g., `"v2.1"`), `name` (e.g., `"Helium Hindsight + Recency-Echo"`), `status` (`"active"` | `"legacy"` | `"experimental"`), `released_at`, `default_model`, `context_model`, `summary_md`, `architecture_json`, `benchmarks_json`, `git_tag`, `prompt_hash`
3. **`guide_revisions`** (immutable snapshots; multiple per book!)
   - `id`, `book_id`, `pipeline_version_id`, `schema_version`, `preset` (`eco` | `balanced` | `fast` | `flagship`), `model`, `context_model`, `service_tier`, `r2_json_key`, `r2_epub_key`, `cost_usd`, `input_tokens`, `cached_tokens`, `output_tokens`, `thought_tokens`, `api_calls`, `duration_sec`, `chapters_expected`, `chapters_covered`, `quotes_total`, `quotes_verified`, `grounded_sources_count`, `source_type` (`maintainer` | `cli-pr` | `sponsored`), `contributor_handle`, `sponsor_handle`, `notes`, `is_published`, `created_at`
4. **`wishlist_items` & `wishlist_votes`**
   - `id`, `title`, `author`, `series_name`, `openlibrary_key`, `estimated_words`, `estimated_cost_usd`, `vote_count`, `status` (`open` | `sponsored` | `in_progress` | `published`), `published_book_id`, `created_at`
5. **`sponsorships`**
   - `id`, `wishlist_item_id` (or `book_id` for a pipeline upgrade re-run!), `target_pipeline_version_id`, `sponsor_name`, `amount_usd`, `payment_ref`, `status` (`pledged` | `paid` | `running` | `completed` | `refunded`), `created_at`
6. **`chapter_errata`**
   - `id`, `revision_id`, `chapter_id`, `category` (`factual_error` | `sequel_spoiler_leak` | `quote_mismatch` | `appendix_erratum` | `missing_beat`), `description`, `reporter_handle`, `status` (`open` | `verified` | `fixed_in_next_version` | `dismissed`), `created_at`

### Submission & Verification Gate (Crowdsourced Quality Control)
Every CLI/PR submission runs an automated CI / Worker validator before entering D1/R2:
- Strict `BookGuideSchema` Zod validation (`schemaVersion >= 2`)
- `chapters_covered === chapters_expected` (zero skipped chapters)
- Verbatim quote ceiling check: every `anchorQuote` must be `<= 40 words` (fair-use guardrail) and `quotes_verified / quotes_total >= 0.85`
- Zero non-quoted em-dashes and banned AI-slop phrase count check
- Sanity-check cost receipt against `pipeline_versions` official rate card
- Optional automated `$0.015` `gemini-decision-2` faithfulness & slop rubric pass

---

## 5. Current Production Pipeline Showcase (`v2.1`, Proven & Calibrated)

Ported from `prime-radiant/packages/book-guide`, our launch pipeline (`v2.1`) will be documented live on `/pipelines/v2.1`:

- **Ingestion:** Deterministic EPUB2/EPUB3 parser with Calibre `_split_N` epigraph/body merging, Part hierarchy preservation, English/Spanish front/back-matter filtering, and omnibus `--part` / `--range` slicing.
- **Pass 1 (Whole-Book Seed + Story Bible + Foreshadowing Ledger):** Single `gemini-helium` Interactions call (`store: true`) loading the full novel (up to 720k tokens) under one static `SYSTEM_UNIFIED` prompt (with 2 short public-domain LitCharts/Reactor exemplars) and uniform `thinking_level: "low"`. Extracts 5 to 7 themes, Story Bible (characters, factions, mechanics, glossary, timeline), and a 10 to 25 row canonical `foreshadowingLedger`.
- **Pass 2 (Parallel Hindsight Batches + Recency-Echo):** Batches of 8 chapters / 22k words run at `concurrency: 4` on `standard` tier (completing inside Gemini 4's 5-min implicit cache TTL for ~85 to 95% cache hits), with `cache_control: { mode: "off" }` (Jan 12, 2027 1.25x write-fee protection), echoing only the batch's raw chapter text at the recency boundary to eliminate Context Rot and middle-chapter compression drop-off.
- **Pass 3a + 3b (2-Step Search Grounding):** Plain-text `google_search` call (preserving all `url_citation` annotations on Helium) followed by stateless `minimal`-thinking JSON structuring.
- **Pass 4 (Uncoupled Overview):** Runs on compact `[Themes + Story Bible + ordered beats + ExternalContext]` (~15k tokens) with no `previous_interaction_id`.
- **Post-Processing:** `google/langextract`-style token LCS quote snapper (`>=0.75` overlap -> exact verbatim EPUB substring), non-quoted em-dash sanitizer, and exact post-Jan 12 USD cost calculation.
- **Published Launch Benchmarks:**
  - *Mistborn: The Final Empire* (210,332 words, 41 chapters): **14/15 PASS, 1 PARTIAL, 0 FAIL** against Coppermind/SuperSummary/LitCharts; **80/81 verified quotes (98.8%)**; **15 grounded web sources**; **0 non-quoted em-dashes**; **+14.6% middle-chapter summary fidelity**; `$2.58` actual Flex run / `~$1.50 to $1.90` projected Standard hot-cache.
  - *The Fires of December* (110,173 words, 45 chapters): v1 baseline `$5.10` (Neon Std) vs. empirical `gemini-helium` benchmark (`~$0.49 to $1.20` depending on preset, 96.3% verbatim quotes, 1.81x faster than `gemini-3.8-flash`).
- **Pipeline Roadmap (`v2.2` / `v3.0`, shown on `/pipelines`):**
  - Automatic Two-Pass Skeleton Hybrid for >250k-word epics (400k-word Stormlight bricks / omnibuses).
  - Optional `$0.015` `gemini-decision-2` post-hoc QA rubric badge on every revision.
  - Optional multi-provider adapters (e.g., `deepseek-v4-pro` off-peak ultra-budget tier).

---

## 6. Anti-Slop Design Process (Impeccable + Modern Web Guidance)

To guarantee Marginalia looks like an authored literary reference work and NEVER like a generic AI-generated SaaS site, every UI phase strictly follows this toolchain:

1. **Impeccable Context & Visual World Discovery (Phase 0, BEFORE any UI code):**
   - Run `impeccable context` in `/Volumes/Cosos/code/marginalia` (reads `PRODUCT.md`).
   - Run `impeccable concept-seed --scope direction --mode read` to derive grounded literary/publishing visual systems (reference books, scholarly apparatus, type specimens, library card catalogs, critical editions, literary journals) and weigh catalog challengers via the decision workflow.
   - Commit the approved visual world to `DESIGN.md` and `.impeccable/design.json`, self-hosting the chosen editorial display & reading fonts via `impeccable font-fetch`.
2. **Enable Impeccable Design Detector Hooks (`$impeccable hooks on`):**
   - Runs automatic mechanical design checks on every `.astro`, `.tsx`, `.css`, and `.ts` edit (contrast, overflow, font discipline, banned habits, design-system drift).
3. **Consult `modern-web-guidance` Before Writing HTML/CSS/Client JS:**
   - Use modern CSS (`:has()`, container queries, scroll-driven reading progress where appropriate, native `<dialog>`/`popover`, logical properties, `text-wrap: balance` / `pretty`, CSS anchor positioning for chapter/glossary tooltips, `content-visibility: auto` on long chapter lists).
4. **Enforce Impeccable's Craft Floor Anti-Slop Bans:**
   - **Never** put an eyebrow/kicker label above headings.
   - **Never** lay out landing or feature sections as a row of same-size icon + heading + text cards, or a hero-metric big-number stat bar.
   - **Never** use gradient text, decorative glassmorphism, one-sided vertical accent bars on rounded boxes, hard offset shadows outside a neobrutalist world, ghost cards (1px border + wide shadow), emoji icons, or monospace as a fake-technical costume for prose.
   - **Always** theme browser chrome from the palette (text selection, focus rings, scrollbars, underline offsets, `font-variant-numeric: tabular-nums` in cost colophons and chapter tables).
   - **Always** keep the reading column calm (65 to 75ch measure, `>=4.5:1` contrast, real reading serif) while letting the committed visual world own the masthead, rail, colophon, and scholarly apparatus.
   - **Always** verify real rendered pages across desktop and mobile viewports in both Paper and Ink themes using `impeccable shot` before calling any phase done, followed by `$impeccable critique`, `$impeccable audit`, and `$impeccable polish`.

---

## 7. Phased Build Roadmap

### Phase 0: Visual World & Repo Foundation
- Run Impeccable visual-world discovery (`impeccable context` -> `impeccable concept-seed --scope direction --mode read`) and lock `DESIGN.md` + typography (`impeccable font-fetch`).
- Enable `$impeccable hooks on`.
- Scaffold pnpm workspace (`apps/web` Astro + React + Cloudflare adapter, `packages/schema`, `packages/db`, `packages/pipeline` copied/adapted from `prime-radiant/packages/book-guide`).
- Seed local dev storage with our real calibrated *Mistborn: The Final Empire* and *The Fires of December* guides.

### Phase 1: Public Reader, Catalog & Production Colophon (MVP)
- Build `/` catalog with real seeded books, search, genre/series filters, and direct jump into reading.
- Build `/books/[slug]` Book Hub + prominent **Production Colophon** (disclosing pipeline version, models, tokens, cache %, quote verification %, and exact USD cost).
- Build `/books/[slug]/read` LitCharts-style side-by-side reader (Plot/POV summary beside Hindsight Analysis, color-coded theme pills + heatmap, clickable foreshadowing cross-links, verified quote badges, Paper/Ink themes, keyboard nav) + `/books/[slug]/download.epub`.
- Verify desktop + mobile renders in both Paper and Ink themes via `impeccable shot`.

### Phase 2: Versioned Summaries & `/pipelines` Showcase
- Implement multi-revision support in D1 + R2 (`guide_revisions` + `pipeline_versions`), version switcher on `/books/[slug]`, and `/books/[slug]/compare` diff view (comparing cost, verification metrics, and chapter prose across pipeline versions).
- Build `/pipelines` and `/pipelines/[version]` showcasing `v2.1` (architecture diagram, prompt guardrails, *Mistborn* 15-point calibration scorecard, cost table, and version changelog).

### Phase 3: Crowdsourcing, Wishlist, Errata & CLI Contributions
- Build `/wishlist` (Open Library / Hardcover book lookup, upvoting, transparent estimated cost, sponsorship status).
- Build `/contribute` + automated CLI submission validator (Zod + coverage + quote ceiling + anti-slop lint) + GitHub PR workflow.
- Add per-chapter "Flag erratum" workflow (`chapter_errata`) so readers can spot hallucinations or first-edition appendix quirks.
- Decide and wire sponsorship payment/pledge flow (Stripe Checkout / Polar / manual queue).

### Phase 4: Deploy to `marginalia.deimos.studio` & Polish
- Provision Cloudflare Pages/Workers, D1, R2, and DNS for `marginalia.deimos.studio`.
- Run full `$impeccable critique`, `$impeccable audit`, `$impeccable harden`, and `$impeccable polish` passes (plus Lighthouse / a11y checks).
- Add optional Prime Radiant sync bridge so guides generated from Brandon's personal Calibre library can publish to Marginalia with one command (stripping personal paths/metadata, keeping only transformative guide JSON + EPUB3 + cost receipt).

---

## 8. Kickoff Prompt for the New Conversation

Open `/Volumes/Cosos/code/marginalia` in a fresh conversation and paste:

```text
Read PRODUCT.md, PLAN.md, and AGENTS.md. Let's start Phase 0 of Marginalia (marginalia.deimos.studio):
1. Run Impeccable's visual-world discovery (`impeccable context` and `impeccable concept-seed --scope direction --mode read`) so we can choose a distinct, anti-slop editorial visual world and write DESIGN.md before scaffolding UI code.
2. Enable Impeccable detector hooks (`$impeccable hooks on`).
3. Once we approve the visual world, scaffold the Astro + React + Cloudflare D1/R2 workspace and port `packages/book-guide` from `/Volumes/Cosos/code/prime-radiant/packages/book-guide` into `packages/pipeline`, seeding our real Mistborn and Fires of December guides for live visual testing.
```
