import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import JSZip from "jszip";
import {
  BookGuideSchema,
  validateGuideSubmission,
  type BookGuide,
} from "@marginalia/schema";
import {
  buildReferencePacket,
  extractOpeningEpigraph,
  htmlToCleanText,
  parseEpub,
  selectChapters,
  splitScenes,
} from "../src/epub-parser.ts";
import { partitionActChunks, formatStructuredChapterBlock } from "../src/skeleton-hybrid.ts";
import {
  buildActiveSeriesBrief,
  distillNextSeriesState,
  safePriorAliases,
} from "../src/series-state.ts";
import { WIKI_SERIES_PROFILES, detectWikiProfile } from "../src/wiki/profiles.ts";
import {
  countNgramOverlaps,
  inspectBookCitations,
  pruneSectionsByBookOrder,
  sanitizeWikitext,
} from "../src/wiki/grounder.ts";
import { buildSubterraneanPressCatalogue, validateVisualIdentity } from "../src/visual/identities.ts";
import {
  VisualPromptContractError,
  compilePlatePrompt,
  propertyVisibleInFraming,
  requireVisualPrompt,
  selectLocalAntiGenericRules,
} from "../src/visual/prompt-contract.ts";
import { FakeNb3Provider } from "../src/visual/nb3-provider.ts";
import {
  detectFakeParchmentBorder,
  runVisualBiblePipeline,
  sanitizeMasterPortraitSpec,
  selectStagingMode,
} from "../src/visual/pipeline-visual.ts";
import { CC0_STYLE_PACKS } from "../src/visual/style-packs.ts";
import { extractEpubCharacterAppearances } from "../src/visual/canon-appearance.ts";
import { renderGuideEpub } from "../src/render-epub.ts";
import { computeChapterBudgets } from "../src/pipeline.ts";

