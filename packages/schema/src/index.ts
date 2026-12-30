import { z } from "zod";

/** Curated accessible Color-Plane Press palette for theme tracking. */
export const THEME_PALETTE = [
  "#c42e20", // vermilion
  "#1e3a8a", // indigo
  "#c28812", // ochre gold
  "#195942", // forest slate
  "#5b2c6f", // archival plum
  "#8f4214", // burnt ochre
  "#0f5c78", // maritime teal
  "#3b3a36", // matte charcoal
] as const;

export const GuidePresetSchema = z.enum(["balanced", "eco", "fast", "flagship"]);
export const ServiceTierSchema = z.enum(["flex", "standard"]);

export const ThemeSchema = z.object({
  id: z.string().min(1).describe("Short lowercase kebab-case slug, e.g. 'power-and-cost'"),
  name: z.string().min(1).describe("Clear theme title (2-5 words)"),
  color: z.string().min(4).describe("Hex color from palette"),
  shortSummary: z.string().min(1).describe("1-2 sentence distilled definition of this theme in the book"),
  deepEssay: z.string().min(1).describe("2-3 substantive paragraphs tracing how the theme develops and pays off across the entire book"),
  keySymbolsOrMotifs: z.array(z.string()).describe("2-5 recurring symbols, objects, or motifs tied to this theme"),
});

export const CharacterSchema = z.object({
  id: z.string().min(1).describe("Short lowercase kebab-case slug derived from name"),
  name: z.string().min(1),
  aliases: z.array(z.string()).describe("Titles, nicknames, or alternate identities"),
  role: z.enum(["protagonist", "antagonist", "major", "supporting", "lore"]),
  affiliations: z.array(z.string()).describe("Factions, houses, orders, or groups"),
  arcSummary: z.string().min(1).describe("2-4 sentences tracing their full arc with spoilers"),
  motivations: z.string().min(1).describe("Core desires, fears, and internal conflict"),
  spoilerFate: z.string().min(1).describe("Where they end up by the close of the book"),
});

export const FactionSchema = z.object({
  name: z.string().min(1),
  goals: z.string().min(1),
  keyMembers: z.array(z.string()),
  conflicts: z.string().min(1),
});

export const WorldMechanicSchema = z.object({
  name: z.string().min(1),
  category: z.enum(["magic", "technology", "politics", "cosmology", "ecology", "economy", "culture"]),
  howItWorks: z.string().min(1),
  limitationsAndCosts: z.string().min(1),
  plotSignificance: z.string().min(1),
});

export const GlossaryEntrySchema = z.object({
  term: z.string().min(1),
  definition: z.string().min(1),
});

export const TimelineEventSchema = z.object({
  eraOrChapter: z.string().min(1).describe("Backstory era or chapter reference"),
  event: z.string().min(1),
  significance: z.string().min(1),
});

export const ForeshadowingTypeSchema = z.enum(["foreshadowing", "payoff", "parallel", "lore-clue"]);

export const ForeshadowingLedgerEntrySchema = z.object({
  id: z.string().min(1).describe("Short ledger identifier such as 'fs-01'"),
  setupChapterId: z.string().min(1).describe("Exact chapterId from <CHAPTER_INDEX> where the clue or setup appears"),
  payoffChapterId: z.string().min(1).describe("Exact chapterId from <CHAPTER_INDEX> where it pays off or parallels"),
  type: ForeshadowingTypeSchema,
  summary: z.string().min(1).describe("Concise 1-sentence description of the setup-to-payoff connection"),
});

export const StoryBibleSchema = z.object({
  settingOverview: z.string().min(1).describe("2-3 paragraphs on geography, era, cosmology, and atmosphere"),
  characters: z.array(CharacterSchema),
  factions: z.array(FactionSchema),
  mechanicsAndRules: z.array(WorldMechanicSchema),
  glossary: z.array(GlossaryEntrySchema),
  timeline: z.array(TimelineEventSchema),
  foreshadowingLedger: z.array(ForeshadowingLedgerEntrySchema).default([]),
});

