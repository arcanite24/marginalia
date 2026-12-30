import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { GoogleGenAI } from "@google/genai";
import type { VisualAspectRatioSchema } from "../schema.ts";
import type { z } from "zod";

export const DEFAULT_NB3_MODEL = "gemini-nano-banana-3";
export type Nb3AspectRatio = z.infer<typeof VisualAspectRatioSchema>;
export type Nb3ImageSize = "1K" | "2K" | "4K" | "8K";
export type Nb3ThinkingLevel = "minimal" | "medium" | "high";
export type Nb3Background = "auto" | "opaque" | "transparent";

/** Indicative USD per image on Gemini Nano Banana 3 (Standard tier; transparent estimate for Colophon). */
const NB3_ESTIMATED_USD_BY_SIZE: Record<Nb3ImageSize, number> = {
  "1K": 0.04,
  "2K": 0.06,
  "4K": 0.12,
  "8K": 0.24,
};

export interface Nb3InputFile {
  path: string;
  mimeType: string;
}

export interface Nb3GenerateRequest {
  prompt: string;
  aspectRatio: Nb3AspectRatio;
  imageSize?: Nb3ImageSize;
  mimeType?: "image/png" | "image/jpeg";
  background?: Nb3Background;
  thinkingLevel?: Nb3ThinkingLevel;
  referenceFiles?: Nb3InputFile[];
  /** Set true to retain server-side state for multi-turn Notan -> Oil or conversational repair via previousInteractionId. */
  store?: boolean;
  previousInteractionId?: string;
  outputPath: string;
}

export interface Nb3GenerateResult {
  outputPath: string;
  mimeType: string;
  sha256: string;
  bytesLength: number;
  model: string;
  estimatedCostUsd: number;
  interactionId?: string;
}

export interface Nb3Provider {
  readonly name: "gemini-nb3" | "fake";
  readonly model: string;
  generate(req: Nb3GenerateRequest): Promise<Nb3GenerateResult>;
}

/**
 * Production image provider for Google's Nano Banana 3 (`gemini-nano-banana-3`) on `v1beta`.
 * Rules enforced per gemini-api-dev skill:
 * - Uses `v1beta` with `timeout >= 300_000` ms.
 * - `thinking_level` is `"minimal" | "medium" | "high"` (default `"medium"`; `"low"` returns 400).
 * - Omits `max_output_tokens`.
 * - Deduplicates reference image uploads via Gemini Files API keyed by SHA-256.
 * - Single-attempt on paid image generation (no blind retry on lost HTTP responses).
 */
export class GeminiNb3Provider implements Nb3Provider {
  readonly name = "gemini-nb3" as const;
  readonly model: string;
  readonly #ai: GoogleGenAI;
  readonly #uploadedByHash = new Map<string, { uri: string; mimeType: string }>();

