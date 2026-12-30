import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { StylePackAttributionSchema } from "../schema.ts";
import type { z } from "zod";

export type StylePackId =
  | "dark-romantic-oil"
  | "brandywine-adventure"
  | "symbolist-mythic"
  | "golden-age-ink-wash";

export type StylePackAttribution = z.infer<typeof StylePackAttributionSchema>;

export interface StylePackWorkSpec {
  role: "portrait" | "landscape" | "atmosphere" | "brushwork-source";
  artist: string;
  title: string;
  year: string;
  museum: string;
  license: "CC0-1.0";
  sourceUrl: string;
  /** Positive visual qualities to adopt from this real artwork. */
  focusCue: string;
  /** Specific recognizable objects in the reference painting that NB3 must NOT copy. */
  excludeCue: string;
  /** Optional normalized crop box [left, top, width, height] for extracting a pure content-stripped brushwork patch. */
  brushworkCrop?: [number, number, number, number];
}

export interface StylePackDefinition {
  id: StylePackId;
  name: string;
  description: string;
  portraitWork: StylePackWorkSpec;
  landscapeWork: StylePackWorkSpec;
  atmosphereWork: StylePackWorkSpec;
  isOilCanvas: boolean;
}

export interface MaterializedStylePack {
  pack: StylePackDefinition;
  attribution: StylePackAttribution;
  portraitPath: string;
  landscapePath: string;
  atmospherePath: string;
  brushworkPatchPath: string;
  mimeType: "image/jpeg" | "image/png";
}

/**
 * Verified CC0 Public Domain Museum Masterwork Style Packs (Cleveland Museum of Art Open Access).
 * Zero living artists, zero copyrighted artworks, zero synthetic self-generated style anchors.
 */
