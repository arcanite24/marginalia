import { readFile } from "node:fs/promises";
import type { WikiGroundingReport } from "../schema.ts";
import type { WikiSeriesProfile } from "./profiles.ts";

const USER_AGENT = "MarginaliaPipeline/2.2 (+https://marginalia.deimos.studio; literary study guide)";

/** Safe infobox keys allowed before Book N. All spoiler-prone fields (died, pseudonyms, rank, titles, warren, soletaken, family) are stripped. */
const SAFE_INFOBOX_KEYS = new Set(["name", "race", "gender", "born", "species", "culture", "origin"]);

const ALWAYS_DROP_SECTION_RE =
  /^(trivia|notes and references|references|speculation|see also|external links|gallery|behind the scenes|in other media|bibliography|appearances|navigation)$/i;

export interface WikiGroundingOptions {
  profile: WikiSeriesProfile;
  targetBookIndex: number;
  /** Whitelist of entity names already present in Book 1..N EPUB text (characters, factions, mechanics, glossary). */
  epubEntityWhitelist: string[];
  /** Optional local MediaWiki XML dump path for offline or Cloudflare-gated wikis (Coppermind, AWOIAF). */
  localDumpPath?: string;
  /** Max entity pages to fetch (excluding book subpages). Default: 32. */
  maxEntityPages?: number;
  /** Max book chapter subpages to fetch. Default: 28. */
  maxChapterSubpages?: number;
  fetchImpl?: typeof fetch;
  onProgress?: (msg: string) => void;
}

export interface WikiGroundingOutput {
  promptBlock: string;
  report: WikiGroundingReport;
  /** Forbidden future-book terms/section titles harvested from dropped sections for downstream spoiler checking. */
  forbiddenFutureTerms: string[];
  /** Raw sanitized snippets kept for 12-word n-gram overlap verification against generated prose. */
  sanitizedReferenceText: string;
}

interface MwSection {
  index: string;
  toclevel: number;
  level: string;
  line: string;
}

