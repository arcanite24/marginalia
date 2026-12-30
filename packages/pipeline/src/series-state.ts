import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  SeriesPriorStateSchema,
  type BookGuide,
  type SeriesEntityRecord,
  type SeriesPriorState,
} from "./schema.ts";
import type { ParsedBook, ParsedChapter } from "./epub-parser.ts";

export interface ActiveSeriesBrief {
  priorStateHash: string;
  priorBooksIngested: number[];
  returningEntities: SeriesEntityRecord[];
  matchedEntityIds: string[];
  promptBlock: string;
  estimatedTokens: number;
}

export async function loadSeriesPriorState(filePath: string): Promise<SeriesPriorState> {
  const raw = await readFile(filePath, "utf8");
  return SeriesPriorStateSchema.parse(JSON.parse(raw));
}

export async function saveSeriesPriorState(filePath: string, state: SeriesPriorState): Promise<void> {
  const validated = SeriesPriorStateSchema.parse(state);
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, JSON.stringify(validated, null, 2), "utf8");
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Returns only aliases that are safe to reveal before Book `targetBookIndex`:
 * - firstUsedBook < targetBookIndex
 * - revealBook is null/undefined OR revealBook < targetBookIndex
 */
export function safePriorAliases(entity: SeriesEntityRecord, targetBookIndex: number): string[] {
  return entity.knownAliases
    .filter(
      (a) =>
        a.firstUsedBook < targetBookIndex &&
        (a.revealBook === undefined || a.revealBook === null || a.revealBook < targetBookIndex),
    )
    .map((a) => a.alias);
}

/**
 * Builds a zero-bloat, spoiler-safe ActiveSeriesBrief (2.5k to 6k tokens) for Book N
 * by deterministically scanning Book N's Dramatis Personae and chapter text against
 * the prior SeriesPriorState (strictly requiring upToBookIndex < targetBookIndex).
 *
 * Handles continent-hopping epics (e.g. Malazan Books 2 and 5) without injecting
 * irrelevant characters from other theaters.
 */
export function buildActiveSeriesBrief(
  priorState: SeriesPriorState,
  targetBookIndex: number,
  book: ParsedBook,
  selectedChapters: ParsedChapter[],
): ActiveSeriesBrief {
  if (priorState.upToBookIndex >= targetBookIndex) {
    throw new Error(
      `Spoiler boundary violation: SeriesPriorState covers up to Book ${priorState.upToBookIndex}, which cannot be injected into Book ${targetBookIndex}. Provide a state file compiled strictly from Books 1..${targetBookIndex - 1}.`,
    );
  }

  const priorStateHash = createHash("sha256")
    .update(JSON.stringify(priorState))
    .digest("hex")
    .slice(0, 16);

  // Build searchable corpus from Book N's Dramatis Personae + Glossary + narrative text
  const searchCorpus = [
    book.referenceMatter.dramatisPersonaeText ?? "",
    book.referenceMatter.glossaryText ?? "",
    ...selectedChapters.map((c) => c.text),
  ].join("\n");

  const returningEntities: SeriesEntityRecord[] = [];
  for (const entity of priorState.entityRegistry) {
    const safeAliases = safePriorAliases(entity, targetBookIndex);
    const candidates = [entity.primaryName, ...safeAliases].filter((name) => name.trim().length >= 3);

    const matched = candidates.some((name) => {
      const re = new RegExp(`(?<![A-Za-z])${escapeRegExp(name.trim())}(?![A-Za-z])`, "i");
      return re.test(searchCorpus);
    });

    if (matched) {
      returningEntities.push({
        ...entity,
        knownAliases: entity.knownAliases.filter(
          (a) =>
            a.firstUsedBook < targetBookIndex &&
            (a.revealBook === undefined || a.revealBook === null || a.revealBook < targetBookIndex),
        ),
      });
    }
  }

  const priorBooksIngested = priorState.includedBooks.map((b) => b.index).sort((a, b) => a - b);

  const lines: string[] = [
    `<ACTIVE_SERIES_BRIEF series=${JSON.stringify(priorState.seriesName)} up_to_book="${priorState.upToBookIndex}" target_book="${targetBookIndex}">`,
    "PRIOR-BOOK CANON RULES:",
    `- You may reference events, characters, and terms established in Books ${priorBooksIngested.join(", ")} (explicitly attributing them, e.g. "as established in ${priorState.includedBooks[0]?.title ?? "Book 1"}").`,
    `- NEVER reveal identities, deaths, ascensions, or retcons from Book ${targetBookIndex + 1} or later.`,
    "",
    "PRIOR THEATER SNAPSHOTS:",
    ...priorState.theaterSummaries.map(
      (t) => `- [${t.theater} | as of Book ${t.lastUpdatedBook}]: ${t.summary}`,
    ),
  ];

  if (returningEntities.length > 0) {
    lines.push("", `RETURNING ENTITIES PRESENT IN THIS VOLUME (${returningEntities.length}):`);
    for (const ent of returningEntities.slice(0, 60)) {
      const aliasStr = ent.knownAliases.length > 0 ? ` (aka ${ent.knownAliases.map((a) => a.alias).join(", ")})` : "";
      lines.push(
        `- ${ent.canonicalId} | ${ent.primaryName}${aliasStr} [${ent.status}; last seen Book ${ent.lastSeenBook} in ${ent.lastKnownTheater}]: ${ent.compactStatusLine}`,
      );
    }
  }

  if (priorState.worldMechanicsCanon.length > 0) {
    lines.push("", "ESTABLISHED WORLD MECHANICS (flag expansions/contradictions rather than treating as brand new):");
    for (const m of priorState.worldMechanicsCanon.slice(0, 35)) {
      lines.push(`- ${m.name} (Book ${m.establishedInBook}): ${m.ruleSummary}`);
    }
  }

  const openThreads = priorState.openThreadsLedger.filter((t) => t.status !== "resolved").slice(0, 35);
  if (openThreads.length > 0) {
    lines.push("", "OPEN SERIES THREADS FROM PRIOR BOOKS:");
    for (const th of openThreads) {
      lines.push(`- [${th.threadId} | Book ${th.openedInBook} | ${th.theater}]: ${th.summary}`);
    }
  }

  lines.push("</ACTIVE_SERIES_BRIEF>");
  const promptBlock = lines.join("\n");
  const estimatedTokens = Math.ceil(promptBlock.length / 3.8);

  return {
    priorStateHash,
    priorBooksIngested,
    returningEntities,
    matchedEntityIds: returningEntities.map((e) => e.canonicalId),
    promptBlock,
    estimatedTokens,
  };
}

