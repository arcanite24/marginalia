import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { type ParsedBook, type ParsedChapter } from "./epub-parser.ts";
import {
  BiblePassResponseSchema,
  BookGuideSchema,
  ChapterBatchResponseSchema,
  ExternalContextResponseSchema,
  OverviewLlmSchema,
  THEME_PALETTE,
  type BookGuide,
  type ChapterGuide,
  type ExternalContext,
  type ForeshadowingLedgerEntry,
  type GuidePreset,
  type GuideUsage,
  type Overview,
  type ServiceTier,
  type StoryBible,
  type Theme,
} from "./schema.ts";

export type PipelineThinkingLevel = "low" | "medium" | "high";

export const DEFAULT_PRESET: GuidePreset = "balanced";
export const DEFAULT_GUIDE_MODEL = process.env.BOOK_GUIDE_MODEL || "gemini-helium";
export const DEFAULT_CONTEXT_MODEL = process.env.BOOK_GUIDE_CONTEXT_MODEL || "gemini-helium";

/** Safe cap under the 1M-token window leaving headroom for system prompt + output + thinking. */
const MAX_SINGLE_CONTEXT_TOKENS = 720_000;

/** Verified request timeouts for @google/genai@3.12.0 Interactions API. */
const FLEX_TIMEOUT_MS = 900_000;
const STANDARD_TIMEOUT_MS = 240_000;

/** Exponential backoff delays for 4 retry attempts (5s, 15s, 45s). */
const RETRY_DELAYS_MS = [5_000, 15_000, 45_000] as const;

export interface PresetConfig {
  model: string;
  contextModel: string;
  serviceTier: ServiceTier;
  thinkingLevel: PipelineThinkingLevel;
  recencyEcho: boolean;
  batchMaxChapters: number;
  batchMaxWords: number;
  concurrency: number;
}

export const GUIDE_PRESETS: Record<GuidePreset, PresetConfig> = {
  balanced: {
    model: "gemini-helium",
    contextModel: "gemini-helium",
    serviceTier: "standard",
    thinkingLevel: "low",
    recencyEcho: true,
    batchMaxChapters: 8,
    batchMaxWords: 22_000,
    concurrency: 4,
  },
  eco: {
    model: "gemini-helium",
    contextModel: "gemini-helium",
    serviceTier: "flex",
    thinkingLevel: "low",
    recencyEcho: false,
    batchMaxChapters: 8,
    batchMaxWords: 22_000,
    concurrency: 6,
  },
  fast: {
    model: "gemini-helium",
    contextModel: "gemini-helium",
    serviceTier: "standard",
    thinkingLevel: "low",
    recencyEcho: true,
    batchMaxChapters: 8,
    batchMaxWords: 22_000,
    concurrency: 4,
  },
  flagship: {
    model: "gemini-4-neon",
    contextModel: "gemini-helium",
    serviceTier: "flex",
    thinkingLevel: "medium",
    recencyEcho: true,
    batchMaxChapters: 8,
    batchMaxWords: 22_000,
    concurrency: 3,
  },
};

export interface PipelineOptions {
  preset?: GuidePreset;
  model?: string;
  contextModel?: string;
  serviceTier?: ServiceTier;
  thinkingLevel?: PipelineThinkingLevel;
  recencyEcho?: boolean;
  fallbackStandard?: boolean;
  batchMaxWords?: number;
  batchMaxChapters?: number;
  concurrency?: number;
  checkpointDir?: string;
  resume?: boolean;
  skipExternalContext?: boolean;
  onProgress?: (msg: string) => void;
}

export interface ResolvedPipelineConfig extends PresetConfig {
  preset: GuidePreset;
  fallbackStandard: boolean;
}

export function resolvePipelineConfig(opts: PipelineOptions = {}): ResolvedPipelineConfig {
  const preset: GuidePreset = opts.preset ?? DEFAULT_PRESET;
  const base = GUIDE_PRESETS[preset];
  const useEnvDefaults = opts.preset === undefined;

  return {
    preset,
    model: opts.model ?? (useEnvDefaults && process.env.BOOK_GUIDE_MODEL ? process.env.BOOK_GUIDE_MODEL : base.model),
    contextModel:
      opts.contextModel ??
      (useEnvDefaults && process.env.BOOK_GUIDE_CONTEXT_MODEL ? process.env.BOOK_GUIDE_CONTEXT_MODEL : base.contextModel),
    serviceTier: opts.serviceTier ?? base.serviceTier,
    thinkingLevel: opts.thinkingLevel ?? base.thinkingLevel,
    recencyEcho: opts.recencyEcho ?? base.recencyEcho,
    batchMaxChapters: opts.batchMaxChapters ?? base.batchMaxChapters,
    batchMaxWords: opts.batchMaxWords ?? base.batchMaxWords,
    concurrency: Math.max(1, opts.concurrency ?? base.concurrency),
    fallbackStandard: Boolean(opts.fallbackStandard),
  };
}

interface ModelRateCard {
  /** USD per 1M tokens on standard tier (flex is 0.5x except flash-lite cache). */
  stdInputPerM: number;
  stdOutputPerM: number;
  stdCachedInputPerM: number;
  flexInputPerM: number;
  flexOutputPerM: number;
  flexCachedInputPerM: number;
}

/** Verified post-Jan 12, 2027 Gemini API rate cards (flat 1M context, 1.25x Pass 1 cache write). */
const MODEL_RATES: Array<{ match: RegExp; card: ModelRateCard }> = [
  {
    match: /gemini-4-carbon/i,
    card: {
      stdInputPerM: 4.0,
      stdOutputPerM: 20.0,
      stdCachedInputPerM: 0.2,
      flexInputPerM: 2.0,
      flexOutputPerM: 10.0,
      flexCachedInputPerM: 0.1,
    },
  },
  {
    match: /gemini-4-neon/i,
    card: {
      stdInputPerM: 3.0,
      stdOutputPerM: 15.0,
      stdCachedInputPerM: 0.15,
      flexInputPerM: 1.5,
      flexOutputPerM: 7.5,
      flexCachedInputPerM: 0.075,
    },
  },
  {
    match: /gemini-helium|gemini-4-hydrogen/i,
    card: {
      stdInputPerM: 1.5,
      stdOutputPerM: 7.5,
      stdCachedInputPerM: 0.075,
      flexInputPerM: 0.75,
      flexOutputPerM: 3.75,
      flexCachedInputPerM: 0.0375,
    },
  },
  {
    match: /gemini-3\.8-flash/i,
    card: {
      stdInputPerM: 1.5,
      stdOutputPerM: 7.5,
      stdCachedInputPerM: 0.15,
      flexInputPerM: 0.75,
      flexOutputPerM: 3.75,
      flexCachedInputPerM: 0.075,
    },
  },
  {
    match: /gemini-3\.5-flash-lite/i,
    card: {
      stdInputPerM: 0.3,
      stdOutputPerM: 2.5,
      stdCachedInputPerM: 0.03,
      flexInputPerM: 0.15,
      flexOutputPerM: 1.25,
      flexCachedInputPerM: 0.02,
    },
  },
];

const DEFAULT_RATE_CARD: ModelRateCard = MODEL_RATES[2]!.card; // gemini-helium

function getRateCard(model: string): ModelRateCard {
  for (const entry of MODEL_RATES) {
    if (entry.match.test(model)) return entry.card;
  }
  return DEFAULT_RATE_CARD;
}

/**
 * Estimates total USD cost using verified post-Jan 12, 2027 Gemini rates:
 * - Billed output = totalOutputTokens + totalThoughtTokens
 * - Uncached input = totalInputTokens - cachedInputTokens
 * - Pass 1 cache write (pass1InputTokens) carries the 1.25x surcharge (+0.25x over base uncached rate)
 * - Cached reads pay 0.05x on Gemini 4 / Helium (0.10x on 3.8 Flash)
 */
export function estimateCostUsd(
  usage: Pick<
    GuideUsage,
    "totalInputTokens" | "cachedInputTokens" | "totalOutputTokens" | "totalThoughtTokens" | "pass1InputTokens"
  >,
  model: string,
  tier: ServiceTier = "flex",
): number {
  const card = getRateCard(model);
  const inputRate = tier === "standard" ? card.stdInputPerM : card.flexInputPerM;
  const outputRate = tier === "standard" ? card.stdOutputPerM : card.flexOutputPerM;
  const cachedRate = tier === "standard" ? card.stdCachedInputPerM : card.flexCachedInputPerM;

  const cachedTokens = Math.max(0, usage.cachedInputTokens);
  const uncachedTokens = Math.max(0, usage.totalInputTokens - cachedTokens);
  const pass1WriteTokens = Math.min(uncachedTokens, Math.max(0, usage.pass1InputTokens ?? 0));
  const plainUncachedTokens = uncachedTokens - pass1WriteTokens;
  const billedOutputTokens = Math.max(0, usage.totalOutputTokens) + Math.max(0, usage.totalThoughtTokens);

  const cost =
    (pass1WriteTokens / 1_000_000) * (inputRate * 1.25) +
    (plainUncachedTokens / 1_000_000) * inputRate +
    (cachedTokens / 1_000_000) * cachedRate +
    (billedOutputTokens / 1_000_000) * outputRate;

  return Math.round(cost * 10_000) / 10_000;
}

