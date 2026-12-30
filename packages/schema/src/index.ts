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
export const PipelineArchitectureSchema = z.enum(["single-context", "skeleton-hybrid"]);

export const ThemeSchema = z.object({
  id: z.string().min(1).describe("Short lowercase kebab-case slug, e.g. 'power-and-cost'"),
  name: z.string().min(1).describe("Clear theme title (2-5 words)"),
  color: z.string().min(4).describe("Hex color from palette"),
  shortSummary: z.string().min(1).describe("1-2 sentence distilled definition of this theme in the book"),
  deepEssay: z.string().min(1).describe("2-3 substantive paragraphs tracing how the theme develops and pays off across the entire book"),
  keySymbolsOrMotifs: z.array(z.string()).describe("2-5 recurring symbols, objects, or motifs tied to this theme"),
  seriesThemeId: z.string().min(1).optional().describe("Optional recurring series-level theme ID"),
});

export const AliasEvolutionSchema = z.object({
  name: z.string().min(1),
  kind: z.enum(["alias", "title", "reincarnation", "ascension"]),
  revealedInChapterId: z.string().min(1).optional(),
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
  tier: z.enum(["core", "supporting", "dramatis"]).optional(),
  dramatisGroup: z.string().min(1).optional().describe("Faction or Dramatis Personae grouping, e.g. 'The Malazan 14th Army'"),
  isPovCharacter: z.boolean().optional(),
  firstAppearanceChapterId: z.string().min(1).optional(),
  canonicalSeriesId: z.string().min(1).optional(),
  returningFromBook: z.number().int().min(1).optional(),
  priorBookStatus: z.string().optional(),
  aliasEvolutions: z.array(AliasEvolutionSchema).optional(),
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
  parentSystem: z.string().min(1).optional().describe("Parent cosmology or system, e.g. 'Warrens', 'Holds', 'Deck of Dragons'"),
  relatedEntities: z.array(z.string()).optional(),
});

export const GlossaryEntrySchema = z.object({
  term: z.string().min(1),
  definition: z.string().min(1),
  category: z.string().min(1).optional(),
  fromSourceGlossary: z.boolean().optional(),
  errataNote: z.string().optional(),
});

export const TimelineEventSchema = z.object({
  eraOrChapter: z.string().min(1).describe("Backstory era or chapter reference"),
  event: z.string().min(1),
  significance: z.string().min(1),
});

export const ForeshadowingTypeSchema = z.enum(["foreshadowing", "payoff", "parallel", "lore-clue"]);
export const ForeshadowingScopeSchema = z.enum(["in-book", "prior-book-payoff", "series-open-thread"]);

export const ForeshadowingLedgerEntrySchema = z.object({
  id: z.string().min(1).describe("Short ledger identifier such as 'fs-01'"),
  setupChapterId: z.string().min(1).describe("Exact chapterId from <CHAPTER_INDEX> where the clue or setup appears"),
  payoffChapterId: z.string().min(1).describe("Exact chapterId from <CHAPTER_INDEX> where it pays off or parallels"),
  type: ForeshadowingTypeSchema,
  summary: z.string().min(1).describe("Concise 1-sentence description of the setup-to-payoff connection"),
  scope: ForeshadowingScopeSchema.optional(),
  sourceBookIndex: z.number().int().min(1).optional(),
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
  scope: ForeshadowingScopeSchema.optional(),
  sourceBookIndex: z.number().int().min(1).optional(),
});

export const CharacterShiftSchema = z.object({
  character: z.string().min(1),
  characterId: z.string().min(1).optional(),
  shift: z.string().min(1).describe("Permanent delta in knowledge, allegiance, status, or mindset (<=15 words)"),
});

export const AnchorQuoteSchema = z.object({
  quote: z.string().min(1).describe("Short verbatim excerpt (8-35 words) copied directly from this chapter"),
  speaker: z.string().describe("Character speaking, or 'Narrator'"),
  significance: z.string().min(1).describe("Why this exact line matters thematically or structurally"),
  verified: z.boolean().optional(),
  snapped: z.boolean().optional(),
});

