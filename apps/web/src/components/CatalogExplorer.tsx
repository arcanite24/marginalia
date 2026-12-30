import { useMemo, useState } from "react";
import type { ChapterGuide, Theme } from "@marginalia/schema";
import type { CatalogBookEntry } from "../lib/guides.ts";

export interface PreviewBookPayload {
  entry: CatalogBookEntry;
  themes: Theme[];
  sampleChapters: ChapterGuide[];
  chapterTitleById: Record<string, string>;
}

interface Props {
  books: PreviewBookPayload[];
}

function paragraphs(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export default function CatalogExplorer({ books }: Props) {
  const [query, setQuery] = useState("");
  const [selectedSlug, setSelectedSlug] = useState(books[0]?.entry.slug ?? "");
  const [chapterIndex, setChapterIndex] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return books;
    return books.filter(({ entry }) => {
      const haystack = [
        entry.title,
        entry.author,
        entry.series?.name ?? "",
        ...entry.genres,
        entry.revision.pipelineVersion,
        entry.revision.model,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [books, query]);

  const active =
    filtered.find((b) => b.entry.slug === selectedSlug) ??
    filtered[0] ??
    books[0];

  const activeChapter =
    active?.sampleChapters[chapterIndex] ?? active?.sampleChapters[0];

  if (!active || !activeChapter) return null;

  const rev = active.entry.revision;
  const quotePct =
    rev.quotesTotal > 0
      ? `${((rev.quotesVerified / rev.quotesTotal) * 100).toFixed(1)}%`
      : "100%";

  const handleSelectBook = (slug: string) => {
    setSelectedSlug(slug);
    setChapterIndex(0);
  };

  return (
    <div className="catalog-shell">
      <aside className="spine-rail" aria-label="Catalog shelf">
        <div className="rail-search">
          <label htmlFor="catalog-filter">Search Published Guides ({books.length} Seeded)</label>
          <input
            id="catalog-filter"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by title, author, series, or model..."
          />
        </div>

        <div className="spine-list" role="list">
          {filtered.length === 0 ? (
            <div style={{ padding: "20px", fontFamily: "var(--font-display)", fontSize: "0.875rem" }}>
              No seeded guide matches "{query}".{" "}
              <a href="/wishlist" style={{ fontWeight: 700 }}>
                Request it on the wishlist
              </a>
              .
            </div>
          ) : (
            filtered.map(({ entry }) => {
              const isSelected = entry.slug === active.entry.slug;
              return (
                <button
                  key={entry.slug}
                  type="button"
                  className={`spine-item${isSelected ? " is-active" : ""}`}
                  aria-pressed={isSelected}
                  onClick={() => handleSelectBook(entry.slug)}
                >
                  <span
                    className="spine-color"
                    style={{ backgroundColor: entry.spineColor }}
                    aria-hidden="true"
                  />
                  <span className="spine-body">
                    <span className="spine-title" style={{ display: "block" }}>
                      {entry.title}
                    </span>
                    <span className="spine-author" style={{ display: "block" }}>
                      {entry.author} · {entry.chapterCount} chapters
                    </span>
                    <span className="spine-receipt">
                      <span>{entry.revision.pipelineVersion}</span>
                      <span>
                        {entry.revision.quotesVerified}/{entry.revision.quotesTotal} quotes
                      </span>
                      <span>${entry.revision.costUsd.toFixed(2)}</span>
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </div>

        <a
          href="/pipelines"
          className="spine-item"
          style={{ textDecoration: "none" }}
        >
          <span
            className="spine-color"
            style={{ backgroundColor: "var(--plane-indigo)" }}
            aria-hidden="true"
          />
          <span className="spine-body">
            <span className="spine-title" style={{ display: "block" }}>
              Pipeline v2.1 Specification
            </span>
            <span className="spine-author" style={{ display: "block" }}>
              Helium Hindsight + Recency-Echo
            </span>
            <span className="spine-receipt">
              <span>14/15 PASS</span>
              <span>15 web sources</span>
            </span>
          </span>
        </a>

        <div className="rail-legend">
          <div className="rail-legend-title">{active.entry.title}: Themes</div>
          <ul className="theme-legend-list">
            {active.themes.map((t) => (
              <li key={t.id} className="theme-legend-item">
                <span
                  className="plane-sq"
                  style={{ backgroundColor: t.color }}
                  aria-hidden="true"
                />
                <span>{t.name}</span>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <section className="reading-expanse" aria-label="Live guide preview">
        <div className="book-masthead">
          <div>
            <h1>{active.entry.title}</h1>
            <div className="book-byline">
              {active.entry.author}
              {active.entry.series ? ` · ${active.entry.series.name}` : ""}
              {active.entry.publisher ? ` · ${active.entry.publisher}` : ""}
              {` · ${active.entry.sourceWordCount.toLocaleString()} words · Full Book Spoilers`}
            </div>
            <p className="book-hook">{active.entry.oneLineHook}</p>
          </div>

          <div className="colophon-mosaic" role="region" aria-label="AI Production Colophon">
            <div className="colophon-tile tile-ink">
              <span className="colophon-key">AI Pipeline · Model</span>
              <span className="colophon-val">
                {rev.pipelineVersion} · {rev.model}
              </span>
            </div>
            <div className="colophon-tile tile-gold">
              <span className="colophon-key">Actual API Cost</span>
              <span className="colophon-val">${rev.costUsd.toFixed(2)} USD</span>
            </div>
            <div className="colophon-tile tile-indigo">
              <span className="colophon-key">Verified Quotes</span>
              <span className="colophon-val">
                {rev.quotesVerified}/{rev.quotesTotal} ({quotePct})
              </span>
            </div>
            <div className="colophon-tile tile-stone">
              <span className="colophon-key">Coverage · Sources</span>
              <span className="colophon-val">
                {rev.chaptersCovered}/{rev.chaptersExpected} ch · {rev.groundedSourcesCount} web
              </span>
            </div>
          </div>
        </div>

        <div className="action-strip">
          <div className="action-group">
            <a className="btn-plane" href={`/books/${active.entry.slug}`}>
              <span>Open Book Hub</span>
              <svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                <polygon points="2,1 11,6 2,11" />
              </svg>
            </a>
            <a className="btn-outline" href={`/books/${active.entry.slug}/read`}>
              <span className="btn-outline-label">Full Side-by-Side Reader</span>
              <span className="btn-outline-tab" aria-hidden="true">
                <svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor">
                  <polygon points="2,1 11,6 2,11" />
                </svg>
              </span>
            </a>
            <a className="btn-outline" href={`/books/${active.entry.slug}/download.epub`} download>
              <span className="btn-outline-label">EPUB3</span>
              <span className="btn-outline-tab" aria-hidden="true">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6">
                  <path d="M6 1.5v6.5M3 5.5L6 8.5L9 5.5M2 10.5h8" />
                </svg>
              </span>
            </a>
          </div>

          <div className="chapter-picker">
            <label htmlFor="preview-chapter-select">Live Excerpt:</label>
            <select
              id="preview-chapter-select"
              value={chapterIndex}
              onChange={(e) => setChapterIndex(Number(e.target.value))}
            >
              {active.sampleChapters.map((ch, idx) => (
                <option key={ch.chapterId} value={idx}>
                  {ch.title} ({ch.wordCount.toLocaleString()} w)
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="split-columns">
          <article>
            <h2 className="col-heading">
              <span
                className="plane-sq"
                style={{ backgroundColor: "var(--plane-vermilion)" }}
                aria-hidden="true"
              />
              <span>
                {activeChapter.title}: Plot and POV Summary
              </span>
            </h2>
            <p
              className="mono"
              style={{ fontSize: "0.78rem", color: "var(--ink-muted)", marginBottom: "14px" }}
            >
              POV: {activeChapter.povCharacters.join(", ") || "Narrator"} · {activeChapter.setting}
            </p>
            <div className="prose-column">
              {paragraphs(activeChapter.summary).map((para, idx) => (
                <p key={idx}>{para}</p>
              ))}
            </div>

            {activeChapter.anchorQuotes[0] && (
              <blockquote className="quote-box">
                <p>"{activeChapter.anchorQuotes[0].quote}"</p>
                <footer className="quote-meta">
                  <span>
                    {activeChapter.anchorQuotes[0].speaker}
                    {activeChapter.anchorQuotes[0].verified
                      ? " · Verified verbatim against source EPUB"
                      : " · Unverified quote"}
                  </span>
                </footer>
              </blockquote>
            )}
          </article>

          <article>
            <h2 className="col-heading">
              <span
                className="plane-sq"
                style={{ backgroundColor: "var(--plane-indigo)" }}
                aria-hidden="true"
              />
              <span>{activeChapter.title}: Hindsight Literary Analysis</span>
            </h2>
            <div className="prose-column">
              {paragraphs(activeChapter.analysis).map((para, idx) => (
                <p key={idx}>{para}</p>
              ))}
            </div>

            {activeChapter.foreshadowingAndPayoffs[0] && (
              <div className="payoff-box">
                <div className="payoff-title">
                  {activeChapter.foreshadowingAndPayoffs[0].type}
                  {activeChapter.foreshadowingAndPayoffs[0].targetChapterIds[0]
                    ? ` · Links to ${
                        active.chapterTitleById[
                          activeChapter.foreshadowingAndPayoffs[0].targetChapterIds[0]
                        ] ?? activeChapter.foreshadowingAndPayoffs[0].targetChapterIds[0]
                      }`
                    : ""}
                </div>
                <p>{activeChapter.foreshadowingAndPayoffs[0].detail}</p>
              </div>
            )}
          </article>
        </div>
      </section>
    </div>
  );
}