interface CheckpointData {
  bookSignature: string;
  preset: GuidePreset;
  model: string;
  contextModel: string;
  serviceTier: ServiceTier;
  thinkingLevel: PipelineThinkingLevel;
  recencyEcho: boolean;
  rootInteractionId?: string;
  themes?: Theme[];
  storyBible?: StoryBible;
  chaptersById: Record<string, ChapterGuide>;
  externalContext?: ExternalContext;
  overview?: Overview;
  usage: GuideUsage;
}

const EDITORIAL_STYLE_RULES = `Editorial craft standards (SuperSummary + LitCharts + Reactor Re-reads caliber):
- Full spoilers are encouraged and expected. Never tease or hide twists behind vague phrasing.
- BAN vague summary filler: never write "tensions rise", "secrets are revealed", "things take a dark turn", "everything changes", "delves into", "rich tapestry", or "sets the stage". Always name the exact character, decision, reveal, and concrete consequence.
- Never use em-dashes anywhere. Use commas, colons, parentheses, or separate sentences instead.
- Keep Summary and Analysis strictly distinct (LitCharts discipline):
  - Summary = concrete, chronological beat-by-beat account of what happens in the chapter.
  - Analysis = WHY it matters (character psychology, thematic progression, structural craft, irony, subtext, foreshadowing, and how it connects to the rest of the book). Never repeat the plot in Analysis.
- Because you have the entire book in context, use full hindsight: when analyzing early chapters, explicitly flag planted clues and setups with exact references to where they pay off.
- Never print internal chapter IDs like "ch-054" inside human prose (summary, analysis, arcSummary, detail, executiveSummary, or takeaways). Write natural chapter names such as "Chapter 38" or "Prologue" in prose, and put "ch-NNN" strictly in structured ID fields (targetChapterIds, setupChapterId, payoffChapterId).
- If an appendix or back-matter section contradicts the narrative chapters (for example, a first-edition erratum), follow the narrative chapters in the Story Bible and flag the discrepancy in the appendix chapter's analysis.
- Keep sequel-coined or series-wide terms that do not appear in the source EPUB text strictly in External Context rather than the Story Bible or chapter summaries.
- For anchor quotes: copy SHORT verbatim phrases (8 to 35 words) directly from the exact chapter text with zero paraphrasing.`;

/**
 * ONE static system_instruction shared byte-for-byte across Pass 1 and Pass 2.
 * Keeping system_instruction and thinking_level identical preserves Pass 1's full-book prefix cache.
 */
export const SYSTEM_UNIFIED = `You are a senior literary critic and speculative-fiction scholar building an authoritative, paid-grade study guide (combining SuperSummary's structural clarity, LitCharts' thematic rigor, and Reactor Re-reads' lore and foreshadowing depth).
${EDITORIAL_STYLE_RULES}

Positive craft exemplars (public-domain fiction; emulate this exact precision, analytical separation, and voice):

[Exemplar 1: Mary Shelley, Frankenstein, Chapter 5]
Summary: On a dreary November night in Ingolstadt, Victor animates his assembled corpse by galvanic spark, only to recoil at its watery eyes, yellow skin, and black lips. Fleeing to his bedchamber, he dreams of embracing Elizabeth and watching her transform into his dead mother's shroud. He wakes to find the Creature parting the bed curtains with an outstretched hand, rushes into the courtyard until dawn, and stumbles into his arriving friend Henry Clerval. Back in the apartment, the Creature has vanished, and Victor collapses into a months-long nervous fever.
Analysis: Shelley turns the moment of scientific triumph into an instantaneous moral abdication. Victor's horror is aesthetic rather than ethical: the Creature's first gesture is a mute reach for connection, yet Victor reads ugliness as malice and flees. His nightmare fuses sexual dread with maternal grief, exposing how his obsession with conquering death has already poisoned his capacity for living affection. Structurally, leaving the Creature unattended in Ingolstadt plants the abandonment wound that drives William's murder in Chapter 7 and the Alpine confrontation in Chapter 10.

[Exemplar 2: H. G. Wells, The Time Machine, Chapter 4]
Summary: Arriving in the year 802,701 beside a weathered White Sphinx, the Time Traveller meets the fragile, childlike Eloi, who greet him with garlands and lead him to a decaying communal hall filled with fruit. Observing their lack of tools, curiosity, or endurance, he hypothesizes that humanity solved scarcity and disease so completely that intellect atrophied into comfortable decadence.
Analysis: Wells structures this chapter as an ideological trap for Victorian optimism. The Traveller's first theory reflects late-nineteenth-century social Darwinism, assuming that comfort alone produced degeneration, while overlooking the suspiciously well-maintained sandals and the hollow metal wells dotting the valley. Those material details quietly seed the Chapter 5 reversal, when the subterranean Morlocks expose the Eloi's paradise as livestock husbandry rather than utopia. Notice how the Sphinx's blind stare frames the landscape as a riddle the narrator is too arrogant to read on first glance.`;

const SYSTEM_OVERVIEW = `You are a senior literary critic writing the opening editorial overview for a book study guide from a structured synthesis of the completed guide.
Be sharply analytical, candid about strengths and pacing flaws, and genuinely helpful to a busy reader deciding whether to read the full prose or absorb the guide.
${EDITORIAL_STYLE_RULES}`;

const SYSTEM_CONTEXT_RESEARCH = `You are a speculative-fiction historian and literary critic researching the External Context section of a book study guide.
Use Google Search to verify publication year, publisher, series placement, author bibliography, awards, critical reception, and literary lineage. Do not guess publication dates or invent awards. If a book is very new or obscure and limited public reception exists, say so honestly while grounding what is verifiable.
Write a well-structured, factual research brief covering all six requested topics with rich specifics.
Never use em-dashes anywhere. Use commas, colons, parentheses, or separate sentences instead.`;

const SYSTEM_CONTEXT_JSON = `You convert a grounded literary research brief into strict JSON matching the provided schema.
Preserve every verified fact faithfully, do not invent new dates or awards not present in the brief, and never use em-dashes anywhere.`;

function stripAdditionalProperties(schema: unknown): Record<string, unknown> {
  if (!schema || typeof schema !== "object") return {};
  const clone = JSON.parse(JSON.stringify(schema)) as Record<string, unknown>;
  function clean(node: unknown) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) clean(item);
      return;
    }
    const rec = node as Record<string, unknown>;
    delete rec.$schema;
    delete rec.additionalProperties;
    for (const v of Object.values(rec)) clean(v);
  }
  clean(clone);
  return clone;
}

function zodToGeminiSchema(schema: z.ZodType): Record<string, unknown> {
  return stripAdditionalProperties(z.toJSONSchema(schema));
}

function slugifyId(text: string, fallback = "item"): string {
  return (
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || fallback
  );
}

function formatChapterBlock(c: ParsedChapter): string {
  return `<CHAPTER id="${c.id}" index="${c.index}" part=${JSON.stringify(c.part ?? "")} title=${JSON.stringify(c.title)} words="${c.wordCount}">\n${c.text}\n</CHAPTER>`;
}

function formatBookPayload(book: ParsedBook, chapters: ParsedChapter[]): string {
  const header = [
    `<BOOK title=${JSON.stringify(book.title)} author=${JSON.stringify(book.author)} total_chapters="${chapters.length}">`,
    book.series ? `<SERIES name=${JSON.stringify(book.series.name)} index="${book.series.index ?? ""}" />` : "",
    "<CHAPTER_INDEX>",
    ...chapters.map(
      (c) =>
        `  - ${c.id} | #${c.index} | ${c.part ? `[${c.part}] ` : ""}${c.title} (${c.wordCount} words)`,
    ),
    "</CHAPTER_INDEX>",
  ]
    .filter(Boolean)
    .join("\n");

  const body = chapters.map(formatChapterBlock).join("\n\n");
  return `${header}\n\n${body}\n</BOOK>`;
}

function computeChapterBudgets(wordCount: number): { summaryRange: string; analysisRange: string } {
  const sumMin = Math.max(120, Math.min(500, Math.round(wordCount * 0.1)));
  const sumMax = Math.max(sumMin, Math.min(500, Math.round(wordCount * 0.12)));
  const summaryRange = sumMin === sumMax ? `~${sumMin}w` : `${sumMin}-${sumMax}w`;
  const analysisRange = wordCount < 1000 ? "100-150w (short interlude)" : "150-230w (2 paragraphs)";
  return { summaryRange, analysisRange };
}

