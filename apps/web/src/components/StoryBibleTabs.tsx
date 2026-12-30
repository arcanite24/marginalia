import { useMemo, useRef, useState } from "react";
import type { StoryBible, VisualBible } from "@marginalia/schema";

interface Props {
  storyBible: StoryBible;
  chapterTitleById: Record<string, string>;
  bookSlug: string;
  visualBible?: VisualBible;
  plateBaseUrl?: string;
}

type TabKey =
  | "characters"
  | "factions"
  | "mechanics"
  | "glossary"
  | "timeline"
  | "foreshadowing"
  | "visual";

function resolvePlateSrc(assetKey: string | undefined, plateBaseUrl: string): string | null {
  if (!assetKey) return null;
  if (/^https?:\/\//i.test(assetKey) || assetKey.startsWith("/")) return assetKey;
  return `${plateBaseUrl.replace(/\/+$/, "")}/${assetKey.replace(/^\/+/, "")}`;
}

export default function StoryBibleTabs({
  storyBible,
  chapterTitleById,
  bookSlug,
  visualBible,
  plateBaseUrl = "/api/plates",
}: Props) {
  const [tab, setTab] = useState<TabKey>("characters");
  const [castTier, setCastTier] = useState<"all" | "core" | "supporting" | "dramatis">("all");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const hasTieredCast = useMemo(
    () => storyBible.characters.some((c) => c.tier !== undefined),
    [storyBible.characters],
  );

  const visibleCharacters = useMemo(() => {
    if (!hasTieredCast || castTier === "all") return storyBible.characters;
    return storyBible.characters.filter((c) => (c.tier ?? "core") === castTier);
  }, [storyBible.characters, hasTieredCast, castTier]);

  const tabs: Array<{ key: TabKey; label: string; count: number }> = [
    { key: "characters", label: "Characters", count: storyBible.characters.length },
    { key: "factions", label: "Factions", count: storyBible.factions.length },
    { key: "mechanics", label: "Mechanics", count: storyBible.mechanicsAndRules.length },
    { key: "glossary", label: "Glossary", count: storyBible.glossary.length },
    { key: "timeline", label: "Timeline", count: storyBible.timeline.length },
    { key: "foreshadowing", label: "Foreshadowing", count: storyBible.foreshadowingLedger.length },
    ...(visualBible
      ? [
          {
            key: "visual" as const,
            label: "Visual Bible",
            count:
              visualBible.dossiers.length +
              visualBible.heraldryAndSymbols.length +
              visualBible.atlasMaps.length,
          },
        ]
      : []),
  ];

  const onTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = tabs.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    const target = tabs[nextIdx];
    if (target) {
      setTab(target.key);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  const houseIdentity = visualBible?.identities.find((i) => i.id === "house") ?? visualBible?.identities[0];

  return (
    <div className="bible-shell">
      <div className="bible-tablist" role="tablist" aria-label="Story Bible sections">
        {tabs.map((t, idx) => (
          <button
            key={t.key}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${t.key}`}
            tabIndex={tab === t.key ? 0 : -1}
            aria-selected={tab === t.key}
            className={`bible-tab${tab === t.key ? " is-active" : ""}`}
            onClick={() => setTab(t.key)}
            onKeyDown={(e) => onTabKeyDown(e, idx)}
          >
            <span>{t.label}</span>
            <span className="tabular bible-count">{t.count}</span>
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="bible-panel">
        {tab === "characters" && (
          <div>
            {hasTieredCast && (
              <div className="cast-filter-bar" role="group" aria-label="Filter character cast tier">
                {(["all", "core", "supporting", "dramatis"] as const).map((tierKey) => (
                  <button
                    key={tierKey}
                    type="button"
                    aria-pressed={castTier === tierKey}
                    className={`cast-filter-btn${castTier === tierKey ? " is-active" : ""}`}
                    onClick={() => setCastTier(tierKey)}
                  >
                    {tierKey === "all"
                      ? `All (${storyBible.characters.length})`
                      : tierKey.charAt(0).toUpperCase() + tierKey.slice(1)}
                  </button>
                ))}
              </div>
            )}
            <div className="bible-table-wrap">
              <table className="bible-table">
                <thead>
                  <tr>
                    <th>Character</th>
                    <th>Role</th>
                    <th>Full Arc and Motivations</th>
                    <th>Book Fate</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleCharacters.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <strong>{c.name}</strong>
                        {c.dramatisGroup && <div className="table-sub">{c.dramatisGroup}</div>}
                        {c.aliases.length > 0 && (
                          <div className="table-sub">Also: {c.aliases.join(", ")}</div>
                        )}
                      </td>
                      <td className="tabular">
                        {c.role}
                        {c.isPovCharacter ? <div className="table-sub">POV</div> : null}
                      </td>
                      <td>
                        <p>{c.arcSummary}</p>
                        <p className="table-sub">{c.motivations}</p>
                      </td>
                      <td>{c.spoilerFate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "factions" && (
          <div className="bible-list">
            {storyBible.factions.map((f, i) => (
              <div key={i} className="bible-row">
                <h3>{f.name}</h3>
                <p><strong>Goals:</strong> {f.goals}</p>
                <p><strong>Conflicts:</strong> {f.conflicts}</p>
                {f.keyMembers.length > 0 && (
                  <p className="table-sub">Key members: {f.keyMembers.join(", ")}</p>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === "mechanics" && (
          <div className="bible-list">
            {storyBible.mechanicsAndRules.map((m, i) => (
              <div key={i} className="bible-row">
                <div className="mech-head">
                  <h3>{m.name}</h3>
                  <span className="mech-cat">
                    {m.parentSystem ? `${m.parentSystem} · ` : ""}
                    {m.category}
                  </span>
                </div>
                <p><strong>How it works:</strong> {m.howItWorks}</p>
                <p><strong>Limits and costs:</strong> {m.limitationsAndCosts}</p>
                <p><strong>Plot significance:</strong> {m.plotSignificance}</p>
              </div>
            ))}
          </div>
        )}

        {tab === "glossary" && (
          <dl className="glossary-list">
            {storyBible.glossary.map((g, i) => (
              <div key={i} className="glossary-row">
                <dt>
                  {g.term}
                  {g.category ? <span className="table-sub"> ({g.category})</span> : null}
                </dt>
                <dd>{g.definition}</dd>
              </div>
            ))}
          </dl>
        )}

        {tab === "timeline" && (
          <div className="bible-list">
            {storyBible.timeline.map((ev, i) => (
              <div key={i} className="bible-row">
                <div className="tabular table-sub">{ev.eraOrChapter}</div>
                <h3>{ev.event}</h3>
                <p>{ev.significance}</p>
              </div>
            ))}
          </div>
        )}

        {tab === "foreshadowing" && (
          <div className="bible-table-wrap">
            {storyBible.foreshadowingLedger.length === 0 ? (
              <p className="table-sub">
                This revision was produced before the v2.1 Foreshadowing Ledger pass. Chapter-level foreshadowing notes remain available inside the Side-by-Side Reader.
              </p>
            ) : (
              <table className="bible-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Type</th>
                    <th>Setup</th>
                    <th>Payoff</th>
                    <th>Connection</th>
                  </tr>
                </thead>
                <tbody>
                  {storyBible.foreshadowingLedger.map((entry) => (
                    <tr key={entry.id}>
                      <td className="tabular">{entry.id}</td>
                      <td>{entry.type}</td>
                      <td>
                        <a href={`/books/${bookSlug}/read#${entry.setupChapterId}`}>
                          {chapterTitleById[entry.setupChapterId] ?? entry.setupChapterId}
                        </a>
                      </td>
                      <td>
                        <a href={`/books/${bookSlug}/read#${entry.payoffChapterId}`}>
                          {chapterTitleById[entry.payoffChapterId] ?? entry.payoffChapterId}
                        </a>
                      </td>
                      <td>{entry.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === "visual" && visualBible && (
          <div className="visual-bible-panel">
            {houseIdentity && (
              <div className="visual-art-colophon">
                <div>
                  <h3>{houseIdentity.name}</h3>
                  <p className="prose-column">{houseIdentity.medium}</p>
                </div>
                <div className="palette-strip" aria-label="Book color palette">
                  {houseIdentity.spotPalette.map((swatch) => (
                    <div key={swatch.name} className="palette-swatch">
                      <span
                        className="palette-chip"
                        style={{ backgroundColor: swatch.hex }}
                        aria-hidden="true"
                      />
                      <div>
                        <strong>{swatch.name}</strong>
                        <div className="table-sub">{swatch.symbolicRole}</div>
                      </div>
                    </div>
                  ))}
                </div>
                {visualBible.stylePack && (
                  <p className="table-sub">
                    <strong>CC0 Museum Reference Pack ({visualBible.stylePack.name}):</strong>{" "}
                    {visualBible.stylePack.works
                      .map((w) => `${w.artist}, "${w.title}" (${w.year}, ${w.museum}, ${w.license})`)
                      .join(" · ")}
                  </p>
                )}
              </div>
            )}

            {visualBible.dossiers.length > 0 && (
              <div className="visual-subsection">
                <h3>Canonical Character &amp; Location Plates ({visualBible.dossiers.length})</h3>
                <div className="visual-dossier-list">
                  {visualBible.dossiers.map((dossier) => {
                    const imgSrc = resolvePlateSrc(
                      dossier.masterThumbAssetKey ?? dossier.masterPlateAssetKey,
                      plateBaseUrl,
                    );
                    const statedProps = dossier.properties.filter(
                      (p) => (p.classification === "stated" || p.classification === "decided") && p.value,
                    );
                    return (
                      <article key={dossier.entityId} className="visual-dossier-row">
                        <div className="visual-plate-mat">
                          {imgSrc ? (
                            <img
                              src={imgSrc}
                              alt={`${dossier.name} visual reference plate`}
                              loading="lazy"
                              decoding="async"
                            />
                          ) : (
                            <div className="visual-plate-placeholder">Reference specification ready</div>
                          )}
                        </div>
                        <div className="visual-dossier-body">
                          <div className="mech-head">
                            <h4>{dossier.name}</h4>
                            <span className="mech-cat">{dossier.kind}</span>
                          </div>
                          <p>{dossier.silhouetteHook}</p>
                          {statedProps.length > 0 && (
                            <ul className="visual-prop-list">
                              {statedProps.slice(0, 6).map((p) => (
                                <li key={p.property}>
                                  <strong>{p.label}:</strong> {p.value}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}

            {visualBible.heraldryAndSymbols.length > 0 && (
              <div className="visual-subsection">
                <h3>Heraldry &amp; Symbols ({visualBible.heraldryAndSymbols.length})</h3>
                <div className="visual-heraldry-grid">
                  {visualBible.heraldryAndSymbols.map((emblem) => {
                    const emblemSrc = resolvePlateSrc(emblem.webAssetKey, plateBaseUrl);
                    return (
                      <figure key={emblem.id} className="heraldry-figure">
                        <div className="visual-plate-mat">
                          {emblemSrc ? (
                            <img
                              src={emblemSrc}
                              alt={`${emblem.name} emblem`}
                              loading="lazy"
                              decoding="async"
                            />
                          ) : (
                            <div className="visual-plate-placeholder">Emblem specification ready</div>
                          )}
                        </div>
                        <figcaption className="heraldry-caption">
                          <strong>{emblem.name}</strong>
                          <div className="table-sub">{emblem.factionOrConcept}</div>
                        </figcaption>
                      </figure>
                    );
                  })}
                </div>
              </div>
            )}

            {visualBible.atlasMaps.length > 0 && (
              <div className="visual-subsection">
                <h3>Campaign Atlas Maps</h3>
                {visualBible.atlasMaps.map((atlas) => {
                  const mapSrc = resolvePlateSrc(atlas.webAssetKey, plateBaseUrl);
                  return (
                    <figure key={atlas.id} className="atlas-figure">
                      <div className="atlas-stage visual-plate-mat">
                        {mapSrc && (
                          <img
                            src={mapSrc}
                            alt={`${atlas.title} unlabeled regional cartography`}
                            loading="lazy"
                            decoding="async"
                          />
                        )}
                        {atlas.labels.length > 0 && (
                          <svg
                            className="atlas-overlay"
                            viewBox="0 0 1000 562"
                            role="img"
                            aria-label={`${atlas.title} place labels`}
                          >
                            {atlas.labels.map((lbl) => (
                              <g key={lbl.id} transform={`translate(${Math.round(lbl.x * 1000)}, ${Math.round(lbl.y * 562)})`}>
                                <circle r="3.5" fill="var(--ink)" />
                                <text
                                  x="8"
                                  y="4"
                                  className={`atlas-label atlas-label-${lbl.size ?? "medium"}`}
                                >
                                  {lbl.label}
                                </text>
                              </g>
                            ))}
                          </svg>
                        )}
                      </div>
                      <figcaption className="plate-caption">
                        <strong>{atlas.title} ({atlas.region}).</strong> {atlas.caption}
                      </figcaption>
                    </figure>
                  );
                })}
              </div>
            )}

            {visualBible.antiGenericRules.length > 0 && (
              <div className="visual-subsection">
                <h3>Continuity &amp; Anti-Generic Visual Rules</h3>
                <ul className="visual-rules-list">
                  {visualBible.antiGenericRules.map((rule) => (
                    <li key={rule.id}>
                      <strong>{rule.subjects.join(", ")}:</strong> {rule.positiveInstruction}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