export const ChapterSceneSchema = z.object({
  sceneIndex: z.number().int().min(1),
  povCharacter: z.string().min(1),
  setting: z.string().min(1),
  beatSummary: z.string().min(1),
  keyCharacterIds: z.array(z.string()).optional(),
});

export const ChapterEpigraphSchema = z.object({
  sourceWork: z.string().optional(),
  attribution: z.string().optional(),
  excerpt: z.string().optional().describe("Short verbatim excerpt (<= 40 words) from the chapter epigraph"),
  thematicMeaning: z.string().min(1),
  hindsightConnection: z.string().optional(),
  targetChapterIds: z.array(z.string()).optional(),
  verified: z.boolean().optional(),
});

export const VisualAspectRatioSchema = z.enum(["3:2", "16:9", "3:4", "4:5", "1:1", "2:3", "4:3"]);
export const VisualStagingModeSchema = z.enum(["single-pass", "notan-twostage"]);

export const StylePackWorkSchema = z.object({
  role: z.enum(["portrait", "landscape", "atmosphere", "brushwork-source"]),
  artist: z.string().min(1),
  title: z.string().min(1),
  year: z.string().min(1),
  museum: z.string().min(1),
  license: z.string().min(1).default("CC0-1.0"),
  sourceUrl: z.string().url(),
});

export const StylePackAttributionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  works: z.array(StylePackWorkSchema).min(1),
});

export const ChapterPlateSchema = z.object({
  plateId: z.string().min(1),
  plateNumber: z.string().min(1).describe("Roman numeral label e.g. 'Plate IV'"),
  kind: z.enum(["scene", "location", "concept", "heraldry", "map"]),
  identityId: z.string().min(1).default("house"),
  stagingMode: VisualStagingModeSchema.optional(),
  caption: z.string().min(1).describe("1-2 sentence analytical caption (no em-dashes)"),
  depictedCharacterIds: z.array(z.string()).default([]),
  depictedLocationId: z.string().nullable().default(null),
  entityStateIds: z.array(z.string()).default([]),
  aspectRatio: VisualAspectRatioSchema,
  webAssetKey: z.string().min(1),
  thumbAssetKey: z.string().optional(),
  einkAssetKey: z.string().optional(),
  model: z.string().min(1),
  qaScore: z.number().min(0).max(1),
  einkContrastSpread: z.number().min(0).max(255).optional(),
  regenerations: z.number().int().min(0).default(0),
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
    .describe("Genuinely new magic/tech rules, factions, or cosmological facts first revealed here; leave [] when none"),
  characterShifts: z
    .array(CharacterShiftSchema)
    .describe("Permanent deltas in status, allegiance, or knowledge (<=15 words each); leave [] when none"),
  anchorQuotes: z.array(AnchorQuoteSchema),
  scenes: z.array(ChapterSceneSchema).optional(),
  epigraph: ChapterEpigraphSchema.optional(),
  plate: ChapterPlateSchema.optional(),
});

// --- Visual Bible & Identity Catalogue Schemas (v2.2 / v3) ---

export const DossierKindSchema = z.enum(["person", "species", "place", "artifact", "insignia"]);
export const DossierClassificationSchema = z.enum([
  "stated",
  "inferred",
  "decision-required",
  "unknown",
  "decided",
]);

export const VisualDossierPropertySchema = z.object({
  property: z.string().min(1),
  label: z.string().min(1),
  classification: DossierClassificationSchema,
  value: z.string().nullable(),
  chapterCitations: z.array(z.string()).default([]),
  eraOrChapterScope: z.string().nullable().default(null),
});

