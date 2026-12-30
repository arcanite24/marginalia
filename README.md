![Marginalia: Literary study guides for long fiction](assets/repo-banner.png)

# Marginalia

**Crowdsourced, radically transparent AI literary study guides** at [marginalia.deimos.studio](https://marginalia.deimos.studio).

- Full-spoiler, chapter-by-chapter study guides paired side-by-side with hindsight literary analysis, color-coded theme tracking, SFF Story Bibles, verified verbatim quotes, search-grounded external context, and downloadable e-ink EPUB3 exports.
- Every published guide carries a visible **Production Colophon** disclosing its exact **pipeline version**, **AI models**, **token and cache breakdown**, **verbatim quote verification audit**, and **exact API dollar cost**.
- Multi-version archive: books keep immutable revisions across pipeline generations with side-by-side metric and prose comparisons (`/books/[slug]/compare`) and an open `/pipelines` specification showcase.
- Zero pirated or hosted source books: contributors run `@marginalia/pipeline` locally on their own legally owned EPUBs and submit only the validated transformative study guide JSON and receipt.

## Monorepo Layout

- `apps/web`: Astro 5 + React 19 + Cloudflare Pages/Workers app (`@marginalia/web`)
- `packages/pipeline`: Open-source local CLI and multi-pass Gemini Interactions engine (`@marginalia/pipeline`)
- `packages/schema`: Shared Zod schemas and deterministic submission gate (`@marginalia/schema`)
- `packages/db`: Drizzle ORM schema and Cloudflare D1 SQLite migrations (`@marginalia/db`)
- `pipelines/`: Human-readable pipeline specifications (`v1.0.md`, `v2.1.md`)
- `seed/`: Sanitized, verified calibration guides (*Mistborn: The Final Empire*, *The Fires of December*)

## Local Development

```bash
pnpm install
pnpm dev            # http://localhost:4321
pnpm typecheck      # tsc + astro check across all packages
pnpm test           # unit tests for @marginalia/schema and @marginalia/pipeline
pnpm validate-guide # validates seeded/contributed guide JSONs against fair-use & quality gates
pnpm build          # prerenders static pages, EPUB3 downloads, and Cloudflare Worker bundle
```

## Contributing a Guide Locally

```bash
export GEMINI_API_KEY="your-key"
pnpm --filter @marginalia/pipeline guide ./path/to/your-book.epub \
  --preset balanced \
  --out ./out/my-book-guide

pnpm validate-guide ./out/my-book-guide/*-guide.json
```

Strip `coverDataUrl` and local filenames before adding the verified JSON to `seed/` and opening a PR. Never commit `.epub`, `.pdf`, `.azw3`, or `.mobi` files (CI rejects them automatically).

## Deploying to Cloudflare Pages

```bash
pnpm build
pnpm --filter @marginalia/web exec wrangler pages deploy dist --project-name marginalia --branch main
```

To enable automatic deployments from GitHub Actions on push to `main`, set repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

## Docs

- [PRODUCT.md](PRODUCT.md): Confirmed product truth
- [DESIGN.md](DESIGN.md): Color-Plane Press visual system tokens and craft floor
- [PLAN.md](PLAN.md): Architecture, data model, pipeline showcase spec, and roadmap
- [AGENTS.md](AGENTS.md): Engineering, design, and editorial guardrails