export const ForeshadowingItemSchema = z.object({
  type: ForeshadowingTypeSchema,
  detail: z.string().min(1).describe("Specific detail in this chapter and how it connects"),
  targetChapterIds: z
    .array(z.string().min(1))
    .default([])
    .describe("Exact chapterId(s) from <CHAPTER_INDEX> where this pays off or originates"),
  targetChapterRef: z
    .string()
    .optional()
    .describe("Optional human-readable chapter reference fallback"),
});

export const CharacterShiftSchema = z.object({
  character: z.string().min(1),
  shift: z.string().min(1).describe("Permanent delta in knowledge, allegiance, status, or mindset (<=15 words)"),
});

export const AnchorQuoteSchema = z.object({
  quote: z.string().min(1).describe("Short verbatim excerpt (8-35 words) copied directly from this chapter"),
  speaker: z.string().describe("Character speaking, or 'Narrator'"),
  significance: z.string().min(1).describe("Why this exact line matters thematically or structurally"),
  verified: z.boolean().optional(),
  snapped: z.boolean().optional(),
});

export const ChapterGuideSchema = z.object({
  chapterId: z.string().min(1),
  index: z.number().int().min(1),
  part: z.string().nullable().describe("Parent part or book section if applicable"),
  title: z.string().min(1),
  wordCount: z.number().int().min(0),
  povCharacters: z.array(z.string()),
  setting: z.string().min(1),
  oneLineBeat: z.string().min(1).describe("Crisp 1-sentence headline of what changes in this chapter"),
  summary: z.string().min(1).describe("Detailed, spoiler-complete beat-by-beat narrative summary (multiple paragraphs separated by blank lines)"),
  analysis: z.string().min(1).describe("Side-by-side literary, structural, thematic, and craft analysis that adds depth without repeating the plot"),
  themeIds: z.array(z.string()).describe("Theme IDs from the master themes list present in this chapter"),
  foreshadowingAndPayoffs: z.array(ForeshadowingItemSchema),
  worldbuildingDelta: z
    .array(z.string())
    .describe("0 to 2 genuinely new magic/tech rules, factions, or cosmological facts first revealed here; leave [] on >=50% of chapters"),
  characterShifts: z
    .array(CharacterShiftSchema)
    .describe("0 to 2 permanent deltas in status, allegiance, or knowledge (<=15 words each); leave [] when none"),
  anchorQuotes: z.array(AnchorQuoteSchema),
});

export const ExternalContextSchema = z.object({
  publicationHistory: z.string().min(1).describe("Publication year, publisher, series placement, and release context"),
  authorContext: z.string().min(1).describe("How this book fits the author's career, universe, or recurring preoccupations"),
  genreAndLiteraryLineage: z.string().min(1).describe("SFF or literary traditions it draws from, tropes played straight vs. subverted"),
  historicalAndCulturalContext: z.string().min(1).describe("Real-world influences, literary movements, or cultural conversations"),
  criticalReception: z.string().min(1).describe("Consensus praise, common criticisms, awards/nominations, and fan standing"),
  comparableWorks: z.array(
    z.object({
      title: z.string().min(1),
      author: z.string().min(1),
      connection: z.string().min(1).describe("Specific thematic, structural, or stylistic connection"),
    }),
  ),
  sources: z.array(
    z.object({
      title: z.string(),
      url: z.string(),
    }),
  ),
});

export const OverviewSchema = z.object({
  oneLineHook: z.string().min(1).describe("Sharp 1-sentence pitch of the entire book"),
  executiveSummary: z.string().min(1).describe("3-5 paragraphs summarizing the complete story with full spoilers and thematic framing"),
  readOrSkipVerdict: z.object({
    readFullBookIf: z.array(z.string()).describe("3-5 concrete reasons the full prose experience is worth the hours"),
    guideIsEnoughIf: z.array(z.string()).describe("3-5 concrete reasons absorbing the guide gives you most of the value"),
    pacingAndTone: z.string().min(1).describe("Honest assessment of prose density, pacing, tonal shifts, and structure"),
    spoilerIntensity: z.literal("full-spoilers"),
  }),
  plotArc: z.array(
    z.object({
      stage: z.string().min(1).describe("e.g. 'Act I: Setup & Inciting Breach', 'Midpoint Reversal', 'Climax & Resolution'"),
      chapterRange: z.string().min(1),
      summary: z.string().min(1),
    }),
  ),
  keyTakeaways: z.array(z.string()).describe("5-7 sharp analytical takeaways on what the book is really arguing or accomplishing"),
});

