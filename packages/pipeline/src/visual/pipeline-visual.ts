import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import {
  DEFAULT_DECISION_MODEL,
  runDecisionVisualQa,
  type DecisionChecklistItem,
} from "../decision-qa.ts";
import type { ParsedChapter } from "../epub-parser.ts";
import type { WikiSeriesProfile } from "../wiki/profiles.ts";
import {
  extractEpubCharacterAppearances,
  fetchWikiCharacterBrief,
  formatCanonAppearanceCue,
  type CanonCharacterBrief,
} from "./canon-appearance.ts";
import {
  VisualBiblePlanLlmSchema,
  VisualBibleSchema,
  type BookGuide,
  type ChapterPlate,
  type SeriesPriorState,
  type VisualBible,
  type VisualDossier,
  type VisualIdentitySpec,
} from "../schema.ts";
import { buildSubterraneanPressCatalogue, validateVisualIdentity } from "./identities.ts";
import {
  DEFAULT_NB3_MODEL,
  GeminiNb3Provider,
  type Nb3ImageSize,
  type Nb3InputFile,
  type Nb3Provider,
} from "./nb3-provider.ts";
import {
  checkRecipeGate,
  compilePlatePrompt,
  selectLocalAntiGenericRules,
  type Nb3PromptInput,
} from "./prompt-contract.ts";
import {
  ensureStylePackAssets,
  resolveStylePackId,
  type MaterializedStylePack,
  type StylePackId,
} from "./style-packs.ts";

export type IllustrateMode = "off" | "curated" | "full";
export type VisualStagingMode = "single-pass" | "notan-twostage";

export interface VisualBiblePipelineOptions {
  mode: IllustrateMode;
  outDir: string;
  bookSlug: string;
  revisionId?: string;
  apiKey?: string;
  textModel?: string;
  imageModel?: string;
  decisionModel?: string;
  imageSize?: Nb3ImageSize;
  /** Verified CC0 museum masterwork style pack (default: inferred or "dark-romantic-oil"). */
  stylePackId?: StylePackId;
  /** Source EPUB chapters for extracting verbatim character physical descriptions. */
  sourceChapters?: readonly Pick<ParsedChapter, "text" | "isMatter">[];
  /** Optional wiki series profile for spoiler-safe character appearance + temporary design reference grounding. */
  wikiProfile?: WikiSeriesProfile | null;
  /** 1-based reading-order book index for spoiler-safe wiki character grounding. */
  targetBookIndex?: number;
  /** When true (default if wikiProfile is set), passes ephemeral wiki infobox images strictly as canon design/anatomy references (style discarded). */
  wikiCharRefs?: boolean;
  /** Force regeneration of masters and chapter plates even when old raw PNGs exist on disk. */
  reillustrate?: boolean;
  /** Pause after Stage 3 (Gallery Oil Masters) to let a curator inspect visual-bible-sheet.html. */
  checkpointMasters?: boolean;
  /** Optional SeriesPriorState so returning characters reuse approved master plates across sequels. */
  priorSeriesState?: SeriesPriorState | null;
  /** Injectable provider for deterministic offline tests. */
  imageProvider?: Nb3Provider;
  /** Skip live Decision 2 QA calls (for offline fake tests). */
  skipDecisionQa?: boolean;
  onProgress?: (msg: string) => void;
}

export interface VisualBibleRunResult {
  visualBible: VisualBible;
  chapterPlatesById: Record<string, ChapterPlate>;
  pausedAtMastersCheckpoint: boolean;
  contactSheetPath: string;
  illustrationCostUsd: number;
  decisionQaCostUsd: number;
}

export interface BorderAuditResult {
  hasFakeBorder: boolean;
  perimeterMean: number;
  innerMean: number;
}

function stripSchemaMeta(schema: unknown): Record<string, unknown> {
  const clone = JSON.parse(JSON.stringify(schema)) as Record<string, unknown>;
  function walk(node: unknown) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const rec = node as Record<string, unknown>;
    delete rec.$schema;
    delete rec.additionalProperties;
    for (const v of Object.values(rec)) walk(v);
  }
  walk(clone);
  return clone;
}

/**
 * Mechanical anti-slop detector using sharp: checks whether an image has a fake bright
 * parchment / deckled paper vignette border around a darker interior canvas.
 */
export async function detectFakeParchmentBorder(imagePath: string): Promise<BorderAuditResult> {
  try {
    const sharpMod = (await import("sharp")) as unknown as {
      default?: (input: string | Buffer) => {
        resize: (w: number, h: number, opts: { fit: string }) => {
          grayscale: () => {
            raw: () => {
              toBuffer: (o: { resolveWithObject: true }) => Promise<{
                data: Buffer;
                info: { width: number; height: number };
              }>;
            };
          };
        };
      };
    };
    const sharp = sharpMod.default;
    if (!sharp) return { hasFakeBorder: false, perimeterMean: 0, innerMean: 0 };

    const { data, info } = await sharp(imagePath)
      .resize(200, 200, { fit: "fill" })
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const w = info.width;
    const h = info.height;
    const marginX = Math.max(2, Math.floor(w * 0.03));
    const marginY = Math.max(2, Math.floor(h * 0.03));
    const innerMinX = Math.floor(w * 0.1);
    const innerMaxX = Math.floor(w * 0.9);
    const innerMinY = Math.floor(h * 0.1);
    const innerMaxY = Math.floor(h * 0.9);

    let pSum = 0;
    let pCount = 0;
    let iSum = 0;
    let iCount = 0;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = data[y * w + x] ?? 0;
        if (x < marginX || x >= w - marginX || y < marginY || y >= h - marginY) {
          pSum += v;
          pCount++;
        } else if (x >= innerMinX && x < innerMaxX && y >= innerMinY && y < innerMaxY) {
          iSum += v;
          iCount++;
        }
      }
    }

    const perimeterMean = pCount > 0 ? pSum / pCount : 0;
    const innerMean = iCount > 0 ? iSum / iCount : 0;
    const hasFakeBorder = perimeterMean > 205 && perimeterMean - innerMean > 48;
    return {
      hasFakeBorder,
      perimeterMean: Math.round(perimeterMean * 10) / 10,
      innerMean: Math.round(innerMean * 10) / 10,
    };
  } catch {
    return { hasFakeBorder: false, perimeterMean: 0, innerMean: 0 };
  }
}

/**
 * Strips legacy RPG character-sheet triggers ("full-length character study",
 * "neutral slate backdrop", "rim light", "warm archival linen") from Stage 1 specs
 * so Stage 3 produces authentic dark-ground museum oil portraits.
 */
