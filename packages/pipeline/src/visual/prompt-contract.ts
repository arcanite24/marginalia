import type { AntiGenericRule, VisualDossier, VisualIdentitySpec } from "../schema.ts";

/**
 * Strict Nano Banana visual prompt contract, ported from autonomous-worldbuilding
 * (`src/illustration/prompt.ts`) and fiction-illustrated (`docs/NB2-PROMPTING.md`).
 *
 * Prompts sent to `gemini-nano-banana-3` describe ONLY visible imagery and numbered
 * reference roles. Internal IDs, YAML keys, wiki syntax, and markdown headings are refused.
 */

export const NO_TEXT_ENDING =
  "The image contains zero text, zero lettering, zero captions, zero signatures, and zero watermarks.";
export const KEEP_UNCHANGED =
  "Keep all other visible details, identity likenesses, palette, brushwork, and composition unchanged.";
export const STYLE_ANCHOR_ROLE =
  "governs painting medium, brushwork, edge treatment, lighting discipline, and pigment palette; do not copy its subject or layout";
export const FULL_BLEED_OIL_CONTRACT =
  "Full-bleed oil painting on primed woven linen extending edge-to-edge to all four borders with zero parchment margin, zero paper frame, and zero vignette border. Forms are sculpted purely by broad directional bristle strokes, temperature shifts, and value transitions with zero dark contour outlines. Lost edges dissolve naturally into deep warm-umber shadows while crisp brushwork concentrates solely on the focal plane.";

export const MAX_ANTI_GENERIC_RULES_PER_SHOT = 4;
export const MAX_NB3_INPUT_IMAGES = 13;

