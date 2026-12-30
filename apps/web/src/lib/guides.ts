import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BookGuideSchema, type BookGuide } from "@marginalia/schema";

export interface CatalogRevisionEntry {
  revisionId: string;
  file: string;
  isDefault: boolean;
  scope: "full" | "ch1-15-benchmark";
  notes: string;
  pipelineVersion: string;
  pipelineLabel: string;
  model: string;
  contextModel: string;
  preset: string;
  serviceTier: string;
  costUsd: number;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  thoughtTokens: number;
  apiCalls: number;
  durationSec: number;
  chaptersExpected: number;
  chaptersCovered: number;
  quotesTotal: number;
  quotesVerified: number;
  groundedSourcesCount: number;
  generatedAt: string;
  sourceType: "maintainer" | "cli-pr" | "sponsored";
  contributorHandle: string | null;
}

export interface CatalogBookEntry {
  slug: string;
  title: string;
  author: string;
  series: { name: string; index: number | null } | null;
  publishedYear: number;
  publisher: string | null;
  genres: string[];
  spineColor: string;
  sourceWordCount: number;
  chapterCount: number;
  oneLineHook: string;
  file: string;
  revision: CatalogRevisionEntry;
  revisions: CatalogRevisionEntry[];
}

export interface LoadedBook {
  entry: CatalogBookEntry;
  revision: CatalogRevisionEntry;
  guide: BookGuide;
}

export interface LoadedBookRevision {
  revision: CatalogRevisionEntry;
  guide: BookGuide;
}

export interface PipelineSpec {
  version: string;
  name: string;
  status: "active" | "legacy" | "roadmap";
  releasedAt: string;
  defaultModel: string;
  contextModel: string;
  summary: string;
  passes: Array<{
    title: string;
    model: string;
    detail: string;
    color: string;
  }>;
  guardrails: string[];
  changelog: string[];
}