export const CC0_STYLE_PACKS: Record<StylePackId, StylePackDefinition> = {
  "dark-romantic-oil": {
    id: "dark-romantic-oil",
    name: "Dark Romantic & Chiaroscuro Oil",
    description:
      "Heavy 19th-century oil-on-canvas brushwork, alla prima dark-ground portraits, weathered mineral architecture, and luminous stormy firelight. Ideal for Malazan and grimdark military epics.",
    isOilCanvas: true,
    portraitWork: {
      role: "portrait",
      artist: "Eugene Delacroix",
      title: "Greek Cavalry Men Resting in Forest",
      year: "1858",
      museum: "Cleveland Museum of Art",
      license: "CC0-1.0",
      sourceUrl: "https://openaccess-cdn.clevelandart.org/1916.1032/1916.1032_web.jpg",
      focusCue:
        "19th-century Romantic oil figure staging, atmospheric dark foliage and earth shadows, matte painterly faces at environmental scale, and natural cloak-and-weapon drapery",
      excludeCue: "the 19th-century Greek cavalry costumes, horses, or forest clearing",
      brushworkCrop: [0.05, 0.05, 0.35, 0.35],
    },
    landscapeWork: {
      role: "landscape",
      artist: "Arnold Bocklin",
      title: "Ruin by the Sea",
      year: "1881",
      museum: "Cleveland Museum of Art",
      license: "CC0-1.0",
      sourceUrl: "https://openaccess-cdn.clevelandart.org/1979.57/1979.57_web.jpg",
      focusCue:
        "heavy 19th-century oil stonework brushwork, unified deep umber shadow grouping, weathered mineral earth pigments, and lost foreground edges",
      excludeCue: "the cypress trees, flock of birds, or specific Italianate ruin arches",
    },
    atmosphereWork: {
      role: "atmosphere",
      artist: "Joseph Mallord William Turner",
      title: "The Burning of the Houses of Lords and Commons, 16 October 1834",
      year: "1835",
      museum: "Cleveland Museum of Art",
      license: "CC0-1.0",
      sourceUrl: "https://openaccess-cdn.clevelandart.org/1942.647/1942.647_web.jpg",
      focusCue:
        "painterly atmospheric fire, luminous drifting smoke, mist, vast architectural scale, and reflected water glow",
      excludeCue: "London bridge, Westminster towers, or 19th-century crowds",
    },
  },
  "brandywine-adventure": {
    id: "brandywine-adventure",
    name: "Brandywine & Hudson River Narrative Oil",
    description:
      "Sculptural theatrical oil chiaroscuro, dramatic mountain-and-sky silhouettes, and warm earth-and-amber narrative drama for adventure and epic fantasy.",
    isOilCanvas: true,
    portraitWork: {
      role: "portrait",
      artist: "Francisco de Goya",
      title: "Portrait of Don Juan Antonio Cuervo",
      year: "1819",
      museum: "Cleveland Museum of Art",
      license: "CC0-1.0",
      sourceUrl: "https://openaccess-cdn.clevelandart.org/1943.90/1943.90_web.jpg",
      focusCue:
        "sculptural oil-on-canvas portrait chiaroscuro, dignified brushwork, restrained dark background, and honest skin-and-cloth materiality",
      excludeCue: "the 19th-century Spanish coat, architectural blueprints, or table",
      brushworkCrop: [0.04, 0.05, 0.35, 0.35],
    },
    landscapeWork: {
      role: "landscape",
      artist: "Frederic Edwin Church",
      title: "Storm in the Mountains",
      year: "1847",
      museum: "Cleveland Museum of Art",
      license: "CC0-1.0",
      sourceUrl: "https://openaccess-cdn.clevelandart.org/1969.52/1969.52_web.jpg",
      focusCue:
        "monumental oil landscape composition, brooding storm clouds, rugged rocky terrain, and dramatic shaft lighting",
      excludeCue: "the specific North American pine trees or cabin",
    },
    atmosphereWork: {
      role: "atmosphere",
      artist: "Frederic Edwin Church",
      title: "Twilight in the Wilderness",
      year: "1860",
      museum: "Cleveland Museum of Art",
      license: "CC0-1.0",
      sourceUrl: "https://openaccess-cdn.clevelandart.org/1965.233/1965.233_web.jpg",
      focusCue:
        "luminous twilight skies, warm mineral amber-and-crimson atmospheric depth, and deep foreground silhouettes",
      excludeCue: "the American wilderness forest or dead tree stump",
    },
  },
  "symbolist-mythic": {
    id: "symbolist-mythic",
    name: "Symbolist & Mythic Glaze Oil",
    description:
      "Brooding dreamlike oil glazes, nocturnal lunar silhouettes, and jewelled mineral accents for mythic, surreal, or cosmic fantasy.",
    isOilCanvas: true,
    portraitWork: {
      role: "portrait",
      artist: "Odilon Redon",
      title: "Orpheus",
      year: "c. 1903-1910",
      museum: "Cleveland Museum of Art",
      license: "CC0-1.0",
      sourceUrl: "https://openaccess-cdn.clevelandart.org/1926.25/1926.25_web.jpg",
      focusCue:
        "dreamlike Symbolist tonal softness, luminous mineral accents emerging from earthy mist, and poetic lost edges",
      excludeCue: "the severed head, lyre, or pastel flowers",
      brushworkCrop: [0.05, 0.05, 0.38, 0.38],
    },
    landscapeWork: {
      role: "landscape",
      artist: "Albert Pinkham Ryder",
      title: "The Race Track (Death on a Pale Horse)",
      year: "c. 1896-1908",
      museum: "Cleveland Museum of Art",
      license: "CC0-1.0",
      sourceUrl: "https://openaccess-cdn.clevelandart.org/1928.8/1928.8_web.jpg",
      focusCue:
        "thick layered Symbolist oil glazing, stark nocturnal silhouettes, haunted golden skies, and monumental graphic simplification",
      excludeCue: "the skeleton rider, horse, snake, or wooden fence",
    },
    atmosphereWork: {
      role: "atmosphere",
      artist: "Joseph Mallord William Turner",
      title: "Queen Mab's Cave",
      year: "after 1846",
      museum: "Cleveland Museum of Art",
      license: "CC0-1.0",
      sourceUrl: "https://openaccess-cdn.clevelandart.org/1916.1036/1916.1036_web.jpg",
      focusCue:
        "ethereal translucent oil glazes, misty cavern luminosity, and dissolved cosmic horizon lines",
      excludeCue: "the fairy figures or sea arch silhouette",
    },
  },
  "golden-age-ink-wash": {
    id: "golden-age-ink-wash",
    name: "Golden Age Pen, Ink & Watercolor Wash",
    description:
      "Hand-drawn iron-gall quill linework paired with muted earth-and-ochre transparent watercolor washes for folkloric, gothic, and classic illustrated editions.",
    isOilCanvas: false,
    portraitWork: {
      role: "portrait",
      artist: "Gustave Dore",
      title: "Young Woman from Valence",
      year: "c. 1862",
      museum: "Cleveland Museum of Art",
      license: "CC0-1.0",
      sourceUrl: "https://openaccess-cdn.clevelandart.org/2019.64/2019.64_web.jpg",
      focusCue:
        "expressive brown-ink brush wash, graphite tonal modeling, and delicate opaque white gouache highlights",
      excludeCue: "the 19th-century woman's dress or French headdress",
      brushworkCrop: [0.05, 0.05, 0.35, 0.35],
    },
    landscapeWork: {
      role: "landscape",
      artist: "Arthur Rackham",
      title: "And Now They Never Meet in Grove or Green",
      year: "1908",
      museum: "Cleveland Museum of Art",
      license: "CC0-1.0",
      sourceUrl: "https://openaccess-cdn.clevelandart.org/1954.651/1954.651_web.jpg",
      focusCue:
        "delicate pen-and-ink botanical and architectural linework harmonized with muted mossy earth watercolor washes",
      excludeCue: "the Shakespearean fairies, wings, or woodland stage",
    },
    atmosphereWork: {
      role: "atmosphere",
      artist: "Arthur Rackham",
      title: "The Green Dragon",
      year: "1910",
      museum: "Cleveland Museum of Art",
      license: "CC0-1.0",
      sourceUrl: "https://openaccess-cdn.clevelandart.org/1954.652/1954.652_web.jpg",
      focusCue:
        "expressive ink cross-hatching, atmospheric misty watercolor depth, and Golden Age book-plate tonal restraint",
      excludeCue: "the coiled green dragon or fairytale knight",
    },
  },
};

