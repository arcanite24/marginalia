import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import JSZip from "jszip";
import type { BookGuide, ChapterGuide, Theme } from "./schema.ts";

export interface RenderEpubOptions {
  /** Optional local directory containing rendered plates (expects `<basename(einkAssetKey)>` files). */
  platesDir?: string;
  /** Skip embedding chapter plates even when present (produces ultra-light text-only EPUB3). */
  textOnly?: boolean;
}

function xmlEsc(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function toParagraphs(text: string): string {
  return String(text ?? "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${xmlEsc(p).replace(/\n/g, "<br/>")}</p>`)
    .join("\n");
}

function xhtmlDoc(title: string, body: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en">
<head>
  <meta charset="utf-8"/>
  <title>${xmlEsc(title)}</title>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
${body}
</body>
</html>
`;
}

/** E-ink optimized stylesheet for Bigme B7 Pro, Book's Story, KOReader, and Apple Books. */
const EPUB_CSS = `body {
  font-family: Georgia, "Palatino Linotype", serif;
  line-height: 1.55;
  margin: 0.8em 1em;
  color: #111111;
}
h1, h2, h3, h4 {
  font-family: -apple-system, "Helvetica Neue", Arial, sans-serif;
  line-height: 1.25;
  page-break-after: avoid;
}
h1 { font-size: 1.65em; margin: 0 0 0.35em 0; border-bottom: 2px solid #222222; padding-bottom: 0.25em; }
h2 { font-size: 1.25em; margin: 1.3em 0 0.45em 0; }
h3 { font-size: 1.05em; margin: 1em 0 0.35em 0; }
p { margin: 0 0 0.75em 0; text-align: left; }
ul, ol { margin: 0.35em 0 0.85em 1.2em; padding: 0; }
li { margin-bottom: 0.35em; }
.eyebrow {
  font-family: -apple-system, Arial, sans-serif;
  font-size: 0.78em;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  font-weight: bold;
  margin-bottom: 0.3em;
}
.hook { font-style: italic; font-size: 1.08em; margin: 0.4em 0 0.9em 0; }
.meta {
  font-family: -apple-system, Arial, sans-serif;
  font-size: 0.85em;
  border-top: 1px solid #666666;
  border-bottom: 1px solid #666666;
  padding: 0.45em 0;
  margin: 0.5em 0 1em 0;
}
.beat {
  font-weight: bold;
  font-size: 1.02em;
  border-left: 4px solid #111111;
  padding: 0.35em 0 0.35em 0.75em;
  margin: 0.6em 0 1em 0;
}
.callout {
  border-left: 3px solid #222222;
  border-top: 1px solid #999999;
  border-bottom: 1px solid #999999;
  padding: 0.6em 0.8em;
  margin: 1em 0;
}
.callout-title {
  font-family: -apple-system, Arial, sans-serif;
  font-size: 0.82em;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  font-weight: bold;
  margin: 0 0 0.45em 0;
}
blockquote {
  border-left: 3px solid #444444;
  margin: 0.75em 0 0.75em 0.4em;
  padding: 0.2em 0 0.2em 0.75em;
  font-style: italic;
}
.quote-src {
  font-family: -apple-system, Arial, sans-serif;
  font-style: normal;
  font-size: 0.82em;
  margin-top: 0.25em;
}
.cover-wrap { text-align: center; margin-top: 1.5em; }
.cover-wrap img { max-width: 90%; max-height: 85vh; }
.plate-fig { margin: 0.9em 0 1.2em 0; text-align: center; page-break-inside: avoid; }
.plate-fig img { max-width: 100%; height: auto; border: 1px solid #222222; }
.plate-cap { font-family: -apple-system, Arial, sans-serif; font-size: 0.82em; color: #333333; margin-top: 0.4em; text-align: left; }
.epigraph-box { border-left: 2px solid #555555; padding: 0.35em 0.8em; margin: 0.7em 0 1em 0; font-style: italic; }
.scene-list { margin: 0.4em 0 1em 1.2em; }
`;

interface SpineDoc {
  id: string;
  href: string;
  title: string;
  content: string;
}

function parseCoverDataUrl(dataUrl: string | null | undefined): { bytes: Buffer; mime: string; ext: string } | null {
  if (!dataUrl) return null;
  const m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl);
  if (!m) return null;
  const mime = m[1]!.toLowerCase();
  const ext = mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg";
  return { bytes: Buffer.from(m[2]!, "base64"), mime, ext };
}

interface ChapterLinkTarget {
  href: string;
  label: string;
}

function renderEpubChapterLinks(
  chapterIds: string[],
  fallbackRef: string | undefined,
  chapterHrefById: Map<string, ChapterLinkTarget>,
): string {
  if (chapterIds.length > 0) {
    return chapterIds
      .map((id) => {
        const target = chapterHrefById.get(id);
        return target
          ? `<a href="${xmlEsc(target.href)}">${xmlEsc(target.label)}</a>`
          : xmlEsc(id);
      })
      .join(", ");
  }
  return fallbackRef ? xmlEsc(fallbackRef) : "";
}

function renderChapterXhtml(
  ch: ChapterGuide,
  themeMap: Map<string, Theme>,
  chapterHrefById: Map<string, ChapterLinkTarget>,
  embeddedPlateHref?: string,
): string {
  const themeNames = ch.themeIds.map((id) => themeMap.get(id)?.name).filter(Boolean) as string[];
  const parts: string[] = [];

  if (ch.part) parts.push(`<div class="eyebrow">${xmlEsc(ch.part)}</div>`);
  parts.push(`<h1>${ch.index}. ${xmlEsc(ch.title)}</h1>`);
  parts.push(
    `<div class="meta"><strong>POV:</strong> ${xmlEsc(ch.povCharacters.join(", ") || "Narrator")} &#183; <strong>Setting:</strong> ${xmlEsc(ch.setting)}${themeNames.length ? ` &#183; <strong>Themes:</strong> ${xmlEsc(themeNames.join(", "))}` : ""}</div>`,
  );

  if (embeddedPlateHref && ch.plate) {
    parts.push(
      `<figure class="plate-fig"><img src="${xmlEsc(embeddedPlateHref)}" alt="${xmlEsc(ch.plate.caption)}"/><figcaption class="plate-cap"><strong>${xmlEsc(ch.plate.plateNumber)}.</strong> ${xmlEsc(ch.plate.caption)}</figcaption></figure>`,
    );
  }

  if (ch.epigraph) {
    parts.push(
      `<div class="epigraph-box">${ch.epigraph.excerpt ? `<p>"${xmlEsc(ch.epigraph.excerpt)}"</p>` : ""}${ch.epigraph.attribution ? `<div class="quote-src">${xmlEsc(ch.epigraph.attribution)}</div>` : ""}<div class="quote-src"><strong>Epigraph note:</strong> ${xmlEsc(ch.epigraph.thematicMeaning)}</div></div>`,
    );
  }

  parts.push(`<div class="beat">${xmlEsc(ch.oneLineBeat)}</div>`);

  parts.push(`<h2>Plot &amp; POV Summary</h2>`);
  parts.push(toParagraphs(ch.summary));

  if (ch.scenes && ch.scenes.length > 1) {
    parts.push(`<h3>Scene-by-Scene Breakdown</h3><ol class="scene-list">`);
    for (const sc of ch.scenes) {
      parts.push(
        `<li><strong>${xmlEsc(sc.povCharacter)}</strong> (${xmlEsc(sc.setting)}): ${xmlEsc(sc.beatSummary)}</li>`,
      );
    }
    parts.push(`</ol>`);
  }

  parts.push(`<div class="callout"><div class="callout-title">Literary Analysis &amp; Whole-Book Hindsight</div>`);
  parts.push(toParagraphs(ch.analysis));
  parts.push(`</div>`);

  if (ch.foreshadowingAndPayoffs.length) {
    parts.push(`<h3>Foreshadowing, Payoffs &amp; Clues</h3><ul>`);
    for (const f of ch.foreshadowingAndPayoffs) {
      const links = renderEpubChapterLinks(f.targetChapterIds, f.targetChapterRef, chapterHrefById);
      parts.push(
        `<li><strong>[${xmlEsc(f.type.toUpperCase())}]</strong> ${xmlEsc(f.detail)}${links ? ` <em>(Connects to: ${links})</em>` : ""}</li>`,
      );
    }
    parts.push(`</ul>`);
  }

  if (ch.characterShifts.length) {
    parts.push(`<h3>Character Shifts</h3><ul>`);
    for (const s of ch.characterShifts) {
      parts.push(`<li><strong>${xmlEsc(s.character)}:</strong> ${xmlEsc(s.shift)}</li>`);
    }
    parts.push(`</ul>`);
  }

  if (ch.worldbuildingDelta.length) {
    parts.push(`<h3>Worldbuilding &amp; Lore Introduced</h3><ul>`);
    for (const w of ch.worldbuildingDelta) {
      parts.push(`<li>${xmlEsc(w)}</li>`);
    }
    parts.push(`</ul>`);
  }

  if (ch.anchorQuotes.length) {
    parts.push(`<h3>Anchor Quotes</h3>`);
    for (const q of ch.anchorQuotes) {
      parts.push(
        `<blockquote><p>"${xmlEsc(q.quote)}"</p><div class="quote-src"><strong>${xmlEsc(q.speaker || "Narrator")}</strong>: ${xmlEsc(q.significance)}</div></blockquote>`,
      );
    }
  }

  return xhtmlDoc(`${ch.index}. ${ch.title}`, parts.join("\n"));
}

/**
 * Exports a canonical BookGuide into a valid, e-ink-friendly EPUB3 archive (with EPUB2 NCX fallback).
 */
export async function renderGuideEpub(guide: BookGuide, opts: RenderEpubOptions = {}): Promise<Buffer> {
  const zip = new JSZip();
  const bookUuid = `urn:uuid:${randomUUID()}`;
  const guideTitle = `${guide.meta.title}: In-Depth Study Guide`;
  const modifiedIso = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const themeMap = new Map(guide.themes.map((t) => [t.id, t]));
  const chapterHrefById = new Map<string, ChapterLinkTarget>(
    guide.chapters.map((ch) => {
      const id = `chap-${String(ch.index).padStart(3, "0")}`;
      return [ch.chapterId, { href: `${id}.xhtml`, label: `${ch.index}. ${ch.title}` }];
    }),
  );
  const cover = parseCoverDataUrl(guide.meta.coverDataUrl);
  const embeddedImages: Array<{ id: string; href: string; mediaType: string }> = [];

  // EPUB spec requires uncompressed mimetype as the very first entry.
  zip.file("mimetype", "application/epub+zip", { compression: "STORE" });
  zip.file(
    "META-INF/container.xml",
    `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`,
  );

  zip.file("OEBPS/style.css", EPUB_CSS);
  if (cover) {
    zip.file(`OEBPS/cover.${cover.ext}`, cover.bytes);
  }

  const docs: SpineDoc[] = [];

  if (cover) {
    docs.push({
      id: "cover-page",
      href: "cover.xhtml",
      title: "Cover",
      content: xhtmlDoc(
        "Cover",
        `<div class="cover-wrap"><img src="cover.${cover.ext}" alt="${xmlEsc(guideTitle)}"/></div>`,
      ),
    });
  }

  // Overview document
  const seriesText = guide.meta.series
    ? `${guide.meta.series.name}${guide.meta.series.index !== null ? ` (#${guide.meta.series.index})` : ""}`
    : null;
  const ovBody = [
    `<div class="eyebrow">Full-Spoiler In-Depth Study Guide${seriesText ? ` &#183; ${xmlEsc(seriesText)}` : ""}</div>`,
    `<h1>${xmlEsc(guide.meta.title)}</h1>`,
    `<div class="meta"><strong>Original Author:</strong> ${xmlEsc(guide.meta.author)} &#183; <strong>Chapters Covered:</strong> ${guide.chapters.length} &#183; <strong>Source Length:</strong> ${guide.meta.sourceWordCount.toLocaleString()} words</div>`,
    `<p class="hook">${xmlEsc(guide.overview.oneLineHook)}</p>`,
    `<h2>Executive Summary</h2>`,
    toParagraphs(guide.overview.executiveSummary),
    `<div class="callout"><div class="callout-title">Read the Full Book If...</div><ul>${guide.overview.readOrSkipVerdict.readFullBookIf.map((x) => `<li>${xmlEsc(x)}</li>`).join("")}</ul></div>`,
    `<div class="callout"><div class="callout-title">This Guide Is Enough If...</div><ul>${guide.overview.readOrSkipVerdict.guideIsEnoughIf.map((x) => `<li>${xmlEsc(x)}</li>`).join("")}</ul></div>`,
    `<h3>Pacing &amp; Tone</h3><p>${xmlEsc(guide.overview.readOrSkipVerdict.pacingAndTone)}</p>`,
    `<h2>Structural Plot Arc</h2>`,
    ...guide.overview.plotArc.map(
      (a) => `<h3>${xmlEsc(a.stage)} (${xmlEsc(a.chapterRange)})</h3><p>${xmlEsc(a.summary)}</p>`,
    ),
    `<h2>Key Analytical Takeaways</h2><ul>${guide.overview.keyTakeaways.map((x) => `<li>${xmlEsc(x)}</li>`).join("")}</ul>`,
  ].join("\n");
  docs.push({ id: "overview", href: "overview.xhtml", title: "Overview & Verdict", content: xhtmlDoc("Overview", ovBody) });

  // Themes document
  const themesBody = [
    `<h1>Major Themes &amp; Motifs</h1>`,
    ...guide.themes.map((t) => {
      const chs = guide.chapters.filter((c) => c.themeIds.includes(t.id)).map((c) => `${c.index}. ${c.title}`);
      return [
        `<h2>${xmlEsc(t.name)}</h2>`,
        `<p><strong>${xmlEsc(t.shortSummary)}</strong></p>`,
        toParagraphs(t.deepEssay),
        t.keySymbolsOrMotifs.length ? `<p><strong>Key Motifs:</strong> ${xmlEsc(t.keySymbolsOrMotifs.join(", "))}</p>` : "",
        chs.length ? `<p><strong>Key Chapters:</strong> ${xmlEsc(chs.join("; "))}</p>` : "",
      ].join("\n");
    }),
  ].join("\n");
  docs.push({ id: "themes", href: "themes.xhtml", title: "Major Themes", content: xhtmlDoc("Major Themes", themesBody) });

  // Story Bible document
  const b = guide.storyBible;
  const bibleBody = [
    `<h1>Story Bible &amp; Worldbuilding</h1>`,
    `<h2>Setting Overview</h2>`,
    toParagraphs(b.settingOverview),
    `<h2>Character Dossiers</h2>`,
    ...b.characters.map((c) =>
      [
        `<h3>${xmlEsc(c.name)} (${xmlEsc(c.role)})</h3>`,
        c.aliases.length ? `<p><em>Also known as: ${xmlEsc(c.aliases.join(", "))}</em></p>` : "",
        c.affiliations.length ? `<p><strong>Affiliations:</strong> ${xmlEsc(c.affiliations.join(", "))}</p>` : "",
        `<p>${xmlEsc(c.arcSummary)}</p>`,
        `<p><strong>Motivations:</strong> ${xmlEsc(c.motivations)}</p>`,
        `<p><strong>Spoiler Fate:</strong> ${xmlEsc(c.spoilerFate)}</p>`,
      ].join("\n"),
    ),
    b.mechanicsAndRules.length
      ? `<h2>World Mechanics &amp; Rules</h2>` +
        b.mechanicsAndRules
          .map(
            (m) =>
              `<h3>${xmlEsc(m.name)} (${xmlEsc(m.category)})</h3><p>${xmlEsc(m.howItWorks)}</p><p><strong>Limitations &amp; Costs:</strong> ${xmlEsc(m.limitationsAndCosts)}</p><p><strong>Plot Significance:</strong> ${xmlEsc(m.plotSignificance)}</p>`,
          )
          .join("\n")
      : "",
    b.factions.length
      ? `<h2>Factions &amp; Powers</h2>` +
        b.factions
          .map(
            (f) =>
              `<h3>${xmlEsc(f.name)}</h3><p><strong>Goals:</strong> ${xmlEsc(f.goals)}</p><p><strong>Conflicts:</strong> ${xmlEsc(f.conflicts)}</p>${f.keyMembers.length ? `<p><strong>Key Members:</strong> ${xmlEsc(f.keyMembers.join(", "))}</p>` : ""}`,
          )
          .join("\n")
      : "",
    b.timeline.length
      ? `<h2>Chronological Timeline</h2><ul>${b.timeline.map((t) => `<li><strong>${xmlEsc(t.eraOrChapter)}:</strong> ${xmlEsc(t.event)} (${xmlEsc(t.significance)})</li>`).join("")}</ul>`
      : "",
    b.glossary.length
      ? `<h2>Glossary</h2><ul>${b.glossary.map((g) => `<li><strong>${xmlEsc(g.term)}:</strong> ${xmlEsc(g.definition)}</li>`).join("")}</ul>`
      : "",
    b.foreshadowingLedger.length
      ? `<h2>Foreshadowing &amp; Payoff Ledger</h2><ul>${b.foreshadowingLedger
          .map((entry) => {
            const setup = chapterHrefById.get(entry.setupChapterId);
            const payoff = chapterHrefById.get(entry.payoffChapterId);
            const setupHtml = setup
              ? `<a href="${xmlEsc(setup.href)}">${xmlEsc(setup.label)}</a>`
              : xmlEsc(entry.setupChapterId);
            const payoffHtml = payoff
              ? `<a href="${xmlEsc(payoff.href)}">${xmlEsc(payoff.label)}</a>`
              : xmlEsc(entry.payoffChapterId);
            return `<li><strong>[${xmlEsc(entry.type.toUpperCase())}]</strong> ${setupHtml} &#8594; ${payoffHtml}: ${xmlEsc(entry.summary)}</li>`;
          })
          .join("")}</ul>`
      : "",
  ].join("\n");
  docs.push({ id: "bible", href: "story-bible.xhtml", title: "Story Bible & Worldbuilding", content: xhtmlDoc("Story Bible", bibleBody) });

  // Individual chapter XHTML files (embedding optional e-ink grayscale plates when available locally)
  for (const ch of guide.chapters) {
    const id = `chap-${String(ch.index).padStart(3, "0")}`;
    let plateHref: string | undefined;
    if (!opts.textOnly && opts.platesDir && ch.plate) {
      const key = ch.plate.einkAssetKey ?? ch.plate.webAssetKey;
      const fname = basename(key);
      try {
        const bytes = await readFile(join(opts.platesDir, fname));
        plateHref = `plates/${fname}`;
        const mediaType = fname.endsWith(".png")
          ? "image/png"
          : fname.endsWith(".webp")
            ? "image/webp"
            : "image/jpeg";
        zip.file(`OEBPS/${plateHref}`, bytes);
        embeddedImages.push({ id: `img-${id}`, href: plateHref, mediaType });
      } catch {
        // Plate file not present locally; render text cleanly without broken image link
      }
    }
    docs.push({
      id,
      href: `${id}.xhtml`,
      title: `${ch.index}. ${ch.title}`,
      content: renderChapterXhtml(ch, themeMap, chapterHrefById, plateHref),
    });
  }

  // External Context document
  const ctx = guide.externalContext;
  const ctxBody = [
    `<h1>External Literary, Historical &amp; Genre Context</h1>`,
    `<h2>Publication History</h2>`,
    toParagraphs(ctx.publicationHistory),
    `<h2>Author &amp; Universe Context</h2>`,
    toParagraphs(ctx.authorContext),
    `<h2>Genre &amp; Literary Lineage</h2>`,
    toParagraphs(ctx.genreAndLiteraryLineage),
    `<h2>Historical &amp; Cultural Context</h2>`,
    toParagraphs(ctx.historicalAndCulturalContext),
    `<h2>Critical Reception</h2>`,
    toParagraphs(ctx.criticalReception),
    ctx.comparableWorks.length
      ? `<h2>Comparable Works</h2><ul>${ctx.comparableWorks.map((w) => `<li><strong>${xmlEsc(w.title)}</strong> by ${xmlEsc(w.author)}: ${xmlEsc(w.connection)}</li>`).join("")}</ul>`
      : "",
  ].join("\n");
  docs.push({
    id: "context",
    href: "external-context.xhtml",
    title: "External Literary & Genre Context",
    content: xhtmlDoc("External Context", ctxBody),
  });

  for (const d of docs) {
    zip.file(`OEBPS/${d.href}`, d.content);
  }

  // EPUB3 Navigation document
  const navItems = docs
    .filter((d) => d.id !== "cover-page")
    .map((d) => `      <li><a href="${xmlEsc(d.href)}">${xmlEsc(d.title)}</a></li>`)
    .join("\n");
  zip.file(
    "OEBPS/nav.xhtml",
    `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en">
<head>
  <meta charset="utf-8"/>
  <title>Table of Contents</title>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>Table of Contents</h1>
    <ol>
${navItems}
    </ol>
  </nav>
</body>
</html>
`,
  );

  // EPUB2 NCX fallback for maximum reader compatibility
  const ncxPoints = docs
    .filter((d) => d.id !== "cover-page")
    .map(
      (d, idx) => `    <navPoint id="np-${idx + 1}" playOrder="${idx + 1}">
      <navLabel><text>${xmlEsc(d.title)}</text></navLabel>
      <content src="${xmlEsc(d.href)}"/>
    </navPoint>`,
    )
    .join("\n");
  zip.file(
    "OEBPS/toc.ncx",
    `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${xmlEsc(bookUuid)}"/>
    <meta name="dtb:depth" content="1"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle><text>${xmlEsc(guideTitle)}</text></docTitle>
  <navMap>
${ncxPoints}
  </navMap>
</ncx>
`,
  );

  // OPF Package document
  const manifestItems = [
    `    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`,
    `    <item id="css" href="style.css" media-type="text/css"/>`,
    ...(cover
      ? [`    <item id="cover-image" href="cover.${cover.ext}" media-type="${xmlEsc(cover.mime)}" properties="cover-image"/>`]
      : []),
    ...embeddedImages.map(
      (img) => `    <item id="${xmlEsc(img.id)}" href="${xmlEsc(img.href)}" media-type="${xmlEsc(img.mediaType)}"/>`,
    ),
    ...docs.map((d) => `    <item id="${xmlEsc(d.id)}" href="${xmlEsc(d.href)}" media-type="application/xhtml+xml"/>`),
  ].join("\n");

  const spineItems = docs.map((d) => `    <itemref idref="${xmlEsc(d.id)}"/>`).join("\n");

  zip.file(
    "OEBPS/content.opf",
    `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${xmlEsc(bookUuid)}</dc:identifier>
    <dc:title>${xmlEsc(guideTitle)}</dc:title>
    <dc:creator>${xmlEsc(guide.meta.author)} (Study Guide)</dc:creator>
    <dc:language>${xmlEsc(guide.meta.language || "en")}</dc:language>
    <meta property="dcterms:modified">${modifiedIso}</meta>
    ${cover ? `<meta name="cover" content="cover-image"/>` : ""}
  </metadata>
  <manifest>
${manifestItems}
  </manifest>
  <spine toc="ncx">
${spineItems}
  </spine>
</package>
`,
  );

  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 9 } });
}
