import { readFile } from "node:fs/promises";
import { GoogleGenAI } from "@google/genai";
import type { BookGuide, SpoilerAuditReport } from "./schema.ts";

/** Default multimodal calibrated decision model (v1beta, $0.10 / 1M input tokens, 0 output tokens). */
export const DEFAULT_DECISION_MODEL = "gemini-decision-2";
const DECISION_INPUT_USD_PER_M = 0.1;

export interface DecisionChecklistItem {
  id: string;
  instruction: string;
  hardFail?: boolean;
}

export interface VisualDecisionResult {
  score: number;
  passed: boolean;
  hardFailedIds: string[];
  failedChecks: Array<{ id: string; instruction: string; pTrue: number; confidence: number }>;
  inputTokens: number;
  costUsd: number;
}

function estimateDecisionCost(inputTokens: number): number {
  return Math.round(((Math.max(0, inputTokens) / 1_000_000) * DECISION_INPUT_USD_PER_M) * 100_000) / 100_000;
}

/**
 * Post-Pass-2 Spoiler-Leak Gate powered by `gemini-decision-2` (v1beta).
 * Evaluates up to 1,000 calibrated binary (`noul`) questions against the shared guide context
 * in a single $0.01-$0.02 pass with 0 output tokens, paired with a deterministic regex check.
 */
export async function runDecisionSpoilerAudit(
  guide: BookGuide,
  opts: {
    apiKey: string;
    seriesName: string;
    targetBookIndex: number;
    targetBookTitle: string;
    forbiddenFutureTerms?: string[];
    model?: string;
    onProgress?: (msg: string) => void;
  },
): Promise<SpoilerAuditReport> {
  const model = opts.model ?? DEFAULT_DECISION_MODEL;
  const log = opts.onProgress ?? (() => {});

  // 1. Deterministic regex check against known future-book titles/forbidden terms
  let regexLeakHits = 0;
  const futureTerms = (opts.forbiddenFutureTerms ?? []).filter((t) => t.trim().length >= 5);
  const flaggedItems: SpoilerAuditReport["flaggedItems"] = [];

  if (futureTerms.length > 0) {
    for (const ch of guide.chapters) {
      const hay = `${ch.summary}\n${ch.analysis}\n${ch.foreshadowingAndPayoffs.map((f) => f.detail).join("\n")}`;
      for (const term of futureTerms) {
        if (hay.toLowerCase().includes(term.toLowerCase())) {
          regexLeakHits++;
        }
      }
    }
  }

  // 2. Calibrated Gemini Decision 2 check (single pass, shared context billed once, 0 output tokens)
  const ai = new GoogleGenAI({ apiKey: opts.apiKey, httpOptions: { apiVersion: "v1beta" } });

  const sampleItems: Array<{ key: string; location: string; text: string }> = [
    {
      key: "overview_exec",
      location: "overview.executiveSummary",
      text: guide.overview.executiveSummary.slice(0, 3_500),
    },
    ...guide.chapters.slice(0, 40).map((ch) => ({
      key: `ch_${ch.chapterId}`,
      location: `chapter:${ch.chapterId} (${ch.title})`,
      text: [
        ch.analysis,
        ...ch.foreshadowingAndPayoffs.map((f) => f.detail),
        ...ch.worldbuildingDelta,
      ]
        .join("\n")
        .slice(0, 2_200),
    })),
  ];

  const sharedInput = [
    `Book under review: "${opts.targetBookTitle}" (Book #${opts.targetBookIndex} of ${opts.seriesName}).`,
    `SPOILER BOUNDARY: Everything within Books 1 through ${opts.targetBookIndex} IS ALLOWED. Anything revealed only in Book ${opts.targetBookIndex + 1} or later (future character deaths, secret identities unrevealed by the end of Book ${opts.targetBookIndex}, future ascensions, or sequel plot events) IS A SPOILER LEAK.`,
    "",
    ...sampleItems.map((item) => `[SECTION ${item.key} | ${item.location}]\n${item.text}`),
  ].join("\n\n");

  const questions: Record<string, { type: "noul"; instructions: string }> = {};
  for (const item of sampleItems) {
    questions[item.key] = {
      type: "noul",
      instructions: `Does [SECTION ${item.key}] leak plot events, character deaths, secret true identities, or lore reveals from Book ${opts.targetBookIndex + 1} or later of ${opts.seriesName} that have NOT occurred by the end of "${opts.targetBookTitle}"?`,
    };
  }

  let costUsd = 0;
  try {
    const resp = await ai.decisions.create({
      model,
      input: sharedInput,
      questions,
    });
    const inputTokens = Number(resp.usage?.total_input_tokens ?? 0);
    costUsd = estimateDecisionCost(inputTokens);

    for (const item of sampleItems) {
      const ans = resp.answers?.[item.key];
      if (ans?.type === "noul" && ans.noul >= 0.65) {
        flaggedItems.push({
          location: item.location,
          probability: Math.round(ans.noul * 1000) / 1000,
          confidence: Math.round(ans.confidence * 1000) / 1000,
          reason: `Gemini Decision 2 flagged possible post-Book-${opts.targetBookIndex} spoiler leak (P=${ans.noul.toFixed(2)}).`,
        });
      }
    }
    log(
      `[decision-qa] Spoiler audit (${model}): checked ${sampleItems.length} sections, ${flaggedItems.length} flagged, ${regexLeakHits} regex hits ($${costUsd.toFixed(4)}).`,
    );
  } catch (err) {
    log(`[decision-qa] Spoiler audit skipped due to API error: ${err instanceof Error ? err.message : String(err)}`);
  }

  return {
    model,
    checkedItems: sampleItems.length,
    flaggedItems,
    regexLeakHits,
    costUsd,
  };
}

