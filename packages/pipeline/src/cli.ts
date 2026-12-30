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
  type PipelineArchitectureMode,
  type PipelineThinkingLevel,
} from "./pipeline.ts";
import { renderGuideEpub } from "./render-epub.ts";
import { renderGuideHtml } from "./render-html.ts";
import { BookGuideSchema, GuidePresetSchema, ServiceTierSchema, type GuidePreset, type ServiceTier } from "./schema.ts";
import type { IllustrateMode } from "./visual/pipeline-visual.ts";
import type { Nb3ImageSize } from "./visual/nb3-provider.ts";
import { resolveStylePackId } from "./visual/style-packs.ts";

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
  "checkpoint-masters",
  "reillustrate",
  "wiki-char-refs",
  "no-wiki-char-refs",
  "spoiler-audit",
  "skip-spoiler-audit",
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

function parseArchitectureFlag(flags: Record<string, string | boolean>): PipelineArchitectureMode | undefined {
  const raw = strFlag(flags, "architecture");
  if (!raw) return undefined;
  if (raw === "auto" || raw === "single-context" || raw === "skeleton-hybrid") return raw;
  throw new Error(`Invalid --architecture "${raw}". Expected one of: auto, single-context, skeleton-hybrid.`);
}

function parseIllustrateFlag(flags: Record<string, string | boolean>): IllustrateMode | undefined {
  const raw = strFlag(flags, "illustrate");
  if (!raw) return undefined;
  if (raw === "off" || raw === "curated" || raw === "full") return raw;
  throw new Error(`Invalid --illustrate "${raw}". Expected one of: off, curated, full.`);
}

function parseImageSizeFlag(flags: Record<string, string | boolean>): Nb3ImageSize | undefined {
  const raw = strFlag(flags, "image-size");
  if (!raw) return undefined;
  const upper = raw.toUpperCase();
  if (upper === "1K" || upper === "2K" || upper === "4K" || upper === "8K") return upper;
  throw new Error(`Invalid --image-size "${raw}". Expected one of: 1K, 2K, 4K, 8K.`);
}

