# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Astro + React islands on Cloudflare Pages/Workers + Cloudflare D1 (SQLite) + Cloudflare R2 (versioned guide JSON and EPUB3 artifacts). Astro pre-renders fast, SEO-friendly HTML for every book, chapter, and pipeline documentation page, while React islands power the interactive side-by-side LitCharts-style chapter reader, theme filter bar, version selector/diff, and community wishlist/sponsorship flows.

## Users

Avid fiction and speculative-fiction (SFF) readers with deep backlogs who cannot read every 800-page novel every year, plus readers catching up on massive series (Cosmere, Malazan, Wheel of Time, Hyperion) before a sequel drops. Secondary audience: technical readers and open-source contributors who care how AI study guides are engineered, what models and prompts produced them, and what each guide actually cost.

## Product Purpose

Marginalia (`marginalia.deimos.studio`) publishes free, in-depth, spoiler-complete book study guides (general overview, Read-vs-Guide verdict, color-coded thematic essays, SFF Story Bible, chapter-by-chapter plot summaries paired side-by-side with hindsight literary analysis, verified verbatim quotes, and search-grounded external literary context) built through transparent, crowdsourced AI pipelines.

Success means a reader gets SuperSummary, LitCharts, and Reactor Re-reads depth on both classics and newer/midlist books, can trust what they are reading because every AI model, prompt pipeline version, verification audit, and exact dollar cost is disclosed openly on every guide, and can read comfortably on desktop, mobile, or export an e-ink EPUB3.

## Positioning

Unlike opaque 10-minute micro-summary apps (Blinkist, Headway) or paywalled study-guide silos that hide their process, Marginalia is an open, radically transparent literary apparatus:

1. **Radical AI & Cost Disclosure:** Every guide carries a visible Production Colophon disclosing the exact pipeline version (`v2.1`), models used per pass, token counts, cache hit rate, verbatim quote verification score, and exact API dollar cost (e.g., `$0.60` to `$2.58`), plus contributor or sponsor attribution.
2. **Versioned Summaries & Pipeline Showcase:** Books are never locked to an outdated 2026 model run. Multiple pipeline versions can coexist per book (`v2.0`, `v2.1`, future `v3.0`), readers can inspect older runs or compare versions, and a dedicated `/pipelines` showcase documents the exact architecture, prompt principles, trade-offs, and live benchmark scorecards behind every pipeline release.
3. **Hybrid Crowdsourcing Without Hosting Pirated Books:** Visitors can request and upvote books on a public wishlist, sponsor a guide at cost, or run the open-source CLI locally on their own legally owned EPUB and submit the verified guide JSON + cost receipt via GitHub PR or contributor token. The server never stores, hosts, or redistributes copyrighted source EPUBs.

## Operating Context

- Primary reading scenes: focused desktop reading (wide side-by-side chapter summary and literary analysis split), casual mobile catch-up before starting a sequel, and offline e-ink reading via downloadable EPUB3 files (e.g., Bigme B7 Pro, KOReader, Kobo, Kindle).
- Contributor workflow: open-source `@marginalia/pipeline` CLI (evolved from `prime-radiant/packages/book-guide`) parses a contributor's local EPUB, runs the multi-pass Gemini Interactions pipeline, runs deterministic verification (100% chapter coverage, LCS verbatim quote snapping, em-dash/slop linting), and outputs a canonical versioned JSON artifact + EPUB3 + cost receipt.
- Discovery: search-engine entry directly onto a book overview (`/books/mistborn-the-final-empire`), a specific chapter (`/books/mistborn-the-final-empire/chapter-30`), or the transparent pipeline showcase (`/pipelines/v2`).

## Capabilities and Constraints

- **Confirmed capabilities:**
  - Public catalog searchable by title, author, series, genre, pipeline version, and verification score.
  - Book guide reader with Overview (hook, Read-vs-Guide verdict, structural plot arc, executive summary), side-by-side Chapters (plot/POV summary beside literary analysis, interactive color-coded theme pills and chapter heatmap, clickable hindsight foreshadowing cross-links, verified verbatim quote badges), Themes, Story Bible (characters, factions, worldbuilding mechanics, glossary, timeline, foreshadowing ledger), and External Context (grounded web sources, comparable works).
  - Full AI Transparency & Cost Colophon on every guide (pipeline version, model IDs, token/cache breakdown, exact USD cost, quote verification rate, timestamp, sponsor/contributor credit, and version switcher when multiple pipeline runs exist).
  - Dedicated `/pipelines` section documenting each pipeline version's architecture, pass diagram, prompt guardrails, cost/quality benchmarks, and changelog.
  - EPUB3 download per guide version for e-ink readers.
  - Community wishlist (request & upvote books), at-cost sponsorship queue, and local CLI / GitHub PR contribution workflow.
  - Community errata / accuracy flags per chapter (so human readers can flag hallucinations or appendix errata, feeding future pipeline improvements).