export const PIPELINE_SPECS: PipelineSpec[] = [
  {
    version: "v2.4",
    name: "Canon-Grounded Environmental Oil + Wiki Design Anchors",
    status: "active",
    releasedAt: "2026-12-30",
    defaultModel: "gemini-helium",
    contextModel: "gemini-helium",
    summary:
      "Fixes close-up AI-oil mugshot faces and off-canon character likenesses: extracts verbatim physical appearance excerpts directly from the source EPUB plus spoiler-safe MediaWiki infobox appearance fields, supports ephemeral wiki character design references (style/pose discarded, never hosted), removes single-portrait European face contamination, and stages all character masters as three-quarter or full-length environmental oil plates with quiet matte planar faces.",
    passes: [
      {
        title: "Pass 0-2.5: Structural EPUB, Skeleton Hybrid & Wiki Grounding",
        model: "gemini-helium + gemini-decision-2",
        detail:
          "Retains Malazan-grade EPUB parsing, automatic >250k-word Skeleton Hybrid, SeriesPriorState continuity, spoiler-safe MediaWiki grounding, and Decision 2 spoiler audit.",
        color: "#111111",
      },
      {
        title: "Visual Stage 2: CC0 Museum Style Pack + Canon Appearance Extraction",
        model: "Cleveland Museum of Art (CC0-1.0) + EPUB/Wiki Extractor",
        detail:
          "Loads verified CC0 museum oil masters (Bocklin, Turner, Delacroix) + 512x512 brushwork macro crop while extracting verbatim EPUB character appearance quotes and spoiler-safe wiki infobox traits.",
        color: "#195942",
      },
      {
        title: "Visual Stage 3: Environmental Figure & Location Oil Masters",
        model: "gemini-nano-banana-3 (2K, high thinking, 2x concurrency)",
        detail:
          "Stages character masters as 2:3 three-quarter/full-length figures in candid profile (head <= 14% of frame, matte planar tones) conditioned on CC0 landscape oils + ephemeral wiki canon design refs (style discarded).",
        color: "#c42e20",
      },
      {
        title: "Visual Stage 4-5: Hybrid Notan Router + Anti-Slop QA Gate",
        model: "gemini-nano-banana-3 + sharp + gemini-decision-2",
        detail:
          "Combines Two-Stage Charcoal Notan -> Multi-Turn Oil vistas with Single-Pass character plates, audited by sharp border detection and atomic Decision 2 anti-slop checks.",
        color: "#1e3a8a",
      },
    ],
    guardrails: [
      "Zero close-up studio oil mugshots: characters are staged environmentally at natural scale with quiet matte planar faces (no waxy specular paint dots or same-face portrait contamination).",
      "Exact EPUB + spoiler-safe Wiki physical grounding enforces canon age, skin tone, hair color, non-human anatomy, and signature weaponry.",
      "Ephemeral wiki design references are never committed or hosted; style and composition come solely from verified CC0 Public Domain museum scans.",
      "Zero non-quoted em-dashes, <= 40 word fair-use quotes, and complete USD cost receipts.",
    ],
    changelog: [
      "v2.4: Added automated EPUB physical-quote extraction, spoiler-safe wiki infobox appearance & ephemeral design-ref conditioning (--wiki-char-refs), environmental 2:3 figure masters (eliminating AI-oil mugshot faces), and 2x Stage 3 concurrency.",
      "v2.3: Replaced synthetic Style Anchor with CC0 Museum Style Packs + 512x512 brushwork macro patches, Hybrid Two-Stage Notan -> Multi-Turn Oil router, and mechanical + Decision 2 Anti-Slop QA.",
      "v2.2: Added Skeleton Hybrid scaling (>250k words), structural Dramatis Personae/Epigraph/Scene-break EPUB parser, SeriesPriorState continuity, and spoiler-safe MediaWiki grounder.",
    ],
  },
  {
    version: "v2.3",
    name: "Archival Master Oil Engine + Hybrid Notan + Anti-Slop QA",
    status: "legacy",
    releasedAt: "2026-12-30",
    defaultModel: "gemini-helium",
    contextModel: "gemini-helium",
    summary:
      "Upgrades the v2.2 Visual Bible to eliminate AI-slop aesthetics completely: replaces self-generated synthetic style anchors with verified CC0 Cleveland Museum of Art masterworks paired with content-stripped 512x512 brushwork macro patches, renders dark-ground gallery oil portraits for character masters, routes monumental scenes through a Two-Stage Charcoal Notan -> Multi-Turn NB3 Oil pass (high thinking), and enforces mechanical fake-border detection plus a 5-point Gemini Decision 2 Anti-Slop Gate.",
    passes: [
      {
        title: "Pass 0-2.5: Structural EPUB, Skeleton Hybrid & Wiki Grounding",
        model: "gemini-helium + gemini-decision-2",
        detail:
          "Retains v2.2's Malazan-grade EPUB parser, automatic >250k-word Skeleton Hybrid, SeriesPriorState reading-order continuity, spoiler-safe MediaWiki grounding, and calibrated Decision 2 spoiler audit.",
        color: "#111111",
      },
      {
        title: "Visual Stage 2: Verified CC0 Museum Style Pack + Macro Patch",
        model: "Cleveland Museum of Art Open Access (CC0-1.0) + sharp",
        detail:
          "Selects a genre-matched CC0 masterwork pack (Sargent, Bocklin, Turner, Goya, Church, Ryder, Rackham, Dore) and extracts a content-stripped 512x512 brushwork & canvas-weave patch to prevent semantic leakage.",
        color: "#195942",
      },
      {
        title: "Visual Stage 3: Dark-Ground Gallery Oil Masters",
        model: "gemini-nano-banana-3 (2K, high thinking)",
        detail:
          "Conditioned on real CC0 oil portraits and the brushwork macro crop so characters emerge from raw umber primed linen with lost edges rather than white-background RPG sheets.",
        color: "#c42e20",
      },
      {
        title: "Visual Stage 4: Hybrid Notan + Dual-Scale Scene Router",
        model: "gemini-nano-banana-3 (1K Notan -> 2K Multi-Turn Oil)",
        detail:
          "Routes monumental vistas, sieges, and Part openers through Turn 1 Charcoal Notan (70/20/10 values) -> Turn 2 Oil Overpainting via previous_interaction_id, and character encounters through Single-Pass Dual-Scale refs.",
        color: "#1e3a8a",
      },
      {
        title: "Visual Stage 5: Mechanical + Decision 2 Anti-Slop QA Gate",
        model: "sharp border detector + gemini-decision-2",
        detail:
          "Mechanically rejects fake parchment margins, scores full-bleed brushwork, outline freedom, and magic restraint, and triggers max 1 conversational NB3 polish pass when flagged.",
        color: "#c28812",
      },
    ],
    guardrails: [
      "Zero synthetic self-generated style anchors: every illustrated book grounds its brushwork in verified CC0 Public Domain museum scans with full artist/museum attribution.",
      "Full-bleed oil canvas contract enforced mechanically (sharp perimeter-vs-interior luminance check) and via Decision 2 hard-fail gates.",
      "Strict 2 to 4 reference input discipline per NB3 shot with explicit exclusion clauses to prevent subject leakage from reference paintings.",
      "Zero living artists, zero non-quoted em-dashes, <= 40 word fair-use quotes, and full transparent USD telemetry.",
    ],
    changelog: [
      "v2.3: Replaced synthetic Style Anchor with CC0 Museum Style Packs + 512x512 brushwork macro patches, dark-ground gallery oil masters, Hybrid Two-Stage Notan -> Multi-Turn Oil router (high thinking), and mechanical + Decision 2 Anti-Slop QA.",
      "v2.2: Added Skeleton Hybrid scaling (>250k words), structural Dramatis Personae/Epigraph/Scene-break EPUB parser, SeriesPriorState continuity, spoiler-safe MediaWiki grounder, Gemini Decision 2 QA, and Nano Banana 3 Visual Bible.",
      "v2.1: Added Recency-Echo chapter boundary text (+14.6% middle-chapter summary fidelity on Mistborn) and 2-step search grounding.",
      "v2.0: Introduced canonical foreshadowingLedger in Pass 1 and switched default preset to gemini-helium.",
    ],
  },
  {
    version: "v2.2",
    name: "Skeleton Hybrid + Wiki Grounding + NB3 Visual Bible",
    status: "legacy",
    releasedAt: "2026-12-30",
    defaultModel: "gemini-helium",
    contextModel: "gemini-helium",
    summary:
      "Built for massive 350k to 450k+ word SFF epics and multi-book series (targeting Malazan Book of the Fallen). Adds automatic Two-Pass Skeleton Hybrid scaling (>250k words), structural Dramatis Personae / Epigraph / Scene-break EPUB parsing, reading-order SeriesPriorState continuity, opt-in spoiler-safe MediaWiki grounding, Gemini Decision 2 calibrated QA, and a consistent Subterranean Press-grade Visual Bible powered by Nano Banana 3.",
    passes: [
      {
        title: "Pass 0: Structural EPUB & Reference Packet",
        model: "Local Node 24",
        detail:
          "Separates Dramatis Personae, Glossary, Maps, and Part-divider poems into an Authoritative Reference Packet while preserving mid-chapter POV scene breaks and chapter epigraphs.",
        color: "#111111",
      },
      {
        title: "Pass 1A/1B: Skeleton Hybrid + Tiered Cast",
        model: "gemini-helium (auto >250k words)",
        detail:
          "Parallel Act-aligned chunks (~100k words each) prevent Context Rot and feed split whole-book synthesis supporting 80+ tiered characters and 45 foreshadowing links.",
        color: "#c42e20",
      },
      {
        title: "Pass 1.5A: Spoiler-Safe Wiki Grounding",
        model: "MediaWiki API + <ref> pruner",
        detail:
          "Opt-in book-scoped subpages, per-book section pruning (<= Book N), inline <ref> sentence filtering, CC BY-SA attribution, and 12-word n-gram hygiene.",
        color: "#195942",
      },
      {
        title: "Pass 2 + 2.5: Hindsight Batches & Decision 2 Gate",
        model: "gemini-helium + gemini-decision-2",
        detail:
          "~76k cached Hindsight Root scales chapter summaries to 1,200w for 20k-word chapters, followed by zero-output-token calibrated spoiler-leak verification.",
        color: "#1e3a8a",
      },
      {
        title: "Visual Bible & Collector Plates (Optional)",
        model: "gemini-nano-banana-3 + gemini-decision-2",
        detail:
          "Master Style Anchor -> Identity-Before-Drama character/location plates -> curated chapter frontispieces and unlabeled SVG-overlay maps with sharp e-ink grayscale derivatives.",
        color: "#c28812",
      },
    ],
    guardrails: [
      "Strict reading-order spoiler boundary (upToBookIndex === N - 1) with reveal-gated aliases for continent-hopping multi-book series.",
      "EPUB ground truth always overrides optional wiki notes; wiki categories, spoiler boxes, and future-book <ref> citations are dropped deterministically.",
      "Visual Identity Catalogue enforces one cohesive Subterranean Press painterly style via numbered Style Anchor + Character Master inputs and STYLE_DENYLIST (no living artists).",
      "Gemini Decision 2 calibrated multimodal QA audits both spoiler safety and visual consistency at $0.10 per 1M input tokens with zero output tokens.",
      "Zero non-quoted em-dashes, <= 40 word fair-use quote/epigraph ceiling, and full USD receipt separation between text, QA, and plates.",
    ],
    changelog: [
      "v2.2: Added Skeleton Hybrid scaling (>250k words), structural Dramatis Personae/Epigraph/Scene-break EPUB parser, SeriesPriorState continuity, spoiler-safe MediaWiki grounder, Gemini Decision 2 QA, and Nano Banana 3 Visual Bible + e-ink plates.",
      "v2.1: Added Recency-Echo chapter boundary text (+14.6% middle-chapter summary fidelity on Mistborn), 2-step search grounding preserving all 15 web citations, and exact post-Jan 12 USD rate card accounting.",
      "v2.0: Introduced canonical foreshadowingLedger in Pass 1, parallel 8-chapter hindsight batches, and switched default preset from gemini-4-neon to gemini-helium.",
      "v1.0: Initial whole-book sequential baseline on gemini-4-neon.",
    ],
  },
  {
    version: "v2.1",
    name: "Helium Hindsight + Recency-Echo",
    status: "legacy",
    releasedAt: "2026-12-29",
    defaultModel: "gemini-helium",
    contextModel: "gemini-helium",
    summary:
      "Production multi-pass pipeline combining whole-book Foreshadowing Ledger seeding, concurrent 8-chapter batches inside Gemini 4's implicit cache window, recency-boundary chapter echoing, 2-step search grounding, and deterministic LCS quote verification.",
    passes: [
      {
        title: "Deterministic EPUB Ingestion",
        model: "Local Node 24",
        detail:
          "Parses EPUB2/EPUB3 in memory, merges Calibre split epigraph files, preserves Part dividers, and discards source text when done.",
        color: "#111111",
      },
      {
        title: "Pass 1: Whole-Book Seed & Ledger",
        model: "gemini-helium (low thinking)",
        detail:
          "Loads the full novel (up to 720k tokens) under one static system prompt to extract 5 to 7 themes, Story Bible, and a 10 to 25 row canonical foreshadowingLedger.",
        color: "#c42e20",
      },
      {
        title: "Pass 2: Parallel Hindsight + Recency-Echo",
        model: "gemini-helium (4 concurrent)",
        detail:
          "Processes 8-chapter / 22k-word batches on standard tier inside the 5-minute cache TTL, echoing only the active batch's raw text to prevent middle-book drop-off.",
        color: "#1e3a8a",
      },
      {
        title: "Pass 3a + 3b: 2-Step Search Grounding",
        model: "gemini-helium + google_search",
        detail:
          "Plain-text web search captures real url_citation annotations, followed by stateless minimal-thinking JSON structuring.",
        color: "#e5b32e",
      },
      {
        title: "Pass 4: Uncoupled Overview & Verification",
        model: "gemini-helium + deterministic audit",
        detail:
          "Generates overview and Read-vs-Guide verdict from ~15k compact tokens, then runs token-LCS quote snapping (>= 0.75), zero-em-dash linting, and exact USD cost accounting.",
        color: "#195942",
      },
    ],
    guardrails: [
      "Anti-slop prose rules: concrete sensory and structural verbs only, zero AI clichés, zero non-quoted em-dashes.",
      "Book-N spoiler discipline: full hindsight within the active novel while strictly sealing sequel revelations.",
      "Fair-use quote ceiling: verbatim anchor quotes target 8 to 35 words (hard cap 40 words) and snap deterministically against the source EPUB.",
      "First-edition appendix awareness: flags or verifies appendix/epigraph discrepancies rather than hallucinating fan-wiki lore.",
      "Cache write discipline: disables explicit write fees when running parallel batches inside implicit cache TTL.",
    ],
    changelog: [
      "v2.1: Added Recency-Echo chapter boundary text (+14.6% middle-chapter summary fidelity on Mistborn), 2-step search grounding preserving all 15 web citations, and exact post-Jan 12 USD rate card accounting.",
      "v2.0: Introduced canonical foreshadowingLedger in Pass 1, parallel 8-chapter hindsight batches, and switched default preset from gemini-4-neon to gemini-helium (3x cheaper and 1.81x faster than gemini-3.8-flash).",
      "v1.0: Initial whole-book sequential baseline on gemini-4-neon (proven on The Fires of December, 45/45 chapters, $5.10).",
    ],
  },
  {
    version: "v1.0",
    name: "Neon Whole-Book Baseline",
    status: "legacy",
    releasedAt: "2026-12-28",
    defaultModel: "gemini-4-neon",
    contextModel: "gemini-4-neon",
    summary:
      "First full-book baseline pipeline using gemini-4-neon across all passes without Recency-Echo or canonical Pass 1 foreshadowing ledger.",
    passes: [
      {
        title: "EPUB Parse & Whole-Book Seed",
        model: "gemini-4-neon",
        detail: "Ingested full novel and generated themes + Story Bible in one pass.",
        color: "#111111",
      },
      {
        title: "Sequential Chapter Batches",
        model: "gemini-4-neon",
        detail: "Generated chapter summaries and analyses without Recency-Echo reinforcement.",
        color: "#1e3a8a",
      },
      {
        title: "Search Grounding & Overview",
        model: "gemini-4-neon",
        detail: "Retrieved 15 web citations and assembled full overview + EPUB3 export.",
        color: "#e5b32e",
      },
    ],
    guardrails: [
      "100% chapter coverage check and verbatim quote verification against source EPUB.",
      "Full-spoiler analysis bounded strictly to the single book.",
    ],
    changelog: [
      "v1.0: Established baseline benchmark on The Fires of December (110k words, 45/45 chapters, 88/90 verified quotes, $5.10 USD).",
    ],
  },
];

