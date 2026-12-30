import { VisualIdentitySpecSchema, type VisualIdentitySpec } from "../schema.ts";

export const MAX_STYLE_BLOCK_WORDS = 80;

/**
 * Denylist ported from autonomous-worldbuilding: never invoke living artists,
 * existing franchises, or "in the style of" imitation phrases.
 */
export const STYLE_DENYLIST: readonly string[] = [
  "in the style of",
  "style of artist",
  "greg rutkowski",
  "hayao miyazaki",
  "miyazaki",
  "yoshitaka amano",
  "simon stålenhag",
  "simon stalenhag",
  "james gurney",
  "craig mullins",
  "artgerm",
  "wlop",
  "loish",
  "ilya kuvshinov",
  "jakub rozalski",
  "tony diterlizzi",
  "brian froud",
  "marc simonetti",
  "michael whelan",
  "donato giancola",
  "studio ghibli",
  "ghibli",
  "pixar",
  "disney",
  "dreamworks",
  "marvel",
  "dc comics",
  "star wars",
  "lord of the rings",
  "tolkien",
  "warhammer",
  "dungeons & dragons",
  "game of thrones",
  "final fantasy",
  "elden ring",
  "dark souls",
  "magic: the gathering",
  "witcher",
  "world of warcraft",
];

function countWords(s: string): number {
  return s.trim() ? s.trim().split(/\s+/).length : 0;
}

/** Validates a VisualIdentitySpec against denylist and word ceiling. */
export function validateVisualIdentity(spec: VisualIdentitySpec): string[] {
  const problems: string[] = [];
  if (countWords(spec.styleBlock) > MAX_STYLE_BLOCK_WORDS) {
    problems.push(`Identity "${spec.id}" styleBlock exceeds ${MAX_STYLE_BLOCK_WORDS} words.`);
  }
  const haystack = [
    spec.medium,
    spec.brushworkAndEdges,
    spec.lightingPolicy,
    spec.palettePolicy,
    spec.styleBlock,
  ]
    .join(" ")
    .toLowerCase();

  for (const banned of STYLE_DENYLIST) {
    if (haystack.includes(banned)) {
      problems.push(`Identity "${spec.id}" references forbidden style term "${banned}".`);
    }
  }
  return problems;
}

export interface BookPaletteColor {
  name: string;
  hex: string;
  symbolicRole: string;
}

/**
 * Builds the default Subterranean Press-grade Collector Fine-Art Concept Art Visual Identity Catalogue:
 * - `house`: Traditional oil-and-gouache SFF collector-edition interior plates with cohesive brushwork,
 *   monumental architecture, realistic grounded proportions, and strict local-color preservation.
 * - `atlas`: Unlabeled antique archival cartography (exact canon names overlaid via SVG).
 * - `heraldry`: Crisp flat editorial gouache emblems and faction/house sigils.
 */
