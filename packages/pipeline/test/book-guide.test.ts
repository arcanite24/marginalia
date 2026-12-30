import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import JSZip from "jszip";
import { parseEpub, selectChapters } from "../src/epub-parser.ts";
import { buildNotebookLmDossier } from "../src/notebooklm.ts";
import {
  SYSTEM_UNIFIED,
  estimateCostUsd,
  extractGroundingSources,
  resolvePipelineConfig,
  sanitizeEmDashes,
  sanitizeGuideEmDashes,
  snapAnchorQuote,
  verifyAnchorQuote,
} from "../src/pipeline.ts";
import { renderGuideEpub } from "../src/render-epub.ts";
import { renderGuideHtml } from "../src/render-html.ts";
import {
  BiblePassResponseSchema,
  BookGuideSchema,
  ChapterBatchItemSchema,
  OverviewLlmSchema,
  type BookGuide,
} from "../src/schema.ts";

function sampleGuide(): BookGuide {
  return BookGuideSchema.parse({
    schemaVersion: 1,
    meta: {
      title: "The Obsidian Lighthouse",
      author: "A. N. Author",
      series: { name: "Glass Sea Cycle", index: 1 },
      language: "en",
      publisher: "Test Press",
      sourceFilename: "obsidian-lighthouse.epub",
      sourceWordCount: 4200,
      estimatedTokens: 5670,
      totalChapters: 2,
      model: "gemini-helium",
      contextModel: "gemini-helium",
      preset: "balanced",
      serviceTier: "flex",
      thinkingLevel: "low",
      recencyEcho: true,
      generatedAt: "2026-12-29T00:00:00.000Z",
      coverDataUrl: null,
    },
    overview: {
      oneLineHook: "A disgraced cartographer discovers the lighthouse keeping ships off the reef is actually harvesting their memories.",
      executiveSummary: "First paragraph of the complete spoiler summary.\n\nSecond paragraph detailing the final twist and resolution.",
      readOrSkipVerdict: {
        readFullBookIf: ["You enjoy atmospheric maritime prose.", "You want the slow-burn mystery tension."],
        guideIsEnoughIf: ["You only need the worldbuilding setup for Book 2."],
        pacingAndTone: "Measured, gothic, and methodical through Act I before accelerating sharply in the finale.",
        spoilerIntensity: "full-spoilers",
      },
      plotArc: [
        { stage: "Act I: Arrival", chapterRange: "Ch. 1", summary: "Mara takes the keeper post and hears the glass lens hum." },
        { stage: "Act II: Revelation", chapterRange: "Ch. 2", summary: "Mara shatters the lens and frees the drowned fleet's memories." },
      ],
      keyTakeaways: ["Institutional safety often disguises extraction.", "Memory acts as currency in the Glass Sea."],
    },
    themes: [
      {
        id: "memory-as-fuel",
        name: "Memory as Fuel",
        color: "#c2410c",
        shortSummary: "Every lamp in the harbor burns lived human history.",
        deepEssay: "Across both chapters, light and amnesia are paired tightly.\n\nBy the ending, illumination itself is revealed as theft.",
        keySymbolsOrMotifs: ["Obsidian lens", "Salt ink"],
      },
    ],
    storyBible: {
      settingOverview: "A fog-bound archipelago dependent on obsidian lighthouses.",
      characters: [
        {
          id: "mara-vane",
          name: "Mara Vane",
          aliases: ["The Third Keeper"],
          role: "protagonist",
          affiliations: ["Harbor Guild"],
          arcSummary: "Starts loyal to the Guild and ends by sabotaging its flagship beacon.",
          motivations: "Wants to recover her brother's missing ship log.",
          spoilerFate: "Escapes on a pilot sloop with the restored charts.",
        },
      ],
      factions: [
        {
          name: "Harbor Guild",
          goals: "Monopolize safe passage across the reef.",
          keyMembers: ["Warden Corvus"],
          conflicts: "Opposed by free captains and Mara.",
        },
      ],
      mechanicsAndRules: [
        {
          name: "Memory Refraction",
          category: "magic",
          howItWorks: "Obsidian lenses siphon recent memories from sailors within sight of the beam.",
          limitationsAndCosts: "Overheated lenses crack and leak ghosts into the tower.",
          plotSignificance: "Explains why every returning crew forgets the hidden strait.",
        },
      ],
      glossary: [{ term: "Glass Sea", definition: "The volcanic bay surrounding the reef." }],
      timeline: [{ eraOrChapter: "Chapter 1", event: "Mara lights the main lamp.", significance: "Triggers the lens resonance." }],
      foreshadowingLedger: [
        {
          id: "fs-01",
          setupChapterId: "ch-001",
          payoffChapterId: "ch-002",
          type: "foreshadowing",
          summary: "The violet hairline crack in the lower prism becomes the fracture point Mara strikes with her sextant.",
        },
      ],
    },
    chapters: [
      {
        chapterId: "ch-001",
        index: 1,
        part: "Part I",
        title: "Chapter 1: The Salt Stair",
        wordCount: 2100,
        povCharacters: ["Mara Vane"],
        setting: "Obsidian Lighthouse, dusk",
        oneLineBeat: "Mara relieves the previous keeper and notices the logbook entries have been erased.",
        summary: "Mara climbs the salt stair at dusk and finds the former keeper catatonic.\n\nShe lights the lens anyway to save an incoming brig.",
        analysis: "The erased logbook mirrors the Guild's systematic memory extraction.\n\nBy contrasting Mara's cartographic precision with the blank pages, the chapter foreshadows her rebellion.",
        themeIds: ["memory-as-fuel"],
        foreshadowingAndPayoffs: [
          {
            type: "foreshadowing",
            detail: "The faint violet crack along the lower prism.",
            targetChapterIds: ["ch-002"],
          },
        ],
        worldbuildingDelta: ["Obsidian beacons burn violet when pulling memories."],
        characterShifts: [{ character: "Mara Vane", shift: "Moves from dutiful obedience to quiet suspicion." }],
        anchorQuotes: [
          {
            quote: "Every chart in this tower is drawn in disappearing ink.",
            speaker: "Mara Vane",
            significance: "Encapsulates the instability of recorded history under the Guild.",
            verified: true,
            snapped: false,
          },
        ],
      },
      {
        chapterId: "ch-002",
        index: 2,
        part: "Part I",
        title: "Chapter 2: The Shattered Beam",
        wordCount: 2100,
        povCharacters: ["Mara Vane"],
        setting: "Lantern Room, midnight",
        oneLineBeat: "Mara strikes the cracked prism with her brass sextant and restores the fleet's memories.",
        summary: "Confronted by Warden Corvus, Mara smashes the lower prism and escapes by dinghy.",
        analysis: "Using a navigation tool to break the beacon completes Mara's transition from Guild servant to true navigator.",
        themeIds: ["memory-as-fuel"],
        foreshadowingAndPayoffs: [
          {
            type: "payoff",
            detail: "The lower prism fractures exactly along the hairline crack seen at dusk.",
            targetChapterIds: ["ch-001"],
          },
        ],
        worldbuildingDelta: ["Breaking a lens releases stored memories back to nearby witnesses."],
        characterShifts: [{ character: "Mara Vane", shift: "Openly defies the Guild." }],
        anchorQuotes: [
          {
            quote: "A light that blinds the helmsman is only another reef.",
            speaker: "Mara Vane",
            significance: "Articulates the book's central thesis on false safety.",
            verified: true,
            snapped: true,
          },
        ],
      },
    ],
    externalContext: {
      publicationHistory: "Published in 2026 as the opening volume of the Glass Sea Cycle.",
      authorContext: "Continues the author's interest in maritime logistics and memory economies.",
      genreAndLiteraryLineage: "Blends New Weird maritime fantasy with classic gothic lighthouse fiction.",
      historicalAndCulturalContext: "Echoes debates over proprietary navigation charts and data extraction.",
      criticalReception: "Praised for tactile worldbuilding and brisk novella pacing.",
      comparableWorks: [{ title: "Piranesi", author: "Susanna Clarke", connection: "Memory erosion tied to an uncanny flooded architecture." }],
      sources: [{ title: "Example Review", url: "https://example.com/review" }],
    },
    verification: {
      expectedChapters: 2,
      coveredChapters: 2,
      missingChapterIds: [],
      totalQuotes: 2,
      verifiedQuotes: 2,
      snappedQuotes: 1,
      warnings: [],
      usage: {
        totalInputTokens: 20000,
        cachedInputTokens: 12000,
        totalOutputTokens: 4500,
        totalThoughtTokens: 1200,
        apiCalls: 5,
        durationSec: 18.2,
        pass1InputTokens: 6000,
        estimatedCostUsd: 0.03,
      },
    },
  });
}