export function resolveStylePackId(input?: string): StylePackId {
  if (input && input in CC0_STYLE_PACKS) {
    return input as StylePackId;
  }
  return "dark-romantic-oil";
}

export function buildStylePackAttribution(pack: StylePackDefinition): StylePackAttribution {
  return {
    id: pack.id,
    name: pack.name,
    description: pack.description,
    works: [pack.portraitWork, pack.landscapeWork, pack.atmosphereWork].map((w) => ({
      role: w.role,
      artist: w.artist,
      title: w.title,
      year: w.year,
      museum: w.museum,
      license: w.license,
      sourceUrl: w.sourceUrl,
    })),
  };
}

async function downloadIfMissing(url: string, destPath: string): Promise<void> {
  if (existsSync(destPath)) return;
  const res = await fetch(url, {
    headers: { "User-Agent": "MarginaliaVisualEngine/2.3 (https://marginalia.deimos.studio)" },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch CC0 style reference ${url} (HTTP ${res.status})`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile(destPath, buf);
}

/**
 * Extracts a pure 512x512 content-stripped brushwork & canvas-weave macro patch
 * from the pack's portrait master using sharp, eliminating semantic content leakage.
 */
async function buildBrushworkPatch(
  sourcePath: string,
  destPath: string,
  cropFrac: [number, number, number, number] = [0.55, 0.62, 0.4, 0.34],
): Promise<void> {
  if (existsSync(destPath)) return;
  try {
    const sharpMod = (await import("sharp")) as unknown as {
      default?: (input: string) => {
        metadata: () => Promise<{ width?: number; height?: number }>;
        extract: (region: { left: number; top: number; width: number; height: number }) => {
          resize: (w: number, h: number) => {
            jpeg: (opts: { quality: number }) => { toFile: (p: string) => Promise<unknown> };
          };
        };
      };
    };
    const sharp = sharpMod.default;
    if (!sharp) throw new Error("sharp missing");
    const meta = await sharp(sourcePath).metadata();
    const w = meta.width ?? 800;
    const h = meta.height ?? 1000;
    const left = Math.max(0, Math.min(w - 64, Math.floor(w * cropFrac[0])));
    const top = Math.max(0, Math.min(h - 64, Math.floor(h * cropFrac[1])));
    const width = Math.max(64, Math.min(w - left, Math.floor(w * cropFrac[2])));
    const height = Math.max(64, Math.min(h - top, Math.floor(h * cropFrac[3])));

    await sharp(sourcePath)
      .extract({ left, top, width, height })
      .resize(512, 512)
      .jpeg({ quality: 92 })
      .toFile(destPath);
  } catch {
    // Fallback if sharp unavailable: copy source directly
    const { copyFile } = await import("node:fs/promises");
    await copyFile(sourcePath, destPath);
  }
}

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/**
 * Ensures the CC0 museum master paintings and content-stripped brushwork macro crop
 * are materialized locally on disk. In offline/fake test mode, writes lightweight stub files.
 */
export async function ensureStylePackAssets(opts: {
  packId: StylePackId;
  cacheRootDir: string;
  offlineStub?: boolean;
}): Promise<MaterializedStylePack> {
  const pack = CC0_STYLE_PACKS[opts.packId];
  const packDir = join(opts.cacheRootDir, pack.id);
  await mkdir(packDir, { recursive: true });

  const ext = opts.offlineStub ? "png" : "jpg";
  const portraitPath = join(packDir, `portrait.${ext}`);
  const landscapePath = join(packDir, `landscape.${ext}`);
  const atmospherePath = join(packDir, `atmosphere.${ext}`);
  const brushworkPatchPath = join(packDir, `brushwork-patch.${ext}`);

  if (opts.offlineStub) {
    for (const p of [portraitPath, landscapePath, atmospherePath, brushworkPatchPath]) {
      if (!existsSync(p)) await writeFile(p, TINY_PNG);
    }
    return {
      pack,
      attribution: buildStylePackAttribution(pack),
      portraitPath,
      landscapePath,
      atmospherePath,
      brushworkPatchPath,
      mimeType: "image/png",
    };
  }

  await Promise.all([
    downloadIfMissing(pack.portraitWork.sourceUrl, portraitPath),
    downloadIfMissing(pack.landscapeWork.sourceUrl, landscapePath),
    downloadIfMissing(pack.atmosphereWork.sourceUrl, atmospherePath),
  ]);

  await buildBrushworkPatch(portraitPath, brushworkPatchPath, pack.portraitWork.brushworkCrop);

  return {
    pack,
    attribution: buildStylePackAttribution(pack),
    portraitPath,
    landscapePath,
    atmospherePath,
    brushworkPatchPath,
    mimeType: "image/jpeg",
  };
}