export const PRESET_COST_TABLE = [
  {
    preset: "eco",
    model: "gemini-helium",
    tier: "flex (0.5x)",
    thinking: "low",
    recencyEcho: "Off",
    est100kUsd: "$0.45 to $0.65",
    est200kUsd: "$0.95 to $1.35",
    notes: "Lowest cost batch tier; higher latency, ideal for background wishlist runs.",
  },
  {
    preset: "balanced",
    model: "gemini-helium",
    tier: "standard (hot cache)",
    thinking: "low",
    recencyEcho: "On",
    est100kUsd: "$0.80 to $1.05",
    est200kUsd: "$1.50 to $1.90",
    notes: "Default v2.1 production preset; hits ~85 to 95% cache rate at 4x concurrency.",
  },
  {
    preset: "fast",
    model: "gemini-3.8-flash",
    tier: "standard",
    thinking: "low",
    recencyEcho: "On",
    est100kUsd: "$0.85 to $1.15",
    est200kUsd: "$1.70 to $2.20",
    notes: "Empirical testing showed Helium outperforms 3.8 Flash on both speed (1.81x) and quote accuracy.",
  },
  {
    preset: "flagship",
    model: "gemini-4-neon",
    tier: "standard",
    thinking: "low",
    recencyEcho: "On",
    est100kUsd: "$2.40 to $3.20",
    est200kUsd: "$4.60 to $5.80",
    notes: "Highest literary prose density for dense philosophical or experimental novels.",
  },
] as const;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SEED_CANDIDATES = [
  path.resolve(process.cwd(), "seed"),
  path.resolve(process.cwd(), "../../seed"),
  path.resolve(__dirname, "../../../../seed"),
  path.resolve(__dirname, "../../../../../seed"),
];
const SEED_DIR =
  SEED_CANDIDATES.find((dir) => fs.existsSync(path.join(dir, "catalog.json"))) ??
  SEED_CANDIDATES[1];