export const VisualDossierSchema = z.object({
  entityId: z.string().min(1),
  name: z.string().min(1),
  kind: DossierKindSchema,
  silhouetteHook: z.string().min(1),
  properties: z.array(VisualDossierPropertySchema),
  referencePromptSpec: z.string().min(1),
  masterPlateAssetKey: z.string().optional(),
  masterThumbAssetKey: z.string().optional(),
  masterEinkAssetKey: z.string().optional(),
  reusedFromBookIndex: z.number().int().min(1).optional(),
  qaScore: z.number().min(0).max(1).optional(),
});

export const EntityStateSchema = z.object({
  stateId: z.string().min(1).describe("e.g. 'char-paran@ch-001' or 'char-paran@ch-014'"),
  entityId: z.string().min(1),
  fromChapterId: z.string().min(1),
  toChapterId: z.string().nullable().default(null),
  label: z.string().min(1),
  appearanceSummary: z.string().min(1),
  costumeAndGear: z.string().min(1),
  physicalCondition: z.string().optional(),
});

export const AntiGenericRuleSchema = z.object({
  id: z.string().min(1),
  subjects: z.array(z.string().min(1)).min(1).max(8),
  genericPitfall: z.string().min(1),
  positiveInstruction: z.string().min(1).describe("Positive visible instruction (no leading 'no/never/avoid')"),
});

export const VisualIdentitySpecSchema = z.object({
  id: z.string().min(1).describe("'house', 'atlas', 'heraldry', etc."),
  name: z.string().min(1),
  purpose: z.string().min(1),
  extends: z.literal("house").optional(),
  medium: z.string().min(1),
  brushworkAndEdges: z.string().min(1),
  lightingPolicy: z.string().min(1),
  palettePolicy: z.string().min(1),
  preserveLocalColors: z.literal(true).default(true),
  spotPalette: z
    .array(
      z.object({
        name: z.string().min(1),
        hex: z.string().min(4),
        symbolicRole: z.string().min(1),
      }),
    )
    .min(2)
    .max(5),
  prohibitions: z.array(z.string().min(1)).min(1),
  styleBlock: z.string().min(1).describe("Reviewed model-facing style block (<= 80 words)"),
  anchorAssetKeys: z.array(z.string().min(1)).default([]),
});

export const MagicVisualGrammarSchema = z.object({
  mechanicName: z.string().min(1),
  graphicMotif: z.string().min(1),
  colorKeyHex: z.string().min(4),
  avoidCliches: z.string().min(1),
});

export const MapLabelSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  kind: z.enum(["place", "region", "route", "sea"]),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  size: z.enum(["small", "medium", "large"]).optional(),
});

export const AtlasMapPlateSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  region: z.string().min(1),
  caption: z.string().min(1),
  webAssetKey: z.string().min(1),
  einkAssetKey: z.string().optional(),
  labels: z.array(MapLabelSchema).default([]),
});

export const HeraldryEmblemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  factionOrConcept: z.string().min(1),
  blazonSpec: z.string().min(1),
  webAssetKey: z.string().optional(),
  einkAssetKey: z.string().optional(),
});

export const VisualBibleSchema = z.object({
  model: z.string().min(1).default("gemini-nano-banana-3"),
  qaModel: z.string().min(1).default("gemini-decision-2"),
  stylePack: StylePackAttributionSchema.optional(),
  identities: z.array(VisualIdentitySpecSchema).min(1),
  styleAnchorAssetKey: z.string().optional(),
  styleAnchorThumbKey: z.string().optional(),
  dossiers: z.array(VisualDossierSchema).default([]),
  entityStates: z.array(EntityStateSchema).default([]),
  antiGenericRules: z.array(AntiGenericRuleSchema).default([]),
  magicVisualGrammar: z.array(MagicVisualGrammarSchema).default([]),
  heraldryAndSymbols: z.array(HeraldryEmblemSchema).default([]),
  atlasMaps: z.array(AtlasMapPlateSchema).default([]),
  totalPlatesGenerated: z.number().int().min(0).default(0),
  totalRegenerations: z.number().int().min(0).default(0),
  estimatedIllustrationCostUsd: z.number().min(0).default(0),
});

