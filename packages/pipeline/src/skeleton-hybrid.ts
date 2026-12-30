import type { ParsedBook, ParsedChapter } from "./epub-parser.ts";
import type { ActSkeletonResponseSchema } from "./schema.ts";
import type { z } from "zod";

export const SKELETON_HYBRID_WORD_THRESHOLD = 250_000;
export const SKELETON_HYBRID_TOKEN_THRESHOLD = 360_000;

export type ActSkeleton = z.infer<typeof ActSkeletonResponseSchema>;

export interface ActChunk {
  actLabel: string;
  chapters: ParsedChapter[];
  totalWords: number;
}

/**
 * Partitions a massive novel (>250k words) into ~80k to 120k word Act-aligned chunks,
 * respecting `part` boundaries (e.g. Malazan's 4 internal Books) so Pass 1A reads each
 * chunk at ~140k tokens with peak recall and zero Context Rot.
 */
export function partitionActChunks(chapters: ParsedChapter[], targetWordsPerChunk = 100_000): ActChunk[] {
  if (chapters.length === 0) return [];

  // First group consecutive chapters by `part` if distinct parts exist
  const partGroups: Array<{ part: string | null; chapters: ParsedChapter[]; words: number }> = [];
  for (const ch of chapters) {
    const prev = partGroups[partGroups.length - 1];
    if (prev && prev.part === ch.part) {
      prev.chapters.push(ch);
      prev.words += ch.wordCount;
    } else {
      partGroups.push({ part: ch.part, chapters: [ch], words: ch.wordCount });
    }
  }

  const chunks: ActChunk[] = [];
  let accChapters: ParsedChapter[] = [];
  let accWords = 0;
  let accLabels: string[] = [];

  const flush = () => {
    if (accChapters.length === 0) return;
    const label =
      accLabels.length > 0
        ? [...new Set(accLabels)].join(" / ")
        : `Section ${chunks.length + 1} (Ch. ${accChapters[0]!.index} to ${accChapters[accChapters.length - 1]!.index})`;
    chunks.push({
      actLabel: label,
      chapters: accChapters,
      totalWords: accWords,
    });
    accChapters = [];
    accWords = 0;
    accLabels = [];
  };

  for (const group of partGroups) {
    // If a single part itself exceeds 1.35x targetWordsPerChunk, split it cleanly across chapters
    if (group.words > Math.round(targetWordsPerChunk * 1.35)) {
      flush();
      let sub: ParsedChapter[] = [];
      let subWords = 0;
      let partSlice = 1;
      for (const ch of group.chapters) {
        if (sub.length > 0 && subWords + ch.wordCount > targetWordsPerChunk) {
          chunks.push({
            actLabel: `${group.part ?? "Part"} (Slice ${partSlice++})`,
            chapters: sub,
            totalWords: subWords,
          });
          sub = [];
          subWords = 0;
        }
        sub.push(ch);
        subWords += ch.wordCount;
      }
      if (sub.length > 0) {
        chunks.push({
          actLabel: `${group.part ?? "Part"} (Slice ${partSlice})`,
          chapters: sub,
          totalWords: subWords,
        });
      }
      continue;
    }

    if (accChapters.length > 0 && accWords + group.words > Math.round(targetWordsPerChunk * 1.25)) {
      flush();
    }
    accChapters.push(...group.chapters);
    accWords += group.words;
    if (group.part) accLabels.push(group.part);
  }
  flush();

  return chunks;
}