describe("Pipeline v2.2: Malazan EPUB parser & Skeleton Hybrid", () => {
  it("classifies Dramatis Personae, Glossary, Book-One poem dividers, maps, CSS scene breaks, and chapter epigraphs", async () => {
    const zip = new JSZip();
    zip.file("mimetype", "application/epub+zip", { compression: "STORE" });
    zip.file(
      "META-INF/container.xml",
      `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`,
    );

    const longProse = Array.from({ length: 120 }, (_, i) => `malazanword${i + 1}`).join(" ");
    const dramatisBody = `<h1>Dramatis Personae</h1><p>THE MALAZAN EMPIRE: Ganoes Paran, Whiskeyjack, Quick Ben, Kalam, Tattersail. ${longProse} ${longProse}</p>`;
    const mapBody = `<html><body><h1>Map of Genabackis</h1><img src="genabackis-map.jpg" alt="Map of Genabackis"/></body></html>`;
    const bookOneDivider = `<html><body><h1>Book One: Pale</h1><blockquote class="epigraph"><p class="verse">Now these ashes have grown cold, we open the old book.</p><p class="verse">These oil-stained pages recount the tales of the Fallen.</p><cite>Opening of the Book of the Fallen</cite></blockquote></body></html>`;
    const ch1Html = `<html><body>
      <h1>Chapter One</h1>
      <blockquote class="epigraph">
        <p class="verse">The Emperor is dead. So too his right hand.</p>
        <cite>Fisher kel Tath</cite>
      </blockquote>
      <p>Scene one opens at Mock's Vane above Malaz City&mdash;smoke drifting over Mouse Quarter. ${longProse}</p>
      <p class="spacebreak">&nbsp;</p>
      <p>Scene two shifts to Itko Kan where Cotillion finds a fisher girl. ${longProse}</p>
      <div class="ornament"><img src="divider.png" alt=""/></div>
      <p>Scene three jumps to the siege lines outside Pale beneath Moon's Spawn. ${longProse}</p>
    </body></html>`;
    const glossaryBody = `<h1>Glossary</h1><p>WARRENS: Pathways of power including Kurald Galain, Meanas, Telas, Rashan, and Omtose Phellack. ${longProse} ${longProse}</p>`;

    zip.file("OEBPS/dp.xhtml", `<html><body>${dramatisBody}</body></html>`);
    zip.file("OEBPS/map.xhtml", mapBody);
    zip.file("OEBPS/book1.xhtml", bookOneDivider);
    zip.file("OEBPS/ch1.xhtml", ch1Html);
    zip.file("OEBPS/glossary.xhtml", `<html><body>${glossaryBody}</body></html>`);

    zip.file(
      "OEBPS/toc.ncx",
      `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head><meta name="dtb:uid" content="malazan-test"/></head>
  <docTitle><text>Gardens of the Moon</text></docTitle>
  <navMap>
    <navPoint id="n1" playOrder="1"><navLabel><text>Dramatis Personae</text></navLabel><content src="dp.xhtml"/></navPoint>
    <navPoint id="n2" playOrder="2"><navLabel><text>Map of Genabackis</text></navLabel><content src="map.xhtml"/></navPoint>
    <navPoint id="n3" playOrder="3"><navLabel><text>Book One: Pale</text></navLabel><content src="book1.xhtml"/></navPoint>
    <navPoint id="n4" playOrder="4"><navLabel><text>Chapter One</text></navLabel><content src="ch1.xhtml"/></navPoint>
    <navPoint id="n5" playOrder="5"><navLabel><text>Glossary</text></navLabel><content src="glossary.xhtml"/></navPoint>
  </navMap>
</ncx>`,
    );

    zip.file(
      "OEBPS/content.opf",
      `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">malazan-test</dc:identifier>
    <dc:title>Gardens of the Moon</dc:title>
    <dc:creator>Steven Erikson</dc:creator>
    <meta name="calibre:series" content="Malazan Book of the Fallen"/>
    <meta name="calibre:series_index" content="1"/>
  </metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="dp" href="dp.xhtml" media-type="application/xhtml+xml"/>
    <item id="map" href="map.xhtml" media-type="application/xhtml+xml"/>
    <item id="b1" href="book1.xhtml" media-type="application/xhtml+xml"/>
    <item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="gl" href="glossary.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine toc="ncx">
    <itemref idref="dp"/><itemref idref="map"/><itemref idref="b1"/><itemref idref="c1"/><itemref idref="gl"/>
  </spine>
</package>`,
    );

    const dir = await mkdtemp(join(tmpdir(), "marginalia-v22-epub-"));
    try {
      const epubPath = join(dir, "gotm.epub");
      await writeFile(epubPath, await zip.generateAsync({ type: "nodebuffer" }));
      const parsed = await parseEpub(epubPath);
      const sel = selectChapters(parsed);

      // Only Chapter One should survive as a narrative chapter
      assert.equal(sel.chapters.length, 1);
      const ch1 = sel.chapters[0]!;
      assert.equal(ch1.title, "Chapter One");
      assert.equal(ch1.part, "Book One: Pale");
      assert.equal(ch1.sceneCount, 3, `expected 3 scenes across CSS/ornament breaks, got ${ch1.sceneCount}`);
      assert.ok(ch1.epigraph !== null);
      assert.equal(ch1.epigraph.attribution, "Fisher kel Tath");
      assert.ok(ch1.text.includes("Malaz City\u2014smoke"), "normalizes &mdash; consistently");

      // Authoritative Reference Packet preserves Dramatis Personae, Glossary, Book Epigraphs, and Map
      const packet = buildReferencePacket(parsed);
      assert.ok(packet.includes("<DRAMATIS_PERSONAE>"));
      assert.ok(packet.includes("Ganoes Paran"));
      assert.ok(packet.includes("<SOURCE_GLOSSARY>"));
      assert.ok(packet.includes("Kurald Galain"));
      assert.ok(packet.includes("<MAPS_LISTED>Map of Genabackis</MAPS_LISTED>"));

      // Structured chapter block exposes <EPIGRAPH> and <SCENE index="k">
      const block = formatStructuredChapterBlock(ch1);
      assert.ok(block.includes('<EPIGRAPH attribution="Fisher kel Tath">'));
      assert.ok(block.includes('<SCENE index="1">'));
      assert.ok(block.includes('<SCENE index="3">'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("partitions 400k-word Malazan epics into Act-aligned chunks and scales mega-chapter budgets", () => {
    const fakeChapters = Array.from({ length: 24 }, (_, idx) => {
      const partIdx = Math.floor(idx / 6) + 1;
      return {
        id: `ch-${String(idx + 1).padStart(3, "0")}`,
        index: idx + 1,
        part: `Book ${partIdx}`,
        title: `Chapter ${idx + 1}`,
        href: `ch${idx + 1}.xhtml`,
        text: "text",
        wordCount: 16_000,
        estimatedTokens: 22_720,
        isMatter: false,
        matterReason: null,
        sectionKind: "narrative" as const,
        sceneCount: 8,
        scenes: Array.from({ length: 8 }, () => "scene"),
        epigraph: null,
      };
    });

    const chunks = partitionActChunks(fakeChapters, 100_000);
    assert.equal(chunks.length, 4);
    assert.equal(chunks[0]!.actLabel, "Book 1");
    assert.equal(chunks[3]!.actLabel, "Book 4");

    const megaBudget = computeChapterBudgets(18_000, 8);
    assert.equal(megaBudget.summaryRange, "~1200w");
    assert.equal(megaBudget.analysisRange, "250-400w (3-4 paragraphs)");
    assert.equal(megaBudget.maxDeltas, 4);
    assert.equal(megaBudget.quoteRange, "2 to 4");
  });

  it("extracts opening epigraphs and preserves CSS scene breaks in htmlToCleanText", () => {
    const html = `<body><h2>Ch 4</h2><div class="epigraph"><p>Blood follows blood.</p><span class="attribution">Anonymous</span></div><p>First scene prose.</p><p class="scenebreak">&nbsp;</p><p>Second scene prose.</p></body>`;
    const ep = extractOpeningEpigraph(html);
    assert.ok(ep);
    assert.equal(ep.attribution, "Anonymous");
    const clean = htmlToCleanText(html);
    const scenes = splitScenes(clean);
    assert.equal(scenes.length, 2);
  });
});

describe("Pipeline v2.2: Multi-Book SeriesPriorState & Spoiler-Safe Wiki Grounding", () => {
  it("enforces strict reading-order spoiler ceiling and reveal-gated aliases on continent hops", () => {
    const prior = {
      schemaVersion: 1 as const,
      seriesSlug: "malazan",
      seriesName: "Malazan Book of the Fallen",
      upToBookIndex: 1,
      includedBooks: [
        {
          index: 1,
          title: "Gardens of the Moon",
          theater: "Genabackis",
          oneParagraphState: "Darujhistan survived the Tyrant; the Bridgeburners went rogue.",
        },
      ],
      entityRegistry: [
        {
          canonicalId: "char:fiddler",
          primaryName: "Fiddler",
          knownAliases: [{ alias: "Strings", firstUsedBook: 4, revealBook: 4 }],
          lastSeenBook: 1,
          lastKnownTheater: "Genabackis",
          status: "alive" as const,
          compactStatusLine: "Bridgeburner sapper sailing to Seven Cities with Kalam, Crokus, and Apsalar.",
        },
        {
          canonicalId: "char:anomander-rake",
          primaryName: "Anomander Rake",
          knownAliases: [],
          lastSeenBook: 1,
          lastKnownTheater: "Genabackis",
          status: "alive" as const,
          compactStatusLine: "Lord of Moon's Spawn, allied temporarily with Darujhistan.",
        },
      ],
      theaterSummaries: [
        { theater: "Genabackis", lastUpdatedBook: 1, summary: "Pale fell; Darujhistan stands." },
      ],
      worldMechanicsCanon: [],
      openThreadsLedger: [],
      updatedAt: new Date().toISOString(),
    };

    // Must throw if Book 1 state is illegally injected into Book 1
    assert.throws(() =>
      buildActiveSeriesBrief(
        prior,
        1,
        {
          title: "Gardens of the Moon",
          author: "Steven Erikson",
          series: { name: "Malazan", index: 1 },
          language: "en",
          publisher: null,
          description: null,
          sourceFilename: "gotm.epub",
          cover: null,
          chapters: [],
          referenceMatter: {
            dramatisPersonaeText: null,
            glossaryText: null,
            appendixTexts: [],
            bookEpigraphs: [],
            mapsListed: [],
          },
          totalWords: 0,
          narrativeWords: 0,
          estimatedNarrativeTokens: 0,
        },
        [],
      ),
    );

    // On Deadhouse Gates (Book 2, Seven Cities), only Fiddler appears (NOT Anomander Rake) and "Strings" alias stays hidden!
    assert.deepEqual(safePriorAliases(prior.entityRegistry[0]!, 2), []);
    assert.deepEqual(safePriorAliases(prior.entityRegistry[0]!, 5), ["Strings"]);

    const brief = buildActiveSeriesBrief(
      prior,
      2,
      {
        title: "Deadhouse Gates",
        author: "Steven Erikson",
        series: { name: "Malazan", index: 2 },
        language: "en",
        publisher: null,
        description: null,
        sourceFilename: "dg.epub",
        cover: null,
        chapters: [],
        referenceMatter: {
          dramatisPersonaeText: "Fiddler, a Malazan sapper in Seven Cities.",
          glossaryText: null,
          appendixTexts: [],
          bookEpigraphs: [],
          mapsListed: [],
        },
        totalWords: 100,
        narrativeWords: 100,
        estimatedNarrativeTokens: 142,
      },
      [],
    );
    assert.deepEqual(brief.matchedEntityIds, ["char:fiddler"]);
    assert.equal(brief.promptBlock.includes("Anomander Rake"), false);
    assert.equal(brief.promptBlock.includes("Strings"), false);
  });

  it("prunes future-book Malazan Wiki sections, strips categories/infobox spoilers, and filters <ref> citations", () => {
    const malazan = WIKI_SERIES_PROFILES.malazan!;
    const detected = detectWikiProfile("Gardens of the Moon", "Malazan Book of the Fallen", "auto");
    assert.equal(detected?.profile.seriesId, "malazan");
    assert.equal(detected?.bookIndex, 1);

    const sections = [
      { index: "1", toclevel: 1, level: "2", line: "Early life" },
      { index: "2", toclevel: 1, level: "2", line: "In <i>Gardens of the Moon</i>" },
      { index: "3", toclevel: 2, level: "3", line: "1163 Burn's Sleep" },
      { index: "4", toclevel: 1, level: "2", line: "In <i>Memories of Ice</i>" },
      { index: "5", toclevel: 2, level: "3", line: "Master of the Deck" },
      { index: "6", toclevel: 1, level: "2", line: "In <i>Forge of the High Mage</i>" },
      { index: "7", toclevel: 1, level: "2", line: "Trivia" },
    ];
    const pruned = pruneSectionsByBookOrder(sections, malazan, 1);
    assert.deepEqual(
      pruned.kept.map((s) => s.index),
      ["1", "2", "3"],
    );
    assert.equal(pruned.droppedCount, 4);

    // Test <ref> sentence filtering, category stripping, infobox allowlist, and secret-alias link masking
    const sampleWikitext = `
{{Infobox Character
| name = Ganoes Paran
| race = Human
| pseudonyms = Jen'isand Rul
| rank = Master of the Deck
}}
Ganoes Paran arrived at Pale as a young noble officer.<ref>[[Gardens of the Moon]], [[GM/1|Chapter 1]]</ref>
Later he became Master of the Deck and defeated Poliel.<ref>[[The Bonehunters]], [[BH/12|Chapter 12]]</ref>
He met [[Ammanas|Shadowthrone]] in a dream.<ref>[[Gardens of the Moon]], [[GM/3|Chapter 3]]</ref>
[[Category:Deck_of_Dragons]]
[[Category:Soletaken]]
`;
    const whitelist = new Set(["ganoes paran", "pale", "shadowthrone"]);
    const sanitized = sanitizeWikitext(sampleWikitext, malazan, 1, whitelist);
    const joined = sanitized.cleanFacts.join(" ");

    assert.ok(joined.includes("young noble officer"));
    assert.equal(joined.includes("Poliel"), false, "future Book 6 ref sentence must be dropped");
    assert.equal(joined.includes("Jen'isand Rul"), false, "spoiler infobox field must be stripped");
    assert.equal(joined.includes("Ammanas"), false, "unwhitelisted secret alias link target must not leak");
    assert.ok(joined.includes("Shadowthrone"));
    assert.equal(sanitized.droppedCategories, 2);
    assert.ok(sanitized.droppedSpoilerRefs >= 1);

    const cite = inspectBookCitations("[[The Bonehunters]], [[BH/2|Chapter 2]]", malazan);
    assert.ok(cite.matchedRanks.includes(6));

    // CC BY-SA 12-word n-gram overlap detector
    const copied = "the malazan seventh army marched south across the dry plains of raraku toward the holy desert";
    assert.equal(countNgramOverlaps(copied, `Background: ${copied} at dusk.`, 12), 1);
    assert.equal(countNgramOverlaps("Completely original literary analysis of Erikson's tragic irony.", copied, 12), 0);
  });
});

describe("Pipeline v2.2: Visual Bible, NB3 Prompt Contract & Illustrated EPUB3", () => {
  it("validates Subterranean Press Visual Identity Catalogue, prompt contract, and runs 5-stage offline NB3 pipeline", async () => {
    const catalogue = buildSubterraneanPressCatalogue({
      bookTitle: "Gardens of the Moon",
      spotPalette: [
        { name: "Darujhistan Indigo", hex: "#1E3A8A", symbolicRole: "Blue gaslight and night rooftops" },
        { name: "Bridgeburner Vermilion", hex: "#C42E20", symbolicRole: "Siege fire and banners" },
      ],
    });
    assert.equal(catalogue.length, 3);
    for (const id of catalogue) {
      assert.deepEqual(validateVisualIdentity(id), []);
    }

    // Prompt contract refuses internal IDs, headings, and wiki links
    assert.throws(() => requireVisualPrompt("Draw ch-004 with [[Anomander Rake]]."), VisualPromptContractError);
    assert.throws(() => requireVisualPrompt("SCENE: A wide battle"), VisualPromptContractError);

    const rules = selectLocalAntiGenericRules(
      [
        {
          id: "r1",
          subjects: ["anomander-rake"],
          genericPitfall: "Generic pale elf",
          positiveInstruction: "Anomander Rake has matte obsidian-black skin and straight silver hair.",
        },
        {
          id: "r2",
          subjects: ["anomander-rake"],
          genericPitfall: "Bad negative phrasing",
          positiveInstruction: "Never draw glowing purple eyes.",
        },
      ],
      ["anomander-rake"],
    );
    assert.equal(rules.length, 1);
    assert.ok(rules[0]!.includes("obsidian-black skin"));

    assert.equal(propertyVisibleInFraming("eyes", "wide"), false);
    assert.equal(propertyVisibleInFraming("eyes", "close-up"), true);

    const compiled = compilePlatePrompt({
      inputs: [
        { role: "style" },
        { role: "reference", label: "Anomander Rake", kind: "character" },
      ],
      identity: catalogue[0]!,
      localRules: rules,
      sceneDescription: "Wide collector painting of Moon's Spawn hovering over the siege of Pale.",
    });
    assert.ok(compiled.includes("Use Image 1 as the master style anchor"));
    assert.ok(compiled.includes("Use Image 2 as a visual reference for Anomander Rake"));
    assert.ok(compiled.includes("zero text"));

    // Run full 5-stage visual pipeline with FakeNb3Provider + test EPUB3 plate embedding
    const sampleGuide: BookGuide = BookGuideSchema.parse({
      schemaVersion: 3,
      meta: {
        title: "Gardens of the Moon",
        author: "Steven Erikson",
        series: { name: "Malazan Book of the Fallen", index: 1 },
        language: "en",
        publisher: "Bantam",
        sourceFilename: "gotm.epub",
        sourceWordCount: 209_000,
        estimatedTokens: 296_780,
        totalChapters: 1,
        model: "gemini-helium",
        contextModel: "gemini-helium",
        pipelineVersion: "v2.2",
        generatedAt: new Date().toISOString(),
      },
      overview: {
        oneLineHook: "An empire bleeds on Genabackis while ascendants play chess with mortal soldiers.",
        executiveSummary: "Summary paragraph with full spoilers.",
        readOrSkipVerdict: {
          readFullBookIf: ["You love in-media-res military fantasy."],
          guideIsEnoughIf: ["You want a clear refresher before Deadhouse Gates."],
          pacingAndTone: "Dense, tactile, and unsentimental.",
          spoilerIntensity: "full-spoilers",
        },
        plotArc: [{ stage: "Siege of Pale", chapterRange: "Ch 1", summary: "Pale falls under Moon's Spawn." }],
        keyTakeaways: ["Power always draws power."],
      },
      themes: [
        {
          id: "convergence",
          name: "Power Draws Power",
          color: "#c42e20",
          shortSummary: "Ascendants and empires collide inevitably.",
          deepEssay: "Across Genabackis, every hidden faction converges on Darujhistan.",
          keySymbolsOrMotifs: ["Moon's Spawn", "Deck of Dragons"],
        },
      ],
      storyBible: {
        settingOverview: "Genabackis is locked in imperial conquest.",
        characters: [
          {
            id: "anomander-rake",
            name: "Anomander Rake",
            aliases: ["Son of Darkness"],
            role: "major",
            affiliations: ["Tiste Andii"],
            arcSummary: "Defends Pale and then Darujhistan from imperial domination.",
            motivations: "Keep his people purposeful.",
            spoilerFate: "Defeats the Galayn Lord and preserves Darujhistan.",
            tier: "core",
            dramatisGroup: "Tiste Andii",
            isPovCharacter: false,
          },
        ],
        factions: [{ name: "Bridgeburners", goals: "Survive imperial betrayals.", keyMembers: ["Whiskeyjack"], conflicts: "High Command" }],
        mechanicsAndRules: [
          {
            name: "Kurald Galain",
            category: "magic",
            parentSystem: "Elder Warrens",
            howItWorks: "Elder Warren of Darkness wielded by Tiste Andii.",
            limitationsAndCosts: "Ancient grief and elemental weight.",
            plotSignificance: "Powers Moon's Spawn against the Malazan Cadre.",
          },
        ],
        glossary: [{ term: "Warren", definition: "A realm and conduit of sorcerous power.", fromSourceGlossary: true }],
        timeline: [{ eraOrChapter: "1163 BS", event: "Siege of Pale", significance: "Opening military disaster." }],
        foreshadowingLedger: [],
      },
      chapters: [
        {
          chapterId: "ch-001",
          index: 1,
          part: "Book One: Pale",
          title: "Chapter One",
          wordCount: 9_400,
          povCharacters: ["Ganoes Paran"],
          setting: "Malaz City and Itko Kan",
          oneLineBeat: "Paran resolves to become a soldier as Cotillion possesses a fisher girl.",
          summary: "Paran watches Mouse Quarter burn and vows to join the imperial army.",
          analysis: "Erikson opens in media res to disorient the reader deliberately.",
          themeIds: ["convergence"],
          foreshadowingAndPayoffs: [],
          worldbuildingDelta: ["The Deck of Dragons predicts ascendant convergence."],
          characterShifts: [{ character: "Ganoes Paran", shift: "Commits to leaving noble comfort for imperial service." }],
          anchorQuotes: [
            {
              quote: "Now these ashes have grown cold, we open the old book.",
              speaker: "Narrator",
              significance: "Frames the entire ten-book tragedy as remembrance.",
              verified: true,
            },
          ],
          epigraph: {
            attribution: "Fisher kel Tath",
            excerpt: "The Emperor is dead. So too his right hand.",
            thematicMeaning: "Signals the rot at the heart of Laseen's regime.",
            verified: true,
          },
          scenes: [
            { sceneIndex: 1, povCharacter: "Ganoes Paran", setting: "Mock's Vane", beatSummary: "Paran meets Whiskeyjack." },
            { sceneIndex: 2, povCharacter: "Rigga", setting: "Itko Kan", beatSummary: "Cotillion arrives in blood." },
          ],
        },
      ],
      externalContext: {
        publicationHistory: "Published in 1999 by Bantam UK.",
        authorContext: "Steven Erikson's debut epic fantasy.",
        genreAndLiteraryLineage: "Post-Black Company military dark fantasy.",
        historicalAndCulturalContext: "Shaped by Erikson's background in archaeology and anthropology.",
        criticalReception: "Notorious for throwing readers straight into the deep end.",
        comparableWorks: [],
        sources: [],
      },
      verification: {
        expectedChapters: 1,
        coveredChapters: 1,
        missingChapterIds: [],
        totalQuotes: 1,
        verifiedQuotes: 1,
        warnings: [],
        usage: {
          totalInputTokens: 1000,
          cachedInputTokens: 0,
          totalOutputTokens: 500,
          totalThoughtTokens: 100,
          apiCalls: 1,
          durationSec: 1.2,
          architecture: "single-context",
        },
      },
    });

    const dir = await mkdtemp(join(tmpdir(), "marginalia-v22-visual-"));
    try {
      const fakeNb3 = new FakeNb3Provider();
      const vis = await runVisualBiblePipeline(sampleGuide, {
        mode: "curated",
        outDir: dir,
        bookSlug: "gardens-of-the-moon",
        imageProvider: fakeNb3,
        skipDecisionQa: true,
      });
      assert.ok(vis !== null);
      assert.equal(vis.pausedAtMastersCheckpoint, false);
      assert.ok(vis.visualBible.totalPlatesGenerated >= 3);
      assert.equal(vis.visualBible.stylePack?.id, "dark-romantic-oil");
      assert.equal(vis.visualBible.stylePack?.works.length, 3);
      assert.ok(vis.chapterPlatesById["ch-001"]);
      assert.equal(vis.chapterPlatesById["ch-001"]?.stagingMode, "notan-twostage");
      // Verify Turn 1 Notan (store=true) chained into Turn 2 Oil (previousInteractionId)
      const turn2Call = fakeNb3.calls.find((c) => Boolean(c.previousInteractionId));
      assert.ok(turn2Call, "notan-twostage must chain Turn 2 via previousInteractionId");
      assert.ok(turn2Call.prompt.includes("Full-bleed oil painting"), "Turn 2 enforces full-bleed oil contract");

      // Verify v2.3 Hybrid Router, Portrait Sanitizer, Style Packs, and Border Detector
      assert.equal(Object.keys(CC0_STYLE_PACKS).length, 4);
      assert.equal(
        selectStagingMode({
          kind: "scene",
          cameraAndFraming: "medium",
          visualInstant: "Two officers argue quietly inside a candlelit tent.",
          depictedCharacterIds: ["c1", "c2"],
        }),
        "single-pass",
      );
      assert.equal(
        selectStagingMode({
          kind: "scene",
          cameraAndFraming: "wide",
          visualInstant: "The siege of Pale burns beneath the floating fortress.",
          depictedCharacterIds: ["c1"],
        }),
        "notan-twostage",
      );
      const cleanedPortrait = sanitizeMasterPortraitSpec(
        "Full-length character study of Paran, neutral slate backdrop, directional oil-painterly rim light.",
      );
      assert.equal(/full-length|rim light|neutral slate/i.test(cleanedPortrait), false);

      // Verify v2.4 EPUB appearance extraction & canon-design role formatting
      const epubApps = extractEpubCharacterAppearances(
        [
          {
            isMatter: false,
            text: "Anomander Rake's skin was jet-black and his mane flowed silver. He stood close to seven feet tall with sharp features and vertical-pupiled eyes.",
          },
        ],
        ["Anomander Rake"],
      );
      assert.ok((epubApps.get("Anomander Rake")?.[0] ?? "").includes("jet-black"));
      const designPrompt = compilePlatePrompt({
        inputs: [
          { role: "style-macro", focus: "oil brushwork", exclude: "ruins" },
          { role: "canon-design", label: "Anomander Rake" },
        ],
        identity: catalogue[0]!,
        fullBleedOil: true,
        sceneDescription: "Anomander Rake standing on a basalt parapet.",
      });
      assert.ok(designPrompt.includes("solely as a canon character design reference for Anomander Rake"));
      assert.ok(designPrompt.includes("completely discard Image 2's digital rendering style"));

      // Verify sharp Fake Parchment Border Detector catches a bright cream frame around a dark painting
      const sharpMod = (await import("sharp")) as unknown as { default: typeof import("sharp") };
      const darkCenter = await sharpMod.default({
        create: { width: 160, height: 160, channels: 3, background: { r: 35, g: 30, b: 25 } },
      })
        .extend({ top: 20, bottom: 20, left: 20, right: 20, background: { r: 240, g: 234, b: 220 } })
        .png()
        .toBuffer();
      const borderTestPath = join(dir, "fake-border-test.png");
      await writeFile(borderTestPath, darkCenter);
      const borderHit = await detectFakeParchmentBorder(borderTestPath);
      assert.equal(borderHit.hasFakeBorder, true, `expected fake border hit, got ${JSON.stringify(borderHit)}`);

      const fullBleedDark = await sharpMod.default({
        create: { width: 200, height: 200, channels: 3, background: { r: 45, g: 38, b: 32 } },
      })
        .png()
        .toBuffer();
      const cleanTestPath = join(dir, "full-bleed-test.png");
      await writeFile(cleanTestPath, fullBleedDark);
      const cleanHit = await detectFakeParchmentBorder(cleanTestPath);
      assert.equal(cleanHit.hasFakeBorder, false, `expected clean full-bleed, got ${JSON.stringify(cleanHit)}`);

      const sheetHtml = await readFile(vis.contactSheetPath, "utf8");
      assert.ok(sheetHtml.includes("Visual Bible Contact Sheet: Gardens of the Moon"));
      assert.ok(sheetHtml.includes("Dark Romantic &amp; Chiaroscuro Oil"));

      // Attach Visual Bible + Chapter Plate -> validate v3 schema -> render illustrated EPUB3!
      const illustratedGuide: BookGuide = BookGuideSchema.parse({
        ...sampleGuide,
        visualBible: vis.visualBible,
        chapters: sampleGuide.chapters.map((ch) =>
          vis.chapterPlatesById[ch.chapterId] ? { ...ch, plate: vis.chapterPlatesById[ch.chapterId] } : ch,
        ),
      });
      const gate = validateGuideSubmission(illustratedGuide);
      assert.equal(gate.ok, true, `validation errors: ${gate.errors.join("; ")}`);
      assert.equal(gate.stats.emDashCount, 0);

      // Verify Pass 5 Series State Distillation captures the master plate for sequel continuity
      const seriesState = distillNextSeriesState(illustratedGuide, {
        seriesSlug: "malazan",
        seriesName: "Malazan Book of the Fallen",
        bookIndex: 1,
        theater: "Genabackis",
      });
      assert.equal(seriesState.upToBookIndex, 1);
      assert.ok(seriesState.entityRegistry[0]?.masterPlateAssetKey);

      const epubBuf = await renderGuideEpub(illustratedGuide, { platesDir: join(dir, "plates") });
      const epubZip = await JSZip.loadAsync(epubBuf);
      const chHtml = await epubZip.file("OEBPS/chap-001.xhtml")?.async("string");
      assert.ok(chHtml && chHtml.includes("Plate I"), "EPUB3 chapter includes embedded plate figure");
      assert.ok(chHtml && chHtml.includes("Scene-by-Scene Breakdown"), "EPUB3 includes multi-POV scenes");
      assert.ok(chHtml && chHtml.includes("Epigraph note:"), "EPUB3 includes epigraph analysis");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