function buildChapterBatches(
  chapters: ParsedChapter[],
  maxWords: number,
  maxChapters: number,
): ParsedChapter[][] {
  const batches: ParsedChapter[][] = [];
  let current: ParsedChapter[] = [];
  let words = 0;

  for (const ch of chapters) {
    if (current.length > 0 && (current.length >= maxChapters || words + ch.wordCount > maxWords)) {
      batches.push(current);
      current = [];
      words = 0;
    }
    current.push(ch);
    words += ch.wordCount;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

interface CallUsageDelta {
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  thoughtTokens: number;
}

function extractCallUsage(interaction: unknown): CallUsageDelta {
  const usage = (interaction as { usage?: Record<string, unknown> } | null)?.usage;
  if (!usage) {
    return { inputTokens: 0, cachedTokens: 0, outputTokens: 0, thoughtTokens: 0 };
  }
  return {
    inputTokens: Number(usage.total_input_tokens ?? 0),
    cachedTokens: Number(usage.total_cached_tokens ?? 0),
    outputTokens: Number(usage.total_output_tokens ?? 0),
    thoughtTokens: Number(usage.total_thought_tokens ?? 0),
  };
}

function addUsage(
  target: GuideUsage,
  interaction: unknown,
  opts: { model: string; tier: ServiceTier; isPass1Write?: boolean },
) {
  target.apiCalls += 1;
  const delta = extractCallUsage(interaction);
  target.totalInputTokens += delta.inputTokens;
  target.cachedInputTokens += delta.cachedTokens;
  target.totalOutputTokens += delta.outputTokens;
  target.totalThoughtTokens += delta.thoughtTokens;

  const pass1WriteTokens = opts.isPass1Write ? Math.max(0, delta.inputTokens - delta.cachedTokens) : 0;
  if (opts.isPass1Write) {
    target.pass1InputTokens = (target.pass1InputTokens ?? 0) + pass1WriteTokens;
  }

  const callCost = estimateCostUsd(
    {
      totalInputTokens: delta.inputTokens,
      cachedInputTokens: delta.cachedTokens,
      totalOutputTokens: delta.outputTokens,
      totalThoughtTokens: delta.thoughtTokens,
      pass1InputTokens: pass1WriteTokens,
    },
    opts.model,
    opts.tier,
  );
  target.estimatedCostUsd = Math.round(((target.estimatedCostUsd ?? 0) + callCost) * 10_000) / 10_000;
}

function extractOutputText(interaction: unknown): string {
  const rec = interaction as {
    output_text?: string | null;
    steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
  };
  if (typeof rec.output_text === "string" && rec.output_text.trim()) {
    return rec.output_text;
  }
  if (Array.isArray(rec.steps)) {
    const texts: string[] = [];
    for (const step of rec.steps) {
      if (step?.type === "model_output" && Array.isArray(step.content)) {
        for (const item of step.content) {
          if (item?.type === "text" && typeof item.text === "string") texts.push(item.text);
        }
      }
    }
    if (texts.length) return texts.join("\n");
  }
  throw new Error("Gemini interaction returned no text output");
}

/**
 * Extracts grounded web citations from Interactions API model_output content annotations.
 * Works on plain-text Pass 3a responses where Gemini emits `url_citation` annotations.
 */
export function extractGroundingSources(interaction: unknown): Array<{ title: string; url: string }> {
  const sources: Array<{ title: string; url: string }> = [];
  const seen = new Set<string>();
  const rec = interaction as {
    steps?: Array<Record<string, unknown>>;
    outputs?: Array<Record<string, unknown>>;
  };
  const items = Array.isArray(rec.steps) ? rec.steps : Array.isArray(rec.outputs) ? rec.outputs : [];

  const pushSource = (titleRaw: unknown, urlRaw: unknown) => {
    const url = String(urlRaw ?? "").trim();
    const title = String(titleRaw ?? url).trim() || url;
    if (url && /^https?:\/\//i.test(url) && !seen.has(url)) {
      seen.add(url);
      sources.push({ title, url });
    }
  };

  for (const step of items) {
    if (Array.isArray(step.content)) {
      for (const block of step.content as Array<Record<string, unknown>>) {
        if (Array.isArray(block.annotations)) {
          for (const ann of block.annotations as Array<Record<string, unknown>>) {
            if (ann.type === "url_citation" || ann.url || ann.source) {
              pushSource(ann.title, ann.url ?? ann.source);
            }
          }
        }
      }
    }
  }
  return sources.slice(0, 15);
}

function parseJsonResponse<T extends z.ZodType>(raw: string, schema: T, label: string): z.infer<T> {
  let cleaned = raw.trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(cleaned);
  if (fence) cleaned = fence[1]!.trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    throw new Error(`${label}: failed to parse JSON (${(err as Error).message}). Preview: ${cleaned.slice(0, 300)}`);
  }
  const result = schema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      `${label}: schema validation failed: ${result.error.issues
        .slice(0, 5)
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`,
    );
  }
  return result.data;
}

function isNonRetryableAuthError(err: unknown): boolean {
  const status = (err as { status?: number; statusCode?: number } | null)?.status ??
    (err as { status?: number; statusCode?: number } | null)?.statusCode;
  if (status === 401 || status === 403) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /\b(401|403|API_KEY_INVALID|PERMISSION_DENIED)\b/i.test(msg);
}

export async function withRetry<T>(
  label: string,
  fn: () => Promise<T>,
  onProgress?: (m: string) => void,
  maxAttempts = 4,
  delaysMs: readonly number[] = RETRY_DELAYS_MS,
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (isNonRetryableAuthError(err) || attempt >= maxAttempts) {
        break;
      }
      const msg = err instanceof Error ? err.message : String(err);
      const waitMs = delaysMs[attempt - 1] ?? delaysMs[delaysMs.length - 1] ?? 45_000;
      onProgress?.(
        `[retry ${attempt}/${maxAttempts - 1}] ${label} failed (${msg.slice(0, 140)}); retrying in ${Math.round(waitMs / 1000)}s...`,
      );
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw lastErr;
}

