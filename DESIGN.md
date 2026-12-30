# Marginalia Design System: Color-Plane Press

- **Visual world:** Color-Plane Press (rooted in Ikko Tanaka modernist poster geometry and color-coded monograph spines; catalog world `tanaka-plane-portrait`)
- **Surface mode:** Read (calm long-form reading columns framed by a bold, unmistakable graphic system)
- **Themes:** Paper (light default for daylight and reference study) and Ink (deep matte carbon dark theme for evening reading), both enforcing WCAG 2.1 AA contrast (`>= 4.5:1` body text, `>= 3:1` large text)

## 1. Governing Principle

The visual world owns the **frame**: the solid-color masthead bar, the color-coded vertical book spines on the catalog shelf, the flat un-outlined Production Colophon tiles, and the thematic color squares. The **reading column** inside that frame stays completely calm: high-contrast `Literata` serif prose at a 62 to 72ch measure, crisp hairline rules, and zero decorative boxes, shadows, or competing color washes behind running text.

## 2. Color Strategy and Tokens

**Strategy:** Full Palette (four structural flat planes: Ink Black, Indigo, Vermilion, Gold, anchored over calm matte Paper or Ink Carbon ground). Color commits at structural scale in the frame and never scatters as soft tinted badges over prose.

### Paper Mode (Default Light)

| Token | Value | Role and Contrast |
|---|---|---|
| `--bg-paper` | `#F2EDE3` | Primary reading ground (matte uncoated paper) |
| `--bg-stone` | `#E5E0D4` | Secondary shelf rail, quote block, recessed surface |
| `--rule` | `#CFC9BA` | Standard hairline structural divider |
| `--rule-strong` | `#111111` | Primary section divider and top rules |
| `--ink` | `#111111` | Primary body prose and headings (`16.3:1` on Paper) |
| `--ink-muted` | `#47443E` | Secondary metadata and captions (`8.4:1` on Paper) |
| `--plane-indigo` | `#1E3A8A` | Masthead navigation band, analysis markers (`9.6:1` with `#FFFFFF`) |
| `--plane-vermilion` | `#C42E20` | Primary action plane, active book spine (`5.2:1` with `#FFFFFF`) |
| `--plane-gold` | `#E5B32E` | Cost receipt colophon plane, secondary book spine (`10.8:1` with `#111111`) |
| `--plane-ink` | `#111111` | Brand wordmark cell, dark colophon tile, theme legend panel |
| `--verified` | `#195942` | Verified verbatim quote badge and coverage pass (`7.9:1` on Paper) |
| `--theme-1` | `#C42E20` | Theme 1 plane (Vermilion) |
| `--theme-2` | `#1E3A8A` | Theme 2 plane (Indigo) |
| `--theme-3` | `#C28812` | Theme 3 plane (Ochre Gold) |
| `--theme-4` | `#195942` | Theme 4 plane (Forest Slate) |
| `--theme-5` | `#5B2C6F` | Theme 5 plane (Plum) |
| `--theme-6` | `#8F4214` | Theme 6 plane (Burnt Ochre) |

### Ink Mode (Dark Reading Theme)

| Token | Value | Role and Contrast |
|---|---|---|
| `--bg-paper` | `#121211` | Matte carbon dark reading ground |
| `--bg-stone` | `#1D1C1A` | Recessed shelf rail, quote block, table stripe |
| `--rule` | `#33312C` | Hairline structural divider |
| `--rule-strong` | `#EDE8DE` | Primary section divider |
| `--ink` | `#EDE8DE` | Primary reading prose (`14.8:1` on Ink Carbon) |
| `--ink-muted` | `#B5AFA2` | Secondary metadata and captions (`8.4:1` on Ink Carbon) |
| `--plane-indigo` | `#2648A8` | Masthead navigation band (`7.1:1` with `#FFFFFF`) |
| `--plane-vermilion` | `#D43E2F` | Primary CTA plane (`4.8:1` with `#FFFFFF`) |
| `--plane-gold` | `#E8B838` | Cost receipt colophon plane (`10.7:1` with `#111111`) |
| `--plane-ink` | `#090908` | Brand wordmark cell and deep frame anchor |
| `--verified` | `#4CD49A` | Verified verbatim quote badge (`9.8:1` on `#1D1C1A`) |

