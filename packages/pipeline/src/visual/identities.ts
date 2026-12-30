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
    "Collector fine-art fantasy book plate painted in matte oil and opaque gouache on textured rag linen.",
    "Disciplined visible brushwork, sculptural shadow masses, crisp architectural geometry, realistic human proportions, natural local colors preserved under atmospheric light.",
    "Restrained traditional pigment harmonies; crisp dark value anchors for clean print reproduction.",
    tailoring,
  ]
    .filter(Boolean)
    .join(" ");

  // Enforce <= 80 words strictly
  const styleBlock = baseBlock.split(/\s+/).slice(0, MAX_STYLE_BLOCK_WORDS).join(" ");

  const house: VisualIdentitySpec = VisualIdentitySpecSchema.parse({
    id: "house",
    name: "Collector Press Concept Art",
    purpose: `Unified traditional oil-and-gouache interior plates, character studies, and architectural scenes for ${opts.bookTitle}.`,
    medium:
      "Traditional oil and opaque matte gouache on toothy primed linen, scanned with subtle dry-brush paper grain like a limited-edition collector press frontispiece.",
    brushworkAndEdges:
      "Confident painter's planes with sharp focal edges on faces, architecture, and foreground silhouettes; looser atmospheric strokes in distant mist, smoke, and skies.",
    lightingPolicy:
      "Scene-driven naturalistic lighting (overcast daylight, oil-lamp warmth, moonlit stone, stormfront glare) rather than a uniform dark cinematic teal-and-orange grade.",
    palettePolicy: `Earthy mineral pigments anchored by deep carbon umber shadows, warm ochre highlights, and restrained book accents: ${paletteNames}. Local colors of cloth, skin, stone, and metal survive lighting honestly.`,
    preserveLocalColors: true,
    spotPalette: opts.spotPalette,
    prohibitions: [
      "No text, lettering, titles, captions, signatures, or watermarks",
      "No glossy digital airbrushing, plastic skin, or CGI video-game armor shine",
      "No neon laser particle clouds or generic glowing magic auras",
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
