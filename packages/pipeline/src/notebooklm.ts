import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { BookGuide } from "./schema.ts";

const execFileAsync = promisify(execFile);

export interface NotebookLmOptions {
  /** Path to the original book EPUB/PDF to upload alongside the companion dossier. */
  bookPath?: string;
  /** Directory to write the generated companion dossier Markdown and downloaded audio. */
  outDir: string;
  /** Optional NotebookLM CLI binary path (defaults to "nlm" from notebooklm-mcp-cli). */
  nlmBin?: string;
  /** Trigger a Deep Dive Audio Overview and download it if supported. */
  createAudio?: boolean;
  /** Custom focus instructions for the Audio Overview hosts. */
  audioFocus?: string;
  onProgress?: (msg: string) => void;
}

export interface NotebookLmResult {
  notebookTitle: string;
  notebookId: string | null;
  dossierPath: string;
  audioRequested: boolean;
  audioDownloadDir: string | null;
  rawOutputs: string[];
}

/**
 * Builds a clean Markdown Companion Dossier (Story Bible + Themes + External Literary Context)
 * so NotebookLM has access to external SFF/historical context and whole-book thematic structure
 * that it otherwise refuses to pull in from outside the uploaded EPUB.
 */
export function buildNotebookLmDossier(guide: BookGuide): string {
  const lines: string[] = [];
  lines.push(`# Companion Study Dossier: ${guide.meta.title}`);
  lines.push(`**Author:** ${guide.meta.author}`);
  if (guide.meta.series) {
    lines.push(
      `**Series:** ${guide.meta.series.name}${guide.meta.series.index !== null ? ` (#${guide.meta.series.index})` : ""}`,
    );
  }
  lines.push("");

  lines.push("## Executive Overview");
  lines.push(`> ${guide.overview.oneLineHook}`);
  lines.push("");
  lines.push(guide.overview.executiveSummary);
  lines.push("");

  lines.push("## External Literary, Historical, and Genre Context");
  lines.push(`### Publication History\n${guide.externalContext.publicationHistory}\n`);
  lines.push(`### Author Context\n${guide.externalContext.authorContext}\n`);
  lines.push(`### Genre and Literary Lineage\n${guide.externalContext.genreAndLiteraryLineage}\n`);
  lines.push(`### Historical and Cultural Context\n${guide.externalContext.historicalAndCulturalContext}\n`);
  lines.push(`### Critical Reception\n${guide.externalContext.criticalReception}\n`);

  if (guide.externalContext.comparableWorks.length) {
    lines.push("### Comparable Works");
    for (const c of guide.externalContext.comparableWorks) {
      lines.push(`- **${c.title}** by ${c.author}: ${c.connection}`);
    }
    lines.push("");
  }

  lines.push("## Major Themes");
  for (const t of guide.themes) {
    lines.push(`### ${t.name}`);
    lines.push(t.shortSummary);
    lines.push("");
    lines.push(t.deepEssay);
    if (t.keySymbolsOrMotifs.length) {
      lines.push(`\nKey motifs: ${t.keySymbolsOrMotifs.join(", ")}`);
    }
    lines.push("");
  }

  lines.push("## Story Bible & Worldbuilding");
  lines.push(guide.storyBible.settingOverview);
  lines.push("");

  if (guide.storyBible.characters.length) {
    lines.push("### Characters");
    for (const ch of guide.storyBible.characters) {
      const alias = ch.aliases.length ? ` (aka ${ch.aliases.join(", ")})` : "";
      lines.push(`- **${ch.name}**${alias} [${ch.role}]: ${ch.arcSummary} Fate: ${ch.spoilerFate}`);
    }
    lines.push("");
  }

  if (guide.storyBible.mechanicsAndRules.length) {
    lines.push("### World Mechanics & Rules");
    for (const m of guide.storyBible.mechanicsAndRules) {
      lines.push(`- **${m.name}** (${m.category}): ${m.howItWorks} Limitations: ${m.limitationsAndCosts}`);
    }
    lines.push("");
  }

  const chapterTitleById = new Map(guide.chapters.map((c) => [c.chapterId, `${c.index}. ${c.title}`]));

  if (guide.storyBible.foreshadowingLedger.length) {
    lines.push("### Foreshadowing & Payoff Ledger");
    for (const entry of guide.storyBible.foreshadowingLedger) {
      const setup = chapterTitleById.get(entry.setupChapterId) ?? entry.setupChapterId;
      const payoff = chapterTitleById.get(entry.payoffChapterId) ?? entry.payoffChapterId;
      lines.push(`- [${entry.type}] ${setup} -> ${payoff}: ${entry.summary}`);
    }
    lines.push("");
  }

  lines.push("## Chapter Beats & Foreshadowing Map");
  for (const ch of guide.chapters) {
    lines.push(`### ${ch.index}. ${ch.title}`);
    lines.push(`**Beat:** ${ch.oneLineBeat}`);
    if (ch.foreshadowingAndPayoffs.length) {
      for (const f of ch.foreshadowingAndPayoffs) {
        const targetLabel =
          f.targetChapterIds.length > 0
            ? f.targetChapterIds.map((id) => chapterTitleById.get(id) ?? id).join(", ")
            : (f.targetChapterRef ?? "");
        lines.push(`- [${f.type}] ${f.detail}${targetLabel ? ` (Connects to: ${targetLabel})` : ""}`);
      }
    }
    lines.push("");
  }

  return lines.join("\n");
}

async function runNlm(bin: string, args: string[], timeoutMs = 180_000): Promise<string> {
  const { stdout, stderr } = await execFileAsync(bin, args, {
    timeout: timeoutMs,
    maxBuffer: 10 * 1024 * 1024,
  });
  return [stdout, stderr].filter(Boolean).join("\n").trim();
}

export async function checkNlmAvailable(nlmBin = "nlm"): Promise<{ available: boolean; version?: string; error?: string }> {
  try {
    const out = await runNlm(nlmBin, ["--version"], 10_000);
    return { available: true, version: out.split("\n")[0]?.trim() || "installed" };
  } catch (err) {
    return {
      available: false,
      error:
        `NotebookLM CLI ('${nlmBin}') is not installed or not on PATH. Install it with:\n` +
        `  uv tool install notebooklm-mcp-cli\n` +
        `Then authenticate once with:\n` +
        `  nlm login\n` +
        `(Underlying error: ${(err as Error).message})`,
    };
  }
}

/**
 * Syncs a generated BookGuide (plus optional source EPUB) into Google NotebookLM via `nlm`
 * (from `notebooklm-mcp-cli`), and optionally triggers a spoiler-full Deep Dive Audio Overview.
 */
export async function syncToNotebookLm(guide: BookGuide, opts: NotebookLmOptions): Promise<NotebookLmResult> {
  const bin = opts.nlmBin || "nlm";
  const log = opts.onProgress ?? ((m: string) => console.error(m));

  await mkdir(opts.outDir, { recursive: true });
  const dossierPath = join(opts.outDir, "notebooklm-companion-dossier.md");
  await writeFile(dossierPath, buildNotebookLmDossier(guide), "utf8");
  log(`[notebooklm] Wrote companion dossier to ${dossierPath}`);

  const check = await checkNlmAvailable(bin);
  if (!check.available) {
    throw new Error(check.error);
  }

  const rawOutputs: string[] = [];
  const notebookTitle = `Book Guide: ${guide.meta.title} (${guide.meta.author})`;

  log(`[notebooklm] Creating notebook "${notebookTitle}" via ${bin}...`);
  const createOut = await runNlm(bin, ["notebook", "create", notebookTitle]);
  rawOutputs.push(createOut);

  // Extract notebook ID if printed (UUID or alphanumeric id), otherwise fall back to title
  const idMatch = /\b([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/i.exec(createOut);
  const notebookId = idMatch ? idMatch[1]! : null;
  const targetRef = notebookId ?? notebookTitle;

  log(`[notebooklm] Uploading companion dossier (Story Bible + External Context)...`);
  const addDossierOut = await runNlm(bin, ["source", "add", targetRef, "--file", dossierPath]);
  rawOutputs.push(addDossierOut);

  if (opts.bookPath) {
    log(`[notebooklm] Uploading source book (${opts.bookPath})...`);
    const addBookOut = await runNlm(bin, ["source", "add", targetRef, "--file", opts.bookPath], 300_000);
    rawOutputs.push(addBookOut);
  }

  let audioDownloadDir: string | null = null;
  if (opts.createAudio) {
    const focus =
      opts.audioFocus ||
      `Full-spoiler literary and SFF podcast deep dive on "${guide.meta.title}" by ${guide.meta.author}, in the style of Shelved by Genre and Reactor Re-reads. Walk through the full plot arc without holding back spoilers, unpack the worldbuilding mechanics and foreshadowing payoffs, and put the book in broader genre and author context.`;
    log(`[notebooklm] Triggering Deep Dive Audio Overview...`);
    const audioOut = await runNlm(
      bin,
      ["audio", "create", targetRef, "--format", "deep-dive", "--focus", focus, "--confirm"],
      600_000,
    );
    rawOutputs.push(audioOut);

    audioDownloadDir = join(opts.outDir, "notebooklm-exports");
    await mkdir(audioDownloadDir, { recursive: true });
    log(`[notebooklm] Downloading generated artifacts to ${audioDownloadDir}...`);
    const dlOut = await runNlm(bin, ["download", "all", targetRef, "-d", audioDownloadDir], 300_000).catch(
      (err: unknown) => `Download note: ${(err as Error).message}`,
    );
    rawOutputs.push(dlOut);
  }

  return {
    notebookTitle,
    notebookId,
    dossierPath,
    audioRequested: Boolean(opts.createAudio),
    audioDownloadDir,
    rawOutputs,
  };
}
