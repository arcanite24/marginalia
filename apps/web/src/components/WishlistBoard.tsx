import { useEffect, useState } from "react";

interface OpenLibraryResult {
  openlibraryKey: string;
  title: string;
  author: string;
  firstPublishYear: number | null;
  medianPages: number | null;
  estimatedWords: number | null;
  estimatedCostUsd: number;
}

interface WishlistItem {
  id: string;
  title: string;
  author: string;
  seriesName: string | null;
  openlibraryKey: string | null;
  estimatedWords: number | null;
  estimatedCostUsd: number;
  voteCount: number;
  status: string;
  createdAt: string;
}

export default function WishlistBoard() {
  const [items, setItems] = useState<WishlistItem[]>([]);
  const [dbBound, setDbBound] = useState<boolean | null>(null);
  const [loadingQueue, setLoadingQueue] = useState(true);

  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<OpenLibraryResult[]>([]);

  const [manualTitle, setManualTitle] = useState("");
  const [manualAuthor, setManualAuthor] = useState("");
  const [manualPages, setManualPages] = useState("400");
  const [showManual, setShowManual] = useState(false);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [votedIds, setVotedIds] = useState<Set<string>>(new Set());

  const loadQueue = async () => {
    setLoadingQueue(true);
    try {
      const res = await fetch("/api/wishlist");
      if (!res.ok) {
        setDbBound(false);
        setItems([]);
      } else {
        const data = (await res.json()) as { dbBound: boolean; items: WishlistItem[] };
        setDbBound(data.dbBound);
        setItems(data.items ?? []);
      }
    } catch {
      setDbBound(false);
      setItems([]);
    } finally {
      setLoadingQueue(false);
    }
  };

  useEffect(() => {
    void loadQueue();
  }, []);

  const handleSearch = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) return;
    setSearching(true);
    setSearchError(null);
    try {
      const res = await fetch(`/api/openlibrary?q=${encodeURIComponent(trimmed)}`);
      const data = (await res.json()) as { results?: OpenLibraryResult[]; error?: string };
      if (!res.ok) {
        setSearchError(data.error ?? "Open Library lookup failed.");
        setResults([]);
      } else {
        setResults(data.results ?? []);
      }
    } catch {
      setSearchError("Could not reach /api/openlibrary. Run with pnpm dev or Cloudflare Workers.");
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const requestBook = async (payload: {
    title: string;
    author: string;
    openlibraryKey?: string | null;
    estimatedWords?: number | null;
  }) => {
    setStatusMessage(null);
    try {
      const res = await fetch("/api/wishlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string; merged?: boolean; alreadyVoted?: boolean };
      if (!res.ok) {
        setStatusMessage(data.error ?? "Could not save request.");
        return;
      }
      if (data.merged) {
        setStatusMessage(
          data.alreadyVoted
            ? `"${payload.title}" is already on the wishlist and has your vote.`
            : `"${payload.title}" was already requested; added your upvote.`,
        );
      } else {
        setStatusMessage(`Added "${payload.title}" to the community wishlist.`);
      }
      setResults([]);
      setQuery("");
      setManualTitle("");
      setManualAuthor("");
      setShowManual(false);
      await loadQueue();
    } catch {
      setStatusMessage("Network error while submitting book request.");
    }
  };

  const handleManualSubmit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!manualTitle.trim() || !manualAuthor.trim()) return;
    const pages = Number.parseInt(manualPages, 10);
    const estimatedWords = Number.isFinite(pages) && pages > 20 ? pages * 280 : null;
    await requestBook({
      title: manualTitle.trim(),
      author: manualAuthor.trim(),
      estimatedWords,
    });
  };

  const handleUpvote = async (id: string) => {
    setStatusMessage(null);
    try {
      const res = await fetch("/api/wishlist/vote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wishlistItemId: id }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        alreadyVoted?: boolean;
        voteCount?: number;
        error?: string;
      };
      if (!res.ok) {
        setStatusMessage(data.error ?? "Could not record vote.");
        return;
      }
      setVotedIds((prev) => new Set(prev).add(id));
      if (typeof data.voteCount === "number") {
        setItems((prev) =>
          prev
            .map((item) => (item.id === id ? { ...item, voteCount: data.voteCount! } : item))
            .sort((a, b) => b.voteCount - a.voteCount),
        );
      }
      if (data.alreadyVoted) {
        setStatusMessage("Your vote for this book is already counted.");
      }
    } catch {
      setStatusMessage("Could not submit vote.");
    }
  };

  return (
    <div className="wishlist-shell">
      <section className="wishlist-lookup">
        <div className="lookup-head">
          <h2>Request a Book via Open Library</h2>
          <button
            type="button"
            className="errata-trigger mono"
            onClick={() => setShowManual((v) => !v)}
          >
            {showManual ? "Hide Manual Entry" : "Enter Title Manually"}
          </button>
        </div>

        <form className="lookup-form" onSubmit={handleSearch}>
          <label className="sr-only" htmlFor="ol-search">
            Search Open Library by title or author
          </label>
          <input
            id="ol-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Open Library (e.g., Gardens of the Moon, Hyperion, The Way of Kings)..."
          />
          <button type="submit" className="btn-plane" disabled={searching || query.trim().length < 2}>
            <span>{searching ? "Searching..." : "Lookup Metadata"}</span>
          </button>
        </form>

        {searchError && <p className="wishlist-notice">{searchError}</p>}

        {results.length > 0 && (
          <div className="bible-table-wrap" tabIndex={0} role="region" aria-label="Open Library results">
            <table className="bible-table">
              <thead>
                <tr>
                  <th>Title & Author</th>
                  <th>Published</th>
                  <th>Est. Length</th>
                  <th>Est. v2.1 Cost</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r) => (
                  <tr key={r.openlibraryKey}>
                    <td>
                      <strong>{r.title}</strong>
                      <div className="table-sub">{r.author}</div>
                    </td>
                    <td className="mono">{r.firstPublishYear ?? "Unknown"}</td>
                    <td className="mono">
                      {r.medianPages && r.estimatedWords
                        ? `${r.medianPages} pp (~${Math.round(r.estimatedWords / 1000)}k w)`
                        : "Unknown"}
                    </td>
                    <td className="mono">~${r.estimatedCostUsd.toFixed(2)} USD</td>
                    <td>
                      <button
                        type="button"
                        className="btn-outline"
                        onClick={() =>
                          void requestBook({
                            title: r.title,
                            author: r.author,
                            openlibraryKey: r.openlibraryKey,
                            estimatedWords: r.estimatedWords,
                          })
                        }
                      >
                        <span className="btn-outline-label">Request Book</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {showManual && (
          <form className="manual-form" onSubmit={handleManualSubmit}>
            <label className="dialog-field">
              <span>Book Title</span>
              <input
                type="text"
                required
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                placeholder="e.g., The Well of Ascension"
              />
            </label>
            <label className="dialog-field">
              <span>Author</span>
              <input
                type="text"
                required
                value={manualAuthor}
                onChange={(e) => setManualAuthor(e.target.value)}
                placeholder="e.g., Brandon Sanderson"
              />
            </label>
            <label className="dialog-field">
              <span>Approx. Pages (for transparent cost estimate)</span>
              <input
                type="number"
                min={50}
                max={2500}
                value={manualPages}
                onChange={(e) => setManualPages(e.target.value)}
              />
            </label>
            <div>
              <button type="submit" className="btn-plane">
                Add to Wishlist
              </button>
            </div>
          </form>
        )}

        {statusMessage && (
          <div className="wishlist-status" role="status">
            {statusMessage}
          </div>
        )}
      </section>

      <section className="wishlist-queue">
        <div className="lookup-head">
          <h2>Community Request Queue</h2>
          <span className="mono table-sub">
            {dbBound === true
              ? `${items.length} real request${items.length === 1 ? "" : "s"} in Cloudflare D1`
              : dbBound === false
                ? "Local D1 not initialized"
                : "Loading queue..."}
          </span>
        </div>

        {loadingQueue ? (
          <p className="table-sub">Loading wishlist from Cloudflare D1...</p>
        ) : dbBound === false ? (
          <div className="compare-banner">
            <strong>Cloudflare D1 is not migrated in this preview environment.</strong> Marginalia never fabricates placeholder votes or fake requests. Apply{" "}
            <code className="mono">packages/db/migrations/0000_initial.sql</code> via Wrangler to activate live D1 wishlist storage, or run{" "}
            <a href="/contribute" style={{ fontWeight: 700 }}>
              @marginalia/pipeline locally
            </a>{" "}
            on your own legally owned EPUB right now.
          </div>
        ) : items.length === 0 ? (
          <div className="compare-banner">
            <strong>The wishlist queue is empty.</strong> Search Open Library above to add the first requested book and see its estimated v2.1 API generation cost.
          </div>
        ) : (
          <div className="bible-table-wrap" tabIndex={0} role="region" aria-label="Requested books">
            <table className="bible-table">
              <thead>
                <tr>
                  <th>Votes</th>
                  <th>Book & Author</th>
                  <th>Est. v2.1 Cost</th>
                  <th>Status</th>
                  <th>Contribute</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const hasVoted = votedIds.has(item.id);
                  return (
                    <tr key={item.id}>
                      <td>
                        <button
                          type="button"
                          className={hasVoted ? "vote-btn is-voted mono" : "vote-btn mono"}
                          disabled={hasVoted}
                          onClick={() => void handleUpvote(item.id)}
                          aria-label={`Upvote ${item.title}`}
                        >
                          <span>▲</span>
                          <span>{item.voteCount}</span>
                        </button>
                      </td>
                      <td>
                        <strong>{item.title}</strong>
                        <div className="table-sub">
                          {item.author}
                          {item.estimatedWords
                            ? ` · ~${Math.round(item.estimatedWords / 1000)}k words`
                            : ""}
                        </div>
                      </td>
                      <td className="mono">~${item.estimatedCostUsd.toFixed(2)} USD</td>
                      <td className="mono">{item.status.toUpperCase()}</td>
                      <td>
                        <a href="/contribute" style={{ fontWeight: 700 }}>
                          Run CLI →
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
