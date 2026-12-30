import { useMemo, useState } from "react";
import type { CatalogBookEntry } from "../lib/guides.ts";

interface Props {
  books: CatalogBookEntry[];
}

export default function CatalogGrid({ books }: Props) {
  const [query, setQuery] = useState("");
  const [activeGenre, setActiveGenre] = useState<string>("All");

  const genres = useMemo(() => {
    const set = new Set<string>();
    for (const book of books) {
      for (const g of book.genres) set.add(g);
    }
    return ["All", ...Array.from(set).sort()];
  }, [books]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return books.filter((book) => {
      if (activeGenre !== "All" && !book.genres.includes(activeGenre)) return false;
      if (!q) return true;
      const haystack = [
        book.title,
        book.author,
        book.series?.name ?? "",
        ...book.genres,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [books, query, activeGenre]);

  return (
    <div className="catalog-page">
      <header className="catalog-header">
        <div>
          <h1>Study guides for long fiction</h1>
          <p className="catalog-lead">
            Spoiler-complete chapter summaries paired side by side with hindsight literary analysis, Story Bibles, and e-ink EPUB3 downloads.
          </p>
        </div>
        <a className="btn-outline" href="/wishlist">
          <span className="btn-outline-label">Request a book</span>
          <span className="btn-outline-tab" aria-hidden="true">
            <svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor">
              <polygon points="2,1 11,6 2,11" />
            </svg>
          </span>
        </a>
      </header>

      <div className="catalog-controls">
        <label className="sr-only" htmlFor="catalog-search">
          Search books by title, author, or series
        </label>
        <input
          id="catalog-search"
          type="search"
          className="catalog-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search title, author, or series..."
        />
        <div className="catalog-filters" role="group" aria-label="Filter by genre">
          {genres.map((genre) => (
            <button
              key={genre}
              type="button"
              className={activeGenre === genre ? "filter-btn is-active" : "filter-btn"}
              aria-pressed={activeGenre === genre}
              onClick={() => setActiveGenre(genre)}
            >
              {genre}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="compare-banner">
          No published guide matches "{query}".{" "}
          <a href="/wishlist" style={{ fontWeight: 700 }}>
            Add it to the wishlist
          </a>{" "}
          or{" "}
          <a href="/contribute" style={{ fontWeight: 700 }}>
            generate it locally with the CLI
          </a>
          .
        </div>
      ) : (
        <section className="catalog-grid" aria-label="Published book guides">
          {filtered.map((book) => (
            <article key={book.slug} className="book-volume">
              <div
                className="book-volume-spine"
                style={{ backgroundColor: book.spineColor }}
                aria-hidden="true"
              />
              <div className="book-volume-body">
                <div>
                  <h2 className="book-volume-title">
                    <a href={`/books/${book.slug}`}>{book.title}</a>
                  </h2>
                  <p className="book-volume-meta tabular">
                    {book.author}
                    {book.series ? ` · ${book.series.name}` : ""}
                    {` · ${book.chapterCount} chapters · ${book.sourceWordCount.toLocaleString()} words`}
                  </p>
                </div>

                <p className="book-volume-hook">{book.oneLineHook}</p>

                <div className="book-volume-actions">
                  <a href={`/books/${book.slug}`}>Book overview</a>
                  <a href={`/books/${book.slug}/read`}>Read chapters</a>
                  <a href={`/books/${book.slug}/download.epub`} download>
                    EPUB3
                  </a>
                </div>
              </div>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