describe("book-guide v2 presets, schemas, and post-processing", () => {
  it("resolves all v2 presets and explicit CLI overrides accurately", () => {
    const prevModel = process.env.BOOK_GUIDE_MODEL;
    const prevCtx = process.env.BOOK_GUIDE_CONTEXT_MODEL;
    delete process.env.BOOK_GUIDE_MODEL;
    delete process.env.BOOK_GUIDE_CONTEXT_MODEL;
    try {
      const def = resolvePipelineConfig();
      assert.equal(def.preset, "balanced");
      assert.equal(def.model, "gemini-helium");
      assert.equal(def.contextModel, "gemini-helium");
      assert.equal(def.serviceTier, "standard");
      assert.equal(def.thinkingLevel, "low");
      assert.equal(def.recencyEcho, true);
      assert.equal(def.batchMaxChapters, 8);
      assert.equal(def.batchMaxWords, 22_000);
      assert.equal(def.concurrency, 4);
      assert.equal(def.fallbackStandard, false);

      const eco = resolvePipelineConfig({ preset: "eco" });
      assert.equal(eco.model, "gemini-helium");
      assert.equal(eco.serviceTier, "flex");
      assert.equal(eco.recencyEcho, false);
      assert.equal(eco.concurrency, 6);

      const fast = resolvePipelineConfig({ preset: "fast" });
      assert.equal(fast.model, "gemini-helium");
      assert.equal(fast.serviceTier, "standard");
      assert.equal(fast.recencyEcho, true);
      assert.equal(fast.concurrency, 4);

      const flagship = resolvePipelineConfig({ preset: "flagship" });
      assert.equal(flagship.model, "gemini-4-neon");
      assert.equal(flagship.contextModel, "gemini-helium");
      assert.equal(flagship.serviceTier, "flex");
      assert.equal(flagship.thinkingLevel, "medium");
      assert.equal(flagship.recencyEcho, true);

      const overridden = resolvePipelineConfig({
        preset: "balanced",
        serviceTier: "flex",
        recencyEcho: false,
        fallbackStandard: true,
        thinkingLevel: "medium",
      });
      assert.equal(overridden.serviceTier, "flex");
      assert.equal(overridden.recencyEcho, false);
      assert.equal(overridden.fallbackStandard, true);
      assert.equal(overridden.thinkingLevel, "medium");
    } finally {
      if (prevModel !== undefined) process.env.BOOK_GUIDE_MODEL = prevModel;
      if (prevCtx !== undefined) process.env.BOOK_GUIDE_CONTEXT_MODEL = prevCtx;
    }
  });

  it("keeps unified system instruction free of em-dashes and trims dead LLM schema fields", () => {
    assert.equal(SYSTEM_UNIFIED.includes("\u2014"), false);
    assert.ok(SYSTEM_UNIFIED.includes("Never print internal chapter IDs"));
    assert.ok(SYSTEM_UNIFIED.includes("appendix or back-matter section contradicts"));
    assert.ok(SYSTEM_UNIFIED.includes("sequel-coined or series-wide terms"));

    // Intermediate schemas omit TS-derived/dead fields
    assert.equal("color" in BiblePassResponseSchema.shape.themes.element.shape, false);
    const charShape = BiblePassResponseSchema.shape.storyBible.shape.characters.element.shape;
    assert.equal("id" in charShape, false);
    assert.equal("keyRelationships" in charShape, false);
    assert.equal("firstAppearanceChapterId" in charShape, false);
    assert.equal("firstContext" in BiblePassResponseSchema.shape.storyBible.shape.glossary.element.shape, false);
    assert.equal("foreshadowingLedger" in BiblePassResponseSchema.shape, true);
    assert.equal("spoilerIntensity" in OverviewLlmSchema.shape.readOrSkipVerdict.shape, false);
    assert.equal("targetChapterIds" in ChapterBatchItemSchema.shape.foreshadowingAndPayoffs.element.shape, true);
    assert.equal("targetChapterRef" in ChapterBatchItemSchema.shape.foreshadowingAndPayoffs.element.shape, false);
  });

  it("snaps anchor quotes via exact match, normalized match, and token-level LCS (>=0.75 overlap)", () => {
    const prose = `Mara looked down at the salt-stained ledger. \u201cEvery chart in this tower is drawn in disappearing ink,\u201d she muttered while gripping the brass sextant beside the cracked obsidian prism.`;

    // Exact verbatim substring -> verified, not snapped
    const exact = snapAnchorQuote("she muttered while gripping the brass sextant", prose);
    assert.equal(exact.verified, true);
    assert.equal(exact.snapped, false);
    assert.equal(exact.quote, "she muttered while gripping the brass sextant");

    // Punctuation/curly-quote normalized exact token sequence -> snaps to verbatim span
    const norm = snapAnchorQuote("Every chart in this tower is drawn in disappearing ink.", prose);
    assert.equal(norm.verified, true);
    assert.equal(norm.snapped, true);
    assert.equal(norm.quote, "Every chart in this tower is drawn in disappearing ink");
    assert.equal(verifyAnchorQuote("Every chart in this tower is drawn in disappearing ink.", prose), true);

    // Token-level LCS fuzzy match (>= 0.75 overlap: 8/10 tokens match despite 2 swapped words)
    const fuzzy = snapAnchorQuote("Every chart in the tower is drawn in vanishing ink", prose);
    assert.equal(fuzzy.verified, true);
    assert.equal(fuzzy.snapped, true);
    assert.equal(fuzzy.quote, "Every chart in this tower is drawn in disappearing ink");

    // Hallucinated quote -> unverified, untouched
    const bad = snapAnchorQuote("This sentence was completely hallucinated by the model.", prose);
    assert.equal(bad.verified, false);
    assert.equal(bad.snapped, false);
    assert.equal(verifyAnchorQuote("This sentence was completely hallucinated by the model.", prose), false);

    // Too short -> unverified
    const tiny = snapAnchorQuote("salt ledger", prose);
    assert.equal(tiny.verified, false);
    assert.equal(tiny.snapped, false);
  });

  it("sanitizes leaked em-dashes in generated prose without mutating verified verbatim quotes", () => {
    const single = sanitizeEmDashes("Mara\u2014once loyal to the Guild\u2014shatters the lens.");
    assert.equal(single.replacements, 2);
    assert.equal(single.text.includes("\u2014"), false);
    assert.equal(single.text, "Mara, once loyal to the Guild, shatters the lens.");

    const guide = sampleGuide();
    guide.overview.oneLineHook = "A keeper\u2014driven by grief\u2014destroys the beacon.";
    guide.chapters[0]!.analysis = "The Guild promises safety\u2014yet steals memory.";
    guide.chapters[0]!.anchorQuotes[0] = {
      quote: "The glass hummed\u2014loud enough to rattle her teeth.",
      speaker: "Narrator",
      significance: "Foreshadows the fracture\u2014and the storm.",
      verified: true,
      snapped: false,
    };

    const { guide: cleaned, replacements } = sanitizeGuideEmDashes(guide);
    assert.equal(replacements, 4);
    assert.equal(cleaned.overview.oneLineHook.includes("\u2014"), false);
    assert.equal(cleaned.chapters[0]!.analysis.includes("\u2014"), false);
    assert.equal(cleaned.chapters[0]!.anchorQuotes[0]!.significance.includes("\u2014"), false);
    // Verified verbatim quote MUST stay untouched
    assert.equal(cleaned.chapters[0]!.anchorQuotes[0]!.quote, "The glass hummed\u2014loud enough to rattle her teeth.");
  });

  it("estimates post-Jan 12 USD cost accurately across models, tiers, thoughts, and 1.25x Pass 1 write", () => {
    // 110k-word novel on Helium Flex without Recency-Echo (~$0.48-0.49)
    const ecoUsage = {
      totalInputTokens: 1_080_000, // 150k P1 write + 900k cached + 30k plain uncached
      cachedInputTokens: 900_000,
      pass1InputTokens: 150_000,
      totalOutputTokens: 65_000,
      totalThoughtTokens: 10_000, // 75k billed output
    };
    const ecoCost = estimateCostUsd(ecoUsage, "gemini-helium", "flex");
    // 0.15 * (0.75 * 1.25) + 0.03 * 0.75 + 0.90 * 0.0375 + 0.075 * 3.75 = 0.140625 + 0.0225 + 0.03375 + 0.28125 = 0.478125
    assert.ok(Math.abs(ecoCost - 0.4781) < 0.001, `expected ~$0.4781, got $${ecoCost}`);

    // With +150k Recency-Echo tokens (+$0.1125 on Helium Flex -> ~$0.5906)
    const balancedUsage = {
      ...ecoUsage,
      totalInputTokens: ecoUsage.totalInputTokens + 150_000,
    };
    const balancedCost = estimateCostUsd(balancedUsage, "gemini-helium", "flex");
    assert.ok(Math.abs(balancedCost - (ecoCost + 0.1125)) < 0.001, `expected ~$0.5906, got $${balancedCost}`);

    // Standard tier is exactly 2x Flex for Helium
    const fastCost = estimateCostUsd(balancedUsage, "gemini-helium", "standard");
    assert.ok(Math.abs(fastCost - balancedCost * 2) < 0.001, `expected 2x flex ($${(balancedCost * 2).toFixed(4)}), got $${fastCost}`);

    // Neon Flex is 2x Helium Flex
    const neonFlexCost = estimateCostUsd(balancedUsage, "gemini-4-neon", "flex");
    assert.ok(Math.abs(neonFlexCost - balancedCost * 2) < 0.001, `expected 2x helium flex, got $${neonFlexCost}`);
  });

  it("extracts grounded url_citation sources from Pass 3a plain-text annotations", () => {
    const fakeInteraction = {
      steps: [
        {
          type: "model_output",
          content: [
            {
              type: "text",
              text: "Published in 2026.",
              annotations: [
                { type: "url_citation", title: "Reactor Review", url: "https://reactormag.com/review" },
                { type: "url_citation", title: "Duplicate", url: "https://reactormag.com/review" },
                { type: "url_citation", title: "Publisher Page", source: "https://tor.com/book" },
                { type: "url_citation", title: "Invalid", url: "not-a-url" },
              ],
            },
          ],
        },
      ],
    };
    const sources = extractGroundingSources(fakeInteraction);
    assert.deepEqual(sources, [
      { title: "Reactor Review", url: "https://reactormag.com/review" },
      { title: "Publisher Page", url: "https://tor.com/book" },
    ]);
  });
});