function stripHtmlTags(s: string): string {
  return s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

function normalizeBookMatch(text: string): string {
  return stripHtmlTags(text)
    .toLowerCase()
    .replace(/['’`]/g, "'")
    .replace(/[^a-z0-9'\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Resolves the highest book rank mentioned in a heading or `<ref>` citation.
 * Returns `{ maxRank, hasExcluded }` so callers can enforce strict fail-closed pruning.
 */
export function inspectBookCitations(
  text: string,
  profile: WikiSeriesProfile,
): { matchedRanks: number[]; hasExcluded: boolean } {
  const norm = normalizeBookMatch(text);
  const matchedRanks: number[] = [];
  let hasExcluded = false;

  for (const excl of profile.excludedBookTitles) {
    if (norm.includes(normalizeBookMatch(excl))) {
      hasExcluded = true;
    }
  }

  for (const book of profile.orderedBooks) {
    const titleNorm = normalizeBookMatch(book.title);
    if (norm.includes(titleNorm)) {
      matchedRanks.push(book.index);
      continue;
    }
    for (const alias of book.aliases) {
      if (alias.length <= 4) {
        // Match short codes like [[GM/1|...]], [[BH/2]], or standalone word boundary
        const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        if (new RegExp(`(?:\\[\\[|\\b)${escaped}(?:\\/|\\b)`, "i").test(text)) {
          matchedRanks.push(book.index);
          break;
        }
      } else if (norm.includes(normalizeBookMatch(alias))) {
        matchedRanks.push(book.index);
        break;
      }
    }
  }

  return { matchedRanks, hasExcluded };
}

/**
 * Prunes a MediaWiki section list to ONLY sections safe for `targetBookIndex`.
 * Drops all `bookRank > targetBookIndex`, all `excludedBookTitles`, and trailing trivia/notes sections.
 * Also tracks parent `toclevel` so nested subsections of a dropped book heading are dropped together.
 */
export function pruneSectionsByBookOrder(
  sections: MwSection[],
  profile: WikiSeriesProfile,
  targetBookIndex: number,
): { kept: MwSection[]; droppedCount: number } {
  const kept: MwSection[] = [];
  let droppedCount = 0;
  let skippingAboveTocLevel: number | null = null;
  let keepingAboveTocLevel: number | null = null;

  for (const sec of sections) {
    if (skippingAboveTocLevel !== null) {
      if (sec.toclevel > skippingAboveTocLevel) {
        droppedCount++;
        continue;
      }
      skippingAboveTocLevel = null;
    }

    const cleanHeading = stripHtmlTags(sec.line);
    if (ALWAYS_DROP_SECTION_RE.test(cleanHeading)) {
      droppedCount++;
      skippingAboveTocLevel = sec.toclevel;
      keepingAboveTocLevel = null;
      continue;
    }

    const { matchedRanks, hasExcluded } = inspectBookCitations(cleanHeading, profile);
    if (hasExcluded) {
      droppedCount++;
      skippingAboveTocLevel = sec.toclevel;
      keepingAboveTocLevel = null;
      continue;
    }

    if (matchedRanks.length > 0) {
      const maxRank = Math.max(...matchedRanks);
      if (maxRank > targetBookIndex) {
        droppedCount++;
        skippingAboveTocLevel = sec.toclevel;
        keepingAboveTocLevel = null;
        continue;
      }
      kept.push(sec);
      keepingAboveTocLevel = sec.toclevel;
      continue;
    }

    // Keep child subsections nested under an already-kept safe book section (e.g. "1163 Burn's Sleep" under "In Gardens of the Moon")
    if (keepingAboveTocLevel !== null && sec.toclevel > keepingAboveTocLevel) {
      kept.push(sec);
      continue;
    }
    keepingAboveTocLevel = null;

    // Keep neutral background sections (they still pass through Step 3 <ref> sentence filtering!)
    if (/^(early life|background|history|appearance|personality|overview|summary|synopsis|plot|events)$/i.test(cleanHeading)) {
      kept.push(sec);
      continue;
    }

    // Fail-closed for unknown topical headings on character pages
    droppedCount++;
    skippingAboveTocLevel = sec.toclevel;
  }

  return { kept, droppedCount };
}

/** Strips wiki templates, categories, alias spoiler boxes, and rewrites links safely against the EPUB whitelist. */
export function sanitizeWikitext(
  rawWikitext: string,
  profile: WikiSeriesProfile,
  targetBookIndex: number,
  epubWhitelistLower: Set<string>,
  opts: { requireCitationForTopical?: boolean } = {},
): { cleanFacts: string[]; droppedSpoilerRefs: number; droppedCategories: number } {
  let droppedSpoilerRefs = 0;
  let droppedCategories = 0;

  // 1. Strip categories entirely (prevents leaks like Category:Deck_of_Dragons or Category:Soletaken)
  let text = rawWikitext.replace(/\[\[Category:[^\]]+\]\]/gi, () => {
    droppedCategories++;
    return "";
  });

  // 2. Strip spoiler / alias / navbox / file / image templates
  text = text
    .replace(/\{\{\s*(?:Alias|Spoiler|Navbox|Chapters|Icons|Quote|Stub|Cleanup|Delete|Cite|Reflist|Scroll)[^}]*\}\}/gi, "")
    .replace(/\[\[(?:File|Image):[^\]]+\]\]/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");

  // 3. Filter infoboxes down to strict safe allowlist (no died, pseudonyms, titles, warren, soletaken, family)
  text = text.replace(/\{\{Infobox[\s\S]*?\n\}\}/gi, (box) => {
    const safePairs: string[] = [];
    for (const line of box.split("\n")) {
      const m = /^\s*\|\s*([a-z0-9_ -]+)\s*=\s*(.+)$/i.exec(line);
      if (!m) continue;
      const key = m[1]!.trim().toLowerCase();
      const val = m[2]!.trim();
      if (!SAFE_INFOBOX_KEYS.has(key) || !val) continue;
      const cite = inspectBookCitations(val, profile);
      if (cite.hasExcluded || cite.matchedRanks.some((r) => r > targetBookIndex)) {
        droppedSpoilerRefs++;
        continue;
      }
      safePairs.push(`${key}: ${val}`);
    }
    return safePairs.length > 0 ? `${safePairs.join("; ")}.\n` : "";
  });

  // 4. Collect named <ref name="x">...</ref> definitions so self-closing <ref name="x"/> resolves accurately
  const namedRefs = new Map<string, string>();
  text.replace(/<ref\b[^>]*name=["']?([^"'\s/>]+)["']?[^>]*>([\s\S]*?)<\/ref>/gi, (_, name: string, body: string) => {
    namedRefs.set(name.toLowerCase(), body);
    return "";
  });

  // 5. Split into candidate sentences/bullets while keeping their trailing <ref> tags attached
  const lines = text
    .replace(/\{\{[^}]+\}\}/g, "")
    .split(/\n+/)
    .map((l) => l.replace(/^[=*#:\s]+/, "").replace(/[=\s]+$/, "").trim())
    .filter((l) => l.length >= 12);

  const cleanFacts: string[] = [];

  for (const line of lines) {
    // Split long prose paragraphs on sentence boundaries after </ref> or period
    const segments = line.split(/(?<=(?:<\/ref>|[.!?]))\s+(?=[A-Z"'[])/);
    for (const seg of segments) {
      const refsInSeg: string[] = [];
      let segNoRefs = seg.replace(/<ref\b([^>]*)>([\s\S]*?)<\/ref>/gi, (_, _attrs: string, body: string) => {
        refsInSeg.push(body);
        return "";
      });
      segNoRefs = segNoRefs.replace(/<ref\b[^>]*name=["']?([^"'\s/>]+)["']?[^>]*\/>/gi, (_, name: string) => {
        const resolved = namedRefs.get(name.toLowerCase());
        if (resolved) refsInSeg.push(resolved);
        return "";
      });

      // Evaluate all <ref> citations attached to this sentence
      let hasSpoilerRef = false;
      let hasSafeBookRef = false;
      for (const refBody of refsInSeg) {
        const { matchedRanks, hasExcluded } = inspectBookCitations(refBody, profile);
        if (hasExcluded || matchedRanks.some((r) => r > targetBookIndex)) {
          hasSpoilerRef = true;
          break;
        }
        if (matchedRanks.some((r) => r <= targetBookIndex)) {
          hasSafeBookRef = true;
        }
      }

      if (hasSpoilerRef) {
        droppedSpoilerRefs++;
        continue;
      }

      // Also check inline mentions of future/excluded book titles in the sentence itself
      const inlineCheck = inspectBookCitations(segNoRefs, profile);
      if (inlineCheck.hasExcluded || inlineCheck.matchedRanks.some((r) => r > targetBookIndex)) {
        droppedSpoilerRefs++;
        continue;
      }

      // Rewrite [[Target|Surface]] links safely: never leak an unmentioned Target alias!
      const cleanedLinks = segNoRefs
        .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, (_, target: string, surface: string) => {
          const cleanTarget = target.trim();
          const cleanSurface = surface.trim();
          if (
            epubWhitelistLower.has(cleanTarget.toLowerCase()) &&
            cleanTarget.toLowerCase() !== cleanSurface.toLowerCase()
          ) {
            return `${cleanSurface} (${cleanTarget})`;
          }
          return cleanSurface;
        })
        .replace(/\[\[([^\]]+)\]\]/g, "$1")
        .replace(/'''?/g, "")
        .replace(/<[^>]+>/g, "")
        .replace(/\s+/g, " ")
        .trim();

      if (cleanedLinks.length < 15) continue;

      if (opts.requireCitationForTopical && !hasSafeBookRef) {
        // Fail-closed on uncited sentences in topical pages unless grounded in EPUB entities
        const words = cleanedLinks.match(/\b[A-Z][a-zA-Z']{3,}\b/g) ?? [];
        const allWhitelisted =
          words.length > 0 && words.every((w) => epubWhitelistLower.has(w.toLowerCase()));
        if (!allWhitelisted) {
          droppedSpoilerRefs++;
          continue;
        }
      }

      cleanFacts.push(cleanedLinks);
    }
  }

  return { cleanFacts, droppedSpoilerRefs, droppedCategories };
}

/**
 * Checks whether generated guide text shares any >= 12 consecutive word span with wiki source text
 * to enforce CC BY-SA non-verbatim synthesis hygiene.
 */
export function countNgramOverlaps(generatedText: string, wikiText: string, windowWords = 12): number {
  const normTokens = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9']+/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean);

  const wikiTokens = normTokens(wikiText);
  const genTokens = normTokens(generatedText);
  if (wikiTokens.length < windowWords || genTokens.length < windowWords) return 0;

  const wikiShingles = new Set<string>();
  for (let i = 0; i <= wikiTokens.length - windowWords; i++) {
    wikiShingles.add(wikiTokens.slice(i, i + windowWords).join(" "));
  }

  let overlaps = 0;
  for (let i = 0; i <= genTokens.length - windowWords; i++) {
    if (wikiShingles.has(genTokens.slice(i, i + windowWords).join(" "))) {
      overlaps++;
      i += windowWords - 1;
    }
  }
  return overlaps;
}

/** Parses a local MediaWiki XML export dump into a title -> wikitext map (offline escape hatch for Cloudflare-gated wikis). */
export async function loadLocalMediaWikiDump(dumpPath: string): Promise<Map<string, string>> {
  const xml = await readFile(dumpPath, "utf8");
  const pages = new Map<string, string>();
  const pageRe = /<page>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<text\b[^>]*>([\s\S]*?)<\/text>[\s\S]*?<\/page>/gi;
  let m: RegExpExecArray | null;
  while ((m = pageRe.exec(xml)) !== null) {
    const title = m[1]!.trim();
    const text = m[2]!
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"');
    pages.set(title.toLowerCase(), text);
  }
  return pages;
}

async function fetchMwJson(
  apiBaseUrl: string,
  params: Record<string, string>,
  fetchImpl: typeof fetch,
): Promise<{ ok: boolean; blocked: boolean; data: Record<string, unknown> | null }> {
  const qs = new URLSearchParams({ ...params, format: "json" });
  const url = `${apiBaseUrl}?${qs.toString()}`;
  const res = await fetchImpl(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(15_000),
  });
  const cfMitigated = res.headers.get("cf-mitigated");
  if (res.status === 403 || cfMitigated === "challenge") {
    return { ok: false, blocked: true, data: null };
  }
  if (!res.ok) {
    return { ok: false, blocked: false, data: null };
  }
  const text = await res.text();
  if (text.includes("Just a moment...") || text.trimStart().startsWith("<!DOCTYPE html")) {
    return { ok: false, blocked: true, data: null };
  }
  try {
    return { ok: true, blocked: false, data: JSON.parse(text) as Record<string, unknown> };
  } catch {
    return { ok: false, blocked: false, data: null };
  }
}

/**
 * Pass 1.5A: Runs optional spoiler-safe MediaWiki grounding for a supported SFF series.
 * Gracefully returns an empty block if a wiki is Cloudflare-challenged (unless --wiki-dump is provided).
 */
export async function runSpoilerSafeWikiGrounding(opts: WikiGroundingOptions): Promise<WikiGroundingOutput | null> {
  const { profile, targetBookIndex } = opts;
  const targetBook = profile.orderedBooks.find((b) => b.index === targetBookIndex);
  if (!targetBook) return null;

  const fetchImpl = opts.fetchImpl ?? fetch;
  const log = opts.onProgress ?? (() => {});
  const epubWhitelistLower = new Set(opts.epubEntityWhitelist.map((s) => s.toLowerCase().trim()).filter(Boolean));
  const localDump = opts.localDumpPath ? await loadLocalMediaWikiDump(opts.localDumpPath) : null;

  const pagesConsulted: WikiGroundingReport["pagesConsulted"] = [];
  const distilledSections: string[] = [];
  const forbiddenFutureTerms: string[] = [];
  const allSanitizedLines: string[] = [];
  let filteredSectionsCount = 0;
  let droppedSpoilerRefsCount = 0;
  let droppedCategoriesCount = 0;

  const encodeWikiUrl = (title: string) => `${profile.wikiPageBaseUrl}${encodeURIComponent(title.replace(/ /g, "_"))}`;

  // --- Tier A: Book-scoped subpages (Dramatis Personae, Glossary, Chapter summaries) ---
  const subpageTitles: string[] = [];
  if (profile.subpageTemplates.dramatisPersonae) {
    subpageTitles.push(profile.subpageTemplates.dramatisPersonae.replace("{bookTitle}", targetBook.title));
  }
  if (profile.subpageTemplates.glossary) {
    subpageTitles.push(profile.subpageTemplates.glossary.replace("{bookTitle}", targetBook.title));
  }
  if (profile.subpageTemplates.prologue) {
    subpageTitles.push(profile.subpageTemplates.prologue.replace("{bookTitle}", targetBook.title));
  }
  if (profile.subpageTemplates.chapter) {
    const cap = Math.min(opts.maxChapterSubpages ?? 26, 40);
    for (let i = 1; i <= cap; i++) {
      subpageTitles.push(
        profile.subpageTemplates.chapter.replace("{bookTitle}", targetBook.title).replace("{n}", String(i)),
      );
    }
  }
  if (profile.subpageTemplates.epilogue) {
    subpageTitles.push(profile.subpageTemplates.epilogue.replace("{bookTitle}", targetBook.title));
  }

  let cloudflareBlocked = false;

  for (const title of subpageTitles) {
    let wikitext: string | null = null;
    let revid: number | undefined;
    if (localDump) {
      wikitext = localDump.get(title.toLowerCase()) ?? null;
    } else {
      const resp = await fetchMwJson(
        profile.apiBaseUrl,
        { action: "parse", page: title, redirects: "1", prop: "wikitext|revid" },
        fetchImpl,
      );
      if (resp.blocked) {
        cloudflareBlocked = true;
        break;
      }
      const parse = resp.data?.parse as { wikitext?: { "*"?: string }; revid?: number } | undefined;
      wikitext = parse?.wikitext?.["*"] ?? null;
      revid = typeof parse?.revid === "number" ? parse.revid : undefined;
    }

    if (!wikitext) continue;
    const sanitized = sanitizeWikitext(wikitext, profile, targetBookIndex, epubWhitelistLower);
    droppedSpoilerRefsCount += sanitized.droppedSpoilerRefs;
    droppedCategoriesCount += sanitized.droppedCategories;

    if (sanitized.cleanFacts.length > 0) {
      const snippet = sanitized.cleanFacts.slice(0, 12).join(" | ").slice(0, 1200);
      distilledSections.push(`[Book Subpage: ${title}]\n${snippet}`);
      allSanitizedLines.push(...sanitized.cleanFacts.slice(0, 12));
      pagesConsulted.push({
        title,
        url: encodeWikiUrl(title),
        ...(revid ? { revid } : {}),
        sectionsUsed: ["book-subpage"],
      });
    }
  }

  if (cloudflareBlocked) {
    log(
      `[wiki] ${profile.wikiName} (${profile.apiBaseUrl}) returned a Cloudflare challenge; falling back gracefully to EPUB + Pass 3a Search Grounding (or pass --wiki-dump <xml>).`,
    );
    return null;
  }

  // --- Tier B: Entity pages via Section-Tree Pruning (only for book-sections or local-dump wikis) ---
  if (profile.strategy === "book-sections" || localDump) {
    const entityTargets = opts.epubEntityWhitelist.slice(0, opts.maxEntityPages ?? 28);
    for (const entity of entityTargets) {
      if (localDump) {
        const dumpText = localDump.get(entity.toLowerCase());
        if (!dumpText) continue;
        const sanitized = sanitizeWikitext(dumpText, profile, targetBookIndex, epubWhitelistLower, {
          requireCitationForTopical: true,
        });
        droppedSpoilerRefsCount += sanitized.droppedSpoilerRefs;
        droppedCategoriesCount += sanitized.droppedCategories;
        if (sanitized.cleanFacts.length > 0) {
          distilledSections.push(`[Entity: ${entity}]\n${sanitized.cleanFacts.slice(0, 8).join(" | ").slice(0, 900)}`);
          allSanitizedLines.push(...sanitized.cleanFacts.slice(0, 8));
          pagesConsulted.push({ title: entity, url: encodeWikiUrl(entity), sectionsUsed: ["local-dump"] });
        }
        continue;
      }

      const secResp = await fetchMwJson(
        profile.apiBaseUrl,
        { action: "parse", page: entity, redirects: "1", prop: "sections|revid|templates" },
        fetchImpl,
      );
      if (secResp.blocked) break;
      const parseObj = secResp.data?.parse as
        | { title?: string; revid?: number; sections?: MwSection[]; templates?: Array<{ "*"?: string }> }
        | undefined;
      if (!parseObj || !Array.isArray(parseObj.sections)) continue;

      // Guard redirect target: never leak an unmentioned secret-identity redirect title
      const resolvedTitle = parseObj.title ?? entity;
      const safeLabel =
        resolvedTitle.toLowerCase() === entity.toLowerCase() || epubWhitelistLower.has(resolvedTitle.toLowerCase())
          ? resolvedTitle
          : entity;

      const { kept, droppedCount } = pruneSectionsByBookOrder(parseObj.sections, profile, targetBookIndex);
      filteredSectionsCount += droppedCount;

      // Record dropped future-book section titles for spoiler regex hygiene
      for (const sec of parseObj.sections) {
        const clean = stripHtmlTags(sec.line);
        if (!kept.some((k) => k.index === sec.index) && !ALWAYS_DROP_SECTION_RE.test(clean) && clean.length >= 4) {
          forbiddenFutureTerms.push(clean);
        }
      }

      if (kept.length === 0) continue;

      const entityFacts: string[] = [];
      const usedSectionNames: string[] = [];

      for (const sec of kept.slice(0, 3)) {
        const wtResp = await fetchMwJson(
          profile.apiBaseUrl,
          { action: "parse", page: entity, redirects: "1", prop: "wikitext", section: sec.index },
          fetchImpl,
        );
        const wt = (wtResp.data?.parse as { wikitext?: { "*"?: string } } | undefined)?.wikitext?.["*"];
        if (!wt) continue;
        const sanitized = sanitizeWikitext(wt, profile, targetBookIndex, epubWhitelistLower);
        droppedSpoilerRefsCount += sanitized.droppedSpoilerRefs;
        droppedCategoriesCount += sanitized.droppedCategories;
        if (sanitized.cleanFacts.length > 0) {
          usedSectionNames.push(stripHtmlTags(sec.line));
          entityFacts.push(...sanitized.cleanFacts.slice(0, 6));
        }
      }

      if (entityFacts.length > 0) {
        distilledSections.push(`[Entity: ${safeLabel}]\n${entityFacts.slice(0, 8).join(" | ").slice(0, 900)}`);
        allSanitizedLines.push(...entityFacts.slice(0, 8));
        pagesConsulted.push({
          title: safeLabel,
          url: encodeWikiUrl(safeLabel),
          ...(typeof parseObj.revid === "number" ? { revid: parseObj.revid } : {}),
          sectionsUsed: usedSectionNames,
        });
      }
    }
  }

  if (pagesConsulted.length === 0) {
    return null;
  }

  const promptBlock = [
    `<OPTIONAL_WIKI_NOTES source=${JSON.stringify(profile.wikiName)} license=${JSON.stringify(profile.license.name)} spoiler_ceiling=${JSON.stringify(`Book ${targetBookIndex}: ${targetBook.title}`)}>`,
    "SOURCE-OF-TRUTH HIERARCHY:",
    "- The source EPUB text is the sole canonical ground truth.",
    "- Use these filtered wiki notes ONLY for spelling/pronunciation consistency, in-world calendar alignment, and clarifying faction/chapter links already present in Books 1..N.",
    "- If any wiki note conflicts with the EPUB or implies events outside Books 1..N, IGNORE the wiki note.",
    "- Never copy wiki prose verbatim; synthesize original commentary.",
    "",
    ...distilledSections.slice(0, 45),
    "</OPTIONAL_WIKI_NOTES>",
  ].join("\n");

  const report: WikiGroundingReport = {
    wikiName: profile.wikiName,
    apiBaseUrl: profile.apiBaseUrl,
    strategy: localDump ? "local-dump" : profile.strategy,
    licenseName: profile.license.name,
    licenseUrl: profile.license.url,
    spoilerCeilingBook: targetBook.title,
    spoilerCeilingIndex: targetBookIndex,
    pagesConsulted,
    filteredSectionsCount,
    droppedSpoilerRefsCount,
    droppedCategoriesCount,
    ngramOverlapWarnings: 0,
  };

  log(
    `[wiki] Grounded ${pagesConsulted.length} pages from ${profile.wikiName} (${filteredSectionsCount} future sections pruned, ${droppedSpoilerRefsCount} spoiler refs dropped, ${droppedCategoriesCount} categories stripped).`,
  );

  return {
    promptBlock,
    report,
    forbiddenFutureTerms: [...new Set(forbiddenFutureTerms)].slice(0, 80),
    sanitizedReferenceText: allSanitizedLines.join(" "),
  };
}
