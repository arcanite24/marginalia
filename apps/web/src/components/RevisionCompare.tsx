import { useMemo, useState } from "react";
import type { ChapterGuide } from "@marginalia/schema";
import type { CatalogRevisionEntry } from "../lib/guides.ts";

export interface ComparableRevisionPayload {
  revision: CatalogRevisionEntry;
  chapters: ChapterGuide[];
}

interface Props {
  bookSlug: string;
  bookTitle: string;
  revisions: ComparableRevisionPayload[];
}

function splitParas(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function pct(part: number, total: number): string {
  if (total <= 0) return "100%";
  return `${((part / total) * 100).toFixed(1)}%`;
}

export default function RevisionCompare({ bookSlug, bookTitle, revisions }: Props) {
  const [leftId, setLeftId] = useState(revisions[0]?.revision.revisionId ?? "");
  const [rightId, setRightId] = useState(
    revisions[1]?.revision.revisionId ?? revisions[0]?.revision.revisionId ?? "",
  );
  const [field, setField] = useState<"summary" | "analysis" | "quotes">("analysis");
  const [chapterIndex, setChapterIndex] = useState(0);

  const left = revisions.find((r) => r.revision.revisionId === leftId) ?? revisions[0];
  const right = revisions.find((r) => r.revision.revisionId === rightId) ?? revisions[1] ?? revisions[0];

  const sharedChapters = useMemo(() => {
    if (!left || !right) return [];
    const rightByIndex = new Map(right.chapters.map((c) => [c.index, c]));
    return left.chapters
      .filter((c) => rightByIndex.has(c.index))
      .map((c) => ({
        index: c.index,
        title: c.title,
        left: c,
        right: rightByIndex.get(c.index)!,
      }));
  }, [left, right]);

  const activePair = sharedChapters[chapterIndex] ?? sharedChapters[0];

  if (!left) return null;

  if (revisions.length < 2) {
    return (
      <div className="compare-single">
        <div className="compare-banner">
          <strong>Single Published Revision ({left.revision.pipelineVersion}):</strong>{" "}
          {bookTitle} currently has one verified build (<code className="mono">{left.revision.revisionId}</code>,{" "}
          <code className="mono">{left.revision.model}</code>, ${left.revision.costUsd.toFixed(2)} USD). When future pipelines such as <code className="mono">v2.2</code> or <code className="mono">v3.0</code> run on this title, they will appear here side by side without overwriting older revisions.
        </div>
        <p className="prose-column" style={{ marginTop: "18px" }}>
          To see a live three-way empirical comparison across real models right now (<code className="mono">gemini-4-neon</code> vs <code className="mono">gemini-helium</code> vs <code className="mono">gemini-3.8-flash</code>), open the comparison ledger on{" "}
          <a href="/books/the-fires-of-december/compare" style={{ fontWeight: 700 }}>
            The Fires of December
          </a>
          .
        </p>
      </div>
    );
  }

  return (
    <div className="compare-shell">
      <div className="compare-selectors">
        <div className="compare-select-box">
          <label htmlFor="rev-a">
            <span className="plane-sq" style={{ backgroundColor: "var(--plane-vermilion)" }} aria-hidden="true" />
            <span>Revision A</span>
          </label>
          <select
            id="rev-a"
            value={left.revision.revisionId}
            onChange={(e) => {
              setLeftId(e.target.value);
              setChapterIndex(0);
            }}
          >
            {revisions.map((r) => (
              <option key={r.revision.revisionId} value={r.revision.revisionId}>
                {r.revision.pipelineVersion} · {r.revision.model} (${r.revision.costUsd.toFixed(2)}, {r.revision.chaptersCovered} ch)
              </option>
            ))}
          </select>
          <p className="rev-note">{left.revision.notes}</p>
        </div>

        <div className="compare-select-box">
          <label htmlFor="rev-b">
            <span className="plane-sq" style={{ backgroundColor: "var(--plane-indigo)" }} aria-hidden="true" />
            <span>Revision B</span>
          </label>
          <select
            id="rev-b"
            value={right.revision.revisionId}
            onChange={(e) => {
              setRightId(e.target.value);
              setChapterIndex(0);
            }}
          >
            {revisions.map((r) => (
              <option key={r.revision.revisionId} value={r.revision.revisionId}>
                {r.revision.pipelineVersion} · {r.revision.model} (${r.revision.costUsd.toFixed(2)}, {r.revision.chaptersCovered} ch)
              </option>
            ))}
          </select>
          <p className="rev-note">{right.revision.notes}</p>
        </div>
      </div>

      <div
        className="bible-table-wrap"
        tabIndex={0}
        role="region"
        aria-label="Revision telemetry comparison"
      >
        <table className="bible-table">
          <thead>
            <tr>
              <th>Metric</th>
              <th>Revision A ({left.revision.model})</th>
              <th>Revision B ({right.revision.model})</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Pipeline & Scope</th>
              <td className="mono">{left.revision.pipelineVersion} · {left.revision.scope}</td>
              <td className="mono">{right.revision.pipelineVersion} · {right.revision.scope}</td>
            </tr>
            <tr>
              <th scope="row">Chapters Covered</th>
              <td className="mono">{left.revision.chaptersCovered}/{left.revision.chaptersExpected}</td>
              <td className="mono">{right.revision.chaptersCovered}/{right.revision.chaptersExpected}</td>
            </tr>
            <tr>
              <th scope="row">Verbatim Quotes Verified</th>
              <td className="mono">
                {left.revision.quotesVerified}/{left.revision.quotesTotal} ({pct(left.revision.quotesVerified, left.revision.quotesTotal)})
              </td>
              <td className="mono">
                {right.revision.quotesVerified}/{right.revision.quotesTotal} ({pct(right.revision.quotesVerified, right.revision.quotesTotal)})
              </td>
            </tr>
            <tr>
              <th scope="row">Input / Cached Tokens</th>
              <td className="mono">
                {left.revision.inputTokens.toLocaleString()} / {left.revision.cachedTokens.toLocaleString()} ({pct(left.revision.cachedTokens, left.revision.inputTokens)})
              </td>
              <td className="mono">
                {right.revision.inputTokens.toLocaleString()} / {right.revision.cachedTokens.toLocaleString()} ({pct(right.revision.cachedTokens, right.revision.inputTokens)})
              </td>
            </tr>
            <tr>
              <th scope="row">Output + Thought Tokens</th>
              <td className="mono">
                {left.revision.outputTokens.toLocaleString()} + {left.revision.thoughtTokens.toLocaleString()}
              </td>
              <td className="mono">
                {right.revision.outputTokens.toLocaleString()} + {right.revision.thoughtTokens.toLocaleString()}
              </td>
            </tr>
            <tr>
              <th scope="row">Wall Duration / API Calls</th>
              <td className="mono">{left.revision.durationSec.toFixed(1)}s · {left.revision.apiCalls} calls</td>
              <td className="mono">{right.revision.durationSec.toFixed(1)}s · {right.revision.apiCalls} calls</td>
            </tr>
            <tr>
              <th scope="row">Actual / Estimated Cost</th>
              <td className="mono"><strong>${left.revision.costUsd.toFixed(2)} USD</strong></td>
              <td className="mono"><strong>${right.revision.costUsd.toFixed(2)} USD</strong></td>
            </tr>
          </tbody>
        </table>
      </div>

      {activePair && (
        <section className="compare-prose-section">
          <div className="compare-controls">
            <div className="chapter-picker">
              <label htmlFor="compare-ch">Shared Chapter ({sharedChapters.length} overlapping):</label>
              <select
                id="compare-ch"
                value={chapterIndex}
                onChange={(e) => setChapterIndex(Number(e.target.value))}
              >
                {sharedChapters.map((pair, idx) => (
                  <option key={pair.index} value={idx}>
                    #{pair.index} · {pair.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="reader-mode-switch" role="group" aria-label="Comparison lens">
              <button
                type="button"
                className={field === "analysis" ? "mode-tab is-active" : "mode-tab"}
                aria-pressed={field === "analysis"}
                onClick={() => setField("analysis")}
              >
                Hindsight Analysis
              </button>
              <button
                type="button"
                className={field === "summary" ? "mode-tab is-active" : "mode-tab"}
                aria-pressed={field === "summary"}
                onClick={() => setField("summary")}
              >
                Plot Summary
              </button>
              <button
                type="button"
                className={field === "quotes" ? "mode-tab is-active" : "mode-tab"}
                aria-pressed={field === "quotes"}
                onClick={() => setField("quotes")}
              >
                Anchor Quotes
              </button>
            </div>
          </div>

          <div className="split-columns">
            <article>
              <h3 className="col-heading">
                <span className="plane-sq" style={{ backgroundColor: "var(--plane-vermilion)" }} aria-hidden="true" />
                <span>
                  {left.revision.model} ({left.revision.pipelineVersion})
                  {field !== "quotes"
                    ? ` · ${wordCount(field === "summary" ? activePair.left.summary : activePair.left.analysis)} words`
                    : ` · ${activePair.left.anchorQuotes.length} quotes`}
                </span>
              </h3>
              {field === "quotes" ? (
                <div className="quotes-stack">
                  {activePair.left.anchorQuotes.map((q, i) => (
                    <blockquote key={i} className="quote-box">
                      <p>"{q.quote}"</p>
                      <footer className="quote-meta">
                        <span>{q.speaker} · {q.verified ? "Verified verbatim" : "Unverified"}</span>
                      </footer>
                    </blockquote>
                  ))}
                </div>
              ) : (
                <div className="prose-column">
                  {splitParas(field === "summary" ? activePair.left.summary : activePair.left.analysis).map(
                    (p, i) => <p key={i}>{p}</p>,
                  )}
                </div>
              )}
            </article>

            <article>
              <h3 className="col-heading">
                <span className="plane-sq" style={{ backgroundColor: "var(--plane-indigo)" }} aria-hidden="true" />
                <span>
                  {right.revision.model} ({right.revision.pipelineVersion})
                  {field !== "quotes"
                    ? ` · ${wordCount(field === "summary" ? activePair.right.summary : activePair.right.analysis)} words`
                    : ` · ${activePair.right.anchorQuotes.length} quotes`}
                </span>
              </h3>
              {field === "quotes" ? (
                <div className="quotes-stack">
                  {activePair.right.anchorQuotes.map((q, i) => (
                    <blockquote key={i} className="quote-box">
                      <p>"{q.quote}"</p>
                      <footer className="quote-meta">
                        <span>{q.speaker} · {q.verified ? "Verified verbatim" : "Unverified"}</span>
                      </footer>
                    </blockquote>
                  ))}
                </div>
              ) : (
                <div className="prose-column">
                  {splitParas(field === "summary" ? activePair.right.summary : activePair.right.analysis).map(
                    (p, i) => <p key={i}>{p}</p>,
                  )}
                </div>
              )}
            </article>
          </div>

          <div style={{ marginTop: "24px" }}>
            <a className="btn-outline" href={`/books/${bookSlug}/read#${activePair.left.chapterId}`}>
              <span className="btn-outline-label">Read {activePair.title} in Full Reader</span>
              <span className="btn-outline-tab" aria-hidden="true">
                <svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor">
                  <polygon points="2,1 11,6 2,11" />
                </svg>
              </span>
            </a>
          </div>
        </section>
      )}
    </div>
  );
}
