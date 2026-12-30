import { useEffect, useMemo, useRef, useState } from "react";
import type { ChapterGuide, Theme } from "@marginalia/schema";

interface Props {
  bookSlug: string;
  bookTitle: string;
  revisionId: string;
  revisionCount: number;
  chapters: ChapterGuide[];
  themes: Theme[];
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
  revisionCount,
  chapters,
  themes,
}: Props) {
  const [activeThemeId, setActiveThemeId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"focused" | "all">("focused");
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
      if (idx !== undefined) {
        setCurrentIdx(idx);
      }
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
        setErrataStatus("Erratum recorded in Cloudflare D1 for the next pipeline revision.");
        setErrataDesc("");
        return;
      }
      setErrataStatus(
        "D1 is not bound in this preview; use Copy JSON below to attach the report to a GitHub issue or PR.",
      );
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
      setErrataStatus("Copied structured chapter_errata JSON to clipboard.");
    } catch {
      setErrataStatus("Clipboard unavailable in this browser context.");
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

  const renderChapterSpread = (ch: ChapterGuide, deferred: boolean) => {
    const chThemes = ch.themeIds
      .map((id) => themeMap.get(id))
      .filter((t): t is Theme => Boolean(t));

    return (
      <section
        key={ch.chapterId}
        id={ch.chapterId}
        className={deferred ? "chapter-spread chapter-deferred" : "chapter-spread"}
      >
        <div className="spread-head">
          <div>
            <h2 className="spread-title">
              {ch.part ? `${ch.part} · ` : ""}
              {ch.title}
            </h2>
            <p className="spread-beat">{ch.oneLineBeat}</p>
            <p className="mono spread-meta">
              POV: {ch.povCharacters.join(", ") || "Narrator"} · Setting: {ch.setting} ·{" "}
              {ch.wordCount.toLocaleString()} source words
            </p>
          </div>
          <div className="spread-themes" aria-label="Chapter themes and tools">
            {chThemes.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`theme-chip-btn${activeThemeId === t.id ? " is-selected" : ""}`}
                onClick={() => setActiveThemeId(activeThemeId === t.id ? null : t.id)}
              >
                <span className="plane-sq" style={{ backgroundColor: t.color }} aria-hidden="true" />
                <span>{t.name}</span>
              </button>
            ))}
            <button
              type="button"
              className="errata-trigger mono"
              onClick={() => openErrata(ch)}
            >
              Flag erratum
            </button>
          </div>
        </div>

        <div className="split-columns">
          <article>
            <h3 className="col-heading">
              <span
                className="plane-sq"
                style={{ backgroundColor: "var(--plane-vermilion)" }}
                aria-hidden="true"
              />
              <span>Plot and POV Summary</span>
            </h3>
            <div className="prose-column">
              {splitParas(ch.summary).map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>

            {ch.anchorQuotes.length > 0 && (
              <div className="quotes-stack">
                {ch.anchorQuotes.map((q, i) => (
                  <blockquote key={i} className="quote-box">
                    <p>"{q.quote}"</p>
                    <footer className="quote-meta">
                      <span>
                        {q.speaker} · {q.verified ? "Verified verbatim" : "Unverified"}
                      </span>
                    </footer>
                    <p className="quote-sig">{q.significance}</p>
                  </blockquote>
                ))}
              </div>
            )}
          </article>

          <article>
            <h3 className="col-heading">
              <span
                className="plane-sq"
                style={{ backgroundColor: "var(--plane-indigo)" }}
                aria-hidden="true"
              />
              <span>Hindsight Literary Analysis</span>
            </h3>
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
                      {item.type}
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
                    <h4>Character Shifts</h4>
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
                    <h4>Worldbuilding Revealed</h4>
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
      <div className="reader-toolbar">
        <div className="reader-bar-top">
          <div className="reader-crumb">
            <a href={`/books/${bookSlug}`} className="crumb-back">
              Back to {bookTitle} Hub
            </a>
            <a href={`/books/${bookSlug}/download.epub`} download className="crumb-link">
              Download EPUB3
            </a>
            <a href={`/books/${bookSlug}/compare`} className="crumb-link">
              {revisionCount > 1 ? `Compare ${revisionCount} Revisions` : "Revision Ledger"}
            </a>
            <span className="mono reader-hint">Keys: j next, k previous</span>
          </div>
          <div className="reader-mode-switch" role="group" aria-label="Chapter view mode">
            <button
              type="button"
              className={viewMode === "focused" ? "mode-tab is-active" : "mode-tab"}
              aria-pressed={viewMode === "focused"}
              onClick={() => setViewMode("focused")}
            >
              Chapter by Chapter
            </button>
            <button
              type="button"
              className={viewMode === "all" ? "mode-tab is-active" : "mode-tab"}
              aria-pressed={viewMode === "all"}
              onClick={() => setViewMode("all")}
            >
              All {visibleChapters.length} Chapters
            </button>
          </div>
        </div>

        <div className="theme-filter-row" role="group" aria-label="Filter by theme">
          <button
            type="button"
            className={`theme-chip-btn${activeThemeId === null ? " is-selected" : ""}`}
            onClick={() => setActiveThemeId(null)}
          >
            <span>All Themes ({chapters.length} ch)</span>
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
                <span className="plane-sq" style={{ backgroundColor: t.color }} aria-hidden="true" />
                <span>
                  {t.name} ({count})
                </span>
              </button>
            );
          })}
        </div>

        <div className="heatmap-strip" role="navigation" aria-label="Chapter heatmap">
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
                className={`heat-cell mono${isCurrent ? " is-current" : ""}${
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

      <div className="reader-body">
        {viewMode === "focused" && activeChapter ? (
          <>
            {renderChapterSpread(activeChapter, false)}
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
              <span className="mono pager-pos">
                Chapter {currentIdx + 1} of {chapters.length}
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
            {visibleChapters.map((ch, idx) => renderChapterSpread(ch, idx >= 2))}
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
          <h1 id="errata-dialog-title">Flag Chapter Erratum</h1>
          <form method="dialog">
            <button type="submit" className="dialog-close" aria-label="Close errata dialog">
              Close
            </button>
          </form>
        </div>
        {errataChapter && (
          <div className="dialog-body">
            <p className="mono dialog-meta">
              {bookTitle} · {errataChapter.title} ({errataChapter.chapterId}) · {revisionId}
            </p>
            <p className="dialog-intro">
              Spotted a factual error, sequel spoiler leak, quote mismatch, or first-edition appendix discrepancy? Prepare a structured erratum payload for the next pipeline revision.
            </p>
            <label className="dialog-field">
              <span>Category</span>
              <select
                value={errataCategory}
                onChange={(e) => setErrataCategory(e.target.value)}
              >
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
              <span>GitHub Handle or Name (optional)</span>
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
                {submittingErrata ? "Submitting..." : "Submit Erratum"}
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