export function buildSubterraneanPressCatalogue(opts: {
  bookTitle: string;
  spotPalette: BookPaletteColor[];
  bookTailoring?: string;
}): VisualIdentitySpec[] {
  const paletteNames = opts.spotPalette.map((p) => `${p.name} (${p.hex})`).join(", ");
  const tailoring = (opts.bookTailoring ?? "").trim();
  const baseBlock = [
    "Full-bleed 19th-century oil painting on primed woven linen extending edge-to-edge to all four borders with zero margin, zero parchment frame, and zero vignette.",
    "Forms are sculpted by broad directional hog-bristle strokes, temperature shifts, and 60% unified umber shadow grouping with zero dark contour outlines.",
    "Lost edges dissolve into shadow while crisp brushwork concentrates solely on the focal plane.",
    tailoring,
  ]
    .filter(Boolean)
    .join(" ");

  // Enforce <= 80 words strictly
  const styleBlock = baseBlock.split(/\s+/).slice(0, MAX_STYLE_BLOCK_WORDS).join(" ");

  const house: VisualIdentitySpec = VisualIdentitySpecSchema.parse({
    id: "house",
    name: "Archival Master Oil Plates",
    purpose: `Unified full-bleed classical oil paintings, dark-ground gallery portraits, and monumental scenes for ${opts.bookTitle}.`,
    medium:
      "Full-bleed 19th-century oil on primed woven linen, painted edge-to-edge with visible hog-bristle impasto, dry-brush scumbling, and translucent dark umber glazes.",
    brushworkAndEdges:
      "Forms defined strictly by value and temperature planes with zero dark comic outlines; lost edges dissolve into unified deep shadows while crisp brushwork locks onto the single focal plane.",
    lightingPolicy:
      "Strong 70/20/10 chiaroscuro and naturalistic scene lighting (stormlight, fireglow, overcast daylight, torchlit shadow) rather than uniform midtone flatness or artificial rim-light halos.",
    palettePolicy: `Traditional mineral oil pigments (raw umber, bone black, yellow ochre, Venetian red, Prussian slate) anchored by book accents: ${paletteNames}. Natural local colors survive lighting honestly.`,
    preserveLocalColors: true,
    spotPalette: opts.spotPalette,
    prohibitions: [
      "No text, lettering, titles, captions, signatures, or watermarks",
      "No fake parchment margins, feathered deckled edges, or decorative vignette borders",
      "No dark comic-book outlines, glossy digital airbrushing, plastic skin, or CGI armor shine",
      "No glowing weapon runes, neon magic cracks, or generic floating particle clouds",
      "No living-artist imitation or franchise visual borrowings",
    ],
    styleBlock,
    anchorAssetKeys: [],
  });

  const atlas: VisualIdentitySpec = VisualIdentitySpecSchema.parse({
    id: "atlas",
    name: "Archival Campaign Atlas",
    purpose: "Unlabeled topographic and regional campaign maps rendered for deterministic SVG canon place-name overlays.",
    extends: "house",
    medium: "Fine sepia and iron-gall ink cartography with restrained watercolor coastline washes on warm archival rag paper.",
    brushworkAndEdges: "Crisp hachured mountain ridges, fine stippled deserts, etched sea contours, and miniature architectural city markers.",
    lightingPolicy: "Flat even top-down archival plate lighting with zero cast shadows or folded-paper gimmicks.",
    palettePolicy: "Warm parchment ground (#F2EDE3), carbon ink linework (#1A1917), muted slate-blue waters, and earthy ochre terrain tints.",
    preserveLocalColors: true,
    spotPalette: opts.spotPalette,
    prohibitions: [
      ...house.prohibitions,
      "Absolutely zero map labels, place names, compass letters, or invented calligraphy on the map image",
    ],
    styleBlock:
      "Top-down archival ink-and-watercolor fantasy campaign map on warm uncoated rag paper, hachured mountains, stippled terrain, muted coastal washes, crisp miniature city marks, flat even lighting, completely unlabeled with zero words or letters.",
    anchorAssetKeys: [],
  });

  const heraldry: VisualIdentitySpec = VisualIdentitySpecSchema.parse({
    id: "heraldry",
    name: "Editorial Heraldry & Sigils",
    purpose: "Flat archival emblems for military divisions, factions, and cosmological houses.",
    extends: "house",
    medium: "Matte gouache and woodblock ink emblem centered on warm uncoated archival paper (#F2EDE3).",
    brushworkAndEdges: "Clean bold symmetrical graphic silhouettes with subtle hand-inked edges.",
    lightingPolicy: "Flat orthographic print presentation with zero 3D bevels, metallic lens flare, or drop shadows.",
    palettePolicy: `Matte carbon ink plus 1 to 2 mineral pigments drawn from ${paletteNames}.`,
    preserveLocalColors: true,
    spotPalette: opts.spotPalette,
    prohibitions: [
      ...house.prohibitions,
      "No Latin mottos, scrolls with text, or metallic 3D game-logo rendering",
    ],
    styleBlock:
      "Flat matte gouache and ink heraldic emblem centered on warm archival paper, bold unmistakable silhouette, subtle hand-painted pigment texture, zero 3D bevels, zero text or lettering.",
    anchorAssetKeys: [],
  });

  return [house, atlas, heraldry];
}
