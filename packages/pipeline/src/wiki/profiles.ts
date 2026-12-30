export type WikiGroundingStrategy = "book-sections" | "chapter-subpages-only" | "revision-cutoff";

export interface WikiOrderedBook {
  index: number;
  title: string;
  aliases: string[];
  releaseCutoffIso?: string;
  theater?: string;
}

export interface WikiSeriesProfile {
  seriesId: string;
  wikiName: string;
  seriesName: string;
  apiBaseUrl: string;
  wikiPageBaseUrl: string;
  strategy: WikiGroundingStrategy;
  license: {
    name: string;
    url: string;
  };
  orderedBooks: WikiOrderedBook[];
  /** Companion, spin-off, or sequel series titles that must always be dropped for main-series safety. */
  excludedBookTitles: string[];
  subpageTemplates: {
    dramatisPersonae?: string;
    glossary?: string;
    prologue?: string;
    chapter?: string;
    epilogue?: string;
  };
}

export const WIKI_SERIES_PROFILES: Record<string, WikiSeriesProfile> = {
  malazan: {
    seriesId: "malazan",
    wikiName: "Malazan Wiki",
    seriesName: "Malazan Book of the Fallen",
    apiBaseUrl: "https://malazan.fandom.com/api.php",
    wikiPageBaseUrl: "https://malazan.fandom.com/wiki/",
    strategy: "book-sections",
    license: {
      name: "CC BY-SA 3.0",
      url: "https://creativecommons.org/licenses/by-sa/3.0/",
    },
    orderedBooks: [
      { index: 1, title: "Gardens of the Moon", aliases: ["GotM", "GM", "Gardens of the Moon"], theater: "Genabackis" },
      { index: 2, title: "Deadhouse Gates", aliases: ["DG", "Deadhouse Gates"], theater: "Seven Cities" },
      { index: 3, title: "Memories of Ice", aliases: ["MoI", "MI", "Memories of Ice"], theater: "Genabackis" },
      { index: 4, title: "House of Chains", aliases: ["HoC", "HC", "House of Chains"], theater: "Seven Cities" },
      { index: 5, title: "Midnight Tides", aliases: ["MT", "Midnight Tides"], theater: "Letheras" },
      { index: 6, title: "The Bonehunters", aliases: ["tBH", "BH", "Bonehunters", "The Bonehunters"], theater: "Seven Cities" },
      { index: 7, title: "Reaper's Gale", aliases: ["RG", "Reaper's Gale"], theater: "Letheras" },
      { index: 8, title: "Toll the Hounds", aliases: ["TtH", "TH", "Toll the Hounds"], theater: "Genabackis" },
      { index: 9, title: "Dust of Dreams", aliases: ["DoD", "DD", "Dust of Dreams"], theater: "Letheras" },
      { index: 10, title: "The Crippled God", aliases: ["tCG", "CG", "The Crippled God"], theater: "Convergence" },
    ],
    excludedBookTitles: [
      "Night of Knives",
      "Return of the Crimson Guard",
      "Stonewielder",
      "Orb Sceptre Throne",
      "Blood and Bone",
      "Assail",
      "Forge of Darkness",
      "Fall of Light",
      "Walk in Shadow",
      "Dancer's Lament",
      "Deadhouse Landing",
      "Kellanved's Reach",
      "Forge of the High Mage",
      "The God is Not Willing",
      "No Life Forsaken",
      "Blood Follows",
      "The Healthy Dead",
      "The Lees of Laughter's End",
      "Crack'd Pot Trail",
      "The Wurms of Blearmouth",
      "The Fiends of Nightmaria",
    ],
    subpageTemplates: {
      dramatisPersonae: "{bookTitle}/Dramatis Personae",
      glossary: "{bookTitle}/Glossary",
      prologue: "{bookTitle}/Prologue",
      chapter: "{bookTitle}/Chapter {n}",
      epilogue: "{bookTitle}/Epilogue",
    },
  },
  wot: {
    seriesId: "wot",
    wikiName: "Wheel of Time Wiki",
    seriesName: "The Wheel of Time",
    apiBaseUrl: "https://wot.fandom.com/api.php",
    wikiPageBaseUrl: "https://wot.fandom.com/wiki/",
    strategy: "chapter-subpages-only",
    license: {
      name: "CC BY-SA 3.0",
      url: "https://creativecommons.org/licenses/by-sa/3.0/",
    },
    orderedBooks: [
      { index: 1, title: "The Eye of the World", aliases: ["EotW", "TEotW", "The Eye of the World"] },
      { index: 2, title: "The Great Hunt", aliases: ["TGH", "The Great Hunt"] },
      { index: 3, title: "The Dragon Reborn", aliases: ["TDR", "The Dragon Reborn"] },
      { index: 4, title: "The Shadow Rising", aliases: ["TSR", "The Shadow Rising"] },
      { index: 5, title: "The Fires of Heaven", aliases: ["TFoH", "FoH", "The Fires of Heaven"] },
      { index: 6, title: "Lord of Chaos", aliases: ["LoC", "Lord of Chaos"] },
      { index: 7, title: "A Crown of Swords", aliases: ["ACoS", "A Crown of Swords"] },
      { index: 8, title: "The Path of Daggers", aliases: ["TPoD", "The Path of Daggers"] },
      { index: 9, title: "Winter's Heart", aliases: ["WH", "Winter's Heart"] },
      { index: 10, title: "Crossroads of Twilight", aliases: ["CoT", "Crossroads of Twilight"] },
      { index: 11, title: "Knife of Dreams", aliases: ["KoD", "Knife of Dreams"] },
      { index: 12, title: "The Gathering Storm", aliases: ["TGS", "The Gathering Storm"] },
      { index: 13, title: "Towers of Midnight", aliases: ["ToM", "Towers of Midnight"] },
      { index: 14, title: "A Memory of Light", aliases: ["AMoL", "A Memory of Light"] },
    ],
    excludedBookTitles: ["New Spring"],
    subpageTemplates: {
      glossary: "{bookTitle}/Glossary",
      prologue: "{bookTitle}/Prologue",
      chapter: "{bookTitle}/Chapter {n}",
      epilogue: "{bookTitle}/Epilogue",
    },
  },
  coppermind: {
    seriesId: "coppermind",
    wikiName: "The Coppermind",
    seriesName: "The Stormlight Archive",
    apiBaseUrl: "https://coppermind.net/w/api.php",
    wikiPageBaseUrl: "https://coppermind.net/wiki/",
    strategy: "revision-cutoff",
    license: {
      name: "CC BY-SA 4.0",
      url: "https://creativecommons.org/licenses/by-sa/4.0/",
    },
    orderedBooks: [
      { index: 1, title: "The Way of Kings", aliases: ["TWoK", "WoK", "The Way of Kings"], releaseCutoffIso: "2014-03-01T00:00:00Z" },
      { index: 2, title: "Words of Radiance", aliases: ["WoR", "Words of Radiance"], releaseCutoffIso: "2017-11-01T00:00:00Z" },
      { index: 3, title: "Oathbringer", aliases: ["OB", "Oathbringer"], releaseCutoffIso: "2020-11-01T00:00:00Z" },
      { index: 4, title: "Rhythm of War", aliases: ["RoW", "Rhythm of War"], releaseCutoffIso: "2024-11-01T00:00:00Z" },
      { index: 5, title: "Wind and Truth", aliases: ["WaT", "Wind and Truth"], releaseCutoffIso: "2026-12-31T00:00:00Z" },
    ],
    excludedBookTitles: ["Edgedancer", "Dawnshard", "The Sunlit Man"],
    subpageTemplates: {},
  },
  awoiaf: {
    seriesId: "awoiaf",
    wikiName: "A Wiki of Ice and Fire",
    seriesName: "A Song of Ice and Fire",
    apiBaseUrl: "https://awoiaf.westeros.org/api.php",
    wikiPageBaseUrl: "https://awoiaf.westeros.org/wiki/",
    strategy: "book-sections",
    license: {
      name: "CC BY-SA 3.0",
      url: "https://creativecommons.org/licenses/by-sa/3.0/",
    },
    orderedBooks: [
      { index: 1, title: "A Game of Thrones", aliases: ["AGoT", "AGOT", "A Game of Thrones"] },
      { index: 2, title: "A Clash of Kings", aliases: ["ACoK", "ACOK", "A Clash of Kings"] },
      { index: 3, title: "A Storm of Swords", aliases: ["ASoS", "ASOS", "A Storm of Swords"] },
      { index: 4, title: "A Feast for Crows", aliases: ["AFfC", "AFFC", "A Feast for Crows"] },
      { index: 5, title: "A Dance with Dragons", aliases: ["ADwD", "ADWD", "A Dance with Dragons"] },
    ],
    excludedBookTitles: ["Fire & Blood", "The World of Ice & Fire", "The Winds of Winter"],
    subpageTemplates: {},
  },
};

export function detectWikiProfile(
  bookTitle: string,
  seriesName: string | null | undefined,
  explicitSource?: string,
): { profile: WikiSeriesProfile; bookIndex: number } | null {
  if (explicitSource === "off" || explicitSource === "none") return null;

  const candidates =
    explicitSource && explicitSource !== "auto"
      ? [WIKI_SERIES_PROFILES[explicitSource.toLowerCase()]].filter((p): p is WikiSeriesProfile => Boolean(p))
      : Object.values(WIKI_SERIES_PROFILES);

  const normTitle = bookTitle.toLowerCase().trim();
  const normSeries = (seriesName ?? "").toLowerCase().trim();

  for (const profile of candidates) {
    for (const book of profile.orderedBooks) {
      if (
        normTitle.includes(book.title.toLowerCase()) ||
        book.title.toLowerCase().includes(normTitle)
      ) {
        return { profile, bookIndex: book.index };
      }
    }
    if (normSeries && normSeries.includes(profile.seriesName.toLowerCase().slice(0, 10))) {
      return { profile, bookIndex: 1 };
    }
  }
  return null;
}
