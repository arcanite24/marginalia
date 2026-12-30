import { readFile } from "node:fs/promises";
import { basename, posix } from "node:path";
import { XMLParser } from "fast-xml-parser";
import JSZip from "jszip";

export const SFF_TOKENS_PER_WORD = 1.42;

export type SectionKind =
  | "narrative"
  | "dramatis_personae"
  | "glossary"
  | "appendix"
  | "epigraph_page"
  | "map"
  | "part_divider"
  | "front_back_matter";

export interface ExtractedEpigraph {
  text: string;
  attribution: string | null;
}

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
  sectionKind: SectionKind;
  sceneCount: number;
  scenes: string[];
  epigraph: ExtractedEpigraph | null;
}

export interface ParsedReferenceMatter {
  dramatisPersonaeText: string | null;
  glossaryText: string | null;
  appendixTexts: Array<{ title: string; text: string }>;
  bookEpigraphs: Array<{ title: string; text: string }>;
  mapsListed: string[];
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
  referenceMatter: ParsedReferenceMatter;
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
    .replace(/&mdash;|&#8212;|&#x2014;/gi, "\u2014")
    .replace(/&ndash;|&#8211;|&#x2013;/gi, "-")
    .replace(/&hellip;|&#8230;/gi, "...")
    .replace(/&lsquo;|&rsquo;|&#8216;|&#8217;/gi, "'")
    .replace(/&ldquo;|&rdquo;|&#8220;|&#8221;/gi, '"')
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    });
}

const SCENE_BREAK_MARKER = "\n\n* * *\n\n";

/**
 * Converts chapter XHTML to clean plain text while preserving mid-chapter POV scene breaks
 * (including `<hr>`, CSS spacer/ornament paragraphs, empty `&nbsp;` breaks, and ornament images).
 */
export function htmlToCleanText(html: string): string {
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  const body = bodyMatch ? bodyMatch[1]! : html;

  const cleaned = body
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    // Explicit scene-break divs/paragraphs (CSS class-based, ornament images, underscore rules, or &nbsp; spacers)
    .replace(
      /<(p|div)\b[^>]*class=["'][^"']*\b(spacebreak|scenebreak|scene-break|ornament|asterism|section-break|break|sep|divider|tx1-break)\b[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi,
      SCENE_BREAK_MARKER,
    )
    .replace(
      /<(p|div)\b[^>]*>\s*(?:&nbsp;|&#160;|\*\s*\*\s*\*|\u2022\s*\u2022\s*\u2022|\u2766|\u2042|_{3,}|-{3,}|<img\b[^>]*\/?>)\s*<\/\1>/gi,
      SCENE_BREAK_MARKER,
    )
    // Tor/Macmillan scene-break paragraph convention: `<p class="noindent3">` after prior body text
    .replace(/(<\/p>\s*)(?=<p\b[^>]*class=["'][^"']*\bnoindent3\b[^"']*["'][^>]*>)/gi, `$1${SCENE_BREAK_MARKER}`)
    .replace(/<\s*hr\b[^>]*>/gi, SCENE_BREAK_MARKER)
    .replace(/<\s*br\s*\/?>/gi, "\n")
    // Keep verse lines tight rather than turning every poem line into a blank-line paragraph
    .replace(/<\/\s*(p|div)\s*>(?=\s*<(?:p|div)\b[^>]*class=["'][^"']*\b(?:verse|poem|line|epigraph|poetry|stanza)\b)/gi, "\n")
    .replace(/<\/\s*(p|div|li|h[1-6]|blockquote|section|article|tr|dd|dt)\s*>/gi, "\n\n")
    .replace(/<[^>]+>/g, "");

  return decodeEntities(cleaned)
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    // Collapse duplicate adjacent scene-break markers
    .replace(/(?:\n*\* \* \*\n*){2,}/g, SCENE_BREAK_MARKER)
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .replace(/^(?:\* \* \*\s*)+/, "")
    .replace(/(?:\s*\* \* \*)+$/, "")
    .trim();
}

/**
 * Extracts a chapter-opening epigraph block (common in Malazan, Dune, Mistborn, Stormlight)
 * when explicitly marked in HTML (`blockquote`, `class="epigraph"`, `class="verse"`, or `<cite>`).
 */
export function extractOpeningEpigraph(html: string): ExtractedEpigraph | null {
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  const body = (bodyMatch ? bodyMatch[1]! : html)
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "");

  const headWindow = body.slice(0, 4500);
  const epMatch =
    /<(blockquote|div|section)\b[^>]*class=["'][^"']*\b(epigraph|epig|poem|verse|chapter-epigraph|quote-head)\b[^"']*["'][^>]*>([\s\S]*?)<\/\1>/i.exec(
      headWindow,
    ) ??
    /<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/i.exec(headWindow);

  if (epMatch) {
    const fullMatchIdx = epMatch.index;
    const beforeHtml = headWindow.slice(0, fullMatchIdx);
    const prefixNoHeadings = beforeHtml.replace(/<h[1-6]\b[\s\S]*?<\/h[1-6]>/gi, "");
    const prefixWords = countWords(htmlToCleanText(prefixNoHeadings));
    if (prefixWords <= 45) {
      const innerHtml = epMatch[3] ?? epMatch[1] ?? "";
      let attribution: string | null = null;
      const citeMatch =
        /<cite\b[^>]*>([\s\S]*?)<\/cite>/i.exec(innerHtml) ??
        /<(?:p|div|span)\b[^>]*class=["'][^"']*\b(attribution|attrib|attribute|source|author|epigraph-source|epig-src|right)\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:p|div|span)>/i.exec(
          innerHtml,
        );
      let bodyPart = innerHtml;
      if (citeMatch) {
        attribution = decodeEntities((citeMatch[2] ?? citeMatch[1] ?? "").replace(/<[^>]+>/g, " "))
          .replace(/\s+/g, " ")
          .trim();
        bodyPart = innerHtml.replace(citeMatch[0], "");
      }

      const epText = htmlToCleanText(bodyPart);
      const wc = countWords(epText);
      if (wc >= 2 && wc <= 450) {
        return { text: epText, attribution: attribution || null };
      }
    }
  }

  // Tor/Macmillan epigraph pattern: consecutive `<p class="blockquote...">` lines optionally followed by `<p class="attribute">`
  const torEpMatch =
    /((?:<p\b[^>]*class=["'][^"']*\bblockquote[a-z0-9_-]*\b[^"']*["'][^>]*>[\s\S]*?<\/p>\s*)+)(<p\b[^>]*class=["'][^"']*\battribute\b[^"']*["'][^>]*>[\s\S]*?<\/p>)?/i.exec(
      headWindow,
    );
  if (torEpMatch) {
    const prefixNoHeadings = headWindow.slice(0, torEpMatch.index).replace(/<h[1-6]\b[\s\S]*?<\/h[1-6]>/gi, "");
    if (countWords(htmlToCleanText(prefixNoHeadings)) <= 35) {
      const epText = htmlToCleanText(torEpMatch[1]!);
      const attrText = torEpMatch[2] ? htmlToCleanText(torEpMatch[2]).replace(/\n+/g, " / ") : null;
      const wc = countWords(epText);
      if (wc >= 2 && wc <= 450) {
        return { text: epText, attribution: attrText || null };
      }
    }
  }

  return null;
}

/** Splits cleaned chapter text into individual POV/scene segments along `* * *` markers. */
export function splitScenes(text: string): string[] {
  const raw = text
    .split(/\n\s*\*\s*\*\s*\*\s*\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return raw.length > 0 ? raw : text.trim() ? [text.trim()] : [];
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
  const tocNavMatch =
    /<nav\b[^>]*epub:type=["'][^"']*\btoc\b[^"']*["'][^>]*>([\s\S]*?)<\/nav>/i.exec(navHtml) ??
    /<nav\b[^>]*>([\s\S]*?)<\/nav>/i.exec(navHtml);
  if (!tocNavMatch) return [];
  const navBody = tocNavMatch[1]!;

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

const MATTER_PATTERNS: Array<{ re: RegExp; reason: string; kind: SectionKind }> = [
  { re: /^(cover|front\s*cover|back\s*cover)$/i, reason: "cover", kind: "front_back_matter" },
  { re: /^(half\s*)?title(\s*page)?$/i, reason: "title page", kind: "front_back_matter" },
  { re: /^copyright(\s+(page|notice|information|info|statement))?$/i, reason: "copyright", kind: "front_back_matter" },
  { re: /^(table\s+of\s+)?contents$|^toc$/i, reason: "table of contents", kind: "front_back_matter" },
  { re: /^dedication$/i, reason: "dedication", kind: "front_back_matter" },
  { re: /^acknowledg(e)?ments?$/i, reason: "acknowledgments", kind: "front_back_matter" },
  { re: /^about\s+the\s+author/i, reason: "about the author", kind: "front_back_matter" },
  { re: /^also\s+by\b|^other\s+books\s+by\b|^books\s+by\b/i, reason: "bibliography/promo", kind: "front_back_matter" },
  { re: /^colophon$/i, reason: "colophon", kind: "front_back_matter" },
  {
    re: /^(dramatis\s+personae|cast\s+of\s+characters|list\s+of\s+characters|characters)$/i,
    reason: "dramatis personae (reference packet)",
    kind: "dramatis_personae",
  },
  {
    re: /^(glossary|glossary\s+of\s+terms|lexicon|terminology|pronunciation\s+guide)$/i,
    reason: "glossary (reference packet)",
    kind: "glossary",
  },
  {
    re: /^(ars\s+arcanum|appendix(\s+[a-z0-9]+)?|appendices|chronology|timeline\s+of\s+events)$/i,
    reason: "appendix (reference packet)",
    kind: "appendix",
  },
  {
    re: /^(epigraph|opening\s+poem|preface\s+poem)$/i,
    reason: "book epigraph page",
    kind: "epigraph_page",
  },
  {
    re: /^(illustration|illustrations|map|maps|map\s+of\b.+|frontispiece|artwork|list\s+of\s+illustrations|cartography)/i,
    reason: "illustration/map",
    kind: "map",
  },
  {
    re: /^(sneak\s+peek|preview|excerpt\s+from|teaser|newsletter|sign\s+up|advertisement|praise\s+for)/i,
    reason: "promotional/preview",
    kind: "front_back_matter",
  },
  { re: /^(credits|permissions|imprint|legal|publisher'?s?\s+note)$/i, reason: "legal/credits", kind: "front_back_matter" },
];

const MATTER_HREF_RE =
  /(?:^|\/)(cover|cubierta|title|titulo|portada|halftitle|copyright|copy|info|sinopsis|toc|nav|contents|dedication|dedicatoria|ack|acknowledg|about|author|autor|alsoby|promo|colophon|adcard|praise|excerpt|frontmatter|backmatter)[._\-\d]*\.x?html?$/i;

const DRAMATIS_HREF_RE = /(?:^|\/)(dramatis|cast|characters)[._\-\d]*\.x?html?$/i;
const GLOSSARY_HREF_RE = /(?:^|\/)(glossary|lexicon)[._\-\d]*\.x?html?$/i;
const EPIGRAPH_HREF_RE = /(?:^|\/)(epigraph|epig)[._\-\d]*\.x?html?$/i;
const MAP_HREF_RE = /(?:^|\/)(map|maps|atlas)[._\-\d]*\.x?html?$/i;

function classifySection(
  title: string,
  href: string,
  wordCount: number,
  rawHtml: string,
  text: string,
  seenNarrativeYet: boolean,
): { isMatter: boolean; reason: string | null; kind: SectionKind } {
  const cleanTitle = title.trim();
  for (const { re, reason, kind } of MATTER_PATTERNS) {
    if (re.test(cleanTitle)) return { isMatter: true, reason, kind };
  }
  if (DRAMATIS_HREF_RE.test(href)) {
    return { isMatter: true, reason: "dramatis personae (reference packet)", kind: "dramatis_personae" };
  }
  if (GLOSSARY_HREF_RE.test(href)) {
    return { isMatter: true, reason: "glossary (reference packet)", kind: "glossary" };
  }
  if (EPIGRAPH_HREF_RE.test(href) && wordCount < 600) {
    return { isMatter: true, reason: "book epigraph page", kind: "epigraph_page" };
  }
  if (MAP_HREF_RE.test(href) && wordCount < 300) {
    return { isMatter: true, reason: "illustration/map", kind: "map" };
  }
  if (wordCount === 0) {
    // Check if an image-only page is a map via alt text or image src
    if (/<(?:img|svg)\b[^>]*(?:map|atlas|genabackis|continent|city|realm)/i.test(rawHtml)) {
      return { isMatter: true, reason: "image-only map", kind: "map" };
    }
    return { isMatter: true, reason: "empty page", kind: "front_back_matter" };
  }
  // Detect untitled publisher half-title / promo / front-matter epigraph files (e.g. Tor/Macmillan part0000.html, part0009.html, part0046.html)
  const isUntitledFile = /\.x?html?$/i.test(cleanTitle);
  if (isUntitledFile) {
    if (/class=["'][^"']*\bhalftitle\b/i.test(rawHtml) && wordCount < 40) {
      return { isMatter: true, reason: "half-title page", kind: "front_back_matter" };
    }
    const firstLine = text.split("\n")[0]?.trim() ?? "";
    if (
      /^(?:[a-z]+\s+)?(?:books\s+by|other\s+books\s+by|also\s+by|about\s+the\s+author|praise\s+for)\b/i.test(firstLine) &&
      wordCount < 1000
    ) {
      return { isMatter: true, reason: "bibliography/promo", kind: "front_back_matter" };
    }
    if (
      !seenNarrativeYet &&
      wordCount < 350 &&
      (/id=["']front\d+["']/i.test(rawHtml) || /class=["'][^"']*\b(?:blockquote|epigraph|verse|centert)/i.test(rawHtml))
    ) {
      return { isMatter: true, reason: "book opening epigraph poem", kind: "epigraph_page" };
    }
  }
  if (MATTER_HREF_RE.test(href) && wordCount < 900) {
    return { isMatter: true, reason: "front/back matter filename", kind: "front_back_matter" };
  }
  if (wordCount < 60 && !/^(prologue|epilogue|interlude|chapter|part|book|act|section|letter|appendix)/i.test(cleanTitle)) {
    return { isMatter: true, reason: "short non-narrative page (<60 words)", kind: "front_back_matter" };
  }
  return { isMatter: false, reason: null, kind: "narrative" };
}

function calibreSplitStem(filePath: string): string | null {
  const m = /^(.*)_split_\d+\.x?html?$/i.exec(filePath);
  return m ? m[1]!.toLowerCase() : null;
}

/**
 * Recognizes Part / Book / Act divider pages, including Malazan's internal "Book One: Pale"
 * dividers that carry a 60 to 300 word opening poem epigraph.
 */
function isPartDividerHeading(title: string, wordCount: number, hasEpigraph: boolean): boolean {
  const clean = title.trim();
  if (!/^(part|book|act|section)\b/i.test(clean)) return false;
  if (wordCount < 60) return true;
  // Malazan-style Book divider with poem epigraph (no narrative prose body)
  if (wordCount <= 320 && hasEpigraph) return true;
  return false;
}

function scoreSplitTitle(title: string, fromToc: boolean): number {
  const t = title.trim();
  if (!t) return -200;
  let score = 0;
  if (/\.(x?html?|xml)$/i.test(t)) score -= 100;
  if (/^\d+$|^[ivxlcdm]+$/i.test(t)) score -= 20;
  if (/^(prologue|epilogue|interlude|chapter|part|book|act|section|appendix|ars\s+arcanum|dramatis|glossary)\b/i.test(t)) {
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

  interface RawSpineSection {
    path: string;
    href: string;
    title: string;
    titleCandidates: Array<{ title: string; fromToc: boolean }>;
    tocPart: string | null;
    rawHtml: string;
    text: string;
    epigraph: ExtractedEpigraph | null;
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
          rawHtml: html,
          text,
          epigraph: extractOpeningEpigraph(html),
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
        rawHtml,
        text,
        epigraph: extractOpeningEpigraph(rawHtml),
        wordCount: countWords(text),
        multiAnchor: false,
      });
    }
  }

  // Merge consecutive Calibre split files sharing the same `_split_\d+` stem,
  // AND merge standalone 1-word narrative title cards (e.g. `Prologue` in part0011.html) with their immediately following untitled body file.
  const mergedSections: RawSpineSection[] = [];
  for (const cur of rawSections) {
    const prev = mergedSections[mergedSections.length - 1];
    const prevStem = prev && !prev.multiAnchor ? calibreSplitStem(prev.path) : null;
    const curStem = !cur.multiAnchor ? calibreSplitStem(cur.path) : null;

    const curLooksLikeRealChapter =
      /^(chapter|prologue|epilogue|interlude)\b/i.test(cur.title.trim()) ||
      (cur.wordCount >= 350 && !/\.x?html?$/i.test(cur.title.trim())) ||
      cur.wordCount >= 600;

    const prevIsStandalonePartDivider =
      prev !== undefined &&
      isPartDividerHeading(prev.title, prev.wordCount, prev.epigraph !== null) &&
      curLooksLikeRealChapter;

    if (prev && prevStem && curStem && prevStem === curStem && !prevIsStandalonePartDivider) {
      const combinedText = [prev.text, cur.text].filter(Boolean).join("\n\n");
      const combinedCandidates = [...prev.titleCandidates, ...cur.titleCandidates];
      prev.rawHtml = `${prev.rawHtml}\n${cur.rawHtml}`;
      prev.text = combinedText;
      prev.wordCount = countWords(combinedText);
      prev.epigraph = prev.epigraph ?? cur.epigraph ?? extractOpeningEpigraph(cur.rawHtml);
      prev.titleCandidates = combinedCandidates;
      prev.title = pickBestSplitTitle(combinedCandidates);
      prev.tocPart = prev.tocPart ?? cur.tocPart;
      continue;
    }

    // Merge a bare narrative heading page (e.g. 1-word "Prologue" in part0011.html) with its untitled body file (part0012.html)
    const prevIsBareNarrativeTitle =
      prev !== undefined &&
      !prev.multiAnchor &&
      prev.wordCount < 15 &&
      /^(prologue|epilogue|interlude|chapter\s+[a-z0-9-]+)$/i.test(prev.title.trim()) &&
      !cur.multiAnchor &&
      /\.x?html?$/i.test(cur.title.trim()) &&
      cur.wordCount >= 60;

    if (prev && prevIsBareNarrativeTitle) {
      const combinedText = [prev.text, cur.text].filter(Boolean).join("\n\n");
      prev.rawHtml = `${prev.rawHtml}\n${cur.rawHtml}`;
      prev.text = combinedText;
      prev.wordCount = countWords(combinedText);
      prev.epigraph = prev.epigraph ?? cur.epigraph;
      continue;
    }

    mergedSections.push({ ...cur, titleCandidates: [...cur.titleCandidates] });
  }

  const chapters: ParsedChapter[] = [];
  const referenceMatter: ParsedReferenceMatter = {
    dramatisPersonaeText: null,
    glossaryText: null,
    appendixTexts: [],
    bookEpigraphs: [],
    mapsListed: [],
  };

  let runningPart: string | null = null;
  let seenNarrativeYet = false;
  let seq = 0;

  for (const sec of mergedSections) {
    if (sec.tocPart) runningPart = sec.tocPart;
    const isPartDivider = !sec.multiAnchor && isPartDividerHeading(sec.title, sec.wordCount, sec.epigraph !== null);
    if (isPartDivider) {
      runningPart = sec.title;
      if (sec.epigraph) {
        referenceMatter.bookEpigraphs.push({ title: sec.title, text: sec.epigraph.text });
      }
    }

    const classified = isPartDivider
      ? { isMatter: true, reason: "part divider page", kind: "part_divider" as SectionKind }
      : classifySection(sec.title, sec.path, sec.wordCount, sec.rawHtml, sec.text, seenNarrativeYet);

    if (classified.kind === "narrative") seenNarrativeYet = true;

    if (classified.kind === "dramatis_personae" && sec.text) {
      referenceMatter.dramatisPersonaeText = [referenceMatter.dramatisPersonaeText, sec.text].filter(Boolean).join("\n\n");
    } else if (classified.kind === "glossary" && sec.text) {
      referenceMatter.glossaryText = [referenceMatter.glossaryText, sec.text].filter(Boolean).join("\n\n");
    } else if (classified.kind === "appendix" && sec.text) {
      referenceMatter.appendixTexts.push({ title: sec.title, text: sec.text });
    } else if (classified.kind === "epigraph_page" && sec.text) {
      referenceMatter.bookEpigraphs.push({ title: sec.title, text: sec.text });
    } else if (classified.kind === "map") {
      if (!referenceMatter.mapsListed.includes(sec.title)) {
        referenceMatter.mapsListed.push(sec.title);
      }
    }

    const scenes = classified.kind === "narrative" ? splitScenes(sec.text) : [];
    seq++;
    chapters.push({
      id: `ch-${String(seq).padStart(3, "0")}`,
      index: seq,
      part: isPartDivider ? null : (sec.tocPart ?? runningPart),
      title: sec.title,
      href: sec.href,
      text: sec.text,
      wordCount: sec.wordCount,
      estimatedTokens: Math.ceil(sec.wordCount * SFF_TOKENS_PER_WORD),
      isMatter: classified.isMatter,
      matterReason: classified.reason,
      sectionKind: classified.kind,
      sceneCount: scenes.length,
      scenes,
      epigraph: sec.epigraph,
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
    referenceMatter,
    totalWords,
    narrativeWords,
    estimatedNarrativeTokens: Math.ceil(narrativeWords * SFF_TOKENS_PER_WORD),
  };
}

/** Builds a compact, authoritative reference packet (Dramatis Personae + Glossary) for Pass 1 grounding. */
export function buildReferencePacket(book: ParsedBook, maxChars = 28_000): string {
  const blocks: string[] = [];
  if (book.referenceMatter.dramatisPersonaeText) {
    blocks.push(
      `<DRAMATIS_PERSONAE>\n${book.referenceMatter.dramatisPersonaeText.slice(0, Math.floor(maxChars * 0.55))}\n</DRAMATIS_PERSONAE>`,
    );
  }
  if (book.referenceMatter.glossaryText) {
    blocks.push(
      `<SOURCE_GLOSSARY>\n${book.referenceMatter.glossaryText.slice(0, Math.floor(maxChars * 0.35))}\n</SOURCE_GLOSSARY>`,
    );
  }
  if (book.referenceMatter.bookEpigraphs.length > 0) {
    const epLines = book.referenceMatter.bookEpigraphs
      .slice(0, 6)
      .map((e) => `[${e.title}]\n${e.text.slice(0, 600)}`)
      .join("\n\n");
    blocks.push(`<BOOK_EPIGRAPHS>\n${epLines}\n</BOOK_EPIGRAPHS>`);
  }
  if (book.referenceMatter.mapsListed.length > 0) {
    blocks.push(`<MAPS_LISTED>${book.referenceMatter.mapsListed.join(" | ")}</MAPS_LISTED>`);
  }
  if (blocks.length === 0) return "";
  return `<AUTHORITATIVE_REFERENCE_PACKET>\n${blocks.join("\n\n")}\n</AUTHORITATIVE_REFERENCE_PACKET>`;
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

  const selected = list.map((c, i) => ({ ...c, index: i + 1 }));
  return {
    chapters: selected,
    label: parts.length ? parts.join(", ") : "all narrative chapters",
  };
}
