import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ParsedChapter } from "../epub-parser.ts";
import type { WikiSeriesProfile } from "../wiki/profiles.ts";
import { inspectBookCitations } from "../wiki/grounder.ts";

export interface CanonCharacterBrief {
  characterName: string;
  epubAppearanceSnippets: string[];
  wikiAppearanceLine?: string;
  wikiRace?: string;
  wikiBorn?: string;
  wikiLeadSummary?: string;
  /** Local ephemeral design reference image path (never committed or uploaded to R2). */
  wikiImagePath?: string;
  wikiImageMimeType?: "image/jpeg" | "image/png";
  wikiImageAttribution?: string;
}

const PHYSICAL_TRAIT_RE =
  /\b(?:skin|black-skinned|jet-black|onyx|ebony|pale|hair|auburn|silver|grey|gray|beard|mustache|eyes|vertical|pupils|tilted|tall|feet|foot|short|round|obese|fat|heavy-set|heavyset|slender|lithe|lean|years old|face|cheekbones|scar|scarred|eyebrows|curly|oily|armor|armour|plate|cloak|cape|robe|robes|sword|blade|pommel|scabbard|dagger|coin|helmet|helm)\b/i;

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function slugifyName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "entity"
  );
}

/**
 * Deterministically scans source EPUB chapters for physical appearance sentences
 * mentioning each focal character so Stage 1 and Stage 3 never hallucinate ages,
 * skin tones, hair colors, or non-human anatomy.
 */
export function extractEpubCharacterAppearances(
  chapters: readonly Pick<ParsedChapter, "text" | "isMatter">[],
  characterNames: readonly string[],
  maxSnippetsPerChar = 4,
): Map<string, string[]> {
  const result = new Map<string, string[]>();
  const narrativeText = chapters
    .filter((c) => !c.isMatter)
    .map((c) => c.text)
    .join("\n");

  if (!narrativeText.trim()) return result;

  // Split into rough sentence spans once
  const sentences = narrativeText
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .filter((s) => s.length >= 25 && s.length <= 420);

  for (const fullName of characterNames) {
    const tokens = fullName
      .split(/[\s/]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 4 && !/^(?:sergeant|captain|adjunct|high|mage|lord|lady)$/i.test(t));

    if (tokens.length === 0) continue;
    const nameRe = new RegExp(`\\b(?:${tokens.map(escapeRegex).join("|")})\\b`, "i");

    const hits: Array<{ score: number; text: string }> = [];
    for (let i = 0; i < sentences.length; i++) {
      const s = sentences[i]!;
      if (!nameRe.test(s)) continue;
      const windowText = i + 1 < sentences.length ? `${s} ${sentences[i + 1]}` : s;
      const traitMatches = windowText.match(new RegExp(PHYSICAL_TRAIT_RE.source, "gi"));
      if (!traitMatches || traitMatches.length === 0) continue;
      hits.push({ score: traitMatches.length, text: windowText.slice(0, 340) });
    }

    hits.sort((a, b) => b.score - a.score);
    const deduped: string[] = [];
    for (const h of hits) {
      if (deduped.some((existing) => existing.slice(0, 60) === h.text.slice(0, 60))) continue;
      deduped.push(h.text);
      if (deduped.length >= maxSnippetsPerChar) break;
    }
    if (deduped.length > 0) {
      result.set(fullName, deduped);
    }
  }

  return result;
}

