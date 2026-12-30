import { useEffect, useMemo, useRef, useState } from "react";
import type { ChapterGuide, Theme } from "@marginalia/schema";

interface Props {
  bookSlug: string;
  bookTitle: string;
  revisionId: string;
  chapters: ChapterGuide[];
  themes: Theme[];
  plateBaseUrl?: string;
}

function resolvePlateSrc(assetKey: string, plateBaseUrl: string): string {
  if (/^https?:\/\//i.test(assetKey) || assetKey.startsWith("/")) return assetKey;
  return `${plateBaseUrl.replace(/\/+$/, "")}/${assetKey.replace(/^\/+/, "")}`;
}

function splitParas(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export default function SideBySideReader({
  bookSlug,
  bookTitle,
  revisionId,
  chapters,
  themes,
  plateBaseUrl = "/api/plates",
}: Props) {
  const [activeThemeId, setActiveThemeId] = useState<string | null>(null);
  const [showThemes, setShowThemes] = useState(false);
  const [showPlates, setShowPlates] = useState(true);
  const [viewMode, setViewMode] = useState<"focused" | "all">("focused");
  const hasAnyPlates = useMemo(() => chapters.some((c) => Boolean(c.plate)), [chapters]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [errataChapter, setErrataChapter] = useState<ChapterGuide | null>(null);
  const [errataCategory, setErrataCategory] = useState("factual_error");
  const [errataDesc, setErrataDesc] = useState("");
  const [errataHandle, setErrataHandle] = useState("");
  const [errataStatus, setErrataStatus] = useState<string | null>(null);
  const [submittingErrata, setSubmittingErrata] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const themeMap = useMemo(() => new Map(themes.map((t) => [t.id, t])), [themes]);
  const chapterIndexById = useMemo(
    () => new Map(chapters.map((c, idx) => [c.chapterId, idx])),
    [chapters],
  );
  const chapterTitleById = useMemo(
    () => new Map(chapters.map((c) => [c.chapterId, c.title])),
    [chapters],
  );

  const visibleChapters = useMemo(() => {
    if (!activeThemeId) return chapters;
    return chapters.filter((ch) => ch.themeIds.includes(activeThemeId));
  }, [chapters, activeThemeId]);

  const activeChapter = chapters[currentIdx] ?? chapters[0];

  useEffect(() => {
    const syncFromHash = () => {
      const hash = window.location.hash.replace(/^#/, "");
      if (!hash) return;
      const idx = chapterIndexById.get(hash);
      if (idx !== undefined) setCurrentIdx(idx);
    };
    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, [chapterIndexById]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      ) {
        return;
      }
      if (e.key === "j" || e.key === "ArrowRight") {
        setCurrentIdx((prev) => Math.min(chapters.length - 1, prev + 1));
      } else if (e.key === "k" || e.key === "ArrowLeft") {
        setCurrentIdx((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [chapters.length]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  const openErrata = (ch: ChapterGuide) => {
    setErrataChapter(ch);
    setErrataCategory("factual_error");
    setErrataDesc("");
    setErrataHandle("");
    setErrataStatus(null);
    dialogRef.current?.showModal();
  };

  const submitErrata = async () => {
    if (!errataChapter || errataDesc.trim().length < 5) return;
    setSubmittingErrata(true);
    setErrataStatus(null);
    try {
      const res = await fetch("/api/errata", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          revisionId,
          chapterId: errataChapter.chapterId,
          category: errataCategory,
          description: errataDesc.trim(),
          reporterHandle: errataHandle.trim() || null,
        }),
      });
      if (res.ok) {
        setErrataStatus("Erratum recorded for the next revision.");
        setErrataDesc("");
        return;
      }
      setErrataStatus("Could not reach the database; use Copy JSON below instead.");
    } catch {
      setErrataStatus("Could not reach /api/errata; use Copy JSON below instead.");
    } finally {
      setSubmittingErrata(false);
    }
  };

  const copyErrataReport = async () => {
    if (!errataChapter) return;
    const payload = JSON.stringify(
      {
        bookSlug,
        revisionId,
        chapterId: errataChapter.chapterId,
        chapterTitle: errataChapter.title,
        category: errataCategory,
        description: errataDesc.trim(),
        reporterHandle: errataHandle.trim() || null,
      },
      null,
      2,
    );
    try {
      await navigator.clipboard.writeText(payload);
      setErrataStatus("Copied structured erratum JSON to clipboard.");
    } catch {
      setErrataStatus("Clipboard unavailable in this browser.");
    }
  };

  const jumpToChapter = (chapterId: string) => {
    const idx = chapterIndexById.get(chapterId);
    if (idx === undefined) return;
    setCurrentIdx(idx);
    window.history.replaceState(null, "", `#${chapterId}`);
    if (viewMode === "all") {
      document.getElementById(chapterId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const renderChapterSpread = (ch: ChapterGuide, isFirst: boolean, deferred: boolean) => {
    const HeadingTag = isFirst && viewMode === "focused" ? "h1" : "h2";
    const ColHeadingTag = HeadingTag === "h1" ? "h2" : "h3";
    const DeltaHeadingTag = HeadingTag === "h1" ? "h3" : "h4";

    return (
      <section
        key={ch.chapterId}
        id={ch.chapterId}
        className={deferred ? "chapter-spread chapter-deferred" : "chapter-spread"}
      >
        <div className="spread-head">
          <HeadingTag>
            {ch.part ? `${ch.part} · ` : ""}
            {ch.title}
          </HeadingTag>
          <p className="spread-beat">{ch.oneLineBeat}</p>
          <p className="spread-meta tabular">
            POV: {ch.povCharacters.join(", ") || "Narrator"} · {ch.setting} ·{" "}
            {ch.wordCount.toLocaleString()} source words
          </p>
        </div>

        {showPlates && ch.plate && (
          <figure className="chapter-frontispiece">
            <div className="chapter-plate-mat">
              <img
                src={resolvePlateSrc(ch.plate.webAssetKey, plateBaseUrl)}
                alt={ch.plate.caption}
                loading="lazy"
                decoding="async"
              />
            </div>
            <figcaption className="chapter-plate-caption">
              <span className="tabular plate-num">{ch.plate.plateNumber}</span>
              <span>{ch.plate.caption}</span>
            </figcaption>
          </figure>
        )}

        {ch.epigraph && (
          <aside className="chapter-epigraph" aria-label="Chapter epigraph">
            {ch.epigraph.excerpt && <p className="epigraph-excerpt">"{ch.epigraph.excerpt}"</p>}
            {ch.epigraph.attribution && (
              <p className="epigraph-attr">
                {ch.epigraph.attribution}
                {ch.epigraph.sourceWork ? `, ${ch.epigraph.sourceWork}` : ""}
              </p>
            )}
            <p className="epigraph-meaning">
              <strong>Epigraph meaning:</strong> {ch.epigraph.thematicMeaning}
              {ch.epigraph.hindsightConnection ? ` ${ch.epigraph.hindsightConnection}` : ""}
            </p>
          </aside>
        )}

        <div className="split-columns">
          <article>
            <ColHeadingTag className="col-heading">
              <span
                className="plane-sq"
                style={{ backgroundColor: "var(--plane-vermilion)" }}
                aria-hidden="true"
              />
              <span>Plot summary</span>
            </ColHeadingTag>
            <div className="prose-column">
              {splitParas(ch.summary).map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>

            {ch.scenes && ch.scenes.length > 1 && (
              <details className="scenes-accordion">
                <summary>Scene-by-scene breakdown ({ch.scenes.length} POV cuts)</summary>
                <ol className="scenes-list">
                  {ch.scenes.map((sc) => (
                    <li key={sc.sceneIndex}>
                      <strong>{sc.povCharacter}</strong> ({sc.setting}): {sc.beatSummary}
                    </li>
                  ))}
                </ol>
              </details>
            )}

            {ch.anchorQuotes.length > 0 && (
              <div className="quotes-stack">
                {ch.anchorQuotes.map((q, i) => (
                  <blockquote key={i} className="quote-box">
                    <p>"{q.quote}"</p>
                    <footer className="quote-meta">
                      {q.speaker}
                      {q.verified ? " · Verified quote" : ""}
                    </footer>
                    <p className="quote-sig">{q.significance}</p>
                  </blockquote>
                ))}
              </div>
            )}
          </article>

          <article>
            <ColHeadingTag className="col-heading">
              <span
                className="plane-sq"
                style={{ backgroundColor: "var(--plane-indigo)" }}
                aria-hidden="true"
              />
              <span>Literary analysis</span>
            </ColHeadingTag>
            <div className="prose-column">
              {splitParas(ch.analysis).map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>

            {ch.foreshadowingAndPayoffs.length > 0 && (
              <div className="payoff-stack">
                {ch.foreshadowingAndPayoffs.map((item, i) => (
                  <div key={i} className="payoff-box">
                    <div className="payoff-title">
                      {item.type.charAt(0).toUpperCase() + item.type.slice(1)}
                      {item.targetChapterIds.length > 0 && (
                        <span>
                          {" · "}
                          {item.targetChapterIds.map((tid, idx) => (
                            <span key={tid}>
                              {idx > 0 ? ", " : ""}
                              <button
                                type="button"
                                className="inline-jump"
                                onClick={() => jumpToChapter(tid)}
                              >
                                {chapterTitleById.get(tid) ?? tid}
                              </button>
                            </span>
                          ))}
                        </span>
                      )}
                    </div>
                    <p>{item.detail}</p>
                  </div>
                ))}
              </div>
            )}

            {(ch.characterShifts.length > 0 || ch.worldbuildingDelta.length > 0) && (
              <div className="delta-grid">
                {ch.characterShifts.length > 0 && (
                  <div className="delta-block">
                    <DeltaHeadingTag>Character shifts</DeltaHeadingTag>
                    <ul>
                      {ch.characterShifts.map((s, i) => (
                        <li key={i}>
                          <strong>{s.character}:</strong> {s.shift}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {ch.worldbuildingDelta.length > 0 && (
                  <div className="delta-block">
                    <DeltaHeadingTag>Worldbuilding revealed</DeltaHeadingTag>
                    <ul>
                      {ch.worldbuildingDelta.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </article>
        </div>
      </section>
    );
  };

  return (
    <div className="reader-shell">
      <div className="reader-bar">
        <div className="reader-bar-row">
          <div className="reader-nav-left">
            <a href={`/books/${bookSlug}`} className="reader-book-link">
              ← {bookTitle}
            </a>
            <label className="sr-only" htmlFor="reader-chapter-jump">
              Jump to chapter
            </label>
            <select
              id="reader-chapter-jump"
              className="reader-ch-select"
              value={activeChapter?.chapterId ?? ""}
              onChange={(e) => jumpToChapter(e.target.value)}
            >
              {chapters.map((ch) => (
                <option key={ch.chapterId} value={ch.chapterId}>
                  {ch.index}. {ch.title}
                </option>
              ))}
            </select>
          </div>

          <div className="reader-controls">
            <button
              type="button"
              className="quiet-btn"
              aria-expanded={showThemes}
              onClick={() => setShowThemes((v) => !v)}
            >
              {activeThemeId
                ? `Theme: ${themeMap.get(activeThemeId)?.name ?? "Filtered"}`
                : "Themes & map"}
            </button>
            {hasAnyPlates && (
              <button
                type="button"
                className="quiet-btn"
                aria-pressed={showPlates}
                onClick={() => setShowPlates((v) => !v)}
              >
                {showPlates ? "Hide plates" : "Show plates"}
              </button>
            )}
            <button
              type="button"
              className="quiet-btn"
              aria-pressed={viewMode === "all"}
              onClick={() => setViewMode((m) => (m === "focused" ? "all" : "focused"))}
            >
              {viewMode === "focused" ? `All ${visibleChapters.length} chapters` : "Single chapter"}
            </button>
            {activeChapter && (
              <button
                type="button"
                className="quiet-btn"
                onClick={() => openErrata(activeChapter)}
              >
                Flag erratum
              </button>
            )}
          </div>
        </div>

        {showThemes && (
          <div className="theme-drawer">
            <div className="theme-filter-row" role="group" aria-label="Filter chapters by theme">
              <button
                type="button"
                className={`theme-chip-btn${activeThemeId === null ? " is-selected" : ""}`}
                onClick={() => setActiveThemeId(null)}
              >
                All themes ({chapters.length})
              </button>
              {themes.map((t) => {
                const count = chapters.filter((c) => c.themeIds.includes(t.id)).length;
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`theme-chip-btn${activeThemeId === t.id ? " is-selected" : ""}`}
                    onClick={() => setActiveThemeId(activeThemeId === t.id ? null : t.id)}
                  >
                    <span
                      className="plane-sq"
                      style={{ backgroundColor: t.color }}
                      aria-hidden="true"
                    />
                    <span>
                      {t.name} ({count})
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="heatmap-strip" role="navigation" aria-label="Chapter map">
              {chapters.map((ch, idx) => {
                const isCurrent = idx === currentIdx;
                const matchesTheme = !activeThemeId || ch.themeIds.includes(activeThemeId);
                const activeThemeObj = activeThemeId ? themeMap.get(activeThemeId) : null;
                const bg = isCurrent
                  ? "var(--plane-vermilion)"
                  : activeThemeObj && matchesTheme
                    ? activeThemeObj.color
                    : matchesTheme
                      ? "var(--bg-stone)"
                      : "transparent";
                return (
                  <button
                    key={ch.chapterId}
                    type="button"
                    className={`heat-cell${isCurrent ? " is-current" : ""}${
                      !matchesTheme ? " is-dim" : ""
                    }`}
                    style={{ backgroundColor: bg }}
                    title={`${ch.title}: ${ch.oneLineBeat}`}
                    aria-label={`Jump to ${ch.title}`}
                    aria-current={isCurrent ? "true" : undefined}
                    onClick={() => jumpToChapter(ch.chapterId)}
                  >
                    {ch.index}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="reader-body">
        {viewMode === "focused" && activeChapter ? (
          <>
            {renderChapterSpread(activeChapter, true, false)}
            <nav className="chapter-pager" aria-label="Chapter navigation">
              <button
                type="button"
                className="btn-outline"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              >
                <span className="btn-outline-label">
                  Previous: {chapters[currentIdx - 1]?.title ?? "Start"}
                </span>
              </button>
              <span className="pager-pos tabular">
                {currentIdx + 1} of {chapters.length} (j / k)
              </span>
              <button
                type="button"
                className="btn-plane"
                disabled={currentIdx >= chapters.length - 1}
                onClick={() => setCurrentIdx((i) => Math.min(chapters.length - 1, i + 1))}
              >
                <span>Next: {chapters[currentIdx + 1]?.title ?? "End"}</span>
              </button>
            </nav>
          </>
        ) : (
          <div className="all-chapters-list">
            {visibleChapters.map((ch, idx) => renderChapterSpread(ch, idx === 0, idx >= 2))}
          </div>
        )}
      </div>

      <dialog
        ref={dialogRef}
        className="marginalia-dialog"
        aria-labelledby="errata-dialog-title"
        {...({ closedby: "any" } as Record<string, string>)}
      >
        <div className="dialog-head">
          <h1 id="errata-dialog-title">Flag chapter erratum</h1>
          <form method="dialog">
            <button type="submit" className="dialog-close" aria-label="Close errata dialog">
              Close
            </button>
          </form>
        </div>
        {errataChapter && (
          <div className="dialog-body">
            <p className="dialog-meta">
              {bookTitle} · {errataChapter.title}
            </p>
            <p className="dialog-intro">
              Spotted a factual error, sequel spoiler leak, quote mismatch, or first-edition appendix discrepancy? Submit an erratum for the next pipeline revision.
            </p>
            <label className="dialog-field">
              <span>Category</span>
              <select value={errataCategory} onChange={(e) => setErrataCategory(e.target.value)}>
                <option value="factual_error">Factual error in plot or analysis</option>
                <option value="sequel_spoiler_leak">Sequel spoiler leak</option>
                <option value="quote_mismatch">Anchor quote mismatch</option>
                <option value="appendix_erratum">Appendix or edition erratum</option>
                <option value="missing_beat">Missing key plot beat</option>
              </select>
            </label>
            <label className="dialog-field">
              <span>Details (minimum 5 characters)</span>
              <textarea
                rows={4}
                value={errataDesc}
                onChange={(e) => setErrataDesc(e.target.value)}
                placeholder="Describe what is inaccurate and what the source chapter says..."
                autoFocus
              />
            </label>
            <label className="dialog-field">
              <span>GitHub handle or name (optional)</span>
              <input
                type="text"
                value={errataHandle}
                onChange={(e) => setErrataHandle(e.target.value)}
                placeholder="Leave blank to submit anonymously"
              />
            </label>
            {errataStatus && (
              <p className="dialog-footnote" role="status">
                <strong>{errataStatus}</strong>
              </p>
            )}
            <div className="dialog-actions">
              <button
                type="button"
                className="btn-plane"
                disabled={submittingErrata || errataDesc.trim().length < 5}
                onClick={() => void submitErrata()}
              >
                {submittingErrata ? "Submitting..." : "Submit erratum"}
              </button>
              <button
                type="button"
                className="btn-outline"
                disabled={!errataDesc.trim()}
                onClick={() => void copyErrataReport()}
              >
                <span className="btn-outline-label">Copy JSON</span>
              </button>
              <form method="dialog">
                <button type="submit" className="btn-outline">
                  <span className="btn-outline-label">Cancel</span>
                </button>
              </form>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
