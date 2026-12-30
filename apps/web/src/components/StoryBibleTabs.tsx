import { useState } from "react";
import type { StoryBible } from "@marginalia/schema";

interface Props {
  storyBible: StoryBible;
  chapterTitleById: Record<string, string>;
  bookSlug: string;
}

type TabKey = "characters" | "factions" | "mechanics" | "glossary" | "timeline" | "foreshadowing";

export default function StoryBibleTabs({ storyBible, chapterTitleById, bookSlug }: Props) {
  const [tab, setTab] = useState<TabKey>("characters");

  const tabs: Array<{ key: TabKey; label: string; count: number }> = [
    { key: "characters", label: "Characters", count: storyBible.characters.length },
    { key: "factions", label: "Factions", count: storyBible.factions.length },
    { key: "mechanics", label: "Mechanics", count: storyBible.mechanicsAndRules.length },
    { key: "glossary", label: "Glossary", count: storyBible.glossary.length },
    { key: "timeline", label: "Timeline", count: storyBible.timeline.length },
    { key: "foreshadowing", label: "Foreshadowing", count: storyBible.foreshadowingLedger.length },
  ];

  return (
    <div className="bible-shell">
      <div className="bible-tablist" role="tablist" aria-label="Story Bible sections">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`tab-${t.key}`}
            aria-selected={tab === t.key}
            aria-controls={`panel-${t.key}`}
            className={`bible-tab${tab === t.key ? " is-active" : ""}`}
            onClick={() => setTab(t.key)}
          >
            <span>{t.label}</span>
            <span className="mono bible-count">{t.count}</span>
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="bible-panel">
        {tab === "characters" && (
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
                {storyBible.characters.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.name}</strong>
                      {c.aliases.length > 0 && (
                        <div className="table-sub">Also: {c.aliases.join(", ")}</div>
                      )}
                    </td>
                    <td className="mono">{c.role}</td>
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
                  <span className="mono mech-cat">{m.category}</span>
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
                <dt>{g.term}</dt>
                <dd>{g.definition}</dd>
              </div>
            ))}
          </dl>
        )}

        {tab === "timeline" && (
          <div className="bible-list">
            {storyBible.timeline.map((ev, i) => (
              <div key={i} className="bible-row">
                <div className="mono table-sub">{ev.eraOrChapter}</div>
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
                      <td className="mono">{entry.id}</td>
                      <td className="mono">{entry.type}</td>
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
      </div>
    </div>
  );
}
