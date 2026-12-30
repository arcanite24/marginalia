#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { parseEpub, selectChapters } from "./epub-parser.ts";
import { checkNlmAvailable, syncToNotebookLm } from "./notebooklm.ts";
import {
  DEFAULT_PRESET,
  estimateCostUsd,
  generateBookGuide,
  resolvePipelineConfig,
  type PipelineThinkingLevel,
} from "./pipeline.ts";
import { renderGuideEpub } from "./render-epub.ts";
import { renderGuideHtml } from "./render-html.ts";
import { BookGuideSchema, GuidePresetSchema, ServiceTierSchema, type GuidePreset, type ServiceTier } from "./schema.ts";

const BOOLEAN_FLAGS = new Set([
  "help",
  "resume",
  "skip-context",
  "include-matter",
  "notebooklm",
  "audio",
  "check",
  "no-recency-echo",
  "recency-echo",
  "fallback-standard",
]);

function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "book"
  );
}

function parseFlags(argv: string[]): { positional: string[]; flags: Record<string, string | boolean> } {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const eq = arg.indexOf("=");
    if (eq > 0) {
      flags[arg.slice(2, eq)] = arg.slice(eq + 1);
    } else {
      const key = arg.slice(2);
      if (BOOLEAN_FLAGS.has(key)) {
        flags[key] = true;
        continue;
      }
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    }
  }
  return { positional, flags };
}

function strFlag(flags: Record<string, string | boolean>, key: string): string | undefined {
  const v = flags[key];
  return typeof v === "string" ? v : undefined;
}

function numFlag(flags: Record<string, string | boolean>, key: string): number | undefined {
  const v = strFlag(flags, key);
  if (!v) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`Flag --${key} must be a number, got "${v}"`);
  return n;
}

function parsePresetFlag(flags: Record<string, string | boolean>): GuidePreset | undefined {
  const raw = strFlag(flags, "preset");
  if (!raw) return undefined;
  const parsed = GuidePresetSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid --preset "${raw}". Expected one of: balanced, eco, fast, flagship.`);
  }
  return parsed.data;
}

function parseTierFlag(flags: Record<string, string | boolean>): ServiceTier | undefined {
  const raw = strFlag(flags, "tier");
  if (!raw) return undefined;
  const parsed = ServiceTierSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid --tier "${raw}". Expected: flex or standard.`);
  }
  return parsed.data;
}

function parseThinkingFlag(flags: Record<string, string | boolean>): PipelineThinkingLevel | undefined {
  const raw = strFlag(flags, "thinking");
  if (!raw) return undefined;
  if (raw === "low" || raw === "medium" || raw === "high") return raw;
  throw new Error(`Invalid --thinking "${raw}". Expected one of: low, medium, high.`);
}

function printHelp() {
  console.log(`Prime Radiant Book Guide v2 CLI

Usage:
  pnpm --filter @prime/book-guide guide <command> [args] [flags]

Commands:
  inspect <book.epub>
      Inspect EPUB metadata, TOC, chapter boundaries, front/back matter detection, and token counts.
      Flags: --part <substr>  --range <1-10>  --include-matter

  generate <book.epub>
      Run the v2 4-pass Gemini pipeline and export guide.json, guide.html (LitCharts view), and guide.epub (e-ink EPUB3).
      Presets:
        --preset balanced      (DEFAULT) gemini-helium, standard tier, low thinking, Recency-Echo on, concurrency 4 (cache-TTL-safe)
        --preset eco           gemini-helium, flex tier, low thinking, Recency-Echo off, concurrency 6 (~$0.49/book)
        --preset fast          gemini-helium, standard tier, low thinking, Recency-Echo on, concurrency 4
        --preset flagship      gemini-4-neon (Pass 3 on gemini-helium), flex tier, medium thinking, Recency-Echo on (~$1.25/book)
      Flags:
        --out <dir>            Output directory (default: ./out/<book-slug>)
        --tier <flex|standard> Override service tier for Pass 1 and Pass 2 (Pass 3 and Pass 4 always use standard)
        --model <name>         Override main Gemini model (e.g. gemini-helium, gemini-4-neon)
        --context-model <name> Override Pass 3 Search Grounding model (default: gemini-helium)
        --thinking <level>     Override thinking level: low | medium | high
        --no-recency-echo      Disable Pass 2 Recency-Echo chapter re-injection
        --recency-echo         Enable Pass 2 Recency-Echo chapter re-injection
        --fallback-standard    Retry on standard tier if Flex fails after retries
        --part <substr>        Filter to a specific Part/Book inside an omnibus
        --range <1-10>         Filter to a 1-based narrative chapter range
        --batch-words <n>      Max source words per chapter batch (default: 22000)
        --batch-chapters <n>   Max chapters per batch (default: 8)
        --concurrency <n>      Parallel cached batches (default: 4 for balanced/fast, 6 for eco)
        --resume               Resume from <out>/checkpoint.json if present
        --skip-context         Skip Google Search external context pass
        --include-matter       Include front/back matter pages
        --notebooklm           Also push book + companion dossier to NotebookLM via 'nlm'
        --audio                With --notebooklm, trigger Deep Dive Audio Overview + download

  render <guide.json>
      Re-render guide.html and guide.epub from an existing guide.json (zero API calls).
      Flags: --out <dir>

  notebooklm <guide.json> [book.epub]
      Push an existing guide (plus optional original EPUB) into NotebookLM via 'nlm' (notebooklm-mcp-cli).
      Flags: --out <dir>  --audio  --audio-focus "<prompt>"  --check
`);
}

