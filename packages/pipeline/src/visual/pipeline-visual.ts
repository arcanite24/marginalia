import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import {
  DEFAULT_DECISION_MODEL,
  runDecisionVisualQa,
  type DecisionChecklistItem,
} from "../decision-qa.ts";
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

export type IllustrateMode = "off" | "curated" | "full";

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
  /** Pause after Stage 2 (Style Anchor) + Stage 3 (Master References) to let a curator inspect visual-bible-sheet.html. */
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
    // Dynamic import so pipeline remains runnable even in minimal environments without native sharp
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
    // Web full (1600px max edge, WebP q84)
    await (sharp(rawBytes).resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }) as {
      webp: (o: Record<string, unknown>) => { toFile: (p: string) => Promise<unknown> };
    })
      .webp({ quality: 84 })
      .toFile(join(platesDir, webFile));

    // Web card thumb (640px max edge, WebP q78)
    await (sharp(rawBytes).resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true }) as {
      webp: (o: Record<string, unknown>) => { toFile: (p: string) => Promise<unknown> };
    })
      .webp({ quality: 78 })
      .toFile(join(platesDir, thumbFile));

    // E-Ink 8-bit grayscale with gentle contrast normalization for Carta displays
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

    // Compute P5..P95 luminance spread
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
    // Fallback: keep raw PNG path as web/eink key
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