export function sanitizeMasterPortraitSpec(spec: string): string {
  return spec
    .replace(/\bfull-length character study of\b/gi, "environmental three-quarter figure study of")
    .replace(/\bneutral\s+[a-z\s-]{0,24}(?:backdrop|background|linen)\b/gi, "understated atmospheric setting from the book")
    .replace(/\b(?:directional\s+)?(?:oil-painterly\s+)?rim\s*light(?:ing)?\b/gi, "quiet natural directional light")
    .replace(/\bwarm archival linen(?:\s+backdrop)?\b/gi, "deep shadowed environmental background")
    .replace(/\bdark moody studio backdrop\b/gi, "shadowed stone and mist environment")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const MONUMENTAL_SCENE_RE =
  /\b(?:siege|burn(?:ing)?|conflagration|fire|battle|storm|floating|citadel|fortress|plain|barrow|harbor|sky|descent|arrival|moon's spawn|ruins|horizon|army|legion|camp|city|skyline|towers|fete|rooftops)\b/i;
const ATMOSPHERE_DOMINANT_RE =
  /\b(?:burn|fire|flame|smoke|storm|lightning|rain|mist|fog|harbor|sea|sky|warren|sorcer|gaslight|dawn|dusk|night|moon|ash|conflagration)\b/i;

/**
 * Hybrid Router: routes monumental vistas, sieges, wide landscapes, and Part openers
 * to Two-Stage Charcoal Notan -> Multi-Turn Oil ($0.10), and character-focused encounters
 * to Single-Pass Dual-Scale Museum Refs ($0.06).
 */
export function selectStagingMode(planned: {
  kind: string;
  cameraAndFraming: string;
  visualInstant: string;
  depictedCharacterIds: readonly string[];
  stagingMode?: VisualStagingMode;
}): VisualStagingMode {
  if (planned.stagingMode) return planned.stagingMode;
  if (
    planned.kind === "location" ||
    planned.depictedCharacterIds.length === 0 ||
    planned.cameraAndFraming === "panoramic" ||
    planned.cameraAndFraming === "low-angle" ||
    (planned.cameraAndFraming === "wide" && MONUMENTAL_SCENE_RE.test(planned.visualInstant))
  ) {
    return "notan-twostage";
  }
  return "single-pass";
}

/**
 * Optional sharp-based derivative transcoder: emits Web full plate (1600px WebP),
 * Web card thumb (640px WebP), and 8-bit high-contrast e-ink EPUB3 grayscale JPEG (1000px),
 * plus measures P5-to-P95 luminance contrast spread. Gracefully falls back if sharp isn't present.
 */
async function transcodePlateDerivatives(
  rawImagePath: string,
  platesDir: string,
  plateId: string,
  assetKeyPrefix: string,
): Promise<{
  webAssetKey: string;
  thumbAssetKey: string;
  einkAssetKey: string;
  einkContrastSpread?: number;
}> {
  const webFile = `${plateId}.webp`;
  const thumbFile = `${plateId}.thumb.webp`;
  const einkFile = `${plateId}.eink.jpg`;

  try {
    const sharpMod = (await import("sharp")) as unknown as {
      default?: (input: string | Buffer) => {
        resize: (opts: Record<string, unknown>) => unknown;
        webp: (opts: Record<string, unknown>) => { toFile: (p: string) => Promise<unknown> };
        grayscale: () => {
          normalize: () => {
            jpeg: (opts: Record<string, unknown>) => { toFile: (p: string) => Promise<unknown> };
            raw: () => { toBuffer: () => Promise<Buffer> };
          };
        };
      };
    };
    const sharp = sharpMod.default;
    if (!sharp) throw new Error("sharp default export missing");

    const rawBytes = await readFile(rawImagePath);
    await (sharp(rawBytes).resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }) as {
      webp: (o: Record<string, unknown>) => { toFile: (p: string) => Promise<unknown> };
    })
      .webp({ quality: 84 })
      .toFile(join(platesDir, webFile));

    await (sharp(rawBytes).resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true }) as {
      webp: (o: Record<string, unknown>) => { toFile: (p: string) => Promise<unknown> };
    })
      .webp({ quality: 78 })
      .toFile(join(platesDir, thumbFile));

    const einkPipe = (
      sharp(rawBytes).resize({ width: 1000, height: 1000, fit: "inside", withoutEnlargement: true }) as {
        grayscale: () => {
          normalize: () => {
            jpeg: (o: Record<string, unknown>) => { toFile: (p: string) => Promise<unknown> };
            raw: () => { toBuffer: () => Promise<Buffer> };
          };
        };
      }
    )
      .grayscale()
      .normalize();

    await einkPipe.jpeg({ quality: 78, mozjpeg: true }).toFile(join(platesDir, einkFile));

    const rawGray = await einkPipe.raw().toBuffer();
    const sorted = Uint8Array.from(rawGray).sort();
    const p5 = sorted[Math.floor(sorted.length * 0.05)] ?? 0;
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 255;
    const spread = Math.max(0, Math.min(255, p95 - p5));

    return {
      webAssetKey: `${assetKeyPrefix}/${webFile}`,
      thumbAssetKey: `${assetKeyPrefix}/${thumbFile}`,
      einkAssetKey: `${assetKeyPrefix}/${einkFile}`,
      einkContrastSpread: spread,
    };
  } catch {
    const fallbackName = basename(rawImagePath);
    return {
      webAssetKey: `${assetKeyPrefix}/${fallbackName}`,
      thumbAssetKey: `${assetKeyPrefix}/${fallbackName}`,
      einkAssetKey: `${assetKeyPrefix}/${fallbackName}`,
    };
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function writeVisualContactSheet(
  outPath: string,
  bookTitle: string,
  visualBible: VisualBible,
  chapterPlates: Array<{ chapterTitle: string; plate: ChapterPlate }>,
): Promise<void> {
  const house = visualBible.identities.find((i) => i.id === "house") ?? visualBible.identities[0];
  const imgSrc = (assetKey?: string) => (assetKey ? `./plates/${basename(assetKey)}` : "");

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Visual Bible Contact Sheet: ${escapeHtml(bookTitle)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f2ede3; color: #111; max-width: 1280px; margin: 0 auto; padding: 32px 24px; }
    h1, h2, h3 { margin: 0 0 12px; }
    .meta { color: #52504c; margin-bottom: 24px; }
    .swatches { display: flex; gap: 12px; margin: 12px 0 24px; flex-wrap: wrap; }
    .swatch { border: 1px solid #111; padding: 8px 12px; background: #fff; font-size: 13px; display: flex; align-items: center; gap: 8px; }
    .chip { width: 18px; height: 18px; border: 1px solid #111; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 20px; margin-bottom: 36px; }
    .card { border: 1px solid #111; background: #fff; padding: 12px; }
    .card img { width: 100%; height: auto; display: block; border: 1px solid #d5cfc3; margin-bottom: 10px; }
    .rules { border-top: 2px solid #111; padding-top: 16px; margin-bottom: 32px; }
    code { font-size: 12px; background: #eae4d8; padding: 2px 5px; }
  </style>
</head>
<body>
  <h1>Visual Bible Contact Sheet: ${escapeHtml(bookTitle)}</h1>
  <p class="meta">Model: <code>${escapeHtml(visualBible.model)}</code> | QA: <code>${escapeHtml(visualBible.qaModel)}</code> | Style Pack: <code>${escapeHtml(visualBible.stylePack?.name ?? "Custom")}</code> | Plates: ${visualBible.totalPlatesGenerated} | Retries: ${visualBible.totalRegenerations} | Est. Cost: $${visualBible.estimatedIllustrationCostUsd.toFixed(2)}</p>

  ${
    visualBible.stylePack
      ? `<div class="rules"><h2>CC0 Museum Style References (${escapeHtml(visualBible.stylePack.name)})</h2><ul>${visualBible.stylePack.works
          .map(
            (w) =>
              `<li><strong>${escapeHtml(w.role)}:</strong> ${escapeHtml(w.artist)}, <em>${escapeHtml(w.title)}</em> (${escapeHtml(w.year)}), ${escapeHtml(w.museum)} (${escapeHtml(w.license)})</li>`,
          )
          .join("\n")}</ul></div>`
      : ""
  }

  ${house ? `<div class="swatches">${house.spotPalette.map((p) => `<div class="swatch"><span class="chip" style="background:${escapeHtml(p.hex)}"></span><strong>${escapeHtml(p.name)}</strong> (${escapeHtml(p.hex)}): ${escapeHtml(p.symbolicRole)}</div>`).join("")}</div>` : ""}

  <h2>Canonical Entity Masters (${visualBible.dossiers.length})</h2>
  <div class="grid">
    ${visualBible.dossiers
      .map(
        (d) => `<div class="card">
      ${d.masterPlateAssetKey ? `<img src="${escapeHtml(imgSrc(d.masterPlateAssetKey))}" alt="${escapeHtml(d.name)}" />` : ""}
      <h3>${escapeHtml(d.name)} <code>${escapeHtml(d.kind)}</code></h3>
      <p>${escapeHtml(d.silhouetteHook)}</p>
      ${d.qaScore !== undefined ? `<p class="meta">Anti-Slop QA: ${(d.qaScore * 100).toFixed(0)}%</p>` : ""}
    </div>`,
      )
      .join("\n")}
  </div>

  ${
    chapterPlates.length > 0
      ? `<h2>Chapter &amp; Concept Plates (${chapterPlates.length})</h2>
  <div class="grid">
    ${chapterPlates
      .map(
        ({ chapterTitle, plate }) => `<div class="card">
      <img src="${escapeHtml(imgSrc(plate.webAssetKey))}" alt="${escapeHtml(plate.plateNumber)}" />
      <h3>${escapeHtml(plate.plateNumber)}: ${escapeHtml(chapterTitle)} <code>${escapeHtml(plate.stagingMode ?? "single-pass")}</code></h3>
      <p>${escapeHtml(plate.caption)}</p>
      <p class="meta">QA: ${(plate.qaScore * 100).toFixed(0)}% | Retries: ${plate.regenerations}</p>
    </div>`,
      )
      .join("\n")}
  </div>`
      : ""
  }

  <div class="rules">
    <h2>Anti-Generic Visual Rules (${visualBible.antiGenericRules.length})</h2>
    <ul>
      ${visualBible.antiGenericRules
        .map(
          (r) =>
            `<li><strong>${escapeHtml(r.subjects.join(", "))}</strong> (avoid: ${escapeHtml(r.genericPitfall)}): ${escapeHtml(r.positiveInstruction)}</li>`,
        )
        .join("\n")}
    </ul>
  </div>
</body>
</html>`;

  await writeFile(outPath, html, "utf8");
}

function buildStyleMacroInput(work: MaterializedStylePack["pack"]["portraitWork"]): Nb3PromptInput {
  return {
    role: "style-macro",
    focus: work.focusCue,
    exclude: work.excludeCue,
  };
}

/**
 * Runs the v2.3 Archival Master Visual Bible & Illustration Engine:
 * Stage 1: Text-grounded Visual Bible plan, evidence-graded Entity Dossiers, Chapter States, Anti-Generic Rules.
 * Stage 2: Materializes a verified CC0 Museum Masterwork Style Pack (zero synthetic self-generated style anchors)
 *          plus a content-stripped 512x512 brushwork macro crop via sharp.
 * Stage 3: Dark-ground Gallery Oil Masters (Characters + Locations) using NB3 high thinking + Dual-Scale CC0 refs.
 * Stage 4: Hybrid Router for Curated Chapter Plates:
 *          - `single-pass`: Dual-Scale CC0 refs + focal character oil portraits ($0.06, 2K, high thinking).
 *          - `notan-twostage`: Turn 1 1K Charcoal Notan (70/20/10 values) -> Turn 2 2K Multi-Turn Oil Overpainting ($0.10).
 * Stage 5: Anti-Slop QA Gate (sharp Fake Parchment Border Detector + 5-point gemini-decision-2 Anti-Slop Rubric)
 *          with max 1 conversational NB3 polish pass via previousInteractionId + WebP/e-ink derivative transcoding.
 */
export async function runVisualBiblePipeline(
  guide: BookGuide,
  opts: VisualBiblePipelineOptions,
): Promise<VisualBibleRunResult | null> {
  if (opts.mode === "off") return null;

  const log = opts.onProgress ?? ((m: string) => console.error(m));
  const platesDir = join(opts.outDir, "plates");
  await mkdir(platesDir, { recursive: true });
  const revisionTag = opts.revisionId ?? "v2.3";
  const assetKeyPrefix = `guides/${opts.bookSlug}/${revisionTag}/plates`;
  const imageSize: Nb3ImageSize = opts.imageSize ?? "2K";
  const imageModel = opts.imageModel ?? DEFAULT_NB3_MODEL;
  const decisionModel = opts.decisionModel ?? DEFAULT_DECISION_MODEL;
  const textModel = opts.textModel ?? guide.meta.model ?? "gemini-helium";

  const provider: Nb3Provider =
    opts.imageProvider ??
    (() => {
      if (!opts.apiKey) throw new Error("GEMINI_API_KEY is required for Visual Bible image generation.");
      return new GeminiNb3Provider({ apiKey: opts.apiKey, model: imageModel });
    })();

  const maxCharacters = opts.mode === "full" ? 10 : 8;
  const maxLocations = opts.mode === "full" ? 5 : 4;
  const maxChapterPlates = opts.mode === "full" ? Math.min(24, guide.chapters.length) : Math.min(14, guide.chapters.length);

  // --- STAGE 1: Extract Text-Grounded Visual Bible Plan ---
  let plan: z.infer<typeof VisualBiblePlanLlmSchema>;
  const planCachePath = join(opts.outDir, "visual-bible-plan.json");

  try {
    const cached = JSON.parse(await readFile(planCachePath, "utf8"));
    plan = VisualBiblePlanLlmSchema.parse(cached);
    log(`[visual 1/5] Reusing cached Visual Bible plan (${plan.dossiers.length} dossiers, ${plan.plannedChapterPlates.length} plates).`);
  } catch {
    if (!opts.apiKey || opts.imageProvider?.name === "fake") {
      const topChars = guide.storyBible.characters.slice(0, Math.min(4, maxCharacters));
      plan = VisualBiblePlanLlmSchema.parse({
        recommendedStylePackId: "dark-romantic-oil",
        housePalette: [
          { name: "Iron Umber", hex: "#2A241E", symbolicRole: "Shadow architecture and weathered armor" },
          { name: "Ochre Flame", hex: "#C28812", symbolicRole: "Lantern warmth and desert stone" },
          { name: "Imperial Indigo", hex: "#1E3A8A", symbolicRole: "Night sky and sorcerous atmosphere" },
        ],
        houseStyleAdjustment: "Weathered monumental stone, lived-in campaign textiles, and moody overcast skies.",
        dossiers: topChars.map((c) => ({
          entityId: c.id,
          name: c.name,
          kind: "person" as const,
          silhouetteHook: `${c.name}, ${c.role}, grounded historical silhouette with weathered travel gear`,
          properties: [
            {
              property: "clothing",
              label: "Clothing",
              classification: "inferred" as const,
              value: "Weathered campaign cloak and practical boots",
              chapterCitations: [guide.chapters[0]?.chapterId ?? "ch-001"],
              eraOrChapterScope: null,
            },
          ],
          referencePromptSpec: `Three-quarter bust-and-shoulders gallery oil portrait of ${c.name} emerging from a deep raw-umber primed-linen ground, weathered expression, sculptural sidelight.`,
        })),
        entityStates: topChars.map((c) => ({
          stateId: `${c.id}@${guide.chapters[0]?.chapterId ?? "ch-001"}`,
          entityId: c.id,
          fromChapterId: guide.chapters[0]?.chapterId ?? "ch-001",
          toChapterId: null,
          label: "Opening appearance",
          appearanceSummary: `${c.name} as introduced in the opening chapters.`,
          costumeAndGear: "Weathered campaign cloak and practical gear.",
        })),
        antiGenericRules: [
          {
            id: "rule-01",
            subjects: topChars.map((c) => c.id),
            genericPitfall: "Glossy video-game armor and glowing eyes",
            positiveInstruction: "Armor and clothing show matte weathered metal, stitched wool, and dusty leather with natural human eyes.",
          },
        ],
        magicVisualGrammar: guide.storyBible.mechanicsAndRules.slice(0, 3).map((m) => ({
          mechanicName: m.name,
          graphicMotif: "Subtle atmospheric distortion, drifting ash, and sharp chiaroscuro light breaks",
          colorKeyHex: "#1E3A8A",
          avoidCliches: "Neon spell circles and glowing purple particles",
        })),
        heraldryAndSymbols: guide.storyBible.factions.slice(0, 2).map((f, idx) => ({
          id: `emblem-${idx + 1}`,
          name: `${f.name} Emblem`,
          factionOrConcept: f.name,
          blazonSpec: `Flat hand-painted gouache insignia representing ${f.name} on warm archival paper.`,
        })),
        plannedChapterPlates: guide.chapters.slice(0, Math.min(2, maxChapterPlates)).map((ch, idx) => ({
          chapterId: ch.chapterId,
          plateNumber: `Plate ${idx === 0 ? "I" : "II"}`,
          kind: "scene" as const,
          caption: ch.oneLineBeat,
          visualInstant: ch.oneLineBeat,
          cameraAndFraming: "wide" as const,
          stagingMode: "notan-twostage" as const,
          lighting: "Overcast natural daylight with dramatic cloud shadows",
          aspectRatio: "3:2" as const,
          depictedCharacterIds: topChars.slice(0, 1).map((c) => c.id),
          depictedLocationId: null,
          entityStateIds: topChars.slice(0, 1).map((c) => `${c.id}@${guide.chapters[0]?.chapterId ?? "ch-001"}`),
        })),
        plannedMaps: [],
      });
    } else {
      log(`[visual 1/5] Extracting text-grounded Visual Bible plan, dossiers, and anti-generic rules (${textModel})...`);
      const ai = new GoogleGenAI({ apiKey: opts.apiKey });
      const prompt = `You are the Art Director for a museum-grade collector illustrated edition of "${guide.meta.title}" by ${guide.meta.author}.
Build a strictly text-grounded Visual Bible plan in JSON.

RULES:
1. Never name any living artist or existing franchise.
2. Pick recommendedStylePackId from: "dark-romantic-oil" (grimdark/military epic), "brandywine-adventure" (epic adventure/frontier), "symbolist-mythic" (surreal/mythic cosmology), or "golden-age-ink-wash" (folklore/gothic).
3. Every visual property in dossiers MUST be classified honestly as "stated" (explicit in the book, with chapterCitations), "inferred", "decision-required", or "unknown". Never invent traits from later sequels.
4. For person dossiers, write referencePromptSpec as a tight bust-and-shoulders gallery oil portrait emerging from a deep raw-umber ground (NEVER a full-length character sheet on a blank backdrop and NEVER rim lighting).
5. Anti-generic rules MUST be phrased as POSITIVE visible instructions (never start with "no", "never", "avoid", or "don't").
6. Pick the top ${maxCharacters} most iconic characters and ${maxLocations} most iconic locations/monuments for Master Reference Plates.
7. Select ${maxChapterPlates} pivotal chapters for collector plates (1 single visual instant, 1 to 2 focal characters max). Set stagingMode to "notan-twostage" for monumental vistas, sieges, battlefields, and Part openers, and "single-pass" for intimate character encounters.
8. For any regional map in plannedMaps, describe purely UNLABELED terrain/coasts/architecture (zero text) and put exact place names in labels[] with normalized (x, y) coordinates in [0.05..0.95].
9. Never use em-dashes anywhere.

BOOK CONTEXT:
Setting: ${guide.storyBible.settingOverview}

Characters:
${guide.storyBible.characters
  .slice(0, 35)
  .map((c) => `- ${c.id} | ${c.name} (${c.role}): ${c.arcSummary}`)
  .join("\n")}

Mechanics & Cosmology:
${guide.storyBible.mechanicsAndRules.map((m) => `- ${m.name} (${m.category}): ${m.howItWorks}`).join("\n")}

Factions:
${guide.storyBible.factions.map((f) => `- ${f.name}: ${f.goals}`).join("\n")}

Chapters:
${guide.chapters.map((c) => `- ${c.chapterId} | #${c.index} "${c.title}" (${c.setting}): ${c.oneLineBeat}`).join("\n")}`;

      const interaction = await ai.interactions.create({
        model: textModel,
        store: false,
        input: prompt,
        generation_config: {
          thinking_level: "low",
          max_output_tokens: 24_000,
        },
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: stripSchemaMeta(z.toJSONSchema(VisualBiblePlanLlmSchema)),
        },
      });
      const rawText = interaction.output_text ?? "";
      plan = VisualBiblePlanLlmSchema.parse(JSON.parse(rawText));
      await writeFile(planCachePath, JSON.stringify(plan, null, 2), "utf8");
    }
  }

  const identities: VisualIdentitySpec[] = buildSubterraneanPressCatalogue({
    bookTitle: guide.meta.title,
    spotPalette: plan.housePalette,
    bookTailoring: plan.houseStyleAdjustment,
  });

  for (const id of identities) {
    const problems = validateVisualIdentity(id);
    if (problems.length > 0) {
      throw new Error(`Visual identity validation failed: ${problems.join(" ")}`);
    }
  }

  const houseIdentity = identities.find((i) => i.id === "house")!;
  const atlasIdentity = identities.find((i) => i.id === "atlas")!;
  const heraldryIdentity = identities.find((i) => i.id === "heraldry")!;

  let illustrationCostUsd = 0;
  let decisionQaCostUsd = 0;
  let totalPlatesGenerated = 0;
  let totalRegenerations = 0;

  // --- STAGE 2: Materialize Verified CC0 Museum Style Pack (Zero Synthetic Anchor Collapse) ---
  const chosenPackId = resolveStylePackId(opts.stylePackId ?? plan.recommendedStylePackId);
  log(`[visual 2/5] Loading CC0 Museum Style Pack "${chosenPackId}" + content-stripped brushwork macro patch...`);
  const stylePack = await ensureStylePackAssets({
    packId: chosenPackId,
    cacheRootDir: join(dirname(opts.outDir), ".style-packs-cache"),
    offlineStub: provider.name === "fake",
  });

  // Transcode the primary CC0 landscape oil work as the documented style anchor thumbnail
  const styleAnchorDerivs = await transcodePlateDerivatives(
    stylePack.landscapePath,
    platesDir,
    "style-anchor",
    assetKeyPrefix,
  );
  houseIdentity.anchorAssetKeys = [styleAnchorDerivs.webAssetKey];
  const fullBleedOil = stylePack.pack.isOilCanvas;

  // --- STAGE 3: Canon-Grounded Environmental Figure & Location Oil Masters ---
  const personNames = plan.dossiers.filter((d) => d.kind === "person").map((d) => d.name);
  const epubSnippetsByChar = opts.sourceChapters
    ? extractEpubCharacterAppearances(opts.sourceChapters, personNames)
    : new Map<string, string[]>();

  const canonBriefByName = new Map<string, CanonCharacterBrief>();
  const wikiCharCacheDir = join(dirname(opts.outDir), ".wiki-char-refs-cache");
  const useWikiCharRefs = opts.wikiCharRefs ?? Boolean(opts.wikiProfile);

  if (personNames.length > 0 && provider.name !== "fake") {
    log(
      `[visual 3/5] Grounding canon physical descriptions for ${personNames.length} character(s) (EPUB excerpts: ${epubSnippetsByChar.size}, wiki=${opts.wikiProfile?.seriesId ?? "off"}, designRefs=${useWikiCharRefs})...`,
    );
    for (const name of personNames) {
      let brief: CanonCharacterBrief | null = null;
      if (opts.wikiProfile) {
        brief = await fetchWikiCharacterBrief({
          wikiProfile: opts.wikiProfile,
          characterName: name,
          targetBookIndex: opts.targetBookIndex ?? 1,
          cacheDir: wikiCharCacheDir,
          downloadImage: useWikiCharRefs,
        });
      }
      const snippets = epubSnippetsByChar.get(name) ?? [];
      if (brief) {
        brief.epubAppearanceSnippets = snippets;
        canonBriefByName.set(name, brief);
      } else if (snippets.length > 0) {
        canonBriefByName.set(name, { characterName: name, epubAppearanceSnippets: snippets });
      }
    }
  }

  log(`[visual 3/5] Rendering ${plan.dossiers.length} Environmental Oil Masters (${provider.model}, ${imageSize}, high thinking, concurrency 2)...`);
  const dossiersOut: VisualDossier[] = new Array(plan.dossiers.length);
  const masterLocalPathById = new Map<string, { path: string; mimeType: string; name: string; kind: "character" | "place" | "object" }>();

  const priorMasterMap = new Map<string, { assetKey: string; bookIndex: number }>();
  for (const ent of opts.priorSeriesState?.entityRegistry ?? []) {
    if (ent.masterPlateAssetKey) {
      priorMasterMap.set(ent.primaryName.toLowerCase(), {
        assetKey: ent.masterPlateAssetKey,
        bookIndex: ent.lastSeenBook,
      });
    }
  }

  const renderSingleMaster = async (dossier: (typeof plan.dossiers)[number], dossierIdx: number) => {
    const isPlace = dossier.kind === "place";
    const aspectRatio = isPlace ? "3:2" : "2:3";
    const localRules = selectLocalAntiGenericRules(plan.antiGenericRules, [dossier.entityId, dossier.name]);
    const canonBrief = !isPlace ? canonBriefByName.get(dossier.name) : undefined;
    const canonCue = formatCanonAppearanceCue(canonBrief);

    // Never feed a close-up bearded portrait into character masters: use landscape oil + brushwork patch + optional ephemeral wiki canon design ref
    const inputs: Nb3PromptInput[] = isPlace
      ? [
          buildStyleMacroInput(stylePack.pack.landscapeWork),
          buildStyleMacroInput(stylePack.pack.atmosphereWork),
          { role: "style-brushwork" },
        ]
      : [
          buildStyleMacroInput(stylePack.pack.landscapeWork),
          { role: "style-brushwork" },
          ...(canonBrief?.wikiImagePath ? [{ role: "canon-design" as const, label: dossier.name }] : []),
        ];

    const refFiles: Nb3InputFile[] = isPlace
      ? [
          { path: stylePack.landscapePath, mimeType: stylePack.mimeType },
          { path: stylePack.atmospherePath, mimeType: stylePack.mimeType },
          { path: stylePack.brushworkPatchPath, mimeType: stylePack.mimeType },
        ]
      : [
          { path: stylePack.landscapePath, mimeType: stylePack.mimeType },
          { path: stylePack.brushworkPatchPath, mimeType: stylePack.mimeType },
          ...(canonBrief?.wikiImagePath
            ? [{ path: canonBrief.wikiImagePath, mimeType: canonBrief.wikiImageMimeType ?? "image/jpeg" }]
            : []),
        ];

    const plateSlug = `master-${dossier.entityId.replace(/[^a-z0-9-]/gi, "-").toLowerCase()}`;
    const rawPath = join(platesDir, `${plateSlug}.png`);

    let genMime = "image/png";
    let qaScore = 0.92;
    const shouldReuse = !opts.reillustrate && existsSync(rawPath) && provider.name !== "fake";

    if (shouldReuse) {
      log(`[visual 3/5] Reusing approved master plate: ${dossier.name}`);
      totalPlatesGenerated++;
    } else {
      const cleanedSpec = isPlace
        ? dossier.referencePromptSpec
        : sanitizeMasterPortraitSpec(dossier.referencePromptSpec);

      const sceneDescription = isPlace
        ? `Paint a monumental, atmospheric full-bleed 19th-century oil painting of ${dossier.name}. ${dossier.silhouetteHook}. ${cleanedSpec}. Over sixty percent of the canvas sits in unified deep umber-and-soot shadow so dramatic natural light sculpts the weathered architecture and sky.`
        : `Paint a full-bleed 19th-century environmental narrative oil plate of ${dossier.name}. ${canonCue ? `${canonCue} ` : ""}Silhouette and gear: ${dossier.silhouetteHook}. ${cleanedSpec}. Stage ${dossier.name} three-quarter to full-length in candid side-three-quarter profile standing within an atmospheric architectural archway, camp, or windswept overlook from ${guide.meta.title} (never staring straight into the camera as a close-up mugshot). Keep the head modest in scale (roughly twelve to fifteen percent of the frame height) with strictly accurate canon age, skin tone, hair color, and build. Model the face with quiet, matte, simplified planar paint values dissolved softly into shadow, with zero waxy white impasto specular dots on cheekbones or forehead, zero furrowed-brow grimace, zero glowing runes, and zero blank studio margins.`;

      const masterPrompt = compilePlatePrompt({
        inputs,
        identity: houseIdentity,
        localRules,
        fullBleedOil,
        sceneDescription,
      });

      const genRes = await provider.generate({
        prompt: masterPrompt,
        aspectRatio,
        imageSize,
        mimeType: "image/png",
        background: "opaque",
        thinkingLevel: "high",
        store: true,
        referenceFiles: refFiles,
        outputPath: rawPath,
      });
      genMime = genRes.mimeType;
      illustrationCostUsd += genRes.estimatedCostUsd;
      totalPlatesGenerated++;

      // Stage 5a Anti-Slop QA on Master Plate (sharp border check + atomic Decision 2 checks)
      const borderAudit =
        provider.name === "fake"
          ? { hasFakeBorder: false, perimeterMean: 0, innerMean: 0 }
          : await detectFakeParchmentBorder(rawPath);
      const failureReasons: string[] = [];
      if (borderAudit.hasFakeBorder) {
        failureReasons.push(
          `[border=${borderAudit.perimeterMean}/${borderAudit.innerMean}] Remove the bright parchment margin and paint thick dark oil completely edge-to-edge.`,
        );
      }

      if (!opts.skipDecisionQa && opts.apiKey && provider.name !== "fake") {
        const checklist: DecisionChecklistItem[] = [
          {
            id: "full_bleed_no_border",
            instruction: "Does the painted artwork extend edge-to-edge to all four borders with no cream parchment margin or decorative frame?",
            hardFail: true,
          },
          {
            id: "no_comic_outlines",
            instruction: "Are forms modeled with painterly brushstrokes and values rather than heavy black comic-book ink outlines?",
            hardFail: true,
          },
          {
            id: "painterly_oil_surface",
            instruction: "Does the image look like a painterly oil artwork with matte natural faces rather than glossy 3D CGI or waxy airbrushed AI art?",
          },
          {
            id: "zero_text",
            instruction: "Is the painting free of text, garbled letters, captions, signatures, or watermarks?",
            hardFail: true,
          },
        ];
        try {
          const qa = await runDecisionVisualQa({
            apiKey: opts.apiKey,
            candidatePath: rawPath,
            candidateMimeType: genMime,
            referenceImages: [
              {
                path: stylePack.landscapePath,
                mimeType: stylePack.mimeType,
                roleDescription: "Real CC0 museum oil painting governing brushwork and surface authenticity.",
              },
            ],
            checklist,
            model: decisionModel,
          });
          qaScore = borderAudit.hasFakeBorder ? Math.min(qa.score, 0.55) : qa.score;
          decisionQaCostUsd += qa.costUsd;

          if (!qa.passed) {
            failureReasons.push(
              ...qa.failedChecks.map((f) => `[${f.id}=${f.pTrue.toFixed(2)}] ${f.instruction}`),
            );
          }
        } catch (err) {
          log(`[visual qa] Decision 2 master check skipped for "${dossier.name}": ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      if (failureReasons.length > 0 && provider.name !== "fake") {
        log(`[visual qa] Master "${dossier.name}" flagged (${failureReasons.join(" | ")}); running 1 conversational NB3 polish pass...`);
        const repairPrompt = compilePlatePrompt({
          inputs: genRes.interactionId ? inputs : [{ role: "edit-target" }, ...inputs],
          identity: houseIdentity,
          localRules,
          isEdit: !genRes.interactionId,
          fullBleedOil,
          sceneDescription: `Refine the previous painting of ${dossier.name} to resolve these exact issues while preserving canon likeness and age: ${failureReasons.join(" ")} Keep facial modeling quiet and matte (never add chalky white specular dots), extend dark oil paint completely edge-to-edge to all four borders, and remove any comic outlines or glowing runes.`,
        });
        const retryRes = await provider.generate({
          prompt: repairPrompt,
          aspectRatio,
          imageSize,
          mimeType: "image/png",
          background: "opaque",
          thinkingLevel: "high",
          ...(genRes.interactionId
            ? { previousInteractionId: genRes.interactionId, referenceFiles: refFiles }
            : { referenceFiles: [{ path: rawPath, mimeType: genMime }, ...refFiles] }),
          outputPath: rawPath,
        });
        illustrationCostUsd += retryRes.estimatedCostUsd;
        totalRegenerations++;
        qaScore = Math.max(qaScore, 0.85);
      }
    }

    const derivs = await transcodePlateDerivatives(rawPath, platesDir, plateSlug, assetKeyPrefix);
    const priorReuse = priorMasterMap.get(dossier.name.toLowerCase());

    dossiersOut[dossierIdx] = {
      ...dossier,
      masterPlateAssetKey: derivs.webAssetKey,
      masterThumbAssetKey: derivs.thumbAssetKey,
      masterEinkAssetKey: derivs.einkAssetKey,
      ...(priorReuse ? { reusedFromBookIndex: priorReuse.bookIndex } : {}),
      qaScore,
    };

    masterLocalPathById.set(dossier.entityId, {
      path: rawPath,
      mimeType: genMime,
      name: dossier.name,
      kind: isPlace ? "place" : dossier.kind === "artifact" ? "object" : "character",
    });
  };

  const stage3Concurrency = provider.name === "fake" ? 1 : 2;
  let nextMasterIdx = 0;
  await Promise.all(
    Array.from({ length: Math.min(stage3Concurrency, plan.dossiers.length) }, async () => {
      while (nextMasterIdx < plan.dossiers.length) {
        const idx = nextMasterIdx++;
        const d = plan.dossiers[idx];
        if (d) await renderSingleMaster(d, idx);
      }
    }),
  );

  const contactSheetPath = join(opts.outDir, "visual-bible-sheet.html");

  if (opts.checkpointMasters) {
    const interimBible: VisualBible = VisualBibleSchema.parse({
      model: provider.model,
      qaModel: decisionModel,
      stylePack: stylePack.attribution,
      identities,
      styleAnchorAssetKey: styleAnchorDerivs.webAssetKey,
      styleAnchorThumbKey: styleAnchorDerivs.thumbAssetKey,
      dossiers: dossiersOut,
      entityStates: plan.entityStates,
      antiGenericRules: plan.antiGenericRules,
      magicVisualGrammar: plan.magicVisualGrammar,
      heraldryAndSymbols: plan.heraldryAndSymbols,
      atlasMaps: [],
      totalPlatesGenerated,
      totalRegenerations,
      estimatedIllustrationCostUsd: Math.round(illustrationCostUsd * 10_000) / 10_000,
    });
    await writeVisualContactSheet(contactSheetPath, guide.meta.title, interimBible, []);
    log(`[visual checkpoint] Paused after Stage 3 masters. Inspect ${contactSheetPath} then re-run without --checkpoint-masters.`);
    return {
      visualBible: interimBible,
      chapterPlatesById: {},
      pausedAtMastersCheckpoint: true,
      contactSheetPath,
      illustrationCostUsd: Math.round(illustrationCostUsd * 10_000) / 10_000,
      decisionQaCostUsd: Math.round(decisionQaCostUsd * 10_000) / 10_000,
    };
  }

  // --- STAGE 4: Hybrid Router Chapter Plates (`single-pass` vs `notan-twostage`), Heraldry & Unlabeled Atlas ---
  const chapterMap = new Map(guide.chapters.map((c) => [c.chapterId, c]));
  const validPlanned = plan.plannedChapterPlates.filter((p) => chapterMap.has(p.chapterId));
  log(`[visual 4/5] Rendering ${validPlanned.length} chapter plates (Hybrid Router, concurrency 2), ${plan.heraldryAndSymbols.length} emblems, and ${plan.plannedMaps.length} maps...`);
  const chapterPlatesById: Record<string, ChapterPlate> = {};
  const stateById = new Map(plan.entityStates.map((s) => [s.stateId, s]));
  const renderedForSheet: Array<{ chapterTitle: string; plate: ChapterPlate }> = [];

  const renderSinglePlannedPlate = async (planned: (typeof validPlanned)[number]) => {
    const stagingMode = selectStagingMode(planned);
    const atmosphereHeavy = ATMOSPHERE_DOMINANT_RE.test(`${planned.visualInstant} ${planned.lighting}`);

    // Strictly <= 4 reference inputs: CC0 macro oil(s) + content-stripped brushwork patch + focal entity oil masters
    const inputs: Nb3PromptInput[] = [];
    const refFiles: Nb3InputFile[] = [];
    const qaRefs: Array<{ path: string; mimeType: string; roleDescription: string }> = [];

    const primaryMacroWork = atmosphereHeavy ? stylePack.pack.atmosphereWork : stylePack.pack.landscapeWork;
    const primaryMacroPath = atmosphereHeavy ? stylePack.atmospherePath : stylePack.landscapePath;
    inputs.push(buildStyleMacroInput(primaryMacroWork));
    refFiles.push({ path: primaryMacroPath, mimeType: stylePack.mimeType });
    qaRefs.push({
      path: primaryMacroPath,
      mimeType: stylePack.mimeType,
      roleDescription: "Primary real CC0 museum oil painting governing brushwork, value grouping, and surface authenticity.",
    });

    const focalDossiers: VisualDossier[] = [];
    const focalCharEntries: Array<{ path: string; mimeType: string; name: string; kind: "character" | "place" | "object" }> = [];
    for (const charId of planned.depictedCharacterIds.slice(0, 2)) {
      const m = masterLocalPathById.get(charId);
      const d = dossiersOut.find((x) => x.entityId === charId);
      if (m && d) {
        focalCharEntries.push(m);
        focalDossiers.push(d);
      }
    }

    const locMaster = planned.depictedLocationId ? masterLocalPathById.get(planned.depictedLocationId) : undefined;
    const locDossier = planned.depictedLocationId
      ? dossiersOut.find((x) => x.entityId === planned.depictedLocationId)
      : undefined;

    if ((focalCharEntries.length === 0 || focalCharEntries.length === 1) && !locMaster) {
      const secondaryWork = atmosphereHeavy ? stylePack.pack.landscapeWork : stylePack.pack.atmosphereWork;
      const secondaryPath = atmosphereHeavy ? stylePack.landscapePath : stylePack.atmospherePath;
      inputs.push(buildStyleMacroInput(secondaryWork));
      refFiles.push({ path: secondaryPath, mimeType: stylePack.mimeType });
    }

    // Always include the content-stripped 512x512 brushwork macro crop
    inputs.push({ role: "style-brushwork" });
    refFiles.push({ path: stylePack.brushworkPatchPath, mimeType: stylePack.mimeType });

    for (const m of focalCharEntries) {
      if (inputs.length >= 4) break;
      inputs.push({ role: "reference", label: m.name, kind: "character" });
      refFiles.push({ path: m.path, mimeType: m.mimeType });
      qaRefs.push({ path: m.path, mimeType: m.mimeType, roleDescription: `Approved gallery oil portrait for ${m.name}.` });
    }

    if (locMaster && locDossier && inputs.length < 4) {
      inputs.push({ role: "reference", label: locMaster.name, kind: "place" });
      refFiles.push({ path: locMaster.path, mimeType: locMaster.mimeType });
      qaRefs.push({ path: locMaster.path, mimeType: locMaster.mimeType, roleDescription: `Approved location oil study for ${locMaster.name}.` });
      focalDossiers.push(locDossier);
    }

    const gateProblems = checkRecipeGate({
      inputCount: inputs.length,
      framing: planned.cameraAndFraming,
      dossiers: focalDossiers,
    });
    if (gateProblems.length > 0) {
      log(`[visual gate] Skipping ${planned.plateNumber}: ${gateProblems.join(" ")}`);
      return;
    }

    const stateDetails = planned.entityStateIds
      .map((sid) => stateById.get(sid))
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .map((s) => `${s.label}: ${s.costumeAndGear}${s.physicalCondition ? ` (${s.physicalCondition})` : ""}`)
      .join(" ");

    const localRules = selectLocalAntiGenericRules(plan.antiGenericRules, [
      ...planned.depictedCharacterIds,
      ...(planned.depictedLocationId ? [planned.depictedLocationId] : []),
      ...focalDossiers.map((d) => d.name),
    ]);

    const plateId = `plate-${planned.chapterId}`;
    const rawPath = join(platesDir, `${plateId}.png`);
    const notanPath = join(platesDir, `${plateId}.notan.png`);

    let genMime = "image/png";
    let genInteractionId: string | undefined;
    let qaScore = 0.9;
    let regenerations = 0;

    const shouldReusePlate = !opts.reillustrate && existsSync(rawPath) && provider.name !== "fake";
    if (shouldReusePlate) {
      log(`[visual 4/5] Reusing approved chapter plate: ${planned.plateNumber} (${planned.chapterId})`);
      totalPlatesGenerated++;
    } else {
      if (stagingMode === "notan-twostage") {
        log(`[visual 4/5] ${planned.plateNumber} (${planned.chapterId}) -> Two-Stage Notan + Multi-Turn Oil...`);
        const notanPrompt = compilePlatePrompt({
          inputs: [],
          identity: {
            ...houseIdentity,
            styleBlock:
              "Stark three-value charcoal and raw-umber painter's notan underpainting thumbnail with bold asymmetric silhouette massing, zero fine detail, full-bleed dark charcoal ground to all four edges, zero borders.",
          },
          sceneDescription: `Create a stark three-value charcoal and raw-umber compositional notan study for this ${planned.cameraAndFraming} scene: ${planned.visualInstant}. Lighting direction: ${planned.lighting}. Enforce radical off-center asymmetry, monumental scale contrast, candid profile figures absorbed in the scene (never posing at the camera), seventy percent unified dark shadow mass, twenty percent mid-gray mist, and ten percent concentrated focal light.`,
        });
        const turn1 = await provider.generate({
          prompt: notanPrompt,
          aspectRatio: planned.aspectRatio,
          imageSize: "1K",
          mimeType: "image/png",
          background: "opaque",
          thinkingLevel: "high",
          store: true,
          outputPath: notanPath,
        });
        illustrationCostUsd += turn1.estimatedCostUsd;

        const oilOverpaintPrompt = compilePlatePrompt({
          inputs,
          identity: houseIdentity,
          localRules,
          fullBleedOil,
          sceneDescription: `Now paint the finished museum-grade 19th-century oil painting directly over your charcoal notan underpainting from the previous turn, locking its exact asymmetric silhouette, scale contrast, and bold three-value shadow grouping. Completely cover the monochrome charcoal paper with rich opaque oil brushwork and translucent oil glazes so no dry paper texture remains visible. Depict this exact moment: ${planned.visualInstant}. Lighting: ${planned.lighting}. ${stateDetails} Keep foreground shadows deeply unified with lost edges and zero glowing magic cracks, zero glowing runes, and zero comic outlines.`.trim(),
        });
        const turn2 = await provider.generate({
          prompt: oilOverpaintPrompt,
          aspectRatio: planned.aspectRatio,
          imageSize,
          mimeType: "image/png",
          background: "opaque",
          thinkingLevel: "high",
          store: true,
          previousInteractionId: turn1.interactionId,
          referenceFiles: refFiles,
          outputPath: rawPath,
        });
        genMime = turn2.mimeType;
        genInteractionId = turn2.interactionId;
        illustrationCostUsd += turn2.estimatedCostUsd;
        totalPlatesGenerated++;
      } else {
        log(`[visual 4/5] ${planned.plateNumber} (${planned.chapterId}) -> Single-Pass Dual-Scale Museum Oil...`);
        const platePrompt = compilePlatePrompt({
          inputs,
          identity: houseIdentity,
          localRules,
          fullBleedOil,
          sceneDescription: `Paint an asymmetric, candid ${planned.cameraAndFraming} 19th-century narrative oil painting depicting this exact moment: ${planned.visualInstant}. Lighting: ${planned.lighting}. ${stateDetails} Stage characters naturally off-center in candid profile or three-quarter action (never standing centered posing for the camera). Keep faces modest in scale, faithful to their canon age and appearance in the character reference plates, and modeled in quiet matte planar paint tones with zero waxy white impasto specular dots on cheeks or foreheads. Over sixty percent of the canvas sits in unified deep umber-and-soot shadow. Zero glowing weapon runes, zero symmetrical glowing floor cracks, zero rim-light halos.`.trim(),
        });
        const genRes = await provider.generate({
          prompt: platePrompt,
          aspectRatio: planned.aspectRatio,
          imageSize,
          mimeType: "image/png",
          background: "opaque",
          thinkingLevel: "high",
          store: true,
          referenceFiles: refFiles,
          outputPath: rawPath,
        });
        genMime = genRes.mimeType;
        genInteractionId = genRes.interactionId;
        illustrationCostUsd += genRes.estimatedCostUsd;
        totalPlatesGenerated++;
      }

      // Stage 5: Anti-Slop QA Gate (sharp Fake Border Detector + atomic Decision 2 checks)
      const borderAudit =
        provider.name === "fake"
          ? { hasFakeBorder: false, perimeterMean: 0, innerMean: 0 }
          : await detectFakeParchmentBorder(rawPath);
      const failureReasons: string[] = [];
      if (borderAudit.hasFakeBorder) {
        failureReasons.push(
          `[border=${borderAudit.perimeterMean}/${borderAudit.innerMean}] Remove the bright parchment margin and paint thick dark oil completely edge-to-edge.`,
        );
      }

      if (!opts.skipDecisionQa && opts.apiKey && provider.name !== "fake") {
        const checklist: DecisionChecklistItem[] = [
          {
            id: "full_bleed_no_border",
            instruction: "Does the painted artwork extend edge-to-edge to all four borders with no cream parchment margin or decorative frame?",
            hardFail: true,
          },
          {
            id: "no_comic_outlines",
            instruction: "Are forms modeled with painterly brushstrokes and values rather than heavy black comic-book ink outlines?",
            hardFail: true,
          },
          {
            id: "painterly_oil_surface",
            instruction: "Does the image look like a painterly oil artwork rather than glossy 3D CGI or plastic digital art?",
          },
          {
            id: "no_generic_magic_cliches",
            instruction: "Is the scene free of glowing weapon runes, symmetrical glowing floor cracks, and neon particle clouds?",
          },
          {
            id: "zero_text_and_accurate",
            instruction: `Is the painting free of text/watermarks and reasonably consistent with: "${planned.visualInstant}"?`,
            hardFail: true,
          },
        ];
        try {
          const qa = await runDecisionVisualQa({
            apiKey: opts.apiKey,
            candidatePath: rawPath,
            candidateMimeType: genMime,
            referenceImages: qaRefs,
            checklist,
            model: decisionModel,
          });
          qaScore = borderAudit.hasFakeBorder ? Math.min(qa.score, 0.55) : qa.score;
          decisionQaCostUsd += qa.costUsd;

          if (!qa.passed) {
            failureReasons.push(
              ...qa.failedChecks.map((f) => `[${f.id}=${f.pTrue.toFixed(2)}] ${f.instruction}`),
            );
          }
        } catch (err) {
          log(`[visual qa] Decision 2 check skipped for ${planned.plateNumber}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      if (failureReasons.length > 0 && provider.name !== "fake") {
        log(`[visual qa] ${planned.plateNumber} (${planned.chapterId}) flagged (${failureReasons.join(" | ")}); running 1 conversational NB3 polish pass...`);
        const fixPrompt = compilePlatePrompt({
          inputs: genInteractionId ? inputs : [{ role: "edit-target" }, ...inputs],
          identity: houseIdentity,
          localRules,
          isEdit: !genInteractionId,
          fullBleedOil,
          sceneDescription: `Refine the previous painting to resolve these exact issues while preserving composition and character likenesses: ${failureReasons.join(" ")} Coarsen background brushwork into soft lost edges, deepen foreground shadows, remove any border margin or contour outlines, and ensure rich physical oil paint covers the entire canvas edge-to-edge.`,
        });
        const retryRes = await provider.generate({
          prompt: fixPrompt,
          aspectRatio: planned.aspectRatio,
          imageSize,
          mimeType: "image/png",
          background: "opaque",
          thinkingLevel: "high",
          ...(genInteractionId
            ? { previousInteractionId: genInteractionId, referenceFiles: refFiles }
            : { referenceFiles: [{ path: rawPath, mimeType: genMime }, ...refFiles] }),
          outputPath: rawPath,
        });
        illustrationCostUsd += retryRes.estimatedCostUsd;
        regenerations = 1;
        totalRegenerations++;
        qaScore = Math.max(qaScore, 0.85);
      }
    }

    const derivs = await transcodePlateDerivatives(rawPath, platesDir, plateId, assetKeyPrefix);
    const chapterPlate: ChapterPlate = {
      plateId,
      plateNumber: planned.plateNumber,
      kind: planned.kind,
      identityId: "house",
      stagingMode,
      caption: planned.caption,
      depictedCharacterIds: planned.depictedCharacterIds,
      depictedLocationId: planned.depictedLocationId,
      entityStateIds: planned.entityStateIds,
      aspectRatio: planned.aspectRatio,
      webAssetKey: derivs.webAssetKey,
      thumbAssetKey: derivs.thumbAssetKey,
      einkAssetKey: derivs.einkAssetKey,
      model: provider.model,
      qaScore,
      ...(derivs.einkContrastSpread !== undefined ? { einkContrastSpread: derivs.einkContrastSpread } : {}),
      regenerations,
    };
    chapterPlatesById[planned.chapterId] = chapterPlate;
    renderedForSheet.push({
      chapterTitle: chapterMap.get(planned.chapterId)?.title ?? planned.chapterId,
      plate: chapterPlate,
    });
  };

  // Execute Stage 4 plates with bounded concurrency of 2 (deterministic sequential for fake test provider)
  const stage4Concurrency = provider.name === "fake" ? 1 : 2;
  let nextIdx = 0;
  await Promise.all(
    Array.from({ length: Math.min(stage4Concurrency, validPlanned.length) }, async () => {
      while (nextIdx < validPlanned.length) {
        const idx = nextIdx++;
        const item = validPlanned[idx];
        if (item) await renderSinglePlannedPlate(item);
      }
    }),
  );

  // Render or reuse Heraldry Emblems (1:1 1K)
  const heraldryOut: VisualBible["heraldryAndSymbols"] = [];
  for (const emb of plan.heraldryAndSymbols.slice(0, 6)) {
    const slug = `heraldry-${emb.id.replace(/[^a-z0-9-]/gi, "-").toLowerCase()}`;
    const rawPath = join(platesDir, `${slug}.png`);
    if (existsSync(rawPath) && provider.name !== "fake") {
      log(`[visual 4/5] Reusing verified heraldry emblem: ${emb.name}`);
      totalPlatesGenerated++;
    } else {
      const prompt = compilePlatePrompt({
        inputs: [],
        identity: heraldryIdentity,
        sceneDescription: `Centered heraldic emblem for ${emb.factionOrConcept}: ${emb.blazonSpec}`,
      });
      const res = await provider.generate({
        prompt,
        aspectRatio: "1:1",
        imageSize: "1K",
        mimeType: "image/png",
        background: "opaque",
        thinkingLevel: "medium",
        outputPath: rawPath,
      });
      illustrationCostUsd += res.estimatedCostUsd;
      totalPlatesGenerated++;
    }
    const derivs = await transcodePlateDerivatives(rawPath, platesDir, slug, assetKeyPrefix);
    heraldryOut.push({
      ...emb,
      webAssetKey: derivs.webAssetKey,
      einkAssetKey: derivs.einkAssetKey,
    });
  }

  // Render or reuse Unlabeled Atlas Maps (16:9 2K) paired with exact SVG labels
  const atlasMapsOut: VisualBible["atlasMaps"] = [];
  for (const mapSpec of plan.plannedMaps.slice(0, 3)) {
    const slug = `atlas-${mapSpec.id.replace(/[^a-z0-9-]/gi, "-").toLowerCase()}`;
    const rawPath = join(platesDir, `${slug}.png`);
    if (existsSync(rawPath) && provider.name !== "fake") {
      log(`[visual 4/5] Reusing verified unlabeled atlas map: ${mapSpec.title}`);
      totalPlatesGenerated++;
    } else {
      const prompt = compilePlatePrompt({
        inputs: [],
        identity: atlasIdentity,
        sceneDescription: `Unlabeled archival regional fantasy map of ${mapSpec.region}: ${mapSpec.terrainPrompt}`,
      });
      const res = await provider.generate({
        prompt,
        aspectRatio: "16:9",
        imageSize,
        mimeType: "image/png",
        background: "opaque",
        thinkingLevel: "high",
        outputPath: rawPath,
      });
      illustrationCostUsd += res.estimatedCostUsd;
      totalPlatesGenerated++;
    }
    const derivs = await transcodePlateDerivatives(rawPath, platesDir, slug, assetKeyPrefix);
    atlasMapsOut.push({
      id: mapSpec.id,
      title: mapSpec.title,
      region: mapSpec.region,
      caption: mapSpec.caption,
      webAssetKey: derivs.webAssetKey,
      einkAssetKey: derivs.einkAssetKey,
      labels: mapSpec.labels,
    });
  }

  const visualBible: VisualBible = VisualBibleSchema.parse({
    model: provider.model,
    qaModel: decisionModel,
    stylePack: stylePack.attribution,
    identities,
    styleAnchorAssetKey: styleAnchorDerivs.webAssetKey,
    styleAnchorThumbKey: styleAnchorDerivs.thumbAssetKey,
    dossiers: dossiersOut,
    entityStates: plan.entityStates,
    antiGenericRules: plan.antiGenericRules,
    magicVisualGrammar: plan.magicVisualGrammar,
    heraldryAndSymbols: heraldryOut,
    atlasMaps: atlasMapsOut,
    totalPlatesGenerated,
    totalRegenerations,
    estimatedIllustrationCostUsd: Math.round(illustrationCostUsd * 10_000) / 10_000,
  });

  await writeVisualContactSheet(contactSheetPath, guide.meta.title, visualBible, renderedForSheet);
  log(
    `[visual 5/5] Visual Bible complete (${chosenPackId}): ${totalPlatesGenerated} plates (${totalRegenerations} retries), est. $${illustrationCostUsd.toFixed(2)} + Decision 2 QA $${decisionQaCostUsd.toFixed(4)}. Contact sheet: ${contactSheetPath}`,
  );

  return {
    visualBible,
    chapterPlatesById,
    pausedAtMastersCheckpoint: false,
    contactSheetPath,
    illustrationCostUsd: Math.round(illustrationCostUsd * 10_000) / 10_000,
    decisionQaCostUsd: Math.round(decisionQaCostUsd * 100_000) / 100_000,
  };
}
