import { readFile } from "node:fs/promises";
import { basename, posix } from "node:path";
import { XMLParser } from "fast-xml-parser";
import JSZip from "jszip";

export interface ParsedChapter {
  id: string;
  index: number;
  part: string | null;
  title: string;
  href: string;
  text: string;
  wordCount: number;
  estimatedTokens: number;
  isMatter: boolean;
  matterReason: string | null;
}

export interface ParsedBook {
  title: string;
  author: string;
  series: { name: string; index: number | null } | null;
  language: string | null;
  publisher: string | null;
  description: string | null;
  sourceFilename: string;
  cover: { bytes: Uint8Array; mimeType: string } | null;
  chapters: ParsedChapter[];
  totalWords: number;
  narrativeWords: number;
  estimatedNarrativeTokens: number;
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  removeNSPrefix: true,
  trimValues: true,
  parseAttributeValue: false,
});

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function textOf(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node).trim();
  if (!node || typeof node !== "object") return "";
  const rec = node as Record<string, unknown>;
  if (typeof rec["#text"] === "string" || typeof rec["#text"] === "number") {
    return String(rec["#text"]).trim();
  }
  const parts: string[] = [];
  for (const [k, v] of Object.entries(rec)) {
    if (k.startsWith("@_")) continue;
    const t = textOf(v);
    if (t) parts.push(t);
  }
  return parts.join(" ").trim();
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&mdash;/gi, " -- ")
    .replace(/&ndash;/gi, "-")
    .replace(/&hellip;/gi, "...")
    .replace(/&lsquo;|&rsquo;/gi, "'")
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    });
}