- **Hard constraints:**
  - Never host, cache on disk, or redistribute copyrighted source EPUB/PDF files on public servers.
  - Keep verbatim anchor quotes short (8 to 35 words) and strictly analytical/transformative under fair-use discipline; never publish large passages or full-text reproductions.
  - Never hide AI authorship; never fabricate cost receipts, verification metrics, or reviews.
  - Never use em-dashes in editorial UI copy or generated guide prose (verified verbatim quotes from source books excepted).
  - Subdomain: `marginalia.deimos.studio`.
- **Explicitly undecided facts:**
  - Exact payment processor for optional at-cost sponsorship (Stripe Checkout vs. Polar vs. Ko-fi/GitHub Sponsors manual queue in v1).
  - Whether contributor authentication uses GitHub OAuth only or also passkeys/magic links.
  - Exact public license for generated guide JSONs (e.g., CC BY-SA 4.0) vs. pipeline code (MIT).

## Brand Commitments

- Name: **Marginalia** (`marginalia.deimos.studio`), part of the `deimos.studio` family of indie tools and craft sites.
- Anti-slop commitment: must feel like an authored scholarly/editorial reference publication and open research notebook, never a generic AI SaaS landing page or dark-mode gradient startup template. Uses Impeccable design workflow, detector hooks, and real browser screenshot verification from day one.

## Evidence on Hand

- Working v2 multi-pass pipeline prototype and unit tests in `/Volumes/Cosos/code/prime-radiant/packages/book-guide` (8/8 tests passing).
- Real calibrated full-book benchmark #1: *Mistborn: The Final Empire* (210,332 words, 41 chapters, `gemini-helium`, 14/15 PASS + 1 PARTIAL on Coppermind/SuperSummary/LitCharts rubric, 80/81 verified quotes = 98.8%, 15 grounded web sources, `$2.58` actual Flex run / `~$1.50 to $1.90` projected Standard hot-cache). Artifact at `/Volumes/Cosos/code/prime-radiant/packages/book-guide/out/mistborn-final-empire/mistborn-the-final-empire-guide.json`.
- Real full-book benchmark #2: *The Fires of December* by Brandon Sanderson (110,173 words, 45 chapters, `gemini-4-neon` v1 baseline `$5.10`, plus 15-chapter empirical A/B/C benchmark of `gemini-helium` vs `gemini-3.8-flash` vs `gemini-4-neon`).
- Absence to respect: no real public community sponsors, user accounts, or multi-book catalog beyond these initial seeded calibration books exist yet; never fabricate user counts, testimonials, or fake community activity.

## Product Principles

1. **Reading comes first:** Every page is a calm, durable reference document before it is a showcase. Comprehension, typography, and wayfinding never lose to decoration.
2. **Radical provenance over magic:** Show the receipt (pipeline version, model, tokens, cache hit rate, quote verification score, exact dollar cost) as an integrated scholarly colophon, not hidden in a footer modal.
3. **Versioned, never frozen:** Treat every study guide as a reproducible build artifact from a named pipeline version, designed from day one for side-by-side upgrades as AI models and prompting techniques advance.
4. **Transformative & respectful of authors:** Guides deepen appreciation, help readers navigate massive series, and tell readers honestly when the full prose is irreplaceable ("Read the Full Book If..."). Never host source books.
5. **Anti-slop in both prose and interface:** Enforce strict literary craft rules in the pipeline and Impeccable's craft floor in the UI.

## Accessibility & Inclusion

- WCAG 2.1 AA minimum contrast (`>=4.5:1` body text, `>=3:1` large text) across both Paper (light) and Ink (dark) reading themes.
- Full keyboard navigation across chapters, theme filters, version switchers, and Story Bible tabs, plus crisp print/e-ink parity.
- Spoiler discipline: clear top-of-page full-spoiler disclosure and Book-N boundary labeling so readers never stumble into sequel spoilers by accident.