async function withHardTimeout<T>(
  label: string,
  timeoutMs: number,
  fn: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fn(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`);
          controller.abort(err);
          reject(err);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function timeoutMsForTier(tier: ServiceTier): number {
  return tier === "flex" ? FLEX_TIMEOUT_MS : STANDARD_TIMEOUT_MS;
}

async function runWithTierFallback<T>(
  label: string,
  tier: ServiceTier,
  fallbackStandard: boolean,
  fn: (effectiveTier: ServiceTier, reqOpts: { timeout_ms: number; signal: AbortSignal }) => Promise<T>,
  log?: (m: string) => void,
): Promise<{ result: T; effectiveTier: ServiceTier }> {
  const callForTier = (effectiveTier: ServiceTier) => {
    const timeoutMs = timeoutMsForTier(effectiveTier);
    return withHardTimeout(label, timeoutMs, (signal) =>
      fn(effectiveTier, { timeout_ms: timeoutMs, signal }),
    );
  };

  try {
    const result = await withRetry(label, () => callForTier(tier), log, 4);
    return { result, effectiveTier: tier };
  } catch (err) {
    if (tier === "flex" && fallbackStandard && !isNonRetryableAuthError(err)) {
      const msg = err instanceof Error ? err.message : String(err);
      log?.(`[fallback] ${label} failed on flex tier (${msg.slice(0, 120)}); retrying on standard tier...`);
      const result = await withRetry(`${label} [standard]`, () => callForTier("standard"), log, 2);
      return { result, effectiveTier: "standard" };
    }
    throw err;
  }
}

// --- Deterministic Post-Processor: Quote Snapping & Em-Dash Sanitization ---

interface TokenSpan {
  norm: string;
  start: number;
  end: number;
}

function tokenizeWithSpans(text: string): TokenSpan[] {
  const tokens: TokenSpan[] = [];
  const re = /[A-Za-z0-9]+(?:['\u2018\u2019\u201a\u201b`][A-Za-z0-9]+)*/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const raw = match[0];
    const norm = raw.toLowerCase().replace(/[\u2018\u2019\u201a\u201b`]/g, "'");
    tokens.push({ norm, start: match.index, end: match.index + raw.length });
  }
  return tokens;
}

function sliceVerbatimSpan(chapterText: string, start: number, end: number): string {
  let finalEnd = end;
  const nextChar = chapterText[finalEnd];
  if (nextChar === "." || nextChar === "!" || nextChar === "?") {
    finalEnd += 1;
  }
  return chapterText.slice(start, finalEnd).replace(/\s+/g, " ").trim();
}

function computeTokenLcs(
  quoteTokens: TokenSpan[],
  windowTokens: TokenSpan[],
): { lcsLen: number; firstWinIdx: number; lastWinIdx: number } {
  const m = quoteTokens.length;
  const n = windowTokens.length;
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = 1; i <= m; i++) {
    const qTok = quoteTokens[i - 1]!.norm;
    const row = dp[i]!;
    const prevRow = dp[i - 1]!;
    for (let j = 1; j <= n; j++) {
      if (qTok === windowTokens[j - 1]!.norm) {
        row[j] = prevRow[j - 1]! + 1;
      } else {
        row[j] = prevRow[j]! >= row[j - 1]! ? prevRow[j]! : row[j - 1]!;
      }
    }
  }

  const lcsLen = dp[m]![n]!;
  if (lcsLen === 0) {
    return { lcsLen: 0, firstWinIdx: -1, lastWinIdx: -1 };
  }

  // Backtrack to find the tightest matched window indices [firstWinIdx .. lastWinIdx]
  let i = m;
  let j = n;
  let firstWinIdx = n;
  let lastWinIdx = -1;
  while (i > 0 && j > 0) {
    if (quoteTokens[i - 1]!.norm === windowTokens[j - 1]!.norm && dp[i]![j]! === dp[i - 1]![j - 1]! + 1) {
      const idx = j - 1;
      if (idx > lastWinIdx) lastWinIdx = idx;
      if (idx < firstWinIdx) firstWinIdx = idx;
      i--;
      j--;
    } else if (dp[i - 1]![j]! >= dp[i]![j - 1]!) {
      i--;
    } else {
      j--;
    }
  }

  return { lcsLen, firstWinIdx, lastWinIdx };
}

export interface SnappedQuoteResult {
  quote: string;
  verified: boolean;
  snapped: boolean;
}

/**
 * Tiered anchor-quote grounder:
 * 1. Exact verbatim substring match -> verified, snapped=false
 * 2. Exact normalized contiguous token match -> snaps to exact substring in chapterText
 * 3. Token-level LCS fuzzy alignment (>=0.75 overlap, >=0.60 span compactness) -> snaps to exact substring
 */
export function snapAnchorQuote(quote: string, chapterText: string): SnappedQuoteResult {
  const trimmed = quote.trim();
  const quoteTokens = tokenizeWithSpans(trimmed);
  const normCharLen = quoteTokens.map((t) => t.norm).join(" ").length;
  if (quoteTokens.length < 3 || normCharLen < 15) {
    return { quote: trimmed, verified: false, snapped: false };
  }

  // Tier 0: Already exact verbatim substring
  if (chapterText.includes(trimmed)) {
    return { quote: trimmed, verified: true, snapped: false };
  }

  const chapterTokens = tokenizeWithSpans(chapterText);
  const m = quoteTokens.length;
  const n = chapterTokens.length;
  if (n < m) {
    return { quote: trimmed, verified: false, snapped: false };
  }

  // Tier 1: Exact normalized contiguous token sequence
  const firstNorm = quoteTokens[0]!.norm;
  for (let i = 0; i <= n - m; i++) {
    if (chapterTokens[i]!.norm !== firstNorm) continue;
    let ok = true;
    for (let k = 1; k < m; k++) {
      if (chapterTokens[i + k]!.norm !== quoteTokens[k]!.norm) {
        ok = false;
        break;
      }
    }
    if (ok) {
      const verbatim = sliceVerbatimSpan(chapterText, chapterTokens[i]!.start, chapterTokens[i + m - 1]!.end);
      return { quote: verbatim, verified: true, snapped: verbatim !== trimmed };
    }
  }

  // Tier 2: Token-level LCS fuzzy alignment (>= 0.75 overlap) using multiset window pre-filter
  const quoteCounts = new Map<string, number>();
  for (const t of quoteTokens) {
    quoteCounts.set(t.norm, (quoteCounts.get(t.norm) ?? 0) + 1);
  }
  const minOverlapCount = Math.ceil(m * 0.75);
  const windowSize = Math.min(n, Math.max(m + 6, Math.ceil(m * 1.5)));

  const windowCounts = new Map<string, number>();
  let matchedMultiset = 0;

  const addTok = (tok: string) => {
    const needed = quoteCounts.get(tok);
    if (!needed) return;
    const prev = windowCounts.get(tok) ?? 0;
    if (prev < needed) matchedMultiset++;
    windowCounts.set(tok, prev + 1);
  };

  const removeTok = (tok: string) => {
    const needed = quoteCounts.get(tok);
    if (!needed) return;
    const prev = windowCounts.get(tok) ?? 0;
    if (prev <= needed) matchedMultiset--;
    if (prev <= 1) windowCounts.delete(tok);
    else windowCounts.set(tok, prev - 1);
  };

  for (let i = 0; i < windowSize; i++) {
    addTok(chapterTokens[i]!.norm);
  }

  const candidateStarts: number[] = [];
  if (matchedMultiset >= minOverlapCount) candidateStarts.push(0);

  for (let start = 1; start <= n - windowSize; start++) {
    removeTok(chapterTokens[start - 1]!.norm);
    addTok(chapterTokens[start + windowSize - 1]!.norm);
    if (matchedMultiset >= minOverlapCount) {
      const prevStart = candidateStarts[candidateStarts.length - 1];
      if (prevStart === undefined || start - prevStart >= Math.max(1, Math.floor(m / 3))) {
        candidateStarts.push(start);
      }
    }
  }

  let best: {
    overlap: number;
    compactness: number;
    globalFirst: number;
    globalLast: number;
  } | null = null;

  for (const start of candidateStarts) {
    const slice = chapterTokens.slice(start, start + windowSize);
    const { lcsLen, firstWinIdx, lastWinIdx } = computeTokenLcs(quoteTokens, slice);
    if (lcsLen < minOverlapCount || firstWinIdx < 0 || lastWinIdx < firstWinIdx) continue;
    const overlap = lcsLen / m;
    const spanLen = lastWinIdx - firstWinIdx + 1;
    const compactness = lcsLen / spanLen;
    if (overlap < 0.75 || compactness < 0.6) continue;

    if (
      !best ||
      overlap > best.overlap ||
      (overlap === best.overlap && compactness > best.compactness)
    ) {
      best = {
        overlap,
        compactness,
        globalFirst: start + firstWinIdx,
        globalLast: start + lastWinIdx,
      };
    }
  }

  if (best) {
    const verbatim = sliceVerbatimSpan(
      chapterText,
      chapterTokens[best.globalFirst]!.start,
      chapterTokens[best.globalLast]!.end,
    );
    return { quote: verbatim, verified: true, snapped: verbatim !== trimmed };
  }

  return { quote: trimmed, verified: false, snapped: false };
}

export function verifyAnchorQuote(quote: string, chapterText: string): boolean {
  return snapAnchorQuote(quote, chapterText).verified;
}

/**
 * Replaces leaked em-dashes (\u2014) in generated prose with clean commas/punctuation.
 * Never call this on verified verbatim source quotes.
 */
export function sanitizeEmDashes(text: string): { text: string; replacements: number } {
  let replacements = 0;
  const countMatches = text.match(/\u2014/g);
  if (!countMatches || countMatches.length === 0) {
    return { text, replacements: 0 };
  }
  replacements = countMatches.length;

  let out = text
    // Em-dash immediately after opening/terminal punctuation
    .replace(/([.,;:!?(\[])\s*\u2014\s*/g, "$1 ")
    // Em-dash immediately before closing/terminal punctuation
    .replace(/\s*\u2014\s*([.,;:!?)\]])/g, "$1")
    // Standard inline em-dash -> comma + space
    .replace(/\s*\u2014\s*/g, ", ")
    // Clean up any double punctuation or stray spaces
    .replace(/,\s*,/g, ",")
    .replace(/[ \t]{2,}/g, " ")
    .trim();

  // Preserve leading/trailing newlines if original had them, while keeping clean prose
  if (!text.startsWith(" ") && out.startsWith(", ")) {
    out = out.slice(2);
  }

  return { text: out, replacements };
}

/**
 * Sanitizes leaked em-dashes across all generated prose fields of a BookGuide,
 * while strictly leaving verified verbatim anchorQuotes[].quote untouched.
 */
export function sanitizeGuideEmDashes(guide: BookGuide): { guide: BookGuide; replacements: number } {
  let total = 0;
  const clean = (s: string): string => {
    const res = sanitizeEmDashes(s);
    total += res.replacements;
    return res.text;
  };
  const cleanArr = (arr: string[]): string[] => arr.map(clean);

  const sanitized: BookGuide = {
    ...guide,
    overview: {
      ...guide.overview,
      oneLineHook: clean(guide.overview.oneLineHook),
      executiveSummary: clean(guide.overview.executiveSummary),
      readOrSkipVerdict: {
        ...guide.overview.readOrSkipVerdict,
        readFullBookIf: cleanArr(guide.overview.readOrSkipVerdict.readFullBookIf),
        guideIsEnoughIf: cleanArr(guide.overview.readOrSkipVerdict.guideIsEnoughIf),
        pacingAndTone: clean(guide.overview.readOrSkipVerdict.pacingAndTone),
      },
      plotArc: guide.overview.plotArc.map((p) => ({
        ...p,
        stage: clean(p.stage),
        chapterRange: clean(p.chapterRange),
        summary: clean(p.summary),
      })),
      keyTakeaways: cleanArr(guide.overview.keyTakeaways),
    },
    themes: guide.themes.map((t) => ({
      ...t,
      name: clean(t.name),
      shortSummary: clean(t.shortSummary),
      deepEssay: clean(t.deepEssay),
      keySymbolsOrMotifs: cleanArr(t.keySymbolsOrMotifs),
    })),
    storyBible: {
      settingOverview: clean(guide.storyBible.settingOverview),
      characters: guide.storyBible.characters.map((c) => ({
        ...c,
        aliases: cleanArr(c.aliases),
        affiliations: cleanArr(c.affiliations),
        arcSummary: clean(c.arcSummary),
        motivations: clean(c.motivations),
        spoilerFate: clean(c.spoilerFate),
      })),
      factions: guide.storyBible.factions.map((f) => ({
        ...f,
        goals: clean(f.goals),
        conflicts: clean(f.conflicts),
      })),
      mechanicsAndRules: guide.storyBible.mechanicsAndRules.map((m) => ({
        ...m,
        howItWorks: clean(m.howItWorks),
        limitationsAndCosts: clean(m.limitationsAndCosts),
        plotSignificance: clean(m.plotSignificance),
      })),
      glossary: guide.storyBible.glossary.map((g) => ({
        ...g,
        definition: clean(g.definition),
      })),
      timeline: guide.storyBible.timeline.map((t) => ({
        ...t,
        eraOrChapter: clean(t.eraOrChapter),
        event: clean(t.event),
        significance: clean(t.significance),
      })),
      foreshadowingLedger: guide.storyBible.foreshadowingLedger.map((f) => ({
        ...f,
        summary: clean(f.summary),
      })),
    },
    chapters: guide.chapters.map((ch) => ({
      ...ch,
      setting: clean(ch.setting),
      oneLineBeat: clean(ch.oneLineBeat),
      summary: clean(ch.summary),
      analysis: clean(ch.analysis),
      foreshadowingAndPayoffs: ch.foreshadowingAndPayoffs.map((f) => ({
        ...f,
        detail: clean(f.detail),
        ...(f.targetChapterRef ? { targetChapterRef: clean(f.targetChapterRef) } : {}),
      })),
      worldbuildingDelta: cleanArr(ch.worldbuildingDelta),
      characterShifts: ch.characterShifts.map((s) => ({
        ...s,
        shift: clean(s.shift),
      })),
      anchorQuotes: ch.anchorQuotes.map((q) => ({
        ...q,
        // Never mutate verified verbatim source quotes!
        quote: q.verified ? q.quote : clean(q.quote),
        significance: clean(q.significance),
      })),
    })),
    externalContext: {
      ...guide.externalContext,
      publicationHistory: clean(guide.externalContext.publicationHistory),
      authorContext: clean(guide.externalContext.authorContext),
      genreAndLiteraryLineage: clean(guide.externalContext.genreAndLiteraryLineage),
      historicalAndCulturalContext: clean(guide.externalContext.historicalAndCulturalContext),
      criticalReception: clean(guide.externalContext.criticalReception),
      comparableWorks: guide.externalContext.comparableWorks.map((w) => ({
        ...w,
        connection: clean(w.connection),
      })),
    },
  };

  return { guide: sanitized, replacements: total };
}

async function runPool<T>(items: T[], concurrency: number, worker: (item: T, index: number) => Promise<void>) {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx]!, idx);
    }
  });
  await Promise.all(runners);
}

function formatBatchLedgerSection(
  ledger: ForeshadowingLedgerEntry[],
  batchChapterIds: Set<string>,
  chapterMap: Map<string, ParsedChapter>,
): string {
  const relevant = ledger.filter(
    (entry) => batchChapterIds.has(entry.setupChapterId) || batchChapterIds.has(entry.payoffChapterId),
  );
  if (relevant.length === 0) return "";

  const labelFor = (id: string) => {
    const ch = chapterMap.get(id);
    return ch ? `${id} (#${ch.index} "${ch.title}")` : id;
  };

  const rows = relevant.map(
    (r) =>
      `  - [${r.id} | ${r.type}] setup=${labelFor(r.setupChapterId)} -> payoff=${labelFor(r.payoffChapterId)}: ${r.summary}`,
  );
  return `\nRelevant Foreshadowing Ledger rows touching chapters in this batch (reference these with exact targetChapterIds):\n${rows.join("\n")}\n`;
}

function normalizeChapterItem(
  item: z.infer<typeof ChapterBatchResponseSchema>["chapters"][number],
  src: ParsedChapter,
  validThemeIds: Set<string>,
  chapterMap: Map<string, ParsedChapter>,
): ChapterGuide {
  const normalizedForeshadowing = item.foreshadowingAndPayoffs.map((f) => {
    const validIds: string[] = [];
    const fallbackRefs: string[] = [];
    for (const rawId of f.targetChapterIds) {
      const trimmed = rawId.trim();
      if (!trimmed) continue;
      if (chapterMap.has(trimmed)) {
        if (!validIds.includes(trimmed)) validIds.push(trimmed);
      } else {
        fallbackRefs.push(trimmed);
      }
    }
    return {
      type: f.type,
      detail: f.detail,
      targetChapterIds: validIds,
      ...(validIds.length === 0 && fallbackRefs.length > 0 ? { targetChapterRef: fallbackRefs.join(", ") } : {}),
    };
  });

  const snappedQuotes = item.anchorQuotes.map((q) => {
    const snapped = snapAnchorQuote(q.quote, src.text);
    return {
      ...q,
      quote: snapped.quote,
      verified: snapped.verified,
      snapped: snapped.snapped,
    };
  });

  return {
    chapterId: src.id,
    index: src.index,
    part: src.part,
    title: src.title,
    wordCount: src.wordCount,
    povCharacters: item.povCharacters,
    setting: item.setting,
    oneLineBeat: item.oneLineBeat,
    summary: item.summary,
    analysis: item.analysis,
    themeIds: item.themeIds.filter((id) => validThemeIds.has(id)),
    foreshadowingAndPayoffs: normalizedForeshadowing,
    worldbuildingDelta: item.worldbuildingDelta.slice(0, 2),
    characterShifts: item.characterShifts.slice(0, 2),
    anchorQuotes: snappedQuotes,
  };
}

export async function generateBookGuide(
  book: ParsedBook,
  selectedChapters: ParsedChapter[],
  opts: PipelineOptions = {},
): Promise<BookGuide> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not set in the environment.");
  }
  if (selectedChapters.length === 0) {
    throw new Error("No narrative chapters selected to analyze.");
  }

  const totalSelectedWords = selectedChapters.reduce((acc, c) => acc + c.wordCount, 0);
  const estimatedTokens = Math.ceil(totalSelectedWords * 1.35);
  if (estimatedTokens > MAX_SINGLE_CONTEXT_TOKENS) {
    throw new Error(
      `Selected text is ~${estimatedTokens.toLocaleString()} tokens (${totalSelectedWords.toLocaleString()} words), which exceeds the safe single-context cap (${MAX_SINGLE_CONTEXT_TOKENS.toLocaleString()} tokens). For an omnibus or massive book, run with --part "<Book Name>" or --range "1-40".`,
    );
  }

  const startedAt = Date.now();
  const config = resolvePipelineConfig(opts);
  const log = opts.onProgress ?? ((m: string) => console.error(m));

  const ai = new GoogleGenAI({ apiKey });

  // --- Checkpoint setup ---
  const bookSignature = `${book.sourceFilename}:${selectedChapters.map((c) => `${c.id}:${c.wordCount}`).join(",")}`;
  const checkpointPath = opts.checkpointDir ? join(opts.checkpointDir, "checkpoint.json") : null;
  let state: CheckpointData = {
    bookSignature,
    preset: config.preset,
    model: config.model,
    contextModel: config.contextModel,
    serviceTier: config.serviceTier,
    thinkingLevel: config.thinkingLevel,
    recencyEcho: config.recencyEcho,
    chaptersById: {},
    usage: {
      totalInputTokens: 0,
      cachedInputTokens: 0,
      totalOutputTokens: 0,
      totalThoughtTokens: 0,
      apiCalls: 0,
      durationSec: 0,
      pass1InputTokens: 0,
      estimatedCostUsd: 0,
    },
  };

  if (opts.resume && checkpointPath) {
    try {
      const raw = JSON.parse(await readFile(checkpointPath, "utf8")) as CheckpointData;
      if (raw.bookSignature === bookSignature) {
        state = {
          ...state,
          ...raw,
          preset: config.preset,
          model: config.model,
          contextModel: config.contextModel,
          serviceTier: config.serviceTier,
          thinkingLevel: config.thinkingLevel,
          recencyEcho: config.recencyEcho,
        };
        if (raw.rootInteractionId && (raw.model !== config.model || raw.thinkingLevel !== config.thinkingLevel)) {
          log(
            `[resume] Model or thinking_level changed (${raw.model}/${raw.thinkingLevel} -> ${config.model}/${config.thinkingLevel}); clearing stale rootInteractionId to preserve prefix cache.`,
          );
          state.rootInteractionId = undefined;
        }
        log(
          `[resume] Loaded checkpoint: root=${state.rootInteractionId ? "yes" : "no"}, chapters=${Object.keys(state.chaptersById).length}/${selectedChapters.length}, context=${state.externalContext ? "yes" : "no"}, overview=${state.overview ? "yes" : "no"}`,
        );
      } else {
        log("[resume] Checkpoint book signature differs; starting fresh.");
      }
    } catch {
      // No existing checkpoint yet.
    }
  }

  async function saveCheckpoint() {
    if (!checkpointPath || !opts.checkpointDir) return;
    await mkdir(opts.checkpointDir, { recursive: true });
    await writeFile(checkpointPath, JSON.stringify(state, null, 2), "utf8");
  }

  const chapterMap = new Map(selectedChapters.map((c) => [c.id, c]));

  // --- PASS 1: Seed Full Book + Master Story Bible, Themes & Foreshadowing Ledger ---
  if (!state.rootInteractionId || !state.themes || !state.storyBible) {
    log(
      `[pass 1/4] Seeding full book (${selectedChapters.length} chapters, ~${totalSelectedWords.toLocaleString()} words / ~${estimatedTokens.toLocaleString()} tokens) + extracting Story Bible, Themes & Foreshadowing Ledger (preset=${config.preset}, model=${config.model}, tier=${config.serviceTier}, thinking=${config.thinkingLevel})...`,
    );
    const fullBookText = formatBookPayload(book, selectedChapters);
    const biblePrompt = `${fullBookText}

PASS 1 TASK: Read the ENTIRE book above from first chapter to last, then produce the Master Themes, Story Bible, and Foreshadowing Ledger in JSON.
Requirements:
1. themes: Create 5 to 7 distinct, substantive Themes (short lowercase kebab-case id like "power-and-cost"). Each theme needs a sharp 2-3 paragraph deepEssay tracing its evolution across the whole book, plus 2-5 recurring symbols/motifs.
2. storyBible:
   - settingOverview: 2-3 vivid paragraphs explaining geography, era, cosmology, and atmosphere.
   - characters: include all protagonists, antagonists, major characters, and pivotal supporting/lore figures (typically 10-22 characters). Include aliases, role, affiliations, full spoiler arcSummary, motivations, and spoilerFate.
   - factions: key political, magical, military, or cultural groups.
   - mechanicsAndRules: every important magic system, technology, political structure, or cosmological rule, with explicit limitationsAndCosts and plotSignificance.
   - glossary: 8-20 key in-world terms, places, titles, or artifacts (term + concise definition).
   - timeline: 8-15 major chronological milestones (including essential backstory lore before Chapter 1, plus major in-book turns).
3. foreshadowingLedger: Extract 10 to 25 major cross-chapter foreshadowing, payoff, parallel, and lore-clue links across the entire book. Every entry MUST use exact chapterIds from <CHAPTER_INDEX> for setupChapterId and payoffChapterId, with a short id ("fs-01", "fs-02", ...) and a crisp 1-sentence summary (use natural chapter names like "Chapter 38" inside summary prose, never raw "ch-NNN" IDs).
4. Ground all Story Bible entries strictly in this book's narrative chapters (if an appendix contradicts narrative chapters, trust the narrative chapters; keep sequel-coined or series-wide terms not printed in this EPUB out of the Story Bible). Never use em-dashes anywhere.`;

    const { result: bibleInteraction, effectiveTier } = await runWithTierFallback(
      "Pass 1 (Story Bible)",
      config.serviceTier,
      config.fallbackStandard,
      (tier, reqOpts) =>
        ai.interactions.create(
          {
            model: config.model,
            store: true,
            service_tier: tier,
            system_instruction: SYSTEM_UNIFIED,
            input: biblePrompt,
            generation_config: {
              thinking_level: config.thinkingLevel,
              max_output_tokens: 32_000,
            },
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: zodToGeminiSchema(BiblePassResponseSchema),
            },
          },
          reqOpts,
        ),
      log,
    );

    addUsage(state.usage, bibleInteraction, {
      model: config.model,
      tier: effectiveTier,
      isPass1Write: true,
    });
    const parsedBible = parseJsonResponse(
      extractOutputText(bibleInteraction),
      BiblePassResponseSchema,
      "Pass 1 (Story Bible)",
    );

    // Deterministically assign palette colors to themes and unique slug IDs to characters in TS
    state.themes = parsedBible.themes.map((t, i) => ({
      ...t,
      color: THEME_PALETTE[i % THEME_PALETTE.length]!,
    }));

    const usedCharIds = new Set<string>();
    const charactersWithIds = parsedBible.storyBible.characters.map((c) => {
      const baseId = slugifyId(c.name, "character");
      let id = baseId;
      let suffix = 2;
      while (usedCharIds.has(id)) {
        id = `${baseId}-${suffix++}`;
      }
      usedCharIds.add(id);
      return { ...c, id };
    });

    const cleanedLedger = parsedBible.foreshadowingLedger.filter(
      (entry) => chapterMap.has(entry.setupChapterId) || chapterMap.has(entry.payoffChapterId),
    );

    state.storyBible = {
      ...parsedBible.storyBible,
      characters: charactersWithIds,
      foreshadowingLedger: cleanedLedger,
    };
    state.rootInteractionId = bibleInteraction.id;
    await saveCheckpoint();
    log(
      `[pass 1/4] Done: ${state.themes.length} themes, ${state.storyBible.characters.length} characters, ${state.storyBible.mechanicsAndRules.length} mechanics, ${state.storyBible.foreshadowingLedger.length} foreshadowing links (root ${state.rootInteractionId}).`,
    );
  }

  const validThemeIds = new Set(state.themes.map((t) => t.id));
  const ledger = state.storyBible.foreshadowingLedger ?? [];

  // --- PASS 2: Parallel Hindsight-Aware Chapter Batches (branched from rootInteractionId) ---
  const remainingChapters = selectedChapters.filter((c) => !state.chaptersById[c.id]);
  if (remainingChapters.length > 0) {
    const batches = buildChapterBatches(remainingChapters, config.batchMaxWords, config.batchMaxChapters);
    log(
      `[pass 2/4] Analyzing ${remainingChapters.length} chapters across ${batches.length} cached batches (concurrency=${config.concurrency}, recencyEcho=${config.recencyEcho})...`,
    );

    const themeRefList = state.themes.map((t) => `  - "${t.id}": ${t.name} (${t.shortSummary})`).join("\n");

    await runPool(batches, config.concurrency, async (batch, batchIdx) => {
      const batchLabel = `Batch ${batchIdx + 1}/${batches.length} (${batch[0]!.id}..${batch[batch.length - 1]!.id})`;
      const batchIdSet = new Set(batch.map((c) => c.id));
      const targetSpec = batch
        .map((c) => {
          const { summaryRange, analysisRange } = computeChapterBudgets(c.wordCount);
          return `- chapterId="${c.id}" | #${c.index} | "${c.title}" (${c.wordCount} words) | target summary: ${summaryRange} | target analysis: ${analysisRange}`;
        })
        .join("\n");

      const ledgerSection = formatBatchLedgerSection(ledger, batchIdSet, chapterMap);
      const echoSection = config.recencyEcho
        ? `\n<BATCH_SOURCE_ECHO>\n${batch.map(formatChapterBlock).join("\n\n")}\n</BATCH_SOURCE_ECHO>\n`
        : "";

      const prompt = `PASS 2 TASK: Continue the study guide for the book in context. Cover EVERY single chapterId listed below, in exact order, with zero omissions.
${echoSection}
Target chapters and per-chapter depth budgets:
${targetSpec}
${ledgerSection}
Available themeIds (use ONLY these exact IDs in themeIds):
${themeRefList}

Requirements for EACH chapter:
- chapterId: MUST match the exact ID above.
- povCharacters: array of POV character names (or ["Narrator"] for omniscient/framing text).
- setting: specific location and relative time.
- oneLineBeat: 1 crisp sentence summarizing the decisive plot turn in this chapter.
- summary: spoiler-complete, chronological beat-by-beat narrative recap (paragraphs separated by \\n\\n). Hit the chapter's target summary budget (~10-12% of source wordCount, min 120w, max 500w) with consistent density across early, middle, and late chapters.
- analysis: LitCharts / Reactor Re-reads literary commentary (paragraphs separated by \\n\\n) hitting the chapter's target analysis budget (150-230w for standard chapters; 100-150w for short interludes). Focus on character psychology, thematic progression, structural craft, irony, and subtext. NEVER repeat the plot summary.
- themeIds: 1 to 4 matching theme IDs from the list above.
- foreshadowingAndPayoffs: 1 to 4 specific connections using full-book hindsight and the ledger rows above. Populate targetChapterIds with exact chapterId(s) from <CHAPTER_INDEX> (e.g. ["ch-014"]), and write natural chapter names (e.g. "Chapter 14") rather than raw "ch-NNN" IDs inside detail prose.
- worldbuildingDelta: 0 to 2 items. Leave [] for at least half the chapters; ONLY emit when a genuinely new magic/tech rule, faction, or cosmological fact is first revealed.
- characterShifts: 0 to 2 permanent deltas in status, allegiance, or knowledge (<=15 words each); leave [] when no permanent shift occurs.
- anchorQuotes: 1 to 2 SHORT verbatim quotes (8-35 words) copied word-for-word from this chapter's text, with speaker and significance.

Keep sequel-coined or series-wide terms not printed in this EPUB out of chapter prose, flag any appendix-vs-narrative errata in appendix analysis, and never use em-dashes.`;

      const { result: interaction, effectiveTier } = await runWithTierFallback(
        batchLabel,
        config.serviceTier,
        config.fallbackStandard,
        (tier, reqOpts) =>
          ai.interactions.create(
            {
              model: config.model,
              store: false,
              service_tier: tier,
              cache_control: { mode: "off" },
              previous_interaction_id: state.rootInteractionId,
              system_instruction: SYSTEM_UNIFIED,
              input: prompt,
              generation_config: {
                thinking_level: config.thinkingLevel,
                max_output_tokens: 32_000,
              },
              response_format: {
                type: "text",
                mime_type: "application/json",
                schema: zodToGeminiSchema(ChapterBatchResponseSchema),
              },
            },
            reqOpts,
          ),
        log,
      );

      addUsage(state.usage, interaction, { model: config.model, tier: effectiveTier });
      const parsed = parseJsonResponse(extractOutputText(interaction), ChapterBatchResponseSchema, batchLabel);

      for (const item of parsed.chapters) {
        const src = chapterMap.get(item.chapterId);
        if (!src) continue;
        state.chaptersById[src.id] = normalizeChapterItem(item, src, validThemeIds, chapterMap);
      }
      await saveCheckpoint();
      log(
        `[pass 2/4] Completed ${batchLabel} (${Object.keys(state.chaptersById).length}/${selectedChapters.length} chapters done).`,
      );
    });
  }

  // Pass 2b: Repair pass if any chapters were dropped by a batch
  const missingAfterPass2 = selectedChapters.filter((c) => !state.chaptersById[c.id]);
  if (missingAfterPass2.length > 0) {
    log(
      `[pass 2b] Repairing ${missingAfterPass2.length} missing chapter(s): ${missingAfterPass2.map((c) => c.id).join(", ")}`,
    );
    const themeRefList = state.themes.map((t) => `  - "${t.id}": ${t.name}`).join("\n");
    const repairBatches = buildChapterBatches(missingAfterPass2, 12_000, 3);
    for (const batch of repairBatches) {
      const batchIdSet = new Set(batch.map((c) => c.id));
      const targetSpec = batch
        .map((c) => {
          const { summaryRange, analysisRange } = computeChapterBudgets(c.wordCount);
          return `- chapterId="${c.id}" | "${c.title}" (${c.wordCount} words) | target summary: ${summaryRange} | target analysis: ${analysisRange}`;
        })
        .join("\n");
      const ledgerSection = formatBatchLedgerSection(ledger, batchIdSet, chapterMap);
      const echoSection = config.recencyEcho
        ? `\n<BATCH_SOURCE_ECHO>\n${batch.map(formatChapterBlock).join("\n\n")}\n</BATCH_SOURCE_ECHO>\n`
        : "";

      const { result: interaction, effectiveTier } = await runWithTierFallback(
        `Repair batch (${batch[0]!.id})`,
        config.serviceTier,
        config.fallbackStandard,
        (tier, reqOpts) =>
          ai.interactions.create(
            {
              model: config.model,
              store: false,
              service_tier: tier,
              cache_control: { mode: "off" },
              previous_interaction_id: state.rootInteractionId,
              system_instruction: SYSTEM_UNIFIED,
              input: `PASS 2 REPAIR TASK: You missed these chapters earlier. Generate complete entries for EVERY chapterId below:${echoSection}\n${targetSpec}\n${ledgerSection}\nValid themeIds:\n${themeRefList}\n\nKeep worldbuildingDelta and characterShifts to 0-2 items, populate targetChapterIds with exact chapterIds (never print raw "ch-NNN" IDs in human prose), and never use em-dashes.`,
              generation_config: {
                thinking_level: config.thinkingLevel,
                max_output_tokens: 24_000,
              },
              response_format: {
                type: "text",
                mime_type: "application/json",
                schema: zodToGeminiSchema(ChapterBatchResponseSchema),
              },
            },
            reqOpts,
          ),
        log,
      );

      addUsage(state.usage, interaction, { model: config.model, tier: effectiveTier });
      const parsed = parseJsonResponse(extractOutputText(interaction), ChapterBatchResponseSchema, "Repair batch");
      for (const item of parsed.chapters) {
        const src = chapterMap.get(item.chapterId);
        if (!src) continue;
        state.chaptersById[src.id] = normalizeChapterItem(item, src, validThemeIds, chapterMap);
      }
      await saveCheckpoint();
    }
  }

  // --- PASS 3: 2-Step Search-Grounded External Literary, Historical & Genre Context ---
  if (!state.externalContext) {
    if (opts.skipExternalContext) {
      state.externalContext = {
        publicationHistory: "External search skipped (--skip-context).",
        authorContext: "External search skipped.",
        genreAndLiteraryLineage: "External search skipped.",
        historicalAndCulturalContext: "External search skipped.",
        criticalReception: "External search skipped.",
        comparableWorks: [],
        sources: [],
      };
    } else {
      log(
        `[pass 3/4] Researching external literary, historical & genre context via 2-step Google Search Grounding (${config.contextModel})...`,
      );
      const themeNames = state.themes.map((t) => t.name).join(", ");
      const searchPrompt = `Research and write a thorough, factual External Literary, Historical, and Genre Context brief for this book:
- Title: ${book.title}
- Author: ${book.author}
${book.series ? `- Series: ${book.series.name}${book.series.index ? ` (#${book.series.index})` : ""}` : ""}
${book.publisher ? `- Publisher: ${book.publisher}` : ""}
- Key themes identified in the text: ${themeNames}

Search the web to verify accurate facts for each of these six sections:
1. Publication History: exact publication year, release format/editions (e.g. Kickstarter/Secret Project, omnibus, traditional publishing), series placement.
2. Author Context: how this book fits in ${book.author}'s bibliography, shared universe (if applicable), and creative evolution.
3. Genre and Literary Lineage: what SFF/literary subgenres and traditions it belongs to, which tropes it plays straight vs. subverts.
4. Historical and Cultural Context: real-world historical, philosophical, or literary inspirations behind the book.
5. Critical Reception: awards/nominations, critical and reader consensus, common praise, and recurring critiques.
6. Comparable Works: 4 to 6 strong comparable books (title, author, and concrete thematic/structural/stylistic connection).

Write clean plain text (not JSON) with clear headings. Never use em-dashes.`;

      // Pass 3a: Plain-text grounded research (always standard tier; Flex + google_search can hang indefinitely)
      const { result: searchInteraction, effectiveTier: tier3a } = await runWithTierFallback(
        "Pass 3a (Search Grounding)",
        "standard",
        false,
        (tier, reqOpts) =>
          ai.interactions.create(
            {
              model: config.contextModel,
              store: false,
              service_tier: tier,
              cache_control: { mode: "off" },
              system_instruction: SYSTEM_CONTEXT_RESEARCH,
              input: searchPrompt,
              tools: [{ type: "google_search" }],
              generation_config: {
                thinking_level: "medium",
                max_output_tokens: 12_000,
              },
            },
            reqOpts,
          ),
        log,
      );

      addUsage(state.usage, searchInteraction, { model: config.contextModel, tier: tier3a });
      const researchBrief = extractOutputText(searchInteraction);
      const sources = extractGroundingSources(searchInteraction);

      // Pass 3b: Stateless JSON structuring (always standard tier, minimal thinking, no tools, cache_control: off)
      const jsonPrompt = `Convert the following grounded research brief for "${book.title}" by ${book.author} into the exact ExternalContext JSON schema. Preserve all verified facts and never use em-dashes.

<RESEARCH_BRIEF>
${researchBrief}
</RESEARCH_BRIEF>`;

      const { result: jsonInteraction, effectiveTier: tier3b } = await runWithTierFallback(
        "Pass 3b (External Context JSON)",
        "standard",
        false,
        (tier, reqOpts) =>
          ai.interactions.create(
            {
              model: config.contextModel,
              store: false,
              service_tier: tier,
              cache_control: { mode: "off" },
              system_instruction: SYSTEM_CONTEXT_JSON,
              input: jsonPrompt,
              generation_config: {
                thinking_level: "minimal",
                max_output_tokens: 8_000,
              },
              response_format: {
                type: "text",
                mime_type: "application/json",
                schema: zodToGeminiSchema(ExternalContextResponseSchema),
              },
            },
            reqOpts,
          ),
        log,
      );

      addUsage(state.usage, jsonInteraction, { model: config.contextModel, tier: tier3b });
      const parsedCtx = parseJsonResponse(
        extractOutputText(jsonInteraction),
        ExternalContextResponseSchema,
        "Pass 3b (External Context JSON)",
      );
      state.externalContext = { ...parsedCtx, sources };
      await saveCheckpoint();
      log(
        `[pass 3/4] Done: ${state.externalContext.comparableWorks.length} comps, ${sources.length} grounded web sources.`,
      );
    }
  }

  // --- PASS 4: Uncoupled Executive Overview & Read-vs-Guide Verdict ---
  if (!state.overview) {
    log(`[pass 4/4] Synthesizing uncoupled Executive Overview, Plot Arc & Read-vs-Guide Verdict...`);
    const orderedBeats = selectedChapters
      .map((c) => {
        const g = state.chaptersById[c.id];
        return `- ${c.id} | #${c.index} ${c.title}: ${g?.oneLineBeat ?? "(no beat)"}`;
      })
      .join("\n");

    const themeSummary = state.themes
      .map((t) => `- ${t.name} (${t.id}): ${t.shortSummary} [Motifs: ${t.keySymbolsOrMotifs.join(", ")}]`)
      .join("\n");

    const charSummary = state.storyBible.characters
      .map((c) => `- ${c.name} [${c.role}]: ${c.arcSummary} Fate: ${c.spoilerFate}`)
      .join("\n");

    const factionSummary = state.storyBible.factions
      .map((f) => `- ${f.name}: ${f.goals} (Conflicts: ${f.conflicts})`)
      .join("\n");

    const mechanicsSummary = state.storyBible.mechanicsAndRules
      .map((m) => `- ${m.name} (${m.category}): ${m.howItWorks} Costs: ${m.limitationsAndCosts}`)
      .join("\n");

    const timelineSummary = state.storyBible.timeline
      .map((t) => `- ${t.eraOrChapter}: ${t.event} (${t.significance})`)
      .join("\n");

    const overviewPrompt = `Synthesize the opening Executive Overview for "${book.title}" by ${book.author} (${selectedChapters.length} chapters, ~${totalSelectedWords.toLocaleString()} words).

Master Themes:
${themeSummary}

Setting Overview:
${state.storyBible.settingOverview}

Character Arcs:
${charSummary}

${factionSummary ? `Factions:\n${factionSummary}\n` : ""}${mechanicsSummary ? `World Mechanics:\n${mechanicsSummary}\n` : ""}${timelineSummary ? `Timeline:\n${timelineSummary}\n` : ""}
Ordered Chapter Beats:
${orderedBeats}

External Context:
- Publication: ${state.externalContext.publicationHistory}
- Genre lineage: ${state.externalContext.genreAndLiteraryLineage}
- Reception: ${state.externalContext.criticalReception}

Produce JSON with:
1. oneLineHook: 1 razor-sharp sentence pitching the book's core premise and thematic tension.
2. executiveSummary: 3 to 5 rich paragraphs giving a spoiler-complete, gripping synthesis of the whole story and what makes it tick (separate paragraphs with \\n\\n).
3. readOrSkipVerdict:
   - readFullBookIf: 3 to 5 concrete reasons the full reading experience delivers something a guide cannot (prose voice, humor, sensory atmosphere, slow-burn reveals, emotional catharsis).
   - guideIsEnoughIf: 3 to 5 honest reasons absorbing this guide gives a busy reader most of the payoff (e.g. lore-catching for a wider universe, pacing slumps, idea-driven rather than prose-driven).
   - pacingAndTone: candid 1-paragraph assessment of prose style, structure, and pacing.
4. plotArc: 4 to 6 major structural stages (e.g. Setup, Inciting Rupture, Escalation, Midpoint Shift, Climax, Resolution) with chapterRange and concrete summary.
5. keyTakeaways: 5 to 7 sharp analytical takeaways (Shortform / SuperSummary caliber, zero platitudes).

Never use em-dashes.`;

    // Uncoupled: always standard tier, NO previous_interaction_id, cache_control: off (~12k-15k tokens total)
    const { result: ovInteraction, effectiveTier } = await runWithTierFallback(
      "Pass 4 (Executive Overview)",
      "standard",
      false,
      (tier, reqOpts) =>
        ai.interactions.create(
          {
            model: config.model,
            store: false,
            service_tier: tier,
            cache_control: { mode: "off" },
            system_instruction: SYSTEM_OVERVIEW,
            input: overviewPrompt,
            generation_config: {
              thinking_level: config.thinkingLevel,
              max_output_tokens: 16_000,
            },
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: zodToGeminiSchema(OverviewLlmSchema),
            },
          },
          reqOpts,
        ),
      log,
    );

    addUsage(state.usage, ovInteraction, { model: config.model, tier: effectiveTier });
    const parsedOverview = parseJsonResponse(
      extractOutputText(ovInteraction),
      OverviewLlmSchema,
      "Pass 4 (Executive Overview)",
    );
    state.overview = {
      ...parsedOverview,
      readOrSkipVerdict: {
        ...parsedOverview.readOrSkipVerdict,
        spoilerIntensity: "full-spoilers",
      },
    };
    await saveCheckpoint();
    log(`[pass 4/4] Overview complete.`);
  }

  // --- Assemble, Sanitize & Verify Final BookGuide ---
  const orderedChapters: ChapterGuide[] = [];
  const missingChapterIds: string[] = [];
  let totalQuotes = 0;
  let verifiedQuotes = 0;
  let snappedQuotes = 0;
  const warnings: string[] = [];

  for (const src of selectedChapters) {
    const g = state.chaptersById[src.id];
    if (!g) {
      missingChapterIds.push(src.id);
      continue;
    }
    orderedChapters.push(g);
    for (const q of g.anchorQuotes) {
      totalQuotes++;
      if (q.verified) verifiedQuotes++;
      if (q.snapped) snappedQuotes++;
    }
  }

  if (missingChapterIds.length > 0) {
    warnings.push(`Missing ${missingChapterIds.length} chapter(s): ${missingChapterIds.join(", ")}`);
  }
  if (totalQuotes > 0 && verifiedQuotes / totalQuotes < 0.7) {
    warnings.push(`Only ${verifiedQuotes}/${totalQuotes} anchor quotes matched source text verbatim.`);
  }

  state.usage.durationSec = Math.round(((Date.now() - startedAt) / 1000) * 10) / 10;
  if (state.usage.estimatedCostUsd === undefined) {
    state.usage.estimatedCostUsd = estimateCostUsd(state.usage, config.model, config.serviceTier);
  }

  const coverDataUrl = book.cover
    ? `data:${book.cover.mimeType};base64,${Buffer.from(book.cover.bytes).toString("base64")}`
    : null;

  const rawGuide: BookGuide = BookGuideSchema.parse({
    schemaVersion: 1,
    meta: {
      title: book.title,
      author: book.author,
      series: book.series,
      language: book.language,
      publisher: book.publisher,
      sourceFilename: book.sourceFilename,
      sourceWordCount: totalSelectedWords,
      estimatedTokens,
      totalChapters: selectedChapters.length,
      model: config.model,
      contextModel: config.contextModel,
      preset: config.preset,
      serviceTier: config.serviceTier,
      thinkingLevel: config.thinkingLevel,
      recencyEcho: config.recencyEcho,
      generatedAt: new Date().toISOString(),
      coverDataUrl,
    },
    overview: state.overview,
    themes: state.themes,
    storyBible: state.storyBible,
    chapters: orderedChapters,
    externalContext: state.externalContext,
    verification: {
      expectedChapters: selectedChapters.length,
      coveredChapters: orderedChapters.length,
      missingChapterIds,
      totalQuotes,
      verifiedQuotes,
      snappedQuotes,
      warnings,
      usage: state.usage,
    },
  });

  const { guide: cleanGuide, replacements: emDashCount } = sanitizeGuideEmDashes(rawGuide);
  if (emDashCount > 0) {
    cleanGuide.verification.warnings.push(`Sanitized ${emDashCount} leaked em-dash(es) in generated prose.`);
  }

  return BookGuideSchema.parse(cleanGuide);
}