async function main() {
  const { positional, flags } = parseFlags(process.argv.slice(2));
  const cmd = positional[0];

  if (!cmd || cmd === "help" || flags.help) {
    printHelp();
    return;
  }

  if (cmd === "inspect") {
    const file = positional[1];
    if (!file) throw new Error("Missing <book.epub> path.");
    const book = await parseEpub(resolve(file));
    const sel = selectChapters(book, {
      includeMatter: Boolean(flags["include-matter"]),
      part: strFlag(flags, "part"),
      range: strFlag(flags, "range"),
    });

    console.log(`Title:      ${book.title}`);
    console.log(`Author:     ${book.author}`);
    if (book.series) console.log(`Series:     ${book.series.name}${book.series.index !== null ? ` #${book.series.index}` : ""}`);
    console.log(`Language:   ${book.language ?? "unknown"} | Publisher: ${book.publisher ?? "unknown"}`);
    console.log(`Cover:      ${book.cover ? `${book.cover.mimeType} (${Math.round(book.cover.bytes.byteLength / 1024)} KB)` : "none"}`);
    console.log(
      `Total:      ${book.chapters.length} spine sections (${book.totalWords.toLocaleString()} words) | Narrative: ${book.chapters.filter((c) => !c.isMatter).length} (${book.narrativeWords.toLocaleString()} words, ~${book.estimatedNarrativeTokens.toLocaleString()} tokens)`,
    );
    console.log(`Selected:   ${sel.chapters.length} chapters (${sel.label})\n`);

    for (const c of book.chapters) {
      const tag = c.isMatter ? `[MATTER: ${c.matterReason}]` : "[CHAPTER]";
      const partStr = c.part ? ` {${c.part}}` : "";
      console.log(`  ${c.id}  ${tag.padEnd(36)} ${String(c.wordCount).padStart(6)}w  ${c.title}${partStr}`);
    }
    return;
  }

  if (cmd === "generate") {
    const file = positional[1];
    if (!file) throw new Error("Missing <book.epub> path.");
    const absBook = resolve(file);
    const book = await parseEpub(absBook);
    const sel = selectChapters(book, {
      includeMatter: Boolean(flags["include-matter"]),
      part: strFlag(flags, "part"),
      range: strFlag(flags, "range"),
    });

    const slug = slugify(book.title || basename(absBook, extname(absBook)));
    const outDir = resolve(strFlag(flags, "out") || join(process.cwd(), "out", slug));
    await mkdir(outDir, { recursive: true });

    const recencyEcho = flags["no-recency-echo"]
      ? false
      : flags["recency-echo"]
        ? true
        : undefined;

    const pipelineOpts = {
      preset: parsePresetFlag(flags),
      model: strFlag(flags, "model"),
      contextModel: strFlag(flags, "context-model"),
      serviceTier: parseTierFlag(flags),
      thinkingLevel: parseThinkingFlag(flags),
      recencyEcho,
      fallbackStandard: Boolean(flags["fallback-standard"]),
      batchMaxWords: numFlag(flags, "batch-words"),
      batchMaxChapters: numFlag(flags, "batch-chapters"),
      concurrency: numFlag(flags, "concurrency"),
      checkpointDir: outDir,
      resume: Boolean(flags.resume),
      skipExternalContext: Boolean(flags["skip-context"]),
    };

    const resolved = resolvePipelineConfig(pipelineOpts);
    console.error(
      `[parse] "${book.title}" by ${book.author}: ${sel.chapters.length} chapters (${sel.label}) | preset=${resolved.preset} model=${resolved.model} tier=${resolved.serviceTier} thinking=${resolved.thinkingLevel} recencyEcho=${resolved.recencyEcho}`,
    );

    const guide = await generateBookGuide(book, sel.chapters, pipelineOpts);

    const jsonPath = join(outDir, `${slug}-guide.json`);
    const htmlPath = join(outDir, `${slug}-guide.html`);
    const epubPath = join(outDir, `${slug}-guide.epub`);

    await writeFile(jsonPath, JSON.stringify(guide, null, 2), "utf8");
    await writeFile(htmlPath, renderGuideHtml(guide), "utf8");
    await writeFile(epubPath, await renderGuideEpub(guide));

    const v = guide.verification;
    const u = v.usage;
    const cachePct = u.totalInputTokens > 0 ? Math.round((u.cachedInputTokens / u.totalInputTokens) * 100) : 0;
    const estCost =
      u.estimatedCostUsd ?? estimateCostUsd(u, guide.meta.model, guide.meta.serviceTier ?? "flex");
    const snappedSuffix = v.snappedQuotes ? ` (${v.snappedQuotes} snapped)` : "";
    const billedOut = u.totalOutputTokens + u.totalThoughtTokens;

    console.log(`\nGuide generated successfully!`);
    console.log(`  JSON:   ${jsonPath}`);
    console.log(`  HTML:   ${htmlPath}`);
    console.log(`  EPUB3:  ${epubPath}`);
    console.log(
      `  Config: preset=${guide.meta.preset ?? DEFAULT_PRESET} | tier=${guide.meta.serviceTier ?? "flex"} | model=${guide.meta.model} | thinking=${guide.meta.thinkingLevel ?? resolved.thinkingLevel} | recencyEcho=${guide.meta.recencyEcho ?? resolved.recencyEcho}`,
    );
    console.log(
      `  Audit:  ${v.coveredChapters}/${v.expectedChapters} chapters | ${v.verifiedQuotes}/${v.totalQuotes} verified quotes${snappedSuffix} | ${u.apiCalls} API calls`,
    );
    console.log(
      `  Usage:  ${u.totalInputTokens.toLocaleString()} in (${cachePct}% cached) | ${billedOut.toLocaleString()} billed out (${u.totalOutputTokens.toLocaleString()} text + ${u.totalThoughtTokens.toLocaleString()} thought) | est. $${estCost.toFixed(2)} | ${u.durationSec}s`,
    );
    if (v.warnings.length) {
      console.log(`  Warnings:\n    - ${v.warnings.join("\n    - ")}`);
    }

    if (flags.notebooklm) {
      const nlmRes = await syncToNotebookLm(guide, {
        bookPath: absBook,
        outDir,
        createAudio: Boolean(flags.audio),
        audioFocus: strFlag(flags, "audio-focus"),
      });
      console.log(`  NotebookLM: "${nlmRes.notebookTitle}" (id=${nlmRes.notebookId ?? "created"})`);
      if (nlmRes.audioDownloadDir) console.log(`  Audio dir:  ${nlmRes.audioDownloadDir}`);
    }
    return;
  }

  if (cmd === "render") {
    const jsonFile = positional[1];
    if (!jsonFile) throw new Error("Missing <guide.json> path.");
    const absJson = resolve(jsonFile);
    const guide = BookGuideSchema.parse(JSON.parse(await readFile(absJson, "utf8")));
    const slug = slugify(guide.meta.title);
    const outDir = resolve(strFlag(flags, "out") || join(absJson, ".."));
    await mkdir(outDir, { recursive: true });

    const htmlPath = join(outDir, `${slug}-guide.html`);
    const epubPath = join(outDir, `${slug}-guide.epub`);
    await writeFile(htmlPath, renderGuideHtml(guide), "utf8");
    await writeFile(epubPath, await renderGuideEpub(guide));

    console.log(`Rendered:`);
    console.log(`  HTML:  ${htmlPath}`);
    console.log(`  EPUB3: ${epubPath}`);
    return;
  }

  if (cmd === "notebooklm") {
    if (flags.check) {
      const status = await checkNlmAvailable();
      if (status.available) console.log(`nlm is available (${status.version})`);
      else {
        console.error(status.error);
        process.exitCode = 1;
      }
      return;
    }
    const jsonFile = positional[1];
    if (!jsonFile) throw new Error("Missing <guide.json> path (or pass --check).");
    const bookFile = positional[2] ? resolve(positional[2]) : undefined;
    const absJson = resolve(jsonFile);
    const guide = BookGuideSchema.parse(JSON.parse(await readFile(absJson, "utf8")));
    const outDir = resolve(strFlag(flags, "out") || join(absJson, ".."));

    const res = await syncToNotebookLm(guide, {
      bookPath: bookFile,
      outDir,
      createAudio: Boolean(flags.audio),
      audioFocus: strFlag(flags, "audio-focus"),
    });
    console.log(`Synced to NotebookLM:`);
    console.log(`  Notebook: ${res.notebookTitle}${res.notebookId ? ` (${res.notebookId})` : ""}`);
    console.log(`  Dossier:  ${res.dossierPath}`);
    if (res.audioDownloadDir) console.log(`  Audio:    ${res.audioDownloadDir}`);
    return;
  }

  throw new Error(`Unknown command "${cmd}". Run with --help for usage.`);
}

main().catch((err) => {
  console.error(`[error] ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