export function htmlToCleanText(html: string): string {
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  const body = bodyMatch ? bodyMatch[1]! : html;

  const cleaned = body
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*(p|div|li|h[1-6]|blockquote|section|article|tr|dd|dt)\s*>/gi, "\n\n")
    .replace(/<\s*hr\b[^>]*>/gi, "\n\n* * *\n\n")
    .replace(/<[^>]+>/g, "");

  return decodeEntities(cleaned)
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractFirstHeading(html: string): string | null {
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  const body = bodyMatch ? bodyMatch[1]! : html;
  const hMatch = /<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(body);
  if (!hMatch) return null;
  const clean = decodeEntities(hMatch[1]!.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
  return clean.length > 0 && clean.length <= 160 ? clean : null;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function normalizeZipPath(baseDir: string, href: string): string {
  const decoded = decodeURIComponent(href.split("#")[0] ?? "");
  const joined = baseDir ? posix.join(baseDir, decoded) : decoded;
  return posix.normalize(joined).replace(/^\/+/, "");
}

interface TocEntry {
  title: string;
  path: string;
  fragment: string | null;
  part: string | null;
}

function parseNcxToc(ncxXml: string, ncxDir: string): TocEntry[] {
  const doc = xmlParser.parse(ncxXml) as Record<string, unknown>;
  const ncx = (doc.ncx ?? doc) as Record<string, unknown>;
  const navMap = ncx.navMap as Record<string, unknown> | undefined;
  if (!navMap) return [];

  const entries: TocEntry[] = [];
  function walk(points: unknown, currentPart: string | null) {
    for (const raw of asArray(points)) {
      if (!raw || typeof raw !== "object") continue;
      const np = raw as Record<string, unknown>;
      const label = textOf((np.navLabel as Record<string, unknown> | undefined)?.text ?? np.navLabel);
      const src = String((np.content as Record<string, unknown> | undefined)?.["@_src"] ?? "");
      const children = asArray(np.navPoint);
      if (src) {
        const [rawHref, fragment] = src.split("#");
        entries.push({
          title: label || "Untitled",
          path: normalizeZipPath(ncxDir, rawHref ?? ""),
          fragment: fragment ?? null,
          part: currentPart,
        });
      }
      if (children.length > 0) {
        walk(children, label || currentPart);
      }
    }
  }

  walk(navMap.navPoint, null);
  return entries;
}

function parseNavXhtmlToc(navHtml: string, navDir: string): TocEntry[] {
  // Isolate <nav ... epub:type="toc" ...> or first <nav>
  const tocNavMatch =
    /<nav\b[^>]*epub:type=["'][^"']*\btoc\b[^"']*["'][^>]*>([\s\S]*?)<\/nav>/i.exec(navHtml) ??
    /<nav\b[^>]*>([\s\S]*?)<\/nav>/i.exec(navHtml);
  if (!tocNavMatch) return [];
  const navBody = tocNavMatch[1]!;

  // Lightweight stack parser for nested <ol> / <li> / <a>|<span>
  const entries: TocEntry[] = [];
  const tokenRe = /<(\/?)(ol|li|a|span)\b([^>]*)>|([^<]+)/gi;
  const partStack: string[] = [];
  let inLi = false;
  let currentHref: string | null = null;
  let currentLabel = "";
  let capturingAnchor = false;
  let capturingSpan = false;
  let liLabel = "";

  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(navBody)) !== null) {
    const [, slash, tagRaw, attrs = "", text] = match;
    if (text !== undefined) {
      if (capturingAnchor) currentLabel += text;
      else if (capturingSpan) liLabel += text;
      continue;
    }
    const tag = (tagRaw ?? "").toLowerCase();
    const isClose = slash === "/";

    if (tag === "li" && !isClose) {
      inLi = true;
      currentHref = null;
      currentLabel = "";
      liLabel = "";
    } else if (tag === "a" && !isClose && inLi) {
      const hrefMatch = /href=["']([^"']+)["']/i.exec(attrs);
      currentHref = hrefMatch ? hrefMatch[1]! : null;
      currentLabel = "";
      capturingAnchor = true;
    } else if (tag === "a" && isClose && capturingAnchor) {
      capturingAnchor = false;
      const cleanLabel = decodeEntities(currentLabel).replace(/\s+/g, " ").trim();
      liLabel = cleanLabel || liLabel;
      if (currentHref) {
        const [rawHref, fragment] = currentHref.split("#");
        entries.push({
          title: cleanLabel || "Untitled",
          path: normalizeZipPath(navDir, rawHref ?? ""),
          fragment: fragment ?? null,
          part: partStack.length > 0 ? partStack[partStack.length - 1]! : null,
        });
      }
    } else if (tag === "span" && !isClose && inLi && !capturingAnchor) {
      capturingSpan = true;
    } else if (tag === "span" && isClose && capturingSpan) {
      capturingSpan = false;
      liLabel = decodeEntities(liLabel).replace(/\s+/g, " ").trim();
    } else if (tag === "ol" && !isClose) {
      if (liLabel) partStack.push(liLabel);
      else partStack.push("");
    } else if (tag === "ol" && isClose) {
      partStack.pop();
    } else if (tag === "li" && isClose) {
      inLi = false;
    }
  }
  return entries.map((e) => ({ ...e, part: e.part || null }));
}

const MATTER_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /^(cover|front\s*cover|back\s*cover)$/i, reason: "cover" },
  { re: /^(half\s*)?title(\s*page)?$/i, reason: "title page" },
  { re: /^copyright(\s+(page|notice|information|info|statement))?$/i, reason: "copyright" },
  { re: /^(table\s+of\s+)?contents$|^toc$/i, reason: "table of contents" },
  { re: /^dedication$/i, reason: "dedication" },
  { re: /^acknowledg(e)?ments?$/i, reason: "acknowledgments" },
  { re: /^about\s+the\s+author/i, reason: "about the author" },
  { re: /^also\s+by\b|^other\s+books\s+by\b|^books\s+by\b/i, reason: "bibliography/promo" },
  { re: /^colophon$/i, reason: "colophon" },
  { re: /^(illustration|illustrations|map|maps|frontispiece|artwork|list\s+of\s+illustrations)$/i, reason: "illustration/map" },
  { re: /^(sneak\s+peek|preview|excerpt\s+from|teaser|newsletter|sign\s+up|advertisement|praise\s+for)/i, reason: "promotional/preview" },
  { re: /^(credits|permissions|imprint|legal|publisher'?s?\s+note)$/i, reason: "legal/credits" },
];

const MATTER_HREF_RE = /(?:^|\/)(cover|cubierta|title|titulo|portada|halftitle|copyright|copy|info|sinopsis|toc|nav|contents|dedication|dedicatoria|epigraph|ack|acknowledg|about|author|autor|alsoby|promo|colophon|adcard|praise|excerpt|frontmatter|backmatter)[._\-\d]*\.x?html?$/i;

function classifyMatter(title: string, href: string, wordCount: number): { isMatter: boolean; reason: string | null } {
  const cleanTitle = title.trim();
  for (const { re, reason } of MATTER_PATTERNS) {
    if (re.test(cleanTitle)) return { isMatter: true, reason };
  }
  if (wordCount === 0) {
    return { isMatter: true, reason: "empty page" };
  }
  if (MATTER_HREF_RE.test(href) && wordCount < 900) {
    return { isMatter: true, reason: "front/back matter filename" };
  }
  if (wordCount < 60 && !/^(prologue|epilogue|interlude|chapter|part|book|act|letter|appendix)/i.test(cleanTitle)) {
    return { isMatter: true, reason: "short non-narrative page (<60 words)" };
  }
  return { isMatter: false, reason: null };
}

function calibreSplitStem(filePath: string): string | null {
  const m = /^(.*)_split_\d+\.x?html?$/i.exec(filePath);
  return m ? m[1]!.toLowerCase() : null;
}

function isPartDividerHeading(title: string, wordCount: number): boolean {
  return wordCount < 60 && /^(part|book|act|section)\b/i.test(title.trim());
}

function scoreSplitTitle(title: string, fromToc: boolean): number {
  const t = title.trim();
  if (!t) return -200;
  let score = 0;
  if (/\.(x?html?|xml)$/i.test(t)) score -= 100;
  if (/^\d+$|^[ivxlcdm]+$/i.test(t)) score -= 20;
  if (/^(prologue|epilogue|interlude|chapter|part|book|act|section|appendix|ars\s+arcanum)\b/i.test(t)) {
    score += 40;
  }
  if (fromToc) score += 20;
  score += Math.min(t.length, 40) / 100;
  return score;
}

function pickBestSplitTitle(candidates: Array<{ title: string; fromToc: boolean }>): string {
  let best = candidates[0]!;
  let bestScore = scoreSplitTitle(best.title, best.fromToc);
  for (let i = 1; i < candidates.length; i++) {
    const cur = candidates[i]!;
    const curScore = scoreSplitTitle(cur.title, cur.fromToc);
    if (curScore > bestScore) {
      best = cur;
      bestScore = curScore;
    }
  }
  return best.title;
}

/** Splits an HTML file at anchor IDs when multiple TOC entries share a single XHTML file. */
function splitHtmlByAnchors(html: string, entries: TocEntry[]): Array<{ entry: TocEntry; html: string }> {
  if (entries.length <= 1) {
    return entries.map((entry) => ({ entry, html }));
  }

  const positions: Array<{ entry: TocEntry; pos: number }> = [];
  for (const entry of entries) {
    if (!entry.fragment) {
      positions.push({ entry, pos: 0 });
      continue;
    }
    const escaped = entry.fragment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?:id|name)=["']${escaped}["']`, "i");
    const m = re.exec(html);
    if (m) {
      const tagStart = html.lastIndexOf("<", m.index);
      positions.push({ entry, pos: tagStart >= 0 ? tagStart : m.index });
    }
  }

  if (positions.length <= 1) {
    return [{ entry: entries[0]!, html }];
  }

  positions.sort((a, b) => a.pos - b.pos);
  const out: Array<{ entry: TocEntry; html: string }> = [];
  for (let i = 0; i < positions.length; i++) {
    const cur = positions[i]!;
    const nextPos = i + 1 < positions.length ? positions[i + 1]!.pos : html.length;
    out.push({ entry: cur.entry, html: html.slice(cur.pos, nextPos) });
  }
  return out;
}

export async function parseEpub(filePath: string): Promise<ParsedBook> {
  const buf = await readFile(filePath);
  const zip = await JSZip.loadAsync(buf);

  const containerEntry = zip.file("META-INF/container.xml");
  if (!containerEntry) {
    throw new Error(`Invalid EPUB (missing META-INF/container.xml): ${filePath}`);
  }
  const containerDoc = xmlParser.parse(await containerEntry.async("string")) as Record<string, unknown>;
  const rootfiles = asArray(
    ((containerDoc.container as Record<string, unknown> | undefined)?.rootfiles as Record<string, unknown> | undefined)
      ?.rootfile,
  );
  const opfPath = String((rootfiles[0] as Record<string, unknown> | undefined)?.["@_full-path"] ?? "");
  if (!opfPath) throw new Error(`Invalid EPUB (missing OPF rootfile): ${filePath}`);

  const opfEntry = zip.file(opfPath);
  if (!opfEntry) throw new Error(`Invalid EPUB (OPF file not found at ${opfPath})`);
  const opfDir = posix.dirname(opfPath) === "." ? "" : posix.dirname(opfPath);
  const opfDoc = xmlParser.parse(await opfEntry.async("string")) as Record<string, unknown>;
  const pkg = (opfDoc.package ?? opfDoc) as Record<string, unknown>;

  // --- Metadata ---
  const meta = (pkg.metadata ?? {}) as Record<string, unknown>;
  const title = textOf(asArray(meta.title)[0]) || basename(filePath, ".epub");
  const authors = asArray(meta.creator).map(textOf).filter(Boolean);
  const author = authors.join(", ") || "Unknown Author";
  const language = textOf(asArray(meta.language)[0]) || null;
  const publisher = textOf(asArray(meta.publisher)[0]) || null;
  const description = textOf(asArray(meta.description)[0]) || null;

  let seriesName: string | null = null;
  let seriesIndex: number | null = null;
  let coverMetaId: string | null = null;
  for (const m of asArray(meta.meta)) {
    if (!m || typeof m !== "object") continue;
    const rec = m as Record<string, unknown>;
    const name = String(rec["@_name"] ?? rec["@_property"] ?? "").toLowerCase();
    const content = String(rec["@_content"] ?? textOf(rec) ?? "").trim();
    if (name === "calibre:series" || name === "belongs-to-collection") {
      if (content) seriesName = content;
    } else if (name === "calibre:series_index" || name === "group-position") {
      const n = Number(content);
      if (Number.isFinite(n)) seriesIndex = n;
    } else if (name === "cover" && content) {
      coverMetaId = content;
    }
  }

  // --- Manifest & Spine ---
  const manifestList = asArray((pkg.manifest as Record<string, unknown> | undefined)?.item);
  const manifest = new Map<string, { id: string; href: string; path: string; mediaType: string; properties: string }>();
  for (const raw of manifestList) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const id = String(item["@_id"] ?? "");
    const href = String(item["@_href"] ?? "");
    if (!id || !href) continue;
    manifest.set(id, {
      id,
      href,
      path: normalizeZipPath(opfDir, href),
      mediaType: String(item["@_media-type"] ?? ""),
      properties: String(item["@_properties"] ?? ""),
    });
  }

  // Cover extraction
  let cover: { bytes: Uint8Array; mimeType: string } | null = null;
  const coverItem =
    [...manifest.values()].find((m) => m.properties.split(/\s+/).includes("cover-image")) ??
    (coverMetaId ? manifest.get(coverMetaId) : undefined) ??
    [...manifest.values()].find((m) => /cover/i.test(m.id) && m.mediaType.startsWith("image/"));
  if (coverItem) {
    const coverFile = zip.file(coverItem.path);
    if (coverFile) {
      cover = {
        bytes: await coverFile.async("uint8array"),
        mimeType: coverItem.mediaType || "image/jpeg",
      };
    }
  }

  // --- TOC extraction (prefer EPUB3 nav, fall back to NCX) ---
  let tocEntries: TocEntry[] = [];
  const navItem = [...manifest.values()].find((m) => m.properties.split(/\s+/).includes("nav"));
  if (navItem) {
    const navFile = zip.file(navItem.path);
    if (navFile) {
      const navDir = posix.dirname(navItem.path) === "." ? "" : posix.dirname(navItem.path);
      tocEntries = parseNavXhtmlToc(await navFile.async("string"), navDir);
    }
  }
  if (tocEntries.length === 0) {
    const ncxItem = [...manifest.values()].find((m) => m.mediaType === "application/x-dtbncx+xml");
    if (ncxItem) {
      const ncxFile = zip.file(ncxItem.path);
      if (ncxFile) {
        const ncxDir = posix.dirname(ncxItem.path) === "." ? "" : posix.dirname(ncxItem.path);
        tocEntries = parseNcxToc(await ncxFile.async("string"), ncxDir);
      }
    }
  }

  const tocByPath = new Map<string, TocEntry[]>();
  for (const entry of tocEntries) {
    const list = tocByPath.get(entry.path);
    if (list) list.push(entry);
    else tocByPath.set(entry.path, [entry]);
  }

  // --- Walk spine in reading order, then merge consecutive Calibre _split_N chapters ---
  interface RawSpineSection {
    path: string;
    href: string;
    title: string;
    titleCandidates: Array<{ title: string; fromToc: boolean }>;
    tocPart: string | null;
    text: string;
    wordCount: number;
    multiAnchor: boolean;
  }

  const spineItems = asArray((pkg.spine as Record<string, unknown> | undefined)?.itemref);
  const rawSections: RawSpineSection[] = [];

  for (const rawRef of spineItems) {
    if (!rawRef || typeof rawRef !== "object") continue;
    const idref = String((rawRef as Record<string, unknown>)["@_idref"] ?? "");
    const item = manifest.get(idref);
    if (!item) continue;
    if (item.properties.split(/\s+/).includes("nav")) continue;
    const zf = zip.file(item.path);
    if (!zf) continue;

    const rawHtml = await zf.async("string");
    const matchingToc = tocByPath.get(item.path) ?? [];

    if (matchingToc.length > 1) {
      const splits = splitHtmlByAnchors(rawHtml, matchingToc);
      for (const { entry, html } of splits) {
        const text = htmlToCleanText(html);
        rawSections.push({
          path: item.path,
          href: entry.fragment ? `${item.path}#${entry.fragment}` : item.path,
          title: entry.title,
          titleCandidates: [{ title: entry.title, fromToc: true }],
          tocPart: entry.part,
          text,
          wordCount: countWords(text),
          multiAnchor: true,
        });
      }
    } else {
      const tocEntry = matchingToc[0];
      const text = htmlToCleanText(rawHtml);
      const heading = extractFirstHeading(rawHtml);
      const titleCandidate = tocEntry?.title || heading || basename(item.path);
      const titleCandidates: Array<{ title: string; fromToc: boolean }> = [];
      if (tocEntry?.title) titleCandidates.push({ title: tocEntry.title, fromToc: true });
      if (heading && heading !== tocEntry?.title) titleCandidates.push({ title: heading, fromToc: false });
      if (titleCandidates.length === 0) titleCandidates.push({ title: basename(item.path), fromToc: false });

      rawSections.push({
        path: item.path,
        href: item.path,
        title: titleCandidate,
        titleCandidates,
        tocPart: tocEntry?.part ?? null,
        text,
        wordCount: countWords(text),
        multiAnchor: false,
      });
    }
  }

  // Merge consecutive Calibre split files sharing the same `_split_\d+` stem before matter classification.
  const mergedSections: RawSpineSection[] = [];
  for (const cur of rawSections) {
    const prev = mergedSections[mergedSections.length - 1];
    const prevStem = prev && !prev.multiAnchor ? calibreSplitStem(prev.path) : null;
    const curStem = !cur.multiAnchor ? calibreSplitStem(cur.path) : null;

    const prevIsStandalonePartDivider =
      prev !== undefined &&
      isPartDividerHeading(prev.title, prev.wordCount) &&
      (cur.wordCount >= 60 || /^(chapter|prologue|epilogue|interlude)\b/i.test(cur.title.trim()));

    if (prev && prevStem && curStem && prevStem === curStem && !prevIsStandalonePartDivider) {
      const combinedText = [prev.text, cur.text].filter(Boolean).join("\n\n");
      const combinedCandidates = [...prev.titleCandidates, ...cur.titleCandidates];
      prev.text = combinedText;
      prev.wordCount = countWords(combinedText);
      prev.titleCandidates = combinedCandidates;
      prev.title = pickBestSplitTitle(combinedCandidates);
      prev.tocPart = prev.tocPart ?? cur.tocPart;
      continue;
    }

    mergedSections.push({ ...cur, titleCandidates: [...cur.titleCandidates] });
  }

  const chapters: ParsedChapter[] = [];
  let runningPart: string | null = null;
  let seq = 0;

  for (const sec of mergedSections) {
    if (sec.tocPart) runningPart = sec.tocPart;
    // Treat standalone Part title divider pages as setting runningPart rather than full chapters.
    const isPartDivider = !sec.multiAnchor && isPartDividerHeading(sec.title, sec.wordCount);
    if (isPartDivider) {
      runningPart = sec.title;
    }
    const { isMatter, reason } = isPartDivider
      ? { isMatter: true, reason: "part divider page" }
      : classifyMatter(sec.title, sec.path, sec.wordCount);
    seq++;
    chapters.push({
      id: `ch-${String(seq).padStart(3, "0")}`,
      index: seq,
      part: isPartDivider ? null : (sec.tocPart ?? runningPart),
      title: sec.title,
      href: sec.href,
      text: sec.text,
      wordCount: sec.wordCount,
      estimatedTokens: Math.ceil(sec.wordCount * 1.35),
      isMatter,
      matterReason: reason,
    });
  }

  const totalWords = chapters.reduce((acc, c) => acc + c.wordCount, 0);
  const narrativeWords = chapters.filter((c) => !c.isMatter).reduce((acc, c) => acc + c.wordCount, 0);

  return {
    title,
    author,
    series: seriesName ? { name: seriesName, index: seriesIndex } : null,
    language,
    publisher,
    description,
    sourceFilename: basename(filePath),
    cover,
    chapters,
    totalWords,
    narrativeWords,
    estimatedNarrativeTokens: Math.ceil(narrativeWords * 1.35),
  };
}