export const GuideUsageSchema = z.object({
  totalInputTokens: z.number().int().min(0),
  cachedInputTokens: z.number().int().min(0),
  totalOutputTokens: z.number().int().min(0),
  totalThoughtTokens: z.number().int().min(0),
  apiCalls: z.number().int().min(0),
  durationSec: z.number().min(0),
  pass1InputTokens: z.number().int().min(0).optional(),
  estimatedCostUsd: z.number().min(0).optional(),
});

export const VerificationSchema = z.object({
  expectedChapters: z.number().int().min(0),
  coveredChapters: z.number().int().min(0),
  missingChapterIds: z.array(z.string()),
  totalQuotes: z.number().int().min(0),
  verifiedQuotes: z.number().int().min(0),
  snappedQuotes: z.number().int().min(0).optional(),
  warnings: z.array(z.string()),
  usage: GuideUsageSchema,
});

export const BookGuideSchema = z.object({
  schemaVersion: z.union([z.literal(1), z.literal(2)]),
  meta: z.object({
    title: z.string().min(1),
    author: z.string().min(1),
    series: z
      .object({
        name: z.string(),
        index: z.number().nullable(),
      })
      .nullable(),
    language: z.string().nullable(),
    publisher: z.string().nullable(),
    sourceFilename: z.string(),
    sourceWordCount: z.number().int().min(0),
    estimatedTokens: z.number().int().min(0),
    totalChapters: z.number().int().min(0),
    model: z.string(),
    contextModel: z.string(),
    pipelineVersion: z.string().optional(),
    preset: GuidePresetSchema.optional(),
    serviceTier: ServiceTierSchema.optional(),
    thinkingLevel: z.string().optional(),
    recencyEcho: z.boolean().optional(),
    generatedAt: z.string(),
    coverDataUrl: z.string().nullable().optional(),
  }),
  overview: OverviewSchema,
  themes: z.array(ThemeSchema),
  storyBible: StoryBibleSchema,
  chapters: z.array(ChapterGuideSchema),
  externalContext: ExternalContextSchema,
  verification: VerificationSchema,
});

export type GuidePreset = z.infer<typeof GuidePresetSchema>;
export type ServiceTier = z.infer<typeof ServiceTierSchema>;
export type Theme = z.infer<typeof ThemeSchema>;
export type Character = z.infer<typeof CharacterSchema>;
export type ForeshadowingLedgerEntry = z.infer<typeof ForeshadowingLedgerEntrySchema>;
export type ForeshadowingItem = z.infer<typeof ForeshadowingItemSchema>;
export type StoryBible = z.infer<typeof StoryBibleSchema>;
export type ChapterGuide = z.infer<typeof ChapterGuideSchema>;
export type ExternalContext = z.infer<typeof ExternalContextSchema>;
export type Overview = z.infer<typeof OverviewSchema>;
export type BookGuide = z.infer<typeof BookGuideSchema>;
export type GuideUsage = z.infer<typeof GuideUsageSchema>;

// Intermediate LLM response schemas
export const ThemeLlmSchema = ThemeSchema.omit({ color: true });
export const CharacterLlmSchema = CharacterSchema.omit({ id: true });
export const StoryBibleLlmSchema = StoryBibleSchema.omit({
  characters: true,
  foreshadowingLedger: true,
}).extend({
  characters: z.array(CharacterLlmSchema),
});

export const BiblePassResponseSchema = z.object({
  themes: z.array(ThemeLlmSchema).min(4).max(8),
  storyBible: StoryBibleLlmSchema,
  foreshadowingLedger: z.array(ForeshadowingLedgerEntrySchema),
});

export const ForeshadowingItemLlmSchema = ForeshadowingItemSchema.omit({
  targetChapterRef: true,
});

export const AnchorQuoteLlmSchema = AnchorQuoteSchema.omit({
  verified: true,
  snapped: true,
});