function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "entity"
  );
}

/**
 * Deterministically merges a completed BookGuide (Book N) into a prior SeriesPriorState
 * (or initializes a new SeriesPriorState for Book 1) without requiring an extra LLM call.
 * Preserves canonical IDs, cross-book master plates, reveal-gated aliases, and theater snapshots.
 */
export function distillNextSeriesState(
  guide: BookGuide,
  opts: {
    seriesSlug: string;
    seriesName: string;
    bookIndex: number;
    theater: string;
    inWorldTimeframe?: string;
    priorState?: SeriesPriorState | null;
  },
): SeriesPriorState {
  const prior = opts.priorState ?? null;
  const entityMap = new Map<string, SeriesEntityRecord>();
  const nameToCanonical = new Map<string, string>();

  if (prior) {
    for (const rec of prior.entityRegistry) {
      entityMap.set(rec.canonicalId, { ...rec, knownAliases: [...rec.knownAliases] });
      nameToCanonical.set(rec.primaryName.toLowerCase(), rec.canonicalId);
      for (const a of rec.knownAliases) {
        nameToCanonical.set(a.alias.toLowerCase(), rec.canonicalId);
      }
    }
  }

  // Index any approved visual masters from this book's Visual Bible for sequel visual continuity
  const visualMasterByEntityId = new Map<string, string>();
  for (const d of guide.visualBible?.dossiers ?? []) {
    if (d.masterPlateAssetKey) {
      visualMasterByEntityId.set(d.entityId, d.masterPlateAssetKey);
    }
  }

  for (const ch of guide.storyBible.characters) {
    const matchedId =
      ch.canonicalSeriesId ??
      nameToCanonical.get(ch.name.toLowerCase()) ??
      ch.aliases.map((a) => nameToCanonical.get(a.toLowerCase())).find(Boolean) ??
      `char:${slugify(ch.name)}`;

    const existing = entityMap.get(matchedId);
    const aliasList = existing ? [...existing.knownAliases] : [];
    const seenAliases = new Set(aliasList.map((a) => a.alias.toLowerCase()));
    seenAliases.add((existing?.primaryName ?? ch.name).toLowerCase());

    for (const alias of ch.aliases) {
      const clean = alias.trim();
      if (!clean || seenAliases.has(clean.toLowerCase())) continue;
      seenAliases.add(clean.toLowerCase());
      aliasList.push({
        alias: clean,
        firstUsedBook: opts.bookIndex,
        revealBook: opts.bookIndex,
      });
    }
    for (const ev of ch.aliasEvolutions ?? []) {
      const clean = ev.name.trim();
      if (!clean || seenAliases.has(clean.toLowerCase())) continue;
      seenAliases.add(clean.toLowerCase());
      aliasList.push({
        alias: clean,
        firstUsedBook: opts.bookIndex,
        revealBook: opts.bookIndex,
      });
    }

    const fateLower = ch.spoilerFate.toLowerCase();
    const status: SeriesEntityRecord["status"] = /\bascend(ed|ant)\b/.test(fateLower)
      ? "ascended"
      : /\breincarnat(ed|ion)|reborn\b/.test(fateLower)
        ? "reincarnated"
        : /\bundead|imass|ghost|spirit\b/.test(fateLower)
          ? "undead"
          : /\b(dies|dead|killed|slain|executed|falls in battle)\b/.test(fateLower)
            ? "dead"
            : /\b(missing|vanishes|unknown|presumed)\b/.test(fateLower)
              ? "missing"
              : "alive";

    const compactWords = ch.spoilerFate.trim().split(/\s+/).slice(0, 30).join(" ");
    const masterPlateAssetKey =
      visualMasterByEntityId.get(ch.id) ?? existing?.masterPlateAssetKey;

    entityMap.set(matchedId, {
      canonicalId: matchedId,
      primaryName: existing?.primaryName ?? ch.name,
      knownAliases: aliasList,
      lastSeenBook: opts.bookIndex,
      lastKnownTheater: opts.theater,
      status,
      compactStatusLine: compactWords,
      ...(masterPlateAssetKey ? { masterPlateAssetKey } : {}),
    });
    nameToCanonical.set(ch.name.toLowerCase(), matchedId);
  }

  // Merge theater summaries
  const theaters = new Map(
    (prior?.theaterSummaries ?? []).map((t) => [t.theater.toLowerCase(), t]),
  );
  const firstPara = guide.overview.executiveSummary.split(/\n{2,}/)[0]?.trim() || guide.overview.oneLineHook;
  theaters.set(opts.theater.toLowerCase(), {
    theater: opts.theater,
    lastUpdatedBook: opts.bookIndex,
    summary: firstPara.slice(0, 900),
  });

  // Merge world mechanics canon
  const mechanics = new Map(
    (prior?.worldMechanicsCanon ?? []).map((m) => [m.name.toLowerCase(), m]),
  );
  for (const m of guide.storyBible.mechanicsAndRules) {
    if (!mechanics.has(m.name.toLowerCase())) {
      mechanics.set(m.name.toLowerCase(), {
        name: m.name,
        establishedInBook: opts.bookIndex,
        ruleSummary: `${m.howItWorks} Limits: ${m.limitationsAndCosts}`.slice(0, 320),
      });
    }
  }

  // Append series-open threads from foreshadowing ledger
  const threads = [...(prior?.openThreadsLedger ?? [])];
  const existingThreadIds = new Set(threads.map((t) => t.threadId));
  for (const entry of guide.storyBible.foreshadowingLedger) {
    if (entry.scope === "series-open-thread") {
      const tid = `b${opts.bookIndex}-${entry.id}`;
      if (!existingThreadIds.has(tid)) {
        existingThreadIds.add(tid);
        threads.push({
          threadId: tid,
          openedInBook: opts.bookIndex,
          theater: opts.theater,
          summary: entry.summary,
          involvedEntityIds: [],
          status: "open",
        });
      }
    }
  }

  const includedBooks = [
    ...(prior?.includedBooks ?? []).filter((b) => b.index !== opts.bookIndex),
    {
      index: opts.bookIndex,
      title: guide.meta.title,
      theater: opts.theater,
      ...(opts.inWorldTimeframe ? { inWorldTimeframe: opts.inWorldTimeframe } : {}),
      oneParagraphState: firstPara.slice(0, 900),
    },
  ].sort((a, b) => a.index - b.index);

  return SeriesPriorStateSchema.parse({
    schemaVersion: 1,
    seriesSlug: opts.seriesSlug,
    seriesName: opts.seriesName,
    upToBookIndex: Math.max(prior?.upToBookIndex ?? 0, opts.bookIndex),
    includedBooks,
    entityRegistry: [...entityMap.values()],
    theaterSummaries: [...theaters.values()],
    worldMechanicsCanon: [...mechanics.values()],
    openThreadsLedger: threads.slice(-45),
    updatedAt: new Date().toISOString(),
  });
}