// --- Multi-Book Series Continuity Schemas ---

export const SeriesContinuitySchema = z.object({
  seriesName: z.string().min(1),
  bookIndex: z.number().int().min(1),
  theater: z.string().min(1),
  inWorldTimeframe: z.string().optional(),
  chronologicalNote: z.string().optional(),
  priorBooksIngested: z.array(z.number().int().min(1)).default([]),
  priorStateHash: z.string().optional(),
  returningCharacterIds: z.array(z.string()).default([]),
  recapBeforeReading: z.string().optional(),
});

export const SeriesEntityAliasSchema = z.object({
  alias: z.string().min(1),
  firstUsedBook: z.number().int().min(1),
  revealBook: z.number().int().min(1).nullable().optional(),
});

export const SeriesEntityRecordSchema = z.object({
  canonicalId: z.string().min(1),
  primaryName: z.string().min(1),
  knownAliases: z.array(SeriesEntityAliasSchema).default([]),
  lastSeenBook: z.number().int().min(1),
  lastKnownTheater: z.string().min(1),
  status: z.enum(["alive", "dead", "ascended", "reincarnated", "missing", "undead", "unknown"]),
  compactStatusLine: z.string().min(1),
  masterPlateAssetKey: z.string().optional(),
});

export const SeriesPriorStateSchema = z.object({
  schemaVersion: z.literal(1),
  seriesSlug: z.string().min(1),
  seriesName: z.string().min(1),
  upToBookIndex: z.number().int().min(1),
  includedBooks: z.array(
    z.object({
      index: z.number().int().min(1),
      title: z.string().min(1),
      theater: z.string().min(1),
      inWorldTimeframe: z.string().optional(),
      oneParagraphState: z.string().min(1),
    }),
  ),
  entityRegistry: z.array(SeriesEntityRecordSchema).default([]),
  theaterSummaries: z
    .array(
      z.object({
        theater: z.string().min(1),
        lastUpdatedBook: z.number().int().min(1),
        summary: z.string().min(1),
      }),
    )
    .default([]),
  worldMechanicsCanon: z
    .array(
      z.object({
        name: z.string().min(1),
        establishedInBook: z.number().int().min(1),
        ruleSummary: z.string().min(1),
      }),
    )
    .default([]),
  openThreadsLedger: z
    .array(
      z.object({
        threadId: z.string().min(1),
        openedInBook: z.number().int().min(1),
        theater: z.string().min(1),
        summary: z.string().min(1),
        involvedEntityIds: z.array(z.string()).default([]),
        status: z.enum(["open", "partially-resolved", "resolved"]),
      }),
    )
    .default([]),
  updatedAt: z.string(),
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

export const PassBreakdownEntrySchema = z.object({
  pass: z.string().min(1),
  model: z.string().min(1),
  tier: ServiceTierSchema,
  inputTokens: z.number().int().min(0),
  cachedTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  thoughtTokens: z.number().int().min(0),
  costUsd: z.number().min(0),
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
  architecture: PipelineArchitectureSchema.optional(),
  passBreakdown: z.array(PassBreakdownEntrySchema).optional(),
  illustrationCostUsd: z.number().min(0).optional(),
  decisionQaCostUsd: z.number().min(0).optional(),
});

export const WikiGroundingReportSchema = z.object({
  wikiName: z.string().min(1),
  apiBaseUrl: z.string().min(1),
  strategy: z.enum(["book-sections", "chapter-subpages-only", "revision-cutoff", "local-dump"]),
  licenseName: z.string().min(1),
  licenseUrl: z.string().min(1),
  spoilerCeilingBook: z.string().min(1),
  spoilerCeilingIndex: z.number().int().min(1),
  pagesConsulted: z.array(
    z.object({
      title: z.string().min(1),
      url: z.string().min(1),
      revid: z.number().int().optional(),
      sectionsUsed: z.array(z.string()).default([]),
    }),
  ),
  filteredSectionsCount: z.number().int().min(0),
  droppedSpoilerRefsCount: z.number().int().min(0),
  droppedCategoriesCount: z.number().int().min(0).default(0),
  ngramOverlapWarnings: z.number().int().min(0).default(0),
});

export const SpoilerAuditReportSchema = z.object({
  model: z.string().min(1),
  checkedItems: z.number().int().min(0),
  flaggedItems: z.array(
    z.object({
      location: z.string().min(1),
      probability: z.number().min(0).max(1),
      confidence: z.number().min(0).max(1),
      reason: z.string().min(1),
    }),
  ),
  regexLeakHits: z.number().int().min(0).default(0),
  costUsd: z.number().min(0).default(0),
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
  wikiGrounding: WikiGroundingReportSchema.optional(),
  spoilerAudit: SpoilerAuditReportSchema.optional(),
});

export const ReferenceMatterMetaSchema = z.object({
  hasDramatisPersonae: z.boolean(),
  hasGlossary: z.boolean(),
  hasBookEpigraph: z.boolean().optional(),
  mapsListed: z.array(z.string()).default([]),
  dramatisWordCount: z.number().int().min(0).optional(),
  glossaryWordCount: z.number().int().min(0).optional(),
});

export const BookGuideSchema = z.object({
  schemaVersion: z.union([z.literal(1), z.literal(2), z.literal(3)]),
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
    referenceMatter: ReferenceMatterMetaSchema.optional(),
  }),
  overview: OverviewSchema,
  themes: z.array(ThemeSchema),
  storyBible: StoryBibleSchema,
  chapters: z.array(ChapterGuideSchema),
  externalContext: ExternalContextSchema,
  seriesContinuity: SeriesContinuitySchema.optional(),
  visualBible: VisualBibleSchema.optional(),
  verification: VerificationSchema,
});

