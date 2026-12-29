# Marginalia Agent Guidelines

## Product & Design Authority
- Read `PRODUCT.md` and `PLAN.md` before proposing architecture or writing code.
- **Impeccable is mandatory for all UI work:**
  - Always run `impeccable context` at session start before UI design or edits.
  - Never write UI code for a new visual world before running `impeccable concept-seed` and recording the approved visual world in `DESIGN.md`.
  - Read `impeccable`'s `reference/craft-floor.md` before any UI edit, keep `$impeccable hooks on`, and verify built views with `impeccable shot` across desktop and mobile in both Paper and Ink themes.
  - Run `modern-web-guidance` first for HTML/CSS/client JS work.

## Editorial & Content Guardrails
- **Never use em-dashes anywhere** (UI copy, docs, comments, commit messages, or generated guide prose; verbatim verified quotes from source books excepted). Use commas, colons, parentheses, or separate sentences instead.
- **Radical AI transparency:** Never hide AI authorship, fabricate metrics/users/sponsors, or fake cost receipts. Every guide revision must carry verifiable model, pipeline version, token/cache, quote-verification, and USD cost telemetry.
- **Zero-EPUB-hosting rule:** Never commit, store in R2/D1, or redistribute copyrighted source EPUB/PDF files or bulk raw passages. Keep verbatim anchor quotes short (`<= 40 words`) and strictly analytical.
- **Git attribution:** Never add AI `Co-Authored-By:` trailers or "Generated with ..." lines to commits, PRs, tags, or release notes.

## Hardin Boards (Prime Radiant)
- When starting substantial work here, call `project_find` (on `prime-radiant` MCP) to check for a Marginalia / Deimos board, claim/update cards at real milestones, and document lasting architecture decisions in the project wiki.