function printHelp() {
  console.log(`Marginalia Book Guide v2.2 CLI (Big SFF Epics, Spoiler-Safe Wiki Grounding & Visual Bible)

Usage:
  pnpm --filter @marginalia/pipeline guide <command> [args] [flags]

Commands:
  inspect <book.epub>
      Inspect EPUB metadata, Dramatis Personae/Glossary reference packet, epigraphs, scene counts, and token estimates.
      Flags: --part <substr>  --range <1-10>  --include-matter

  generate <book.epub>
      Run the v2.2 Gemini pipeline and export guide.json, guide.html, guide.epub (with optional e-ink plates),
      plus optional SeriesPriorState and Visual Bible plates.
      Presets:
        --preset balanced      (DEFAULT) gemini-helium, standard tier, low thinking, Recency-Echo on, concurrency 4
        --preset eco           gemini-helium, flex tier, low thinking, Recency-Echo off, concurrency 6
        --preset fast          gemini-helium, standard tier, low thinking, Recency-Echo on, concurrency 4
        --preset flagship      gemini-4-neon (Pass 3 on gemini-helium), flex tier, medium thinking, Recency-Echo on
      Core Flags:
        --out <dir>                    Output directory (default: ./out/<book-slug>)
        --architecture <mode>          auto (default, >250k words -> skeleton-hybrid) | single-context | skeleton-hybrid
        --tier <flex|standard>         Override service tier for Pass 1 and Pass 2
        --model <name>                 Override main Gemini model (e.g. gemini-helium, gemini-4-neon)
        --context-model <name>         Override Pass 3 Search Grounding model (default: gemini-helium)
        --thinking <level>             Override thinking level: low | medium | high
        --no-recency-echo              Disable Pass 2 Recency-Echo chapter re-injection
        --recency-echo                 Enable Pass 2 Recency-Echo chapter re-injection
        --fallback-standard            Retry on standard tier if Flex fails after retries
        --part <substr>                Filter to a specific Part/Book inside an omnibus
        --range <1-10>                 Filter to a 1-based narrative chapter range
        --batch-words <n>              Max source words per chapter batch (default: 22000)
        --batch-chapters <n>           Max chapters per batch (default: 8)
        --concurrency <n>              Parallel cached batches
        --resume                       Resume from <out>/checkpoint.json if present (with 4-min cache TTL guard)
        --skip-context                 Skip Google Search external context pass
        --include-matter               Include front/back matter pages
      Series & Wiki Grounding (v2.2):
        --series-book-index <n>        1-based reading order book index (enforces spoiler ceiling <= Book N)
        --series-theater <name>        Primary theater/continent (e.g. "Genabackis", "Seven Cities", "Letheras")
        --prior-series-state <json>    Inject SeriesPriorState compiled strictly from Books 1..N-1
        --save-series-state <json>     Distill and write updated SeriesPriorState after Book N completes
        --wiki-source <id>             off | auto | malazan | wot | coppermind | awoiaf (spoiler-safe Pass 1.5A)
        --wiki-dump <xml>              Optional local MediaWiki XML dump for offline/Cloudflare-gated wikis
        --spoiler-audit                Run Gemini Decision 2 calibrated spoiler-leak gate (auto-on for series/wiki)
        --skip-spoiler-audit           Disable Gemini Decision 2 spoiler-leak gate
      Visual Bible & Nano Banana 3 (v2.4 Canon-Grounded Environmental Oil Engine):
        --illustrate <mode>            off (default) | curated (~14 ch plates + masters) | full (~24 ch plates + masters)
        --style-pack <id>              CC0 museum pack: dark-romantic-oil | brandywine-adventure | symbolist-mythic | golden-age-ink-wash
        --wiki-char-refs               Use ephemeral wiki infobox images strictly as canon anatomy/costume design references
        --no-wiki-char-refs            Disable wiki character design images (EPUB + wiki text grounding only)
        --reillustrate                 Force-regenerate masters and chapter plates (ignoring cached PNGs)
        --image-model <name>           Default: gemini-nano-banana-3
        --image-size <1K|2K|4K|8K>     Default: 2K
        --decision-model <name>        Default: gemini-decision-2 (calibrated anti-slop QA)
        --checkpoint-masters           Pause after Stage 3 Gallery Oil Masters to review visual-bible-sheet.html
      Extras:
        --notebooklm                   Push book + companion dossier to NotebookLM via 'nlm'
        --audio                        With --notebooklm, trigger Deep Dive Audio Overview + download

  render <guide.json>
      Re-render guide.html and guide.epub from an existing guide.json (zero API calls).
      Flags: --out <dir>  --plates-dir <dir>

  notebooklm <guide.json> [book.epub]
      Push an existing guide (plus optional original EPUB) into NotebookLM via 'nlm'.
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
      `Reference:  Dramatis=${book.referenceMatter.dramatisPersonaeText ? "yes" : "no"} | Glossary=${book.referenceMatter.glossaryText ? "yes" : "no"} | Epigraphs=${book.referenceMatter.bookEpigraphs.length} | Maps=${book.referenceMatter.mapsListed.length}`,
    );
    console.log(
      `Total:      ${book.chapters.length} spine sections (${book.totalWords.toLocaleString()} words) | Narrative: ${book.chapters.filter((c) => !c.isMatter).length} (${book.narrativeWords.toLocaleString()} words, ~${book.estimatedNarrativeTokens.toLocaleString()} tokens)`,
    );
    console.log(`Selected:   ${sel.chapters.length} chapters (${sel.label})\n`);

    for (const c of book.chapters) {
      const tag = c.isMatter ? `[${c.sectionKind.toUpperCase()}: ${c.matterReason}]` : `[CHAPTER | ${c.sceneCount}sc${c.epigraph ? " | ep" : ""}]`;
      const partStr = c.part ? ` {${c.part}}` : "";
      console.log(`  ${c.id}  ${tag.padEnd(40)} ${String(c.wordCount).padStart(6)}w  ${c.title}${partStr}`);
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
      architecture: parseArchitectureFlag(flags),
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
      seriesBookIndex: numFlag(flags, "series-book-index"),
      seriesTheater: strFlag(flags, "series-theater"),
      priorSeriesStatePath: strFlag(flags, "prior-series-state") ? resolve(strFlag(flags, "prior-series-state")!) : undefined,
      saveSeriesStatePath: strFlag(flags, "save-series-state") ? resolve(strFlag(flags, "save-series-state")!) : undefined,
      wikiSource: strFlag(flags, "wiki-source"),
      wikiDumpPath: strFlag(flags, "wiki-dump") ? resolve(strFlag(flags, "wiki-dump")!) : undefined,
      spoilerAudit: flags["skip-spoiler-audit"] ? false : flags["spoiler-audit"] ? true : undefined,
      illustrate: parseIllustrateFlag(flags) ?? "off",
      stylePackId: strFlag(flags, "style-pack") ? resolveStylePackId(strFlag(flags, "style-pack")) : undefined,
      wikiCharRefs: flags["no-wiki-char-refs"] ? false : flags["wiki-char-refs"] ? true : undefined,
      reillustrate: Boolean(flags.reillustrate),
      imageModel: strFlag(flags, "image-model"),
      imageSize: parseImageSizeFlag(flags),
      decisionModel: strFlag(flags, "decision-model"),
      checkpointMasters: Boolean(flags["checkpoint-masters"]),
      bookSlug: slug,
    };

    const resolved = resolvePipelineConfig(pipelineOpts);
    console.error(
      `[parse] "${book.title}" by ${book.author}: ${sel.chapters.length} chapters (${sel.label}) | preset=${resolved.preset} model=${resolved.model} tier=${resolved.serviceTier} thinking=${resolved.thinkingLevel} arch=${pipelineOpts.architecture ?? "auto"} wiki=${pipelineOpts.wikiSource ?? "off"} illustrate=${pipelineOpts.illustrate}`,
    );

    const guide = await generateBookGuide(book, sel.chapters, pipelineOpts);

    const jsonPath = join(outDir, `${slug}-guide.json`);
    const htmlPath = join(outDir, `${slug}-guide.html`);
    const epubPath = join(outDir, `${slug}-guide.epub`);

    await writeFile(jsonPath, JSON.stringify(guide, null, 2), "utf8");
    await writeFile(htmlPath, renderGuideHtml(guide), "utf8");
    await writeFile(epubPath, await renderGuideEpub(guide, { platesDir: join(outDir, "plates") }));

    const v = guide.verification;
    const u = v.usage;
    const cachePct = u.totalInputTokens > 0 ? Math.round((u.cachedInputTokens / u.totalInputTokens) * 100) : 0;
    const estCost =
      u.estimatedCostUsd ?? estimateCostUsd(u, guide.meta.model, guide.meta.serviceTier ?? "flex");
    const snappedSuffix = v.snappedQuotes ? ` (${v.snappedQuotes} snapped)` : "";
    const billedOut = u.totalOutputTokens + u.totalThoughtTokens;

    console.log(`\nGuide generated successfully (Pipeline ${guide.meta.pipelineVersion ?? "v2.2"})!`);
    console.log(`  JSON:   ${jsonPath}`);
    console.log(`  HTML:   ${htmlPath}`);
    console.log(`  EPUB3:  ${epubPath}`);
    console.log(
      `  Config: preset=${guide.meta.preset ?? DEFAULT_PRESET} | arch=${u.architecture ?? "single-context"} | tier=${guide.meta.serviceTier ?? "flex"} | model=${guide.meta.model}`,
    );
    console.log(
      `  Audit:  ${v.coveredChapters}/${v.expectedChapters} chapters | ${v.verifiedQuotes}/${v.totalQuotes} verified quotes${snappedSuffix} | ${u.apiCalls} API calls`,
    );
    console.log(
      `  Usage:  ${u.totalInputTokens.toLocaleString()} in (${cachePct}% cached) | ${billedOut.toLocaleString()} billed out | text $${estCost.toFixed(2)}${u.illustrationCostUsd ? ` + visual $${u.illustrationCostUsd.toFixed(2)}` : ""}${u.decisionQaCostUsd ? ` + decision-qa $${u.decisionQaCostUsd.toFixed(4)}` : ""} | ${u.durationSec}s`,
    );
    if (v.wikiGrounding) {
      console.log(
        `  Wiki:   ${v.wikiGrounding.wikiName} (${v.wikiGrounding.licenseName}) | ${v.wikiGrounding.pagesConsulted.length} pages | ${v.wikiGrounding.filteredSectionsCount} future sections pruned`,
      );
    }
    if (guide.visualBible) {
      console.log(
        `  Visual: ${guide.visualBible.model} | ${guide.visualBible.totalPlatesGenerated} plates (${guide.visualBible.totalRegenerations} retries) | sheet: ${join(outDir, "visual-bible-sheet.html")}`,
      );
    }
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
    const platesDir = strFlag(flags, "plates-dir") ? resolve(strFlag(flags, "plates-dir")!) : join(outDir, "plates");
    await mkdir(outDir, { recursive: true });

    const htmlPath = join(outDir, `${slug}-guide.html`);
    const epubPath = join(outDir, `${slug}-guide.epub`);
    await writeFile(htmlPath, renderGuideHtml(guide), "utf8");
    await writeFile(epubPath, await renderGuideEpub(guide, { platesDir }));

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
    if (res.audioDownloadDir) console.log(`  Audio dir: ${res.audioDownloadDir}`);
    return;
  }

  throw new Error(`Unknown command "${cmd}". Run with --help for usage.`);
}

main().catch((err) => {
  console.error(`[error] ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