export type GuidePreset = z.infer<typeof GuidePresetSchema>;
export type ServiceTier = z.infer<typeof ServiceTierSchema>;
export type PipelineArchitecture = z.infer<typeof PipelineArchitectureSchema>;
export type Theme = z.infer<typeof ThemeSchema>;
export type Character = z.infer<typeof CharacterSchema>;
export type ForeshadowingLedgerEntry = z.infer<typeof ForeshadowingLedgerEntrySchema>;
export type ForeshadowingItem = z.infer<typeof ForeshadowingItemSchema>;
export type StoryBible = z.infer<typeof StoryBibleSchema>;
export type ChapterScene = z.infer<typeof ChapterSceneSchema>;
export type ChapterEpigraph = z.infer<typeof ChapterEpigraphSchema>;
export type ChapterPlate = z.infer<typeof ChapterPlateSchema>;
export type ChapterGuide = z.infer<typeof ChapterGuideSchema>;
export type VisualBible = z.infer<typeof VisualBibleSchema>;
export type VisualIdentitySpec = z.infer<typeof VisualIdentitySpecSchema>;
export type VisualDossier = z.infer<typeof VisualDossierSchema>;
export type EntityState = z.infer<typeof EntityStateSchema>;
export type AntiGenericRule = z.infer<typeof AntiGenericRuleSchema>;
export type AtlasMapPlate = z.infer<typeof AtlasMapPlateSchema>;
export type MapLabel = z.infer<typeof MapLabelSchema>;
export type SeriesContinuity = z.infer<typeof SeriesContinuitySchema>;
export type SeriesPriorState = z.infer<typeof SeriesPriorStateSchema>;
export type SeriesEntityRecord = z.infer<typeof SeriesEntityRecordSchema>;
export type WikiGroundingReport = z.infer<typeof WikiGroundingReportSchema>;
export type SpoilerAuditReport = z.infer<typeof SpoilerAuditReportSchema>;
export type ExternalContext = z.infer<typeof ExternalContextSchema>;
export type Overview = z.infer<typeof OverviewSchema>;
export type BookGuide = z.infer<typeof BookGuideSchema>;
export type GuideUsage = z.infer<typeof GuideUsageSchema>;