  constructor(opts: { apiKey: string; model?: string; timeoutMs?: number }) {
    this.model = opts.model ?? DEFAULT_NB3_MODEL;
    this.#ai = new GoogleGenAI({
      apiKey: opts.apiKey,
      httpOptions: {
        apiVersion: "v1beta",
        timeout: Math.max(300_000, opts.timeoutMs ?? 360_000),
      },
    });
  }

  async #ensureUploaded(file: Nb3InputFile): Promise<{ uri: string; mimeType: string }> {
    const bytes = await readFile(file.path);
    const digest = createHash("sha256").update(bytes).digest("hex");
    const cached = this.#uploadedByHash.get(digest);
    if (cached) return cached;

    const uploaded = await this.#ai.files.upload({
      file: file.path,
      config: {
        mimeType: file.mimeType,
        displayName: basename(file.path).slice(0, 100),
      },
    });
    if (!uploaded.uri) {
      throw new Error(`Gemini Files API returned no URI for ${file.path}`);
    }
    const entry = { uri: uploaded.uri, mimeType: uploaded.mimeType ?? file.mimeType };
    this.#uploadedByHash.set(digest, entry);
    return entry;
  }

  async generate(req: Nb3GenerateRequest): Promise<Nb3GenerateResult> {
    const imageSize: Nb3ImageSize = req.imageSize ?? "2K";
    const thinkingLevel: Nb3ThinkingLevel = req.thinkingLevel ?? "high";
    const background: Nb3Background = req.background ?? "opaque";
    // Transparent background requires PNG; pairing transparent with JPEG fails 400
    const mimeType: "image/png" | "image/jpeg" =
      background === "transparent" ? "image/png" : (req.mimeType ?? "image/png");

    const inputParts: Array<Record<string, unknown>> = [];
    for (const ref of req.referenceFiles ?? []) {
      const uploaded = await this.#ensureUploaded(ref);
      inputParts.push({
        type: "image",
        uri: uploaded.uri,
        mime_type: uploaded.mimeType,
      });
    }
    inputParts.push({ type: "text", text: req.prompt });

    // Single-attempt paid submission (never blindly retry on unknown transport failure)
    const interaction = await this.#ai.interactions.create({
      model: this.model,
      store: req.store ?? false,
      ...(req.previousInteractionId ? { previous_interaction_id: req.previousInteractionId } : {}),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      input: inputParts as any,
      response_modalities: ["image"],
      generation_config: {
        thinking_level: thinkingLevel,
      },
      response_format: {
        type: "image",
        aspect_ratio: req.aspectRatio,
        image_size: imageSize,
        mime_type: mimeType,
        background,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any,
    });

    let base64Data: string | null = interaction.output_image?.data ?? null;
    let outMime: string = interaction.output_image?.mime_type ?? mimeType;

    if (!base64Data && Array.isArray(interaction.steps)) {
      for (const step of interaction.steps) {
        if (step.type !== "model_output" || !Array.isArray(step.content)) continue;
        for (const item of step.content) {
          if (item.type === "image" && typeof item.data === "string" && item.data.length > 0) {
            base64Data = item.data;
            if (typeof item.mime_type === "string") outMime = item.mime_type;
          }
        }
      }
    }

    if (!base64Data) {
      throw new Error(`Nano Banana 3 (${this.model}) returned no image data for ${basename(req.outputPath)}.`);
    }

    const bytes = Buffer.from(base64Data, "base64");
    await mkdir(dirname(req.outputPath), { recursive: true });
    await writeFile(req.outputPath, bytes);

    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const refInputCost = (req.referenceFiles?.length ?? 0) * 0.002;
    const estimatedCostUsd = Math.round((NB3_ESTIMATED_USD_BY_SIZE[imageSize] + refInputCost) * 10_000) / 10_000;

    return {
      outputPath: req.outputPath,
      mimeType: outMime,
      sha256,
      bytesLength: bytes.length,
      model: this.model,
      estimatedCostUsd,
      interactionId: interaction.id,
    };
  }
}

/** Deterministic 1x1 valid PNG generator for offline CI/unit testing without API calls. */
const TINY_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

export class FakeNb3Provider implements Nb3Provider {
  readonly name = "fake" as const;
  readonly model = "gemini-nano-banana-3-fake";
  readonly calls: Nb3GenerateRequest[] = [];

  async generate(req: Nb3GenerateRequest): Promise<Nb3GenerateResult> {
    this.calls.push(req);
    await mkdir(dirname(req.outputPath), { recursive: true });
    await writeFile(req.outputPath, TINY_PNG_BYTES);
    const sha256 = createHash("sha256")
      .update(req.prompt)
      .update(String(req.referenceFiles?.length ?? 0))
      .digest("hex");
    return {
      outputPath: req.outputPath,
      mimeType: "image/png",
      sha256,
      bytesLength: TINY_PNG_BYTES.length,
      model: this.model,
      estimatedCostUsd: 0,
      interactionId: `fake-nb3-${sha256.slice(0, 12)}`,
    };
  }
}