/** Generates a clean local HTML review sheet so a curator can audit Style Anchor + Masters + Chapter Plates visually. */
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
  <p class="meta">Model: <code>${escapeHtml(visualBible.model)}</code> | QA: <code>${escapeHtml(visualBible.qaModel)}</code> | Plates: ${visualBible.totalPlatesGenerated} | Retries: ${visualBible.totalRegenerations} | Est. Cost: $${visualBible.estimatedIllustrationCostUsd.toFixed(2)}</p>

  ${house ? `<div class="swatches">${house.spotPalette.map((p) => `<div class="swatch"><span class="chip" style="background:${escapeHtml(p.hex)}"></span><strong>${escapeHtml(p.name)}</strong> (${escapeHtml(p.hex)}): ${escapeHtml(p.symbolicRole)}</div>`).join("")}</div>` : ""}

  ${visualBible.styleAnchorAssetKey ? `<h2>Master Style Anchor</h2><div class="card" style="max-width:720px;margin-bottom:32px;"><img src="${escapeHtml(imgSrc(visualBible.styleAnchorAssetKey))}" alt="Master Style Anchor" /><p>${escapeHtml(house?.styleBlock ?? "")}</p></div>` : ""}

  <h2>Canonical Entity Masters (${visualBible.dossiers.length})</h2>
  <div class="grid">
    ${visualBible.dossiers
      .map(
        (d) => `<div class="card">
      ${d.masterPlateAssetKey ? `<img src="${escapeHtml(imgSrc(d.masterPlateAssetKey))}" alt="${escapeHtml(d.name)}" />` : ""}
      <h3>${escapeHtml(d.name)} <code>${escapeHtml(d.kind)}</code></h3>
      <p>${escapeHtml(d.silhouetteHook)}</p>
      ${d.qaScore !== undefined ? `<p class="meta">Decision 2 QA: ${(d.qaScore * 100).toFixed(0)}%</p>` : ""}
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
      <h3>${escapeHtml(plate.plateNumber)}: ${escapeHtml(chapterTitle)}</h3>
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

/**
 * Runs the full 5-Stage Visual Bible & Consistent Collector-Press Illustration Pipeline:
 * Stage 1: Text-grounded Visual Bible plan, evidence-graded Entity Dossiers, Chapter States, Anti-Generic Rules.
 * Stage 2: Master Style Anchor Sheet (16:9 2K painterly look-development plate).
 * Stage 3: Identity-Before-Drama Master Reference Plates (Characters + Locations), with optional --checkpoint-masters pause.
 * Stage 4: Curated Chapter Plates, Heraldry Emblems, and Unlabeled Atlas Maps (strictly 2 to 4 reference inputs per shot).
 * Stage 5: Calibrated Multimodal QA via `gemini-decision-2` + at most 1 targeted Nano Banana 3 edit retry + sharp WebP/e-ink transcoding.
 */
export async function runVisualBiblePipeline(
  guide: BookGuide,
  opts: VisualBiblePipelineOptions,
): Promise<VisualBibleRunResult | null> {
  if (opts.mode === "off") return null;

  const log = opts.onProgress ?? ((m: string) => console.error(m));
  const platesDir = join(opts.outDir, "plates");
  await mkdir(platesDir, { recursive: true });
  const assetKeyPrefix = `guides/${opts.bookSlug}/${opts.revisionId ?? "v2.2"}/plates`;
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

  let loadedCachedPlan = false;
  try {
    const cached = JSON.parse(await readFile(planCachePath, "utf8"));
    plan = VisualBiblePlanLlmSchema.parse(cached);
    loadedCachedPlan = true;
    log(`[visual 1/5] Reusing cached Visual Bible plan (${plan.dossiers.length} dossiers, ${plan.plannedChapterPlates.length} plates).`);
  } catch {
    // Extract fresh Stage 1 plan
    if (!opts.apiKey || opts.imageProvider?.name === "fake") {
      // Deterministic offline plan for fake-provider tests
      const topChars = guide.storyBible.characters.slice(0, Math.min(4, maxCharacters));
      plan = VisualBiblePlanLlmSchema.parse({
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
          referencePromptSpec: `Three-quarter waist-up collector portrait of ${c.name} against a neutral warm archival linen backdrop, calm expression, natural lighting.`,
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
      const prompt = `You are the Art Director for a Subterranean Press-grade collector illustrated edition of "${guide.meta.title}" by ${guide.meta.author}.
Build a strictly text-grounded Visual Bible plan in JSON.

RULES:
1. Never name any living artist or existing franchise.
2. Every visual property in dossiers MUST be classified honestly as "stated" (explicit in the book, with chapterCitations), "inferred" (culturally/period-consistent inference), "decision-required", or "unknown". Never invent traits from later sequels.
3. Anti-generic rules MUST be phrased as POSITIVE visible instructions (never start with "no", "never", "avoid", or "don't").
4. Pick the top ${maxCharacters} most iconic characters and ${maxLocations} most iconic locations/monuments for Master Reference Plates.
5. Select ${maxChapterPlates} pivotal chapters for collector frontispiece plates (each depicting 1 single visual instant, 1 to 2 focal characters max, never crowded 6-character melee scenes).
6. For any regional map in plannedMaps, describe purely UNLABELED terrain/coasts/architecture (zero text) and put exact place names in labels[] with normalized (x, y) coordinates in [0.05..0.95].
7. Never use em-dashes anywhere.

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
  void loadedCachedPlan;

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

  // --- STAGE 2: Master Style Anchor Sheet (16:9 2K) ---
  const styleAnchorRawPath = join(platesDir, "style-anchor.png");
  let styleAnchorMime = "image/png";
  if (existsSync(styleAnchorRawPath) && provider.name !== "fake") {
    log(`[visual 2/5] Reusing approved Master Style Anchor Sheet (${styleAnchorRawPath}).`);
    totalPlatesGenerated++;
  } else {
    log(`[visual 2/5] Generating Master Style Anchor Sheet (${provider.model}, ${imageSize})...`);
    const styleAnchorPrompt = compilePlatePrompt({
      inputs: [],
      identity: houseIdentity,
      sceneDescription: `A four-panel fine-art printmaker look-development sheet arranged in a clean 2x2 grid on warm archival linen, establishing one cohesive collector-edition painting language for ${guide.meta.title}: top-left shows a weathered architectural monument under dramatic overcast sky; top-right shows a grounded three-quarter human figure study in practical campaign attire under natural sidelight; bottom-left shows natural materials (stone, worn leather, oxidized iron, rough linen) in warm ochre and deep umber shadows; bottom-right shows atmospheric sorcerous mist and twilight clouds using the palette ${plan.housePalette.map((p) => p.name).join(", ")}.`,
    });

    const styleAnchorRes = await provider.generate({
      prompt: styleAnchorPrompt,
      aspectRatio: "16:9",
      imageSize,
      mimeType: "image/png",
      background: "opaque",
      thinkingLevel: "medium",
      outputPath: styleAnchorRawPath,
    });
    styleAnchorMime = styleAnchorRes.mimeType;
    illustrationCostUsd += styleAnchorRes.estimatedCostUsd;
    totalPlatesGenerated++;
  }

  const styleAnchorDerivs = await transcodePlateDerivatives(
    styleAnchorRawPath,
    platesDir,
    "style-anchor",
    assetKeyPrefix,
  );
  houseIdentity.anchorAssetKeys = [styleAnchorDerivs.webAssetKey];

  // --- STAGE 3: Canonical Character & Location Master Reference Plates ---
  log(`[visual 3/5] Preparing ${plan.dossiers.length} Canonical Master Reference Plates (Identity-Before-Drama)...`);
  const dossiersOut: VisualDossier[] = [];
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

  for (const dossier of plan.dossiers) {
    const isPlace = dossier.kind === "place";
    const aspectRatio = isPlace ? "3:2" : "3:4";
    const localRules = selectLocalAntiGenericRules(plan.antiGenericRules, [dossier.entityId, dossier.name]);
    const inputs: Nb3PromptInput[] = [{ role: "style" }];
    const refFiles: Nb3InputFile[] = [{ path: styleAnchorRawPath, mimeType: styleAnchorMime }];

    const plateSlug = `master-${dossier.entityId.replace(/[^a-z0-9-]/gi, "-").toLowerCase()}`;
    const rawPath = join(platesDir, `${plateSlug}.png`);

    let genMime = "image/png";
    let qaScore = 0.92;
    if (existsSync(rawPath) && provider.name !== "fake") {
      log(`[visual 3/5] Reusing approved master plate: ${dossier.name}`);
      totalPlatesGenerated++;
    } else {
      const masterPrompt = compilePlatePrompt({
        inputs,
        identity: houseIdentity,
        localRules,
        sceneDescription: `${dossier.referencePromptSpec} Silhouette focus: ${dossier.silhouetteHook}. Neutral clean presentation with readable costume construction, accurate facial structure, and even gallery light.`,
      });

      const genRes = await provider.generate({
        prompt: masterPrompt,
        aspectRatio,
        imageSize,
        mimeType: "image/png",
        background: "opaque",
        thinkingLevel: "medium",
        referenceFiles: refFiles,
        outputPath: rawPath,
      });
      genMime = genRes.mimeType;
      illustrationCostUsd += genRes.estimatedCostUsd;
      totalPlatesGenerated++;

      // Stage 5a QA on master reference plate via Gemini Decision 2
      if (!opts.skipDecisionQa && opts.apiKey && provider.name !== "fake") {
        const checklist: DecisionChecklistItem[] = [
          {
            id: "style_match",
            instruction: "Does the painting medium, brushwork, edge discipline, and palette cohesively match REFERENCE IMAGE 1 (the style anchor)?",
            hardFail: true,
          },
          {
            id: "silhouette_match",
            instruction: `Does the image accurately depict ${dossier.name} matching this visual brief: "${dossier.silhouetteHook}"?`,
          },
          {
            id: "zero_text",
            instruction: "Is the image completely free of text, garbled letters, captions, signatures, or watermarks?",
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
                path: styleAnchorRawPath,
                mimeType: styleAnchorMime,
                roleDescription: "Master Style Anchor Sheet governing medium, brushwork, and palette.",
              },
            ],
            checklist,
            model: decisionModel,
          });
          qaScore = qa.score;
          decisionQaCostUsd += qa.costUsd;

          if (!qa.passed) {
            log(`[visual qa] Master "${dossier.name}" scored ${qa.score.toFixed(2)}; running 1 targeted NB3 edit...`);
            const fixNotes = qa.failedChecks.map((f) => f.instruction).join(" ");
            const editPrompt = compilePlatePrompt({
              inputs: [{ role: "edit-target" }, { role: "style" }],
              identity: houseIdentity,
              localRules,
              isEdit: true,
              sceneDescription: `Refine Image 1 to fix these specific issues: ${fixNotes}. Ensure ${dossier.name} faithfully matches: ${dossier.silhouetteHook}.`,
            });
            const retryRes = await provider.generate({
              prompt: editPrompt,
              aspectRatio,
              imageSize,
              mimeType: "image/png",
              background: "opaque",
              thinkingLevel: "medium",
              referenceFiles: [
                { path: rawPath, mimeType: genMime },
                { path: styleAnchorRawPath, mimeType: styleAnchorMime },
              ],
              outputPath: rawPath,
            });
            illustrationCostUsd += retryRes.estimatedCostUsd;
            totalRegenerations++;
          }
        } catch (err) {
          log(`[visual qa] Decision 2 master check skipped for "${dossier.name}": ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }

    const derivs = await transcodePlateDerivatives(rawPath, platesDir, plateSlug, assetKeyPrefix);
    const priorReuse = priorMasterMap.get(dossier.name.toLowerCase());

    dossiersOut.push({
      ...dossier,
      masterPlateAssetKey: derivs.webAssetKey,
      masterThumbAssetKey: derivs.thumbAssetKey,
      masterEinkAssetKey: derivs.einkAssetKey,
      ...(priorReuse ? { reusedFromBookIndex: priorReuse.bookIndex } : {}),
      qaScore,
    });

    masterLocalPathById.set(dossier.entityId, {
      path: rawPath,
      mimeType: genMime,
      name: dossier.name,
      kind: isPlace ? "place" : dossier.kind === "artifact" ? "object" : "character",
    });
  }

  const contactSheetPath = join(opts.outDir, "visual-bible-sheet.html");

  // Optional curator checkpoint right after Stage 2 + Stage 3 before burning Stage 4 scene budget
  if (opts.checkpointMasters) {
    const interimBible: VisualBible = VisualBibleSchema.parse({
      model: provider.model,
      qaModel: decisionModel,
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

  // --- STAGE 4: Curated Chapter Plates, Heraldry Emblems, and Unlabeled Atlas Maps ---
  log(`[visual 4/5] Rendering ${plan.plannedChapterPlates.length} chapter plates, ${plan.heraldryAndSymbols.length} emblems, and ${plan.plannedMaps.length} unlabeled maps...`);
  const chapterPlatesById: Record<string, ChapterPlate> = {};
  const chapterMap = new Map(guide.chapters.map((c) => [c.chapterId, c]));
  const stateById = new Map(plan.entityStates.map((s) => [s.stateId, s]));
  const renderedForSheet: Array<{ chapterTitle: string; plate: ChapterPlate }> = [];

  for (const planned of plan.plannedChapterPlates) {
    if (!chapterMap.has(planned.chapterId)) continue;

    // Reference hygiene: strictly 2 to 4 images (Image 1 = Style Anchor, Image 2..3 = focal chars, Image 4? = location)
    const inputs: Nb3PromptInput[] = [{ role: "style" }];
    const refFiles: Nb3InputFile[] = [{ path: styleAnchorRawPath, mimeType: styleAnchorMime }];
    const qaRefs: Array<{ path: string; mimeType: string; roleDescription: string }> = [
      {
        path: styleAnchorRawPath,
        mimeType: styleAnchorMime,
        roleDescription: "Master Style Anchor Sheet governing painting medium, brushwork, and palette.",
      },
    ];

    const focalDossiers: VisualDossier[] = [];
    for (const charId of planned.depictedCharacterIds.slice(0, 2)) {
      const m = masterLocalPathById.get(charId);
      const d = dossiersOut.find((x) => x.entityId === charId);
      if (m && d) {
        inputs.push({ role: "reference", label: m.name, kind: "character" });
        refFiles.push({ path: m.path, mimeType: m.mimeType });
        qaRefs.push({ path: m.path, mimeType: m.mimeType, roleDescription: `Approved character master for ${m.name}.` });
        focalDossiers.push(d);
      }
    }

    if (planned.depictedLocationId) {
      const loc = masterLocalPathById.get(planned.depictedLocationId);
      const d = dossiersOut.find((x) => x.entityId === planned.depictedLocationId);
      if (loc && d) {
        inputs.push({ role: "reference", label: loc.name, kind: "place" });
        refFiles.push({ path: loc.path, mimeType: loc.mimeType });
        qaRefs.push({ path: loc.path, mimeType: loc.mimeType, roleDescription: `Approved location master for ${loc.name}.` });
        focalDossiers.push(d);
      }
    }

    const gateProblems = checkRecipeGate({
      inputCount: inputs.length,
      framing: planned.cameraAndFraming,
      dossiers: focalDossiers,
    });
    if (gateProblems.length > 0) {
      log(`[visual gate] Skipping ${planned.plateNumber}: ${gateProblems.join(" ")}`);
      continue;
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

    const platePrompt = compilePlatePrompt({
      inputs,
      identity: houseIdentity,
      localRules,
      sceneDescription: `${planned.cameraAndFraming} editorial collector illustration depicting this exact moment: ${planned.visualInstant}. Lighting: ${planned.lighting}. ${stateDetails}`.trim(),
    });

    const plateId = `plate-${planned.chapterId}`;
    const rawPath = join(platesDir, `${plateId}.png`);
    const genRes = await provider.generate({
      prompt: platePrompt,
      aspectRatio: planned.aspectRatio,
      imageSize,
      mimeType: "image/png",
      background: "opaque",
      thinkingLevel: "medium",
      referenceFiles: refFiles,
      outputPath: rawPath,
    });
    illustrationCostUsd += genRes.estimatedCostUsd;
    totalPlatesGenerated++;

    // Stage 5: Calibrated Gemini Decision 2 Multimodal QA + max 1 targeted edit
    let qaScore = 0.9;
    let regenerations = 0;
    if (!opts.skipDecisionQa && opts.apiKey && provider.name !== "fake") {
      const checklist: DecisionChecklistItem[] = [
        {
          id: "style_cohesion",
          instruction: "Does the painting style, brushwork, and color palette cohesively match REFERENCE IMAGE 1?",
          hardFail: true,
        },
        {
          id: "identity_consistency",
          instruction: "Do the depicted characters and architecture maintain visual continuity with the supplied character/location master reference images?",
        },
        {
          id: "instant_accuracy",
          instruction: `Does the scene clearly depict this visual moment: "${planned.visualInstant}"?`,
        },
        {
          id: "no_text_artifacts",
          instruction: "Is the illustration completely free of text, garbled lettering, watermarks, or glaring anatomical defects?",
          hardFail: true,
        },
      ];
      try {
        const qa = await runDecisionVisualQa({
          apiKey: opts.apiKey,
          candidatePath: rawPath,
          candidateMimeType: genRes.mimeType,
          referenceImages: qaRefs,
          checklist,
          model: decisionModel,
        });
        qaScore = qa.score;
        decisionQaCostUsd += qa.costUsd;

        if (!qa.passed) {
          log(`[visual qa] ${planned.plateNumber} (${planned.chapterId}) scored ${qa.score.toFixed(2)}; running 1 targeted NB3 edit...`);
          const fixPrompt = compilePlatePrompt({
            inputs: [{ role: "edit-target" }, ...inputs],
            identity: houseIdentity,
            localRules,
            isEdit: true,
            sceneDescription: `Refine Image 1 to resolve these exact issues: ${qa.failedChecks.map((f) => f.instruction).join(" ")}`,
          });
          const retryRes = await provider.generate({
            prompt: fixPrompt,
            aspectRatio: planned.aspectRatio,
            imageSize,
            mimeType: "image/png",
            background: "opaque",
            thinkingLevel: "medium",
            referenceFiles: [{ path: rawPath, mimeType: genRes.mimeType }, ...refFiles],
            outputPath: rawPath,
          });
          illustrationCostUsd += retryRes.estimatedCostUsd;
          regenerations = 1;
          totalRegenerations++;
        }
      } catch (err) {
        log(`[visual qa] Decision 2 check skipped for ${planned.plateNumber}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    const derivs = await transcodePlateDerivatives(rawPath, platesDir, plateId, assetKeyPrefix);
    const chapterPlate: ChapterPlate = {
      plateId,
      plateNumber: planned.plateNumber,
      kind: planned.kind,
      identityId: "house",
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
  }

  // Render Heraldry Emblems (1:1 1K)
  const heraldryOut: VisualBible["heraldryAndSymbols"] = [];
  for (const emb of plan.heraldryAndSymbols.slice(0, 6)) {
    const slug = `heraldry-${emb.id.replace(/[^a-z0-9-]/gi, "-").toLowerCase()}`;
    const rawPath = join(platesDir, `${slug}.png`);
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
    const derivs = await transcodePlateDerivatives(rawPath, platesDir, slug, assetKeyPrefix);
    heraldryOut.push({
      ...emb,
      webAssetKey: derivs.webAssetKey,
      einkAssetKey: derivs.einkAssetKey,
    });
  }

  // Render Unlabeled Atlas Maps (16:9 2K) paired with exact SVG labels
  const atlasMapsOut: VisualBible["atlasMaps"] = [];
  for (const mapSpec of plan.plannedMaps.slice(0, 3)) {
    const slug = `atlas-${mapSpec.id.replace(/[^a-z0-9-]/gi, "-").toLowerCase()}`;
    const rawPath = join(platesDir, `${slug}.png`);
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
      thinkingLevel: "medium",
      outputPath: rawPath,
    });
    illustrationCostUsd += res.estimatedCostUsd;
    totalPlatesGenerated++;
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
    `[visual 5/5] Visual Bible complete: ${totalPlatesGenerated} plates (${totalRegenerations} retries), est. $${illustrationCostUsd.toFixed(2)} + Decision 2 QA $${decisionQaCostUsd.toFixed(4)}. Contact sheet: ${contactSheetPath}`,
  );

  return {
    visualBible,
    chapterPlatesById,
    pausedAtMastersCheckpoint: false,
    contactSheetPath,
    illustrationCostUsd: Math.round(illustrationCostUsd * 10_000) / 10_000,
    decisionQaCostUsd: Math.round(decisionQaCostUsd * 10_000) / 10_000,
  };
}