export interface ChapterSelection {
  chapters: ParsedChapter[];
  label: string;
}

/** Filters parsed chapters by matter flag, part name substring, or 1-based narrative range (e.g. "1-12"). */
export function selectChapters(
  book: ParsedBook,
  opts: { includeMatter?: boolean; part?: string; range?: string } = {},
): ChapterSelection {
  let list = opts.includeMatter ? [...book.chapters] : book.chapters.filter((c) => !c.isMatter);
  const parts: string[] = [];

  if (opts.part) {
    const needle = opts.part.toLowerCase();
    list = list.filter((c) => (c.part ?? "").toLowerCase().includes(needle) || c.title.toLowerCase().includes(needle));
    parts.push(`part~"${opts.part}"`);
  }

  if (opts.range) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(opts.range.trim());
    if (!m) throw new Error(`Invalid chapter range "${opts.range}". Expected e.g. "1-10" or "5".`);
    const start = Number(m[1]);
    const end = m[2] ? Number(m[2]) : start;
    list = list.slice(Math.max(0, start - 1), end);
    parts.push(`chapters ${start}-${end}`);
  }

  // Re-number sequentially for the selected slice while preserving stable IDs.
  const selected = list.map((c, i) => ({ ...c, index: i + 1 }));
  return {
    chapters: selected,
    label: parts.length ? parts.join(", ") : "all narrative chapters",
  };
}