/** Formats a single chapter with structured `<EPIGRAPH>` and `<SCENE index="k">` boundaries when detected. */
export function formatStructuredChapterBlock(c: ParsedChapter): string {
  const parts: string[] = [];
  if (c.epigraph) {
    const attr = c.epigraph.attribution ? ` attribution=${JSON.stringify(c.epigraph.attribution)}` : "";
    parts.push(`<EPIGRAPH${attr}>\n${c.epigraph.text}\n</EPIGRAPH>`);
  }
  if (c.scenes.length > 1) {
    for (let i = 0; i < c.scenes.length; i++) {
      parts.push(`<SCENE index="${i + 1}">\n${c.scenes[i]!}\n</SCENE>`);
    }
  } else {
    parts.push(c.text);
  }
  return `<CHAPTER id="${c.id}" index="${c.index}" part=${JSON.stringify(c.part ?? "")} title=${JSON.stringify(c.title)} words="${c.wordCount}" scenes="${Math.max(1, c.sceneCount)}">\n${parts.join("\n\n")}\n</CHAPTER>`;
}

/** Compiles all Pass 1A Act skeletons + Authoritative Reference Packet into a ~40k to 50k token Compressed Book Skeleton. */
export function formatCompressedSkeleton(
  book: ParsedBook,
  selectedChapters: ParsedChapter[],
  actSkeletons: ActSkeleton[],
  referencePacket: string,
  activeSeriesBlock?: string,
): string {
  const lines: string[] = [
    `<COMPRESSED_BOOK_SKELETON title=${JSON.stringify(book.title)} author=${JSON.stringify(book.author)} total_chapters="${selectedChapters.length}">`,
    "<CHAPTER_INDEX>",
    ...selectedChapters.map(
      (c) =>
        `  - ${c.id} | #${c.index} | ${c.part ? `[${c.part}] ` : ""}${c.title} (${c.wordCount} words, ${Math.max(1, c.sceneCount)} scenes)`,
    ),
    "</CHAPTER_INDEX>",
  ];

  if (referencePacket) lines.push("", referencePacket);
  if (activeSeriesBlock) lines.push("", activeSeriesBlock);

  for (const act of actSkeletons) {
    lines.push("", `<ACT_SKELETON label=${JSON.stringify(act.actLabel)}>`);
    for (const ch of act.chapterSkeletons) {
      lines.push(
        `  [${ch.chapterId}] POVs: ${ch.povCharacters.join(", ") || "Narrator"} | Setting: ${ch.setting}`,
      );
      if (ch.epigraphNote) lines.push(`    Epigraph: ${ch.epigraphNote}`);
      for (let i = 0; i < ch.sceneBeats.length; i++) {
        lines.push(`    Beat ${i + 1}: ${ch.sceneBeats[i]!}`);
      }
      if (ch.setupsAndClues.length > 0) {
        lines.push(`    Setups/Clues: ${ch.setupsAndClues.join(" ; ")}`);
      }
      if (ch.permanentDeltas.length > 0) {
        lines.push(`    Deltas: ${ch.permanentDeltas.join(" ; ")}`);
      }
    }

    if (act.localCharacters.length > 0) {
      lines.push("  LOCAL CHARACTERS HARVESTED:");
      for (const lc of act.localCharacters) {
        const aliases = lc.aliases.length > 0 ? ` (aka ${lc.aliases.join(", ")})` : "";
        const povTag = lc.isPov ? " [POV]" : "";
        const facTag = lc.faction ? ` [${lc.faction}]` : "";
        lines.push(`    - ${lc.name}${aliases}${povTag}${facTag}: ${lc.actArcAndStatus}`);
      }
    }
    if (act.localMechanics.length > 0) {
      lines.push(`  LOCAL MECHANICS: ${act.localMechanics.join(" | ")}`);
    }
    if (act.localGlossary.length > 0) {
      lines.push(
        `  LOCAL GLOSSARY: ${act.localGlossary.map((g) => `${g.term}: ${g.definition}`).join(" | ")}`,
      );
    }
    if (act.localTimeline.length > 0) {
      lines.push(
        `  LOCAL TIMELINE: ${act.localTimeline.map((t) => `${t.eraOrChapter}: ${t.event}`).join(" | ")}`,
      );
    }
    lines.push("</ACT_SKELETON>");
  }

  lines.push("</COMPRESSED_BOOK_SKELETON>");
  return lines.join("\n");
}