// --- Intermediate LLM response schemas ---

export const ThemeLlmSchema = ThemeSchema.omit({ color: true });
export const CharacterLlmSchema = CharacterSchema.omit({
  id: true,
  firstAppearanceChapterId: true,
});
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

/** Pass 1A response for Skeleton Hybrid: one Act/Book chunk. */
export const ActSkeletonResponseSchema = z.object({
  actLabel: z.string().min(1),
  chapterSkeletons: z.array(
    z.object({
      chapterId: z.string().min(1),
      povCharacters: z.array(z.string()),
      setting: z.string().min(1),
      epigraphNote: z.string().optional(),
      sceneBeats: z.array(z.string().min(1)).min(1),
      setupsAndClues: z.array(z.string()).default([]),
      permanentDeltas: z.array(z.string()).default([]),
    }),
  ),
  localCharacters: z.array(
    z.object({
      name: z.string().min(1),
      aliases: z.array(z.string()).default([]),
      faction: z.string().optional(),
      isPov: z.boolean().default(false),
      actArcAndStatus: z.string().min(1),
    }),
  ),
  localFactions: z.array(z.string()).default([]),
  localMechanics: z.array(z.string()).default([]),
  localGlossary: z.array(GlossaryEntrySchema).default([]),
  localTimeline: z.array(TimelineEventSchema).default([]),
});

/** Pass 1B-1 response for Skeleton Hybrid: themes, setting, factions, mechanics, timeline, ledger. */
export const BiblePassCoreResponseSchema = z.object({
  themes: z.array(ThemeLlmSchema).min(4).max(8),
  settingOverview: z.string().min(1),
  factions: z.array(FactionSchema),
  mechanicsAndRules: z.array(WorldMechanicSchema),
  timeline: z.array(TimelineEventSchema),
  foreshadowingLedger: z.array(ForeshadowingLedgerEntrySchema),
});

/** Pass 1B-2 response for Skeleton Hybrid: tiered cast (up to 100+) and full glossary. */
export const BiblePassCastResponseSchema = z.object({
  characters: z.array(CharacterLlmSchema).min(1),
  glossary: z.array(GlossaryEntrySchema),
});

export const ForeshadowingItemLlmSchema = ForeshadowingItemSchema.omit({
  targetChapterRef: true,
});

export const AnchorQuoteLlmSchema = AnchorQuoteSchema.omit({
  verified: true,
  snapped: true,
});

export const ChapterEpigraphLlmSchema = ChapterEpigraphSchema.omit({
  verified: true,
});