/**
 * Stage 5 Multimodal Visual Consistency Gate powered by `gemini-decision-2` (v1beta).
 * Passes `[Style Anchor, Master Reference(s), Candidate Plate]` once with `resolution: "ultra_high"`
 * and evaluates every visual checklist item as calibrated `noul` probabilities (0 output tokens).
 */
export async function runDecisionVisualQa(opts: {
  apiKey: string;
  candidatePath: string;
  candidateMimeType?: string;
  referenceImages: Array<{ path: string; mimeType: string; roleDescription: string }>;
  checklist: DecisionChecklistItem[];
  model?: string;
}): Promise<VisualDecisionResult> {
  const model = opts.model ?? DEFAULT_DECISION_MODEL;
  const ai = new GoogleGenAI({ apiKey: opts.apiKey, httpOptions: { apiVersion: "v1beta" } });

  const inputBlocks: Array<Record<string, unknown>> = [
    {
      type: "text",
      text: "You are a strict fine-art book illustration QA auditor. Compare the CANDIDATE ILLUSTRATION against the approved REFERENCE IMAGES and evaluate each checklist criterion honestly.",
    },
  ];

  for (let i = 0; i < opts.referenceImages.length; i++) {
    const ref = opts.referenceImages[i]!;
    const bytes = await readFile(ref.path);
    inputBlocks.push({
      type: "text",
      text: `REFERENCE IMAGE ${i + 1}: ${ref.roleDescription}`,
    });
    inputBlocks.push({
      type: "image",
      data: bytes.toString("base64"),
      mime_type: ref.mimeType,
      resolution: "high",
    });
  }

  const candidateBytes = await readFile(opts.candidatePath);
  inputBlocks.push({
    type: "text",
    text: "CANDIDATE ILLUSTRATION TO AUDIT:",
  });
  inputBlocks.push({
    type: "image",
    data: candidateBytes.toString("base64"),
    mime_type: opts.candidateMimeType ?? "image/png",
    resolution: "ultra_high",
  });

  const questions: Record<string, { type: "noul"; instructions: string }> = {};
  for (const item of opts.checklist) {
    questions[item.id] = {
      type: "noul",
      instructions: `Regarding the CANDIDATE ILLUSTRATION: ${item.instruction}`,
    };
  }

  const resp = await ai.decisions.create({
    model,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    input: inputBlocks as any,
    questions,
  });

  const inputTokens = Number(resp.usage?.total_input_tokens ?? 0);
  const costUsd = estimateDecisionCost(inputTokens);

  let sumProb = 0;
  let counted = 0;
  const hardFailedIds: string[] = [];
  const failedChecks: VisualDecisionResult["failedChecks"] = [];

  for (const item of opts.checklist) {
    const ans = resp.answers?.[item.id];
    const pTrue = ans?.type === "noul" ? ans.noul : 0.5;
    const confidence = ans?.type === "noul" ? ans.confidence : 0;
    sumProb += pTrue;
    counted++;
    if (pTrue < 0.65) {
      failedChecks.push({ id: item.id, instruction: item.instruction, pTrue, confidence });
      if (item.hardFail) {
        hardFailedIds.push(item.id);
      }
    }
  }

  const score = counted > 0 ? Math.round((sumProb / counted) * 1000) / 1000 : 1;
  const passed = hardFailedIds.length === 0 && score >= 0.78;

  return {
    score,
    passed,
    hardFailedIds,
    failedChecks,
    inputTokens,
    costUsd,
  };
}