export const ChapterBatchItemSchema = ChapterGuideSchema.omit({
  index: true,
  part: true,
  title: true,
  wordCount: true,
  foreshadowingAndPayoffs: true,
  anchorQuotes: true,
}).extend({
  foreshadowingAndPayoffs: z.array(ForeshadowingItemLlmSchema),
  anchorQuotes: z.array(AnchorQuoteLlmSchema),
});

export const ChapterBatchResponseSchema = z.object({
  chapters: z.array(ChapterBatchItemSchema).min(1),
});

export const ExternalContextResponseSchema = ExternalContextSchema.omit({
  sources: true,
});

export const OverviewLlmSchema = OverviewSchema.extend({
  readOrSkipVerdict: OverviewSchema.shape.readOrSkipVerdict.omit({
    spoilerIntensity: true,
  }),
});

/** Catalog + revision metadata for publishing a guide in Marginalia. */
export const GuideRevisionSummarySchema = z.object({
  revisionId: z.string().min(1),
  bookSlug: z.string().min(1),
  pipelineVersion: z.string().min(1),
  pipelineLabel: z.string().min(1),
  model: z.string().min(1),
  contextModel: z.string().min(1),
  serviceTier: z.string().min(1),
  preset: z.string().min(1),
  costUsd: z.number().min(0),
  inputTokens: z.number().int().min(0),
  cachedTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  thoughtTokens: z.number().int().min(0),
  chaptersExpected: z.number().int().min(0),
  chaptersCovered: z.number().int().min(0),
  quotesTotal: z.number().int().min(0),
  quotesVerified: z.number().int().min(0),
  groundedSourcesCount: z.number().int().min(0),
  sourceType: z.enum(["maintainer", "cli-pr", "sponsored"]),
  contributorHandle: z.string().nullable(),
  generatedAt: z.string(),
  spineColor: z.string(),
});

export type GuideRevisionSummary = z.infer<typeof GuideRevisionSummarySchema>;

export interface SubmissionCheckResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  stats: {
    chaptersCovered: number;
    chaptersExpected: number;
    quoteVerificationRate: number;
    maxQuoteWords: number;
    emDashCount: number;
  };
}

/** Deterministic submission gate for crowdsourced CLI/PR guide bundles. */
export function validateGuideSubmission(guide: BookGuide): SubmissionCheckResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const { expectedChapters, coveredChapters, totalQuotes, verifiedQuotes } = guide.verification;
  if (coveredChapters !== expectedChapters || guide.chapters.length !== expectedChapters) {
    errors.push(`Incomplete chapter coverage: ${coveredChapters}/${expectedChapters} (${guide.chapters.length} entries).`);
  }

  let maxQuoteWords = 0;
  let overLimitQuotes = 0;
  for (const ch of guide.chapters) {
    for (const q of ch.anchorQuotes) {
      const words = q.quote.trim().split(/\s+/).filter(Boolean).length;
      if (words > maxQuoteWords) maxQuoteWords = words;
      if (words > 40) overLimitQuotes++;
    }
  }
  if (overLimitQuotes > 0) {
    errors.push(`${overLimitQuotes} anchor quote(s) exceed the 40-word fair-use ceiling (max ${maxQuoteWords} words).`);
  }

  const quoteRate = totalQuotes > 0 ? verifiedQuotes / totalQuotes : 1;
  if (totalQuotes > 0 && quoteRate < 0.85) {
    warnings.push(`Quote verification rate is ${(quoteRate * 100).toFixed(1)}%, below the 85% target.`);
  }

  const proseFields: string[] = [
    guide.overview.oneLineHook,
    guide.overview.executiveSummary,
    guide.overview.readOrSkipVerdict.pacingAndTone,
    ...guide.themes.flatMap((t) => [t.shortSummary, t.deepEssay]),
    ...guide.chapters.flatMap((c) => [c.oneLineBeat, c.summary, c.analysis]),
  ];
  let emDashCount = 0;
  for (const text of proseFields) {
    const matches = text.match(/—/g);
    if (matches) emDashCount += matches.length;
  }
  if (emDashCount > 0) {
    warnings.push(`Found ${emDashCount} non-quoted em-dash character(s) in guide prose.`);
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: {
      chaptersCovered: coveredChapters,
      chaptersExpected: expectedChapters,
      quoteVerificationRate: quoteRate,
      maxQuoteWords,
      emDashCount,
    },
  };
}