export const ChapterBatchItemSchema = ChapterGuideSchema.omit({
  index: true,
  part: true,
  title: true,
  wordCount: true,
  foreshadowingAndPayoffs: true,
  anchorQuotes: true,
  epigraph: true,
  plate: true,
}).extend({
  foreshadowingAndPayoffs: z.array(ForeshadowingItemLlmSchema),
  anchorQuotes: z.array(AnchorQuoteLlmSchema),
  epigraph: ChapterEpigraphLlmSchema.optional(),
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

/** Visual Bible Stage 1 extraction schema (LLM output before image rendering). */
export const VisualBiblePlanLlmSchema = z.object({
  recommendedStylePackId: z
    .enum(["dark-romantic-oil", "brandywine-adventure", "symbolist-mythic", "golden-age-ink-wash"])
    .optional(),
  housePalette: z
    .array(
      z.object({
        name: z.string().min(1),
        hex: z.string().min(4),
        symbolicRole: z.string().min(1),
      }),
    )
    .min(2)
    .max(5),
  houseStyleAdjustment: z
    .string()
    .describe("Book-specific atmospheric, architectural, and texture tailoring in <= 45 words (no artist names)"),
  dossiers: z.array(
    VisualDossierSchema.omit({
      masterPlateAssetKey: true,
      masterThumbAssetKey: true,
      masterEinkAssetKey: true,
      reusedFromBookIndex: true,
      qaScore: true,
    }),
  ),
  entityStates: z.array(EntityStateSchema),
  antiGenericRules: z.array(AntiGenericRuleSchema),
  magicVisualGrammar: z.array(MagicVisualGrammarSchema),
  heraldryAndSymbols: z.array(
    HeraldryEmblemSchema.omit({ webAssetKey: true, einkAssetKey: true }),
  ),
  plannedChapterPlates: z.array(
    z.object({
      chapterId: z.string().min(1),
      plateNumber: z.string().min(1),
      kind: z.enum(["scene", "location", "concept", "heraldry"]),
      caption: z.string().min(1),
      visualInstant: z.string().min(1),
      cameraAndFraming: z.enum(["close-up", "medium", "wide", "panoramic", "detail", "low-angle"]),
      stagingMode: VisualStagingModeSchema.optional(),
      lighting: z.string().min(1),
      aspectRatio: VisualAspectRatioSchema,
      depictedCharacterIds: z.array(z.string()).max(2),
      depictedLocationId: z.string().nullable(),
      entityStateIds: z.array(z.string()).default([]),
    }),
  ),
  plannedMaps: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(1),
        region: z.string().min(1),
        caption: z.string().min(1),
        terrainPrompt: z.string().min(1),
        labels: z.array(MapLabelSchema).default([]),
      }),
    )
    .default([]),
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

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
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
      const words = countWords(q.quote);
      if (words > maxQuoteWords) maxQuoteWords = words;
      if (words > 40) overLimitQuotes++;
    }
    if (ch.epigraph?.excerpt) {
      const words = countWords(ch.epigraph.excerpt);
      if (words > maxQuoteWords) maxQuoteWords = words;
      if (words > 40) overLimitQuotes++;
    }
  }
  if (overLimitQuotes > 0) {
    errors.push(`${overLimitQuotes} anchor/epigraph quote(s) exceed the 40-word fair-use ceiling (max ${maxQuoteWords} words).`);
  }

  const quoteRate = totalQuotes > 0 ? verifiedQuotes / totalQuotes : 1;
  if (totalQuotes > 0 && quoteRate < 0.85) {
    warnings.push(`Quote verification rate is ${(quoteRate * 100).toFixed(1)}%, below the 85% target.`);
  }

  const proseFields: string[] = [
    guide.overview.oneLineHook,
    guide.overview.executiveSummary,
    guide.overview.readOrSkipVerdict.pacingAndTone,
    ...guide.overview.keyTakeaways,
    ...guide.themes.flatMap((t) => [t.shortSummary, t.deepEssay]),
    guide.storyBible.settingOverview,
    ...guide.storyBible.characters.flatMap((c) => [c.arcSummary, c.motivations, c.spoilerFate]),
    ...guide.storyBible.factions.flatMap((f) => [f.goals, f.conflicts]),
    ...guide.storyBible.mechanicsAndRules.flatMap((m) => [m.howItWorks, m.limitationsAndCosts, m.plotSignificance]),
    ...guide.storyBible.glossary.map((g) => g.definition),
    ...guide.storyBible.foreshadowingLedger.map((f) => f.summary),
    ...guide.chapters.flatMap((c) => [
      c.oneLineBeat,
      c.summary,
      c.analysis,
      ...(c.scenes ?? []).map((s) => s.beatSummary),
      ...(c.epigraph ? [c.epigraph.thematicMeaning, c.epigraph.hindsightConnection ?? ""] : []),
      ...(c.plate ? [c.plate.caption] : []),
    ]),
    guide.externalContext.publicationHistory,
    guide.externalContext.authorContext,
    guide.externalContext.genreAndLiteraryLineage,
    guide.externalContext.historicalAndCulturalContext,
    guide.externalContext.criticalReception,
    ...(guide.visualBible?.atlasMaps.map((m) => m.caption) ?? []),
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