let cachedCatalog: CatalogBookEntry[] | null = null;
const cachedGuidesByFile = new Map<string, BookGuide>();

export function loadCatalog(): CatalogBookEntry[] {
  if (!cachedCatalog) {
    const raw = fs.readFileSync(path.join(SEED_DIR, "catalog.json"), "utf8");
    cachedCatalog = JSON.parse(raw) as CatalogBookEntry[];
  }
  return cachedCatalog;
}

function loadGuideFile(filename: string): BookGuide {
  let guide = cachedGuidesByFile.get(filename);
  if (!guide) {
    const raw = JSON.parse(fs.readFileSync(path.join(SEED_DIR, filename), "utf8"));
    guide = BookGuideSchema.parse(raw);
    cachedGuidesByFile.set(filename, guide);
  }
  return guide;
}

export function loadBookBySlug(slug: string, revisionId?: string): LoadedBook | null {
  const catalog = loadCatalog();
  const entry = catalog.find((item) => item.slug === slug);
  if (!entry) return null;
  const revision =
    (revisionId ? entry.revisions.find((r) => r.revisionId === revisionId) : null) ??
    entry.revisions.find((r) => r.isDefault) ??
    entry.revision;
  const guide = loadGuideFile(revision.file || entry.file);
  return { entry, revision, guide };
}

export function loadAllRevisionsForBook(slug: string): {
  entry: CatalogBookEntry;
  revisions: LoadedBookRevision[];
} | null {
  const catalog = loadCatalog();
  const entry = catalog.find((item) => item.slug === slug);
  if (!entry) return null;
  return {
    entry,
    revisions: entry.revisions.map((revision) => ({
      revision,
      guide: loadGuideFile(revision.file),
    })),
  };
}

export function loadAllBooks(): LoadedBook[] {
  return loadCatalog().map((entry) => {
    const loaded = loadBookBySlug(entry.slug);
    if (!loaded) throw new Error(`Missing seed guide for ${entry.slug}`);
    return loaded;
  });
}

export function formatUsd(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

export function formatCompactNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export function formatPercent(part: number, total: number): string {
  if (total <= 0) return "100%";
  return `${((part / total) * 100).toFixed(1)}%`;
}

export function splitParagraphs(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}