describe("book-guide end-to-end rendering and EPUB3 round-trip", () => {
  it("renders LitCharts HTML with clickable foreshadowing links, cost audit bar, and valid EPUB3 with chapter cross-links", async () => {
    const guide = sampleGuide();
    const html = renderGuideHtml(guide);
    assert.ok(html.includes("The Obsidian Lighthouse"));
    assert.ok(html.includes("litcharts-split"));
    assert.ok(html.includes("memory-as-fuel"));
    assert.ok(html.includes("fore-link"), "HTML should include clickable foreshadowing link class");
    assert.ok(html.includes("data-target-chapter-id"), "HTML should render clickable targetChapterIds links");
    assert.ok(html.includes("$0.03"), "HTML audit bar should embed formatted cost");
    assert.ok(html.includes("Foreshadowing &amp; Payoff Ledger"), "HTML Story Bible should render ledger");

    const dossier = buildNotebookLmDossier(guide);
    assert.ok(dossier.includes("# Companion Study Dossier: The Obsidian Lighthouse"));
    assert.ok(dossier.includes("Piranesi"));
    assert.ok(dossier.includes("2. Chapter 2: The Shattered Beam"));
    assert.ok(dossier.includes("Foreshadowing & Payoff Ledger"));

    const epubBuf = await renderGuideEpub(guide);
    const zip = await JSZip.loadAsync(epubBuf);
    assert.equal(await zip.file("mimetype")?.async("string"), "application/epub+zip");
    assert.ok(zip.file("OEBPS/content.opf"));
    assert.ok(zip.file("OEBPS/nav.xhtml"));
    assert.ok(zip.file("OEBPS/toc.ncx"));

    const ch1Xhtml = await zip.file("OEBPS/chap-001.xhtml")?.async("string");
    const ch2Xhtml = await zip.file("OEBPS/chap-002.xhtml")?.async("string");
    const bibleXhtml = await zip.file("OEBPS/story-bible.xhtml")?.async("string");
    assert.ok(ch1Xhtml?.includes('<a href="chap-002.xhtml">2. Chapter 2: The Shattered Beam</a>'));
    assert.ok(ch2Xhtml?.includes('<a href="chap-001.xhtml">1. Chapter 1: The Salt Stair</a>'));
    assert.ok(bibleXhtml?.includes("Foreshadowing &amp; Payoff Ledger"));
    assert.ok(bibleXhtml?.includes('<a href="chap-001.xhtml">1. Chapter 1: The Salt Stair</a>'));

    const dir = await mkdtemp(join(tmpdir(), "book-guide-test-"));
    try {
      const epubPath = join(dir, "guide.epub");
      await writeFile(epubPath, epubBuf);
      const parsed = await parseEpub(epubPath);
      assert.equal(parsed.title, "The Obsidian Lighthouse: In-Depth Study Guide");
      const sel = selectChapters(parsed);
      assert.ok(sel.chapters.length >= 5, `expected >= 5 sections, got ${sel.chapters.length}`);
      assert.ok(sel.chapters.some((c) => c.title.includes("The Salt Stair")));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("merges Calibre _split_N chapters, preserves standalone Part dividers, and filters empty pages and Copyright Notice", async () => {
    const zip = new JSZip();
    zip.file("mimetype", "application/epub+zip", { compression: "STORE" });
    zip.file(
      "META-INF/container.xml",
      `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`,
    );

    const longBody = Array.from({ length: 85 }, (_, i) => `word${i + 1}`).join(" ");
    zip.file("OEBPS/text/part0001.html", `<html><body><h1>Copyright Notice</h1><p>${longBody}</p></body></html>`);
    zip.file("OEBPS/text/part0002_split_000.html", `<html><body><p></p></body></html>`);
    zip.file("OEBPS/text/part0002_split_001.html", `<html><body><p>   </p></body></html>`);
    // Part divider sharing a split stem with a real chapter MUST NOT merge into the chapter
    zip.file("OEBPS/text/part0003_split_000.html", `<html><body><h1>PART ONE: ASHES</h1></body></html>`);
    zip.file("OEBPS/text/part0003_split_001.html", `<html><body><h1>CHAPTER 1</h1><p>${longBody}</p></body></html>`);
    // Normal Calibre split chapter: epigraph (_split_000) + body (_split_001) with bare numeric heading "2"
    zip.file(
      "OEBPS/text/part0004_split_000.html",
      `<html><body><p>The logbook epigraph opens with dread.</p></body></html>`,
    );
    zip.file(
      "OEBPS/text/part0004_split_001.html",
      `<html><body><h1>2</h1><p>Ash fell from the sky. ${longBody}</p></body></html>`,
    );
    // Standalone empty trailing page with "part..." filename
    zip.file("OEBPS/text/part0005.html", `<html><body></body></html>`);

    zip.file(
      "OEBPS/toc.ncx",
      `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head><meta name="dtb:uid" content="calibre-test"/></head>
  <docTitle><text>Calibre Split Test</text></docTitle>
  <navMap>
    <navPoint id="np-1" playOrder="1"><navLabel><text>Copyright Notice</text></navLabel><content src="text/part0001.html"/></navPoint>
    <navPoint id="np-2" playOrder="2"><navLabel><text>PART ONE: ASHES</text></navLabel><content src="text/part0003_split_000.html"/></navPoint>
    <navPoint id="np-3" playOrder="3"><navLabel><text>CHAPTER 1</text></navLabel><content src="text/part0003_split_001.html"/></navPoint>
    <navPoint id="np-4" playOrder="4"><navLabel><text>CHAPTER 2</text></navLabel><content src="text/part0004_split_000.html"/></navPoint>
  </navMap>
</ncx>`,
    );

    zip.file(
      "OEBPS/content.opf",
      `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">calibre-test</dc:identifier>
    <dc:title>Calibre Split Test</dc:title>
    <dc:creator>Test Author</dc:creator>
    <dc:language>en</dc:language>
  </metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="s1" href="text/part0001.html" media-type="application/xhtml+xml"/>
    <item id="s2a" href="text/part0002_split_000.html" media-type="application/xhtml+xml"/>
    <item id="s2b" href="text/part0002_split_001.html" media-type="application/xhtml+xml"/>
    <item id="s3a" href="text/part0003_split_000.html" media-type="application/xhtml+xml"/>
    <item id="s3b" href="text/part0003_split_001.html" media-type="application/xhtml+xml"/>
    <item id="s4a" href="text/part0004_split_000.html" media-type="application/xhtml+xml"/>
    <item id="s4b" href="text/part0004_split_001.html" media-type="application/xhtml+xml"/>
    <item id="s5" href="text/part0005.html" media-type="application/xhtml+xml"/>
  </manifest>
  <spine toc="ncx">
    <itemref idref="s1"/>
    <itemref idref="s2a"/>
    <itemref idref="s2b"/>
    <itemref idref="s3a"/>
    <itemref idref="s3b"/>
    <itemref idref="s4a"/>
    <itemref idref="s4b"/>
    <itemref idref="s5"/>
  </spine>
</package>`,
    );

    const buf = await zip.generateAsync({ type: "nodebuffer" });
    const dir = await mkdtemp(join(tmpdir(), "book-guide-calibre-test-"));
    try {
      const epubPath = join(dir, "calibre.epub");
      await writeFile(epubPath, buf);
      const parsed = await parseEpub(epubPath);
      const sel = selectChapters(parsed);

      assert.equal(sel.chapters.length, 2, `expected 2 clean chapters, got ${sel.chapters.length}`);
      assert.equal(sel.chapters[0]!.title, "CHAPTER 1");
      assert.equal(sel.chapters[0]!.part, "PART ONE: ASHES");
      assert.equal(sel.chapters[1]!.title, "CHAPTER 2");
      assert.equal(sel.chapters[1]!.part, "PART ONE: ASHES");
      assert.ok(sel.chapters[1]!.text.includes("The logbook epigraph opens with dread."));
      assert.ok(sel.chapters[1]!.text.includes("Ash fell from the sky."));

      const copyMatter = parsed.chapters.find((c) => c.title === "Copyright Notice");
      assert.equal(copyMatter?.isMatter, true);
      assert.equal(copyMatter?.matterReason, "copyright");

      const emptyPages = parsed.chapters.filter((c) => c.wordCount === 0);
      assert.ok(emptyPages.length >= 2);
      for (const empty of emptyPages) {
        assert.equal(empty.isMatter, true);
        assert.equal(empty.matterReason, "empty page");
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