## 3. Typography (Self-Hosted WOFF2)

All fonts are self-hosted in `apps/web/public/fonts/` via `impeccable font-fetch`.

- **Display, Navigation, and Structural Grid:** `Schibsted Grotesk` (weights 500, 600, 700, 800; tracking `-0.025em` to `-0.03em` on large headings; `text-wrap: balance`).
- **Long-Form Reading Prose:** `Literata` (weights 400, 500, 600, plus true italic; `16px` to `17px`, line-height `1.68`, measure `62ch` to `72ch`, `text-wrap: pretty`).
- **Provenance Telemetry and Tabular Data ONLY:** `JetBrains Mono` (weights 400, 500, 600; `font-variant-numeric: tabular-nums`) reserved strictly for pipeline IDs, token counts, verification ratios (`80/81`), chapter indices, and exact USD costs (`$2.58`). Never used as decorative chrome for headings or prose.

## 4. Component Grammar and Craft Floor

- **Sharp geometric planes (`border-radius: 0`):** Flat color planes (two-zone masthead bar, catalog volume spines, primary buttons, theme squares) sit cleanly on the grid with zero outlines and zero drop shadows.
- **Primary Button (Tanaka Corner Cut):** Solid `--plane-vermilion` plane with `#FFFFFF` sentence-case `Schibsted Grotesk` text; hover and active states reveal a sharp black corner triangle (`linear-gradient(-45deg, #111111 0 14px, transparent 14px)`).
- **Secondary Button (Gold Action Tab):** Crisp `1px solid var(--rule-strong)` rectangle; hover and active states slide a solid `--plane-gold` square holding a sharp right-pointing arrow triangle.
- **Scalable Catalog Volumes:** Full-width multi-column grid (`repeat(auto-fill, minmax(360px, 1fr))`) of book volumes anchored by a vertical `14px` solid color spine plane beside title, author/series/scope, hook, and clean direct links (`Book overview`, `Read chapters`, `EPUB3`). No fixed sidebar that breaks on large libraries, and no AI cost metrics shouting on catalog cards.
- **Back-of-Book Production Colophon:** AI pipeline version, model, tokens/cache, verified quote ratio, and exact USD cost live in a quiet, dignified printer's colophon at the bottom of each Book Hub (`#colophon`), linked from a single-line inline provenance sidenote under the book header so transparency stays one click away without competing with the book.
- **Browser Chrome Integration:** Custom `::selection` (gold plane with ink text), high-contrast `2px solid` focus-visible rings with `2px` offset, themed scrollbar track/thumb, `text-underline-offset: 4px`, and `color-scheme: light` / `color-scheme: dark` toggled cleanly without flash of wrong theme.
- **Strict Bans Enforced (Impeccable + `yetone/kill-ai-slop`):** No eyebrow/kicker labels or tracked ALL-CAPS label spam, no monospace costume outside code blocks and raw numeric data, no decorative `01/02/03` numbering, no double-repeated information on the same screen, no gradient text, no glassmorphism, no emoji icons, and no em-dashes in UI copy or generated guide prose.

## 5. Layout and Surface Rules

- **Home (`/`):** Book-first scalable catalog library with search, genre filters, and multi-column Color-Plane Press book volumes leading straight into each Book Hub or Chapter Reader.
- **Book Hub (`/books/[slug]`):** Leads with the book (title, byline, hook, primary `"Read chapter by chapter"` CTA, EPUB3 download, and quiet provenance sidenote), followed by Executive Summary, Read-vs-Guide Verdict, Structural Plot Arc, Themes, Story Bible tabs, External Context, and the back-of-book Production Colophon (`#colophon`).
- **Side-by-Side Reader (`/books/[slug]/read`):** Single compact sticky Reading Bar (book back-link, chapter selector, collapsible Themes & chapter map drawer, single/all-chapters toggle, quiet errata button) opening straight into serene Plot summary and Literary analysis columns.
- **Responsive Adaptation:** Clean single-column stacking below `900px` with `>= 44px` primary touch targets and zero horizontal overflow.