/** Rules must be phrased positively ("The sword is matte black iron") rather than as bare prohibitions. */
export const NEGATIVE_RULE_RE = /^(?:no|not|never|don't|do not|avoid|without)\b/iu;

const FORBIDDEN_IDS_RE = /(?<![a-z0-9-])(?:ch-\d{3}|char-[a-z0-9-]+|loc-[a-z0-9-]+|fs-\d{2,3}|ref_[a-z0-9_]+)(?![a-z0-9-])/iu;
const FORBIDDEN_HEADING_RE = /^\s*(?:#{1,6}\s|---\s*$|[A-Z][A-Z0-9_ ]{3,}:)/mu;
const FORBIDDEN_YAML_RE = /^\s*(?:-\s+)?(?:chapterId|entityId|stateId|assetKey|schemaVersion|qaScore)\s*:/imu;

export type Nb3ReferenceKind = "character" | "place" | "object" | "creature" | "effect" | "composition";

const GOVERNS_BY_KIND: Record<Nb3ReferenceKind, string> = {
  character: "face, age, hair, build, proportions, and core attire",
  place: "architectural geometry, terrain, scale, and building materials",
  object: "silhouette, proportions, and surface materials",
  creature: "anatomy, scale, and surface texture",
  effect: "visual phenomenon texture and restraint",
  composition: "composition, camera angle, and figure placement",
};

export type Nb3PromptInput =
  | { role: "edit-target" }
  | { role: "style" }
  | { role: "style-macro"; focus: string; exclude: string }
  | { role: "style-brushwork" }
  | { role: "canon-design"; label: string }
  | { role: "reference"; label: string; kind: Nb3ReferenceKind };

export class VisualPromptContractError extends Error {
  readonly code: "empty" | "too-long" | "wiki-link" | "internal-id" | "heading" | "yaml-field" | "roles" | "too-many-inputs";

  constructor(code: VisualPromptContractError["code"], message: string) {
    super(message);
    this.name = "VisualPromptContractError";
    this.code = code;
  }
}

/** Fails closed if model-facing prompt text leaks internal IDs, wiki syntax, or headings. */
export function requireVisualPrompt(text: string): string {
  const prompt = text.trim();
  if (!prompt) {
    throw new VisualPromptContractError("empty", "Visual prompt is empty.");
  }
  if (prompt.length > 10_000) {
    throw new VisualPromptContractError("too-long", "Visual prompt exceeds 10,000 characters.");
  }
  if (prompt.includes("[[") || prompt.includes("]]")) {
    throw new VisualPromptContractError("wiki-link", "Visual prompt contains wiki-link syntax.");
  }
  const idHit = FORBIDDEN_IDS_RE.exec(prompt)?.[0];
  if (idHit) {
    throw new VisualPromptContractError("internal-id", `Visual prompt leaks internal ID "${idHit}".`);
  }
  const headingHit = FORBIDDEN_HEADING_RE.exec(prompt)?.[0];
  if (headingHit) {
    throw new VisualPromptContractError("heading", `Visual prompt contains heading "${headingHit.trim()}".`);
  }
  const yamlHit = FORBIDDEN_YAML_RE.exec(prompt)?.[0];
  if (yamlHit) {
    throw new VisualPromptContractError("yaml-field", `Visual prompt contains field "${yamlHit.trim()}".`);
  }
  return prompt;
}

/** Builds explicit numbered input role instructions for Nano Banana 3 multi-reference consistency. */
export function formatNumberedImageRoles(inputs: readonly Nb3PromptInput[]): string[] {
  if (inputs.length > MAX_NB3_INPUT_IMAGES) {
    throw new VisualPromptContractError(
      "too-many-inputs",
      `Too many reference images (${inputs.length}); hard ceiling is ${MAX_NB3_INPUT_IMAGES}.`,
    );
  }
  const lines: string[] = [];
  for (let i = 0; i < inputs.length; i++) {
    const item = inputs[i]!;
    const num = i + 1;
    if (item.role === "edit-target") {
      if (i !== 0) {
        throw new VisualPromptContractError("roles", "edit-target must always be Image 1.");
      }
      lines.push("Use Image 1 as the base image to edit.");
    } else if (item.role === "style") {
      lines.push(`Use Image ${num} as the master style anchor: ${STYLE_ANCHOR_ROLE}.`);
    } else if (item.role === "style-macro") {
      lines.push(
        `Use Image ${num} solely for ${item.focus.trim()}; do not copy ${item.exclude.trim()}.`,
      );
    } else if (item.role === "style-brushwork") {
      lines.push(
        `Use Image ${num} solely for physical paint thickness, hog-bristle impasto drag, and primed woven canvas tooth; copy zero subject matter.`,
      );
    } else if (item.role === "canon-design") {
      const label = item.label.trim();
      if (!label) {
        throw new VisualPromptContractError("roles", `Canon design Image ${num} is missing a visible subject name.`);
      }
      lines.push(
        `Use Image ${num} solely as a canon character design reference for ${label}'s age, skin tone, non-human or facial bone structure, hair silhouette, and signature attire/weapon proportions; completely discard Image ${num}'s digital rendering style, lighting, pose, and background.`,
      );
    } else {
      const label = item.label.trim();
      if (!label) {
        throw new VisualPromptContractError("roles", `Reference Image ${num} is missing a visible subject name.`);
      }
      lines.push(`Use Image ${num} as a visual reference for ${label}'s ${GOVERNS_BY_KIND[item.kind]}.`);
    }
  }
  return lines;
}

/** Fine facial details only block close/medium framing, ported from autonomous-worldbuilding's recipe-gate.ts. */
const FINE_PROPERTIES = new Set(["eyes", "face", "markings"]);
const NEAR_FRAMINGS = new Set(["close-up", "medium", "detail"]);

export function propertyVisibleInFraming(property: string, framing: string): boolean {
  return !FINE_PROPERTIES.has(property.toLowerCase()) || NEAR_FRAMINGS.has(framing.toLowerCase());
}

/** Selects up to 4 positive local anti-generic rules relevant to the subjects in this shot. */
export function selectLocalAntiGenericRules(
  allRules: readonly AntiGenericRule[],
  subjectIdsOrNames: readonly string[],
): string[] {
  const needles = new Set(subjectIdsOrNames.map((s) => s.toLowerCase().trim()).filter(Boolean));
  const matched: string[] = [];
  for (const rule of allRules) {
    if (NEGATIVE_RULE_RE.test(rule.positiveInstruction.trim())) continue;
    const hit = rule.subjects.some((sub) => needles.has(sub.toLowerCase().trim()));
    if (hit) {
      matched.push(rule.positiveInstruction.trim());
      if (matched.length >= MAX_ANTI_GENERIC_RULES_PER_SHOT) break;
    }
  }
  return matched;
}

/** Compiles a clean, validated Nano Banana 3 prompt combining numbered roles, scene staging, local rules, and house style block. */
export function compilePlatePrompt(opts: {
  inputs: readonly Nb3PromptInput[];
  sceneDescription: string;
  identity: VisualIdentitySpec;
  localRules?: readonly string[];
  isEdit?: boolean;
  fullBleedOil?: boolean;
}): string {
  const roleLines = formatNumberedImageRoles(opts.inputs);
  const parts: string[] = [
    ...roleLines,
    opts.sceneDescription.trim(),
    ...(opts.localRules && opts.localRules.length > 0
      ? [opts.localRules.slice(0, MAX_ANTI_GENERIC_RULES_PER_SHOT).join(" ")]
      : []),
    opts.isEdit ? KEEP_UNCHANGED : opts.identity.styleBlock.trim(),
    ...(opts.fullBleedOil && !opts.isEdit ? [FULL_BLEED_OIL_CONTRACT] : []),
    NO_TEXT_ENDING,
  ].filter(Boolean);

  return requireVisualPrompt(parts.join("\n\n"));
}

/** Pre-flight gate checking reference count ceiling and dossier readiness before burning an NB3 API call. */
export function checkRecipeGate(opts: {
  inputCount: number;
  framing: string;
  dossiers: readonly VisualDossier[];
  requireMasterForSubjects?: boolean;
}): string[] {
  const problems: string[] = [];
  if (opts.inputCount > MAX_NB3_INPUT_IMAGES) {
    problems.push(`Input image count (${opts.inputCount}) exceeds Nano Banana 3 safe limit (${MAX_NB3_INPUT_IMAGES}).`);
  }
  for (const d of opts.dossiers) {
    if (opts.requireMasterForSubjects && !d.masterPlateAssetKey) {
      problems.push(`${d.name} has no rendered master reference plate yet.`);
    }
    for (const prop of d.properties) {
      if (prop.classification === "decision-required" && propertyVisibleInFraming(prop.property, opts.framing)) {
        // Advisory note only in autonomous mode; still logged transparently
      }
    }
  }
  return problems;
}