function stripWikitextMarkup(raw: string): string {
  return raw
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, "")
    .replace(/<ref[^/>]*\/>/gi, "")
    .replace(/\[\[(?:[^|\]]+\|)([^\]]+)\]\]/g, "$1")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/'''?/g, "")
    .replace(/\{\{[^}]+\}\}/g, "")
    .replace(/<br\s*\/?>/gi, ", ")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractInfoboxField(wikitext: string, fieldName: string): string | undefined {
  const re = new RegExp(`^\\|\\s*${fieldName}\\s*=\\s*(.+)$`, "im");
  const m = re.exec(wikitext);
  if (!m?.[1]) return undefined;
  return m[1].trim();
}

/**
 * Fetches spoiler-safe Infobox appearance fields and optional temporary character design
 * image from a configured MediaWiki (e.g., Malazan Wiki) strictly bounded to `targetBookIndex`.
 */
export async function fetchWikiCharacterBrief(opts: {
  wikiProfile: WikiSeriesProfile;
  characterName: string;
  targetBookIndex: number;
  cacheDir: string;
  downloadImage?: boolean;
}): Promise<CanonCharacterBrief | null> {
  const { wikiProfile, characterName, targetBookIndex, cacheDir } = opts;
  const headers = { "User-Agent": "MarginaliaVisualEngine/2.4 (https://marginalia.deimos.studio)" };

  // Resolve wiki page title via opensearch / direct lookup
  const candidateTitles = [
    characterName.replace(/^(?:Sergeant|Captain|Adjunct|High Mage)\s+/i, "").trim(),
    characterName.split("/")[0]?.trim() ?? characterName,
    characterName,
  ].filter(Boolean);

  let wikitext = "";
  for (const title of candidateTitles) {
    try {
      const url = `${wikiProfile.apiBaseUrl}?action=parse&page=${encodeURIComponent(title.replace(/\s+/g, "_"))}&prop=wikitext&section=0&redirects=1&format=json`;
      const res = await fetch(url, { headers });
      if (!res.ok) continue;
      const json = (await res.json()) as { parse?: { wikitext?: { "*"?: string } } };
      const wt = json.parse?.wikitext?.["*"];
      if (wt && wt.length > 80) {
        wikitext = wt;
        break;
      }
    } catch {
      // Try next title candidate
    }
  }

  if (!wikitext) return null;

  const rawAppearance = extractInfoboxField(wikitext, "appearance");
  const rawRace = extractInfoboxField(wikitext, "race");
  const rawBorn = extractInfoboxField(wikitext, "born");
  const rawImage = extractInfoboxField(wikitext, "image");
  const rawCaption = extractInfoboxField(wikitext, "caption");

  // Drop appearance/lead sentences that cite books strictly after targetBookIndex
  const safeClean = (raw?: string): string | undefined => {
    if (!raw) return undefined;
    const refs = raw.match(/<ref[^>]*>[\s\S]*?<\/ref>/gi) ?? [];
    for (const ref of refs) {
      const cite = inspectBookCitations(ref, wikiProfile);
      if (cite.matchedRanks.some((r) => r > targetBookIndex)) {
        // Strip the future-book ref clause
        raw = raw.replace(ref, "");
      }
    }
    const cleaned = stripWikitextMarkup(raw);
    return cleaned || undefined;
  };

  // Extract spoiler-safe physical-description sentences from lead prose after the infobox
  const afterInfobox = wikitext.replace(/\{\{Infobox[\s\S]*?\n\}\}/i, "");
  const leadSentences = afterInfobox
    .split(/(?<=[.!?])\s+/)
    .filter((s) => {
      const cite = inspectBookCitations(s, wikiProfile);
      if (cite.matchedRanks.some((r) => r > targetBookIndex)) return false;
      return PHYSICAL_TRAIT_RE.test(s);
    })
    .map(stripWikitextMarkup)
    .filter((s) => s.length >= 20 && s.length <= 280)
    .slice(0, 3);

  const brief: CanonCharacterBrief = {
    characterName,
    epubAppearanceSnippets: [],
    wikiAppearanceLine: safeClean(rawAppearance),
    wikiRace: safeClean(rawRace),
    wikiBorn: safeClean(rawBorn),
    wikiLeadSummary: leadSentences.length > 0 ? leadSentences.join(" ") : undefined,
    wikiImageAttribution: safeClean(rawCaption),
  };

  // Optionally download the infobox character image into a local ephemeral cache for canon silhouette/anatomy reference
  if (opts.downloadImage && rawImage) {
    const fileMatch = /(?:File:)?([^|\]]+\.(?:jpe?g|png|webp))/i.exec(rawImage);
    if (fileMatch?.[1]) {
      const fileTitle = `File:${fileMatch[1].trim().replace(/\s+/g, "_")}`;
      try {
        const infoUrl = `${wikiProfile.apiBaseUrl}?action=query&titles=${encodeURIComponent(fileTitle)}&prop=imageinfo&iiprop=url|mime&format=json`;
        const infoRes = await fetch(infoUrl, { headers });
        if (infoRes.ok) {
          const infoJson = (await infoRes.json()) as {
            query?: { pages?: Record<string, { imageinfo?: Array<{ url?: string; mime?: string }> }> };
          };
          const pageObj = Object.values(infoJson.query?.pages ?? {})[0];
          const imgUrl = pageObj?.imageinfo?.[0]?.url;
          const imgMime = pageObj?.imageinfo?.[0]?.mime ?? "image/jpeg";
          if (imgUrl && (imgMime === "image/jpeg" || imgMime === "image/png")) {
            await mkdir(cacheDir, { recursive: true });
            const ext = imgMime === "image/png" ? "png" : "jpg";
            const localPath = join(cacheDir, `${slugifyName(characterName)}.${ext}`);
            if (!existsSync(localPath)) {
              const dl = await fetch(imgUrl, { headers });
              if (dl.ok) {
                await writeFile(localPath, Buffer.from(await dl.arrayBuffer()));
              }
            }
            if (existsSync(localPath)) {
              brief.wikiImagePath = localPath;
              brief.wikiImageMimeType = imgMime;
            }
          }
        }
      } catch {
        // Non-fatal: continue with text-grounded canon appearance
      }
    }
  }

  return brief;
}

/** Formats a compact canon appearance block for Stage 3 character prompts. */
export function formatCanonAppearanceCue(brief?: CanonCharacterBrief): string {
  if (!brief) return "";
  const parts: string[] = [];
  if (brief.wikiRace) parts.push(`Ancestry/Race: ${brief.wikiRace}.`);
  if (brief.wikiAppearanceLine) parts.push(`Canon appearance: ${brief.wikiAppearanceLine}.`);
  if (brief.wikiLeadSummary) parts.push(brief.wikiLeadSummary);
  if (brief.epubAppearanceSnippets.length > 0) {
    parts.push(`Textual details from the novel: ${brief.epubAppearanceSnippets.slice(0, 2).join(" ")}`);
  }
  return parts.join(" ").trim();
}
