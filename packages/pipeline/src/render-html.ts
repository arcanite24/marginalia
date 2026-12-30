import { estimateCostUsd } from "./pipeline.ts";
import type { BookGuide } from "./schema.ts";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeJsonForScript(obj: unknown): string {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Renders a self-contained, offline-capable LitCharts-style side-by-side HTML reader
 * directly from a canonical BookGuide JSON object.
 */
export function renderGuideHtml(guide: BookGuide): string {
  const title = `${guide.meta.title} · Study Guide`;
  const embeddedJson = safeJsonForScript(guide);
  const estCostUsd =
    guide.verification.usage.estimatedCostUsd ??
    estimateCostUsd(guide.verification.usage, guide.meta.model, guide.meta.serviceTier ?? "flex");
  const estCostLabel = `$${estCostUsd.toFixed(2)}`;

  return `<!DOCTYPE html>
<html lang="en" data-theme="paper">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<style>
  :root {
    --bg: #f7f4ee;
    --surface: #ffffff;
    --surface-2: #efeae0;
    --surface-analysis: #fbf9f4;
    --border: #ddd5c7;
    --text: #1c1917;
    --muted: #57534e;
    --accent: #9a3412;
    --accent-soft: #ffedd5;
    --ok: #15803d;
    --warn: #b45309;
    --shadow: 0 1px 2px rgba(28, 25, 23, 0.06);
    --font-serif: "Iowan Old Style", "Palatino Linotype", Palatino, Charter, Georgia, serif;
    --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  }

  [data-theme="ink"] {
    --bg: #121316;
    --surface: #191b20;
    --surface-2: #22252c;
    --surface-analysis: #16181e;
    --border: #2c303a;
    --text: #ece9e2;
    --muted: #9ca3af;
    --accent: #fb923c;
    --accent-soft: rgba(251, 146, 60, 0.14);
    --ok: #4ade80;
    --warn: #fbbf24;
    --shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
  }

  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: var(--bg); color: var(--text); font-family: var(--font-sans); line-height: 1.55; }

  .topbar {
    position: sticky; top: 0; z-index: 40;
    background: var(--surface); border-bottom: 1px solid var(--border);
    padding: 0.7rem 1.25rem; display: flex; flex-wrap: wrap; align-items: center; gap: 0.85rem; justify-content: space-between;
  }
  .brand { display: flex; align-items: baseline; gap: 0.65rem; min-width: 0; }
  .brand h1 { font-family: var(--font-serif); font-size: 1.15rem; margin: 0; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .brand .author { color: var(--muted); font-size: 0.88rem; white-space: nowrap; }

  .tabs { display: flex; gap: 0.25rem; background: var(--surface-2); padding: 0.22rem; border-radius: 10px; overflow-x: auto; }
  .tab {
    border: 0; background: transparent; color: var(--muted); font-size: 0.84rem; font-weight: 600;
    padding: 0.42rem 0.82rem; border-radius: 8px; cursor: pointer; white-space: nowrap;
  }
  .tab.active { background: var(--surface); color: var(--text); box-shadow: var(--shadow); }
  .controls { display: flex; gap: 0.5rem; align-items: center; }
  .btn {
    border: 1px solid var(--border); background: var(--surface); color: var(--text);
    font-size: 0.8rem; font-weight: 600; padding: 0.4rem 0.72rem; border-radius: 8px; cursor: pointer;
  }
  .btn:hover { border-color: var(--accent); }
  .search {
    border: 1px solid var(--border); background: var(--bg); color: var(--text);
    font-size: 0.82rem; padding: 0.4rem 0.68rem; border-radius: 8px; width: 190px;
  }

  .container { max-width: 1380px; margin: 0 auto; padding: 1.5rem 1.25rem 4rem; }
  .panel { display: none; }
  .panel.active { display: block; }

  /* Hero / Overview */
  .hero {
    display: grid; grid-template-columns: minmax(0, 1fr) 170px; gap: 1.5rem;
    background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 1.6rem; box-shadow: var(--shadow);
  }
  .hero.no-cover { grid-template-columns: 1fr; }
  .hero-cover { width: 170px; border-radius: 8px; border: 1px solid var(--border); object-fit: cover; box-shadow: var(--shadow); }
  .eyebrow { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--accent); font-weight: 700; margin-bottom: 0.4rem; }
  .hero h2 { font-family: var(--font-serif); font-size: 2rem; line-height: 1.15; margin: 0 0 0.5rem; }
  .hook { font-family: var(--font-serif); font-size: 1.12rem; color: var(--muted); margin: 0 0 1rem; font-style: italic; }
  .meta-row { display: flex; flex-wrap: wrap; gap: 0.5rem; font-size: 0.78rem; color: var(--muted); }
  .pill { display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.22rem 0.6rem; border-radius: 999px; background: var(--surface-2); border: 1px solid var(--border); font-size: 0.76rem; font-weight: 600; }

  .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1.1rem; margin-top: 1.25rem; }
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 1.25rem 1.35rem; box-shadow: var(--shadow); }
  .card h3 { margin: 0 0 0.7rem; font-family: var(--font-serif); font-size: 1.15rem; }
  .prose { font-family: var(--font-serif); font-size: 1.02rem; line-height: 1.72; }
  .prose p { margin: 0 0 0.9rem; }
  .prose p:last-child { margin-bottom: 0; }
  ul.clean { margin: 0; padding-left: 1.15rem; }
  ul.clean li { margin-bottom: 0.48rem; }

  /* Verdict badges */
  .verdict-read { border-top: 3px solid var(--ok); }
  .verdict-guide { border-top: 3px solid var(--accent); }

  /* Plot arc */
  .arc-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 0.85rem; margin-top: 0.8rem; }
  .arc-step { background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px; padding: 0.9rem 1rem; }
  .arc-step .stage { font-weight: 700; font-size: 0.88rem; margin-bottom: 0.15rem; }
  .arc-step .range { font-size: 0.74rem; color: var(--accent); font-family: var(--font-mono); margin-bottom: 0.45rem; }

  /* Chapters: LitCharts side-by-side workspace */
  .theme-bar {
    background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 0.85rem 1rem;
    margin-bottom: 1rem; display: flex; flex-direction: column; gap: 0.65rem;
  }
  .theme-pills { display: flex; flex-wrap: wrap; gap: 0.45rem; align-items: center; }
  .theme-pill {
    display: inline-flex; align-items: center; gap: 0.42rem; border: 1px solid var(--border);
    background: var(--bg); color: var(--text); border-radius: 999px; padding: 0.28rem 0.7rem;
    font-size: 0.78rem; font-weight: 600; cursor: pointer; transition: transform 0.1s ease;
  }
  .theme-pill .dot { width: 9px; height: 9px; border-radius: 50%; flex-shrink: 0; }
  .theme-pill.active { background: var(--text); color: var(--bg); border-color: var(--text); }
  .heatmap { display: flex; gap: 3px; align-items: flex-end; height: 22px; overflow-x: auto; padding-top: 2px; }
  .heat-cell {
    flex: 1 0 8px; max-width: 24px; height: 100%; border-radius: 3px; background: var(--surface-2);
    border: 1px solid var(--border); cursor: pointer; display: flex; flex-direction: column; justify-content: flex-end; overflow: hidden;
  }
  .heat-cell.selected { outline: 2px solid var(--accent); outline-offset: 1px; }
  .heat-stripe { width: 100%; flex: 1; }

  .chapters-layout { display: grid; grid-template-columns: 270px minmax(0, 1fr); gap: 1.15rem; align-items: start; }
  .sidebar {
    position: sticky; top: 4.5rem; max-height: calc(100vh - 5.5rem); overflow-y: auto;
    background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 0.6rem;
  }
  .part-label { font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); font-weight: 700; padding: 0.55rem 0.5rem 0.25rem; }
  .ch-nav-item {
    width: 100%; text-align: left; border: 0; background: transparent; color: var(--text);
    padding: 0.48rem 0.55rem; border-radius: 8px; cursor: pointer; display: flex; flex-direction: column; gap: 0.22rem;
  }
  .ch-nav-item:hover { background: var(--surface-2); }
  .ch-nav-item.active { background: var(--accent-soft); }
  .ch-nav-item.dimmed { opacity: 0.35; }
  .ch-nav-top { display: flex; justify-content: space-between; align-items: baseline; gap: 0.4rem; font-size: 0.82rem; font-weight: 600; }
  .ch-nav-dots { display: flex; gap: 3px; }
  .ch-dot { width: 7px; height: 7px; border-radius: 50%; }

  .chapter-card { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; overflow: hidden; box-shadow: var(--shadow); margin-bottom: 1.25rem; }
  .chapter-head { padding: 1.15rem 1.4rem; border-bottom: 1px solid var(--border); background: var(--surface); }
  .chapter-head-top { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0.6rem; }
  .chapter-head h2 { font-family: var(--font-serif); font-size: 1.45rem; margin: 0; }
  .chapter-beat { font-family: var(--font-serif); font-size: 1.02rem; color: var(--accent); margin: 0.4rem 0 0.65rem; font-weight: 600; }

  /* LitCharts Split */
  .litcharts-split { display: grid; grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.92fr); }
  .col-summary { padding: 1.35rem 1.45rem; border-right: 1px solid var(--border); }
  .col-analysis { padding: 1.35rem 1.45rem; background: var(--surface-analysis); }
  .col-label { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.09em; font-weight: 800; color: var(--muted); margin: 0 0 0.8rem; }

  .sub-box { margin-top: 1.15rem; padding-top: 0.95rem; border-top: 1px dashed var(--border); }
  .sub-box h4 { margin: 0 0 0.55rem; font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
  .fore-item {
    border-left: 3px solid var(--accent); background: var(--surface); padding: 0.55rem 0.75rem;
    border-radius: 0 8px 8px 0; margin-bottom: 0.55rem; font-size: 0.88rem;
  }
  .fore-tag { font-size: 0.68rem; text-transform: uppercase; font-weight: 800; letter-spacing: 0.06em; color: var(--accent); margin-right: 0.45rem; }
  .fore-ref { display: flex; flex-wrap: wrap; align-items: center; gap: 0.35rem; font-size: 0.76rem; color: var(--muted); margin-top: 0.3rem; font-family: var(--font-mono); }
  .fore-link {
    border: 1px solid var(--border); background: var(--surface-2); color: var(--accent);
    font-family: var(--font-sans); font-size: 0.74rem; font-weight: 600;
    padding: 0.14rem 0.5rem; border-radius: 999px; cursor: pointer; text-decoration: none;
  }
  .fore-link:hover { border-color: var(--accent); text-decoration: underline; }

  .quote-card {
    border-left: 3px solid var(--text); background: var(--surface); padding: 0.7rem 0.9rem;
    border-radius: 0 8px 8px 0; margin-bottom: 0.65rem;
  }
  .quote-text { font-family: var(--font-serif); font-style: italic; font-size: 0.98rem; margin: 0 0 0.35rem; }
  .quote-meta { font-size: 0.76rem; color: var(--muted); display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
  .verified-ok { color: var(--ok); font-weight: 700; }
  .verified-warn { color: var(--warn); font-weight: 700; }

  .chapter-pager { display: flex; justify-content: space-between; align-items: center; padding: 0.85rem 1.4rem; border-top: 1px solid var(--border); background: var(--surface-2); }

  /* Story Bible & Themes & Context */
  .card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(310px, 1fr)); gap: 1rem; margin-top: 0.85rem; }
  .role-badge { font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 800; padding: 0.16rem 0.48rem; border-radius: 6px; background: var(--accent-soft); color: var(--accent); }
  .theme-essay-card { border-left: 5px solid var(--accent); }
  .audit-bar { margin-top: 2rem; padding: 0.85rem 1.1rem; border-radius: 10px; background: var(--surface-2); font-size: 0.78rem; color: var(--muted); display: flex; flex-wrap: wrap; gap: 1rem; justify-content: space-between; }

  @media (max-width: 980px) {
    .chapters-layout { grid-template-columns: 1fr; }
    .sidebar { position: static; max-height: 240px; }
    .litcharts-split { grid-template-columns: 1fr; }
    .col-summary { border-right: 0; border-bottom: 1px solid var(--border); }
    .grid-2 { grid-template-columns: 1fr; }
    .hero { grid-template-columns: 1fr; }
  }
</style>
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <h1 id="hdr-title"></h1>
      <span class="author" id="hdr-author"></span>
    </div>
    <nav class="tabs" role="tablist">
      <button class="tab active" data-tab="overview">Overview</button>
      <button class="tab" data-tab="chapters">Chapters (Side-by-Side)</button>
      <button class="tab" data-tab="themes">Themes</button>
      <button class="tab" data-tab="bible">Story Bible</button>
      <button class="tab" data-tab="context">External Context</button>
    </nav>
    <div class="controls">
      <input class="search" id="search-input" type="search" placeholder="Search guide..." />
      <button class="btn" id="mode-toggle" title="Toggle all chapters vs single chapter view">Single View</button>
      <button class="btn" id="theme-toggle" title="Toggle Paper / Ink theme">Ink Mode</button>
    </div>
  </header>

  <main class="container">
    <section id="panel-overview" class="panel active"></section>
    <section id="panel-chapters" class="panel"></section>
    <section id="panel-themes" class="panel"></section>
    <section id="panel-bible" class="panel"></section>
    <section id="panel-context" class="panel"></section>
    <footer class="audit-bar" id="audit-bar"></footer>
  </main>

  <script id="guide-data" type="application/json">${embeddedJson}</script>
  <script>
  (() => {
    const guide = JSON.parse(document.getElementById("guide-data").textContent);
    const estCostLabel = ${JSON.stringify(estCostLabel)};
    const themeMap = new Map(guide.themes.map((t) => [t.id, t]));
    const chapterById = new Map(guide.chapters.map((c, idx) => [c.chapterId, { ch: c, idx }]));
    const state = {
      tab: "overview",
      activeTheme: null,
      activeChapterIdx: 0,
      allChaptersMode: false,
      search: "",
      charRole: "all",
    };

    const esc = (s) => String(s ?? "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

    const paras = (text) => String(text ?? "")
      .split(/\\n\\s*\\n/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => "<p>" + esc(p).replace(/\\n/g, "<br/>") + "</p>")
      .join("");

    document.getElementById("hdr-title").textContent = guide.meta.title;
    document.getElementById("hdr-author").textContent = "by " + guide.meta.author;

    function themePillHtml(id) {
      const t = themeMap.get(id);
      if (!t) return "";
      return '<span class="pill" style="border-color:' + esc(t.color) + '44;background:' + esc(t.color) + '18">' +
        '<span class="ch-dot" style="background:' + esc(t.color) + '"></span>' + esc(t.name) + '</span>';
    }

    function renderOverview() {
      const m = guide.meta;
      const o = guide.overview;
      const seriesLabel = m.series ? (m.series.name + (m.series.index != null ? " #" + m.series.index : "")) : null;
      const html =
        '<div class="hero ' + (m.coverDataUrl ? "" : "no-cover") + '">' +
          '<div>' +
            '<div class="eyebrow">Full-Spoiler In-Depth Study Guide' + (seriesLabel ? " · " + esc(seriesLabel) : "") + '</div>' +
            '<h2>' + esc(m.title) + '</h2>' +
            '<p class="hook">' + esc(o.oneLineHook) + '</p>' +
            '<div class="meta-row">' +
              '<span class="pill">Author: ' + esc(m.author) + '</span>' +
              '<span class="pill">' + m.totalChapters + ' Chapters</span>' +
              '<span class="pill">' + m.sourceWordCount.toLocaleString() + ' Source Words</span>' +
              '<span class="pill">' + guide.themes.length + ' Themes</span>' +
              '<span class="pill">' + guide.storyBible.characters.length + ' Characters</span>' +
            '</div>' +
          '</div>' +
          (m.coverDataUrl ? '<img class="hero-cover" src="' + esc(m.coverDataUrl) + '" alt="Book cover" />' : "") +
        '</div>' +

        '<div class="grid-2">' +
          '<div class="card verdict-read">' +
            '<h3>Read the Full Book If...</h3>' +
            '<ul class="clean">' + o.readOrSkipVerdict.readFullBookIf.map((x) => "<li>" + esc(x) + "</li>").join("") + '</ul>' +
          '</div>' +
          '<div class="card verdict-guide">' +
            '<h3>This Guide Is Enough If...</h3>' +
            '<ul class="clean">' + o.readOrSkipVerdict.guideIsEnoughIf.map((x) => "<li>" + esc(x) + "</li>").join("") + '</ul>' +
          '</div>' +
        '</div>' +

        '<div class="card" style="margin-top:1.1rem">' +
          '<h3>Executive Summary (Full Spoilers)</h3>' +
          '<div class="prose">' + paras(o.executiveSummary) + '</div>' +
          '<div class="sub-box"><h4>Pacing &amp; Tone</h4><p style="margin:0">' + esc(o.readOrSkipVerdict.pacingAndTone) + '</p></div>' +
        '</div>' +

        '<div class="card" style="margin-top:1.1rem">' +
          '<h3>Structural Plot Arc</h3>' +
          '<div class="arc-grid">' +
            o.plotArc.map((a) =>
              '<div class="arc-step">' +
                '<div class="stage">' + esc(a.stage) + '</div>' +
                '<div class="range">' + esc(a.chapterRange) + '</div>' +
                '<div style="font-size:0.9rem">' + esc(a.summary) + '</div>' +
              '</div>'
            ).join("") +
          '</div>' +
        '</div>' +

        '<div class="card" style="margin-top:1.1rem">' +
          '<h3>Key Analytical Takeaways</h3>' +
          '<ul class="clean">' + o.keyTakeaways.map((x) => "<li>" + esc(x) + "</li>").join("") + '</ul>' +
        '</div>';

      document.getElementById("panel-overview").innerHTML = html;
    }

    function chapterMatchesFilter(ch) {
      if (state.activeTheme && !ch.themeIds.includes(state.activeTheme)) return false;
      if (state.search) {
        const q = state.search.toLowerCase();
        const hay = (ch.title + " " + ch.oneLineBeat + " " + ch.summary + " " + ch.analysis + " " + ch.povCharacters.join(" ")).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }

    function renderForeshadowingTargets(f) {
      const ids = Array.isArray(f.targetChapterIds) ? f.targetChapterIds : [];
      if (ids.length > 0) {
        return ids.map((id) => {
          const hit = chapterById.get(id);
          if (hit) {
            return '<button type="button" class="fore-link" data-jump-idx="' + hit.idx + '" data-target-chapter-id="' + esc(id) + '">' +
              hit.ch.index + '. ' + esc(hit.ch.title) +
            '</button>';
          }
          return '<span>' + esc(id) + '</span>';
        }).join(" ");
      }
      if (f.targetChapterRef) {
        return '<span>' + esc(f.targetChapterRef) + '</span>';
      }
      return "";
    }

    function renderChapterCard(ch, idx) {
      const prevDisabled = idx <= 0 ? "disabled" : "";
      const nextDisabled = idx >= guide.chapters.length - 1 ? "disabled" : "";
      return '<article class="chapter-card" id="ch-' + esc(ch.chapterId) + '">' +
        '<div class="chapter-head">' +
          '<div class="chapter-head-top">' +
            '<h2>' + ch.index + '. ' + esc(ch.title) + '</h2>' +
            '<div class="meta-row">' +
              (ch.part ? '<span class="pill">' + esc(ch.part) + '</span>' : "") +
              '<span class="pill">POV: ' + esc(ch.povCharacters.join(", ") || "Narrator") + '</span>' +
              '<span class="pill">' + esc(ch.setting) + '</span>' +
              '<span class="pill">' + ch.wordCount.toLocaleString() + ' words</span>' +
            '</div>' +
          '</div>' +
          '<div class="chapter-beat">' + esc(ch.oneLineBeat) + '</div>' +
          '<div class="meta-row">' + ch.themeIds.map(themePillHtml).join("") + '</div>' +
        '</div>' +

        '<div class="litcharts-split">' +
          '<div class="col-summary">' +
            '<div class="col-label">Plot &amp; POV Summary (Full Spoilers)</div>' +
            '<div class="prose">' + paras(ch.summary) + '</div>' +
            (ch.characterShifts.length ? (
              '<div class="sub-box"><h4>Character Shifts</h4><ul class="clean">' +
              ch.characterShifts.map((s) => '<li><strong>' + esc(s.character) + ':</strong> ' + esc(s.shift) + '</li>').join("") +
              '</ul></div>'
            ) : "") +
            (ch.worldbuildingDelta.length ? (
              '<div class="sub-box"><h4>Worldbuilding &amp; Lore Introduced</h4><ul class="clean">' +
              ch.worldbuildingDelta.map((w) => '<li>' + esc(w) + '</li>').join("") +
              '</ul></div>'
            ) : "") +
          '</div>' +

          '<div class="col-analysis">' +
            '<div class="col-label">Literary Analysis &amp; Whole-Book Hindsight</div>' +
            '<div class="prose">' + paras(ch.analysis) + '</div>' +
            (ch.foreshadowingAndPayoffs.length ? (
              '<div class="sub-box"><h4>Foreshadowing, Payoffs &amp; Clues</h4>' +
              ch.foreshadowingAndPayoffs.map((f) => {
                const targetsHtml = renderForeshadowingTargets(f);
                return '<div class="fore-item">' +
                  '<span class="fore-tag">' + esc(f.type) + '</span>' + esc(f.detail) +
                  (targetsHtml ? '<span class="fore-ref"><span>Connects to:</span> ' + targetsHtml + '</span>' : "") +
                '</div>';
              }).join("") +
              '</div>'
            ) : "") +
            (ch.anchorQuotes.length ? (
              '<div class="sub-box"><h4>Anchor Quotes</h4>' +
              ch.anchorQuotes.map((q) =>
                '<div class="quote-card">' +
                  '<p class="quote-text">"' + esc(q.quote) + '"</p>' +
                  '<div class="quote-meta">' +
                    '<span><strong>' + esc(q.speaker || "Narrator") + '</strong></span>' +
                    (q.verified
                      ? '<span class="verified-ok">' + (q.snapped ? "Verified verbatim (snapped)" : "Verified verbatim") + '</span>'
                      : '<span class="verified-warn">Unverified wording</span>') +
                  '</div>' +
                  '<div style="font-size:0.84rem;margin-top:0.3rem;color:var(--muted)">' + esc(q.significance) + '</div>' +
                '</div>'
              ).join("") +
              '</div>'
            ) : "") +
          '</div>' +
        '</div>' +

        (!state.allChaptersMode ? (
          '<div class="chapter-pager">' +
            '<button class="btn" data-nav="prev" ' + prevDisabled + '>&larr; Previous Chapter</button>' +
            '<span style="font-size:0.8rem;color:var(--muted)">Chapter ' + (idx + 1) + ' of ' + guide.chapters.length + ' (use J / K keys)</span>' +
            '<button class="btn" data-nav="next" ' + nextDisabled + '>Next Chapter &rarr;</button>' +
          '</div>'
        ) : "") +
      '</article>';
    }

    function renderChapters() {
      const themePills =
        '<button class="theme-pill ' + (!state.activeTheme ? "active" : "") + '" data-theme-id="">All Themes (' + guide.chapters.length + ')</button>' +
        guide.themes.map((t) => {
          const count = guide.chapters.filter((c) => c.themeIds.includes(t.id)).length;
          return '<button class="theme-pill ' + (state.activeTheme === t.id ? "active" : "") + '" data-theme-id="' + esc(t.id) + '">' +
            '<span class="dot" style="background:' + esc(t.color) + '"></span>' + esc(t.name) + ' (' + count + ')' +
          '</button>';
        }).join("");

      const heatmap = guide.chapters.map((ch, idx) => {
        const ids = state.activeTheme ? ch.themeIds.filter((id) => id === state.activeTheme) : ch.themeIds;
        const stripes = ids.length
          ? ids.map((id) => '<span class="heat-stripe" style="background:' + esc(themeMap.get(id)?.color || "#999") + '"></span>').join("")
          : "";
        return '<div class="heat-cell ' + (idx === state.activeChapterIdx ? "selected" : "") + '" data-jump-idx="' + idx + '" title="' + esc(ch.index + ". " + ch.title) + '">' + stripes + '</div>';
      }).join("");

      let lastPart = null;
      const sidebarItems = guide.chapters.map((ch, idx) => {
        const matches = chapterMatchesFilter(ch);
        let partHdr = "";
        if (ch.part && ch.part !== lastPart) {
          lastPart = ch.part;
          partHdr = '<div class="part-label">' + esc(ch.part) + '</div>';
        }
        return partHdr +
          '<button class="ch-nav-item ' + (idx === state.activeChapterIdx && !state.allChaptersMode ? "active" : "") + (matches ? "" : " dimmed") + '" data-jump-idx="' + idx + '">' +
            '<div class="ch-nav-top"><span>' + ch.index + '. ' + esc(ch.title) + '</span></div>' +
            '<div class="ch-nav-dots">' +
              ch.themeIds.map((id) => '<span class="ch-dot" style="background:' + esc(themeMap.get(id)?.color || "#999") + '"></span>').join("") +
            '</div>' +
          '</button>';
      }).join("");

      let contentHtml = "";
      if (state.allChaptersMode || state.search || state.activeTheme) {
        const matched = guide.chapters
          .map((ch, idx) => ({ ch, idx }))
          .filter(({ ch }) => chapterMatchesFilter(ch));
        contentHtml = matched.length
          ? matched.map(({ ch, idx }) => renderChapterCard(ch, idx)).join("")
          : '<div class="card">No chapters match the current theme or search filter.</div>';
      } else {
        const ch = guide.chapters[state.activeChapterIdx];
        contentHtml = ch ? renderChapterCard(ch, state.activeChapterIdx) : '<div class="card">No chapters available.</div>';
      }

      document.getElementById("panel-chapters").innerHTML =
        '<div class="theme-bar">' +
          '<div class="theme-pills">' + themePills + '</div>' +
          '<div class="heatmap" title="LitCharts Theme Heatmap across chapters (click to jump)">' + heatmap + '</div>' +
        '</div>' +
        '<div class="chapters-layout">' +
          '<aside class="sidebar">' + sidebarItems + '</aside>' +
          '<div class="chapters-main">' + contentHtml + '</div>' +
        '</div>';
    }

    function renderThemes() {
      const html = '<div class="card-grid" style="grid-template-columns:1fr">' +
        guide.themes.map((t) => {
          const appearing = guide.chapters.filter((c) => c.themeIds.includes(t.id));
          return '<div class="card theme-essay-card" style="border-left-color:' + esc(t.color) + '">' +
            '<div class="meta-row" style="margin-bottom:0.5rem">' +
              '<span class="pill" style="border-color:' + esc(t.color) + '66"><span class="ch-dot" style="background:' + esc(t.color) + '"></span>' + appearing.length + ' chapters</span>' +
              t.keySymbolsOrMotifs.map((m) => '<span class="pill">' + esc(m) + '</span>').join("") +
            '</div>' +
            '<h3 style="font-size:1.35rem">' + esc(t.name) + '</h3>' +
            '<p style="color:var(--muted);margin-top:0"><strong>' + esc(t.shortSummary) + '</strong></p>' +
            '<div class="prose">' + paras(t.deepEssay) + '</div>' +
            '<div class="sub-box"><h4>Tracked Chapters</h4><div class="meta-row">' +
              appearing.map((c) => '<button class="btn" data-open-chapter="' + (c.index - 1) + '">' + c.index + '. ' + esc(c.title) + '</button>').join("") +
            '</div></div>' +
          '</div>';
        }).join("") +
      '</div>';
      document.getElementById("panel-themes").innerHTML = html;
    }

    function renderBible() {
      const b = guide.storyBible;
      const roles = ["all", "protagonist", "antagonist", "major", "supporting", "lore"];
      const chars = b.characters.filter((c) => state.charRole === "all" || c.role === state.charRole);

      const html =
        '<div class="card">' +
          '<h3>Setting &amp; World Overview</h3>' +
          '<div class="prose">' + paras(b.settingOverview) + '</div>' +
        '</div>' +

        '<div class="card" style="margin-top:1.1rem">' +
          '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.6rem">' +
            '<h3 style="margin:0">Character Dossiers (' + chars.length + ')</h3>' +
            '<div class="theme-pills">' +
              roles.map((r) => '<button class="theme-pill ' + (state.charRole === r ? "active" : "") + '" data-role="' + r + '">' + r + '</button>').join("") +
            '</div>' +
          '</div>' +
          '<div class="card-grid">' +
            chars.map((c) =>
              '<div class="card" style="background:var(--bg)">' +
                '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:0.5rem">' +
                  '<h3 style="margin:0">' + esc(c.name) + '</h3>' +
                  '<span class="role-badge">' + esc(c.role) + '</span>' +
                '</div>' +
                (c.aliases.length ? '<div style="font-size:0.8rem;color:var(--muted);margin-top:0.2rem">aka ' + esc(c.aliases.join(", ")) + '</div>' : "") +
                (c.affiliations.length ? '<div class="meta-row" style="margin-top:0.45rem">' + c.affiliations.map((a) => '<span class="pill">' + esc(a) + '</span>').join("") + '</div>' : "") +
                '<p style="font-size:0.9rem;margin:0.65rem 0 0.45rem">' + esc(c.arcSummary) + '</p>' +
                '<p style="font-size:0.84rem;color:var(--muted);margin:0 0 0.4rem"><strong>Motivations:</strong> ' + esc(c.motivations) + '</p>' +
                '<p style="font-size:0.84rem;margin:0"><strong>Spoiler Fate:</strong> ' + esc(c.spoilerFate) + '</p>' +
              '</div>'
            ).join("") +
          '</div>' +
        '</div>' +

        (b.mechanicsAndRules.length ? (
          '<div class="card" style="margin-top:1.1rem">' +
            '<h3>Worldbuilding Mechanics &amp; Rules</h3>' +
            '<div class="card-grid">' +
              b.mechanicsAndRules.map((m) =>
                '<div class="card" style="background:var(--bg)">' +
                  '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:0.5rem"><h3 style="margin:0">' + esc(m.name) + '</h3><span class="role-badge">' + esc(m.category) + '</span></div>' +
                  '<p style="font-size:0.9rem;margin:0.6rem 0 0.45rem">' + esc(m.howItWorks) + '</p>' +
                  '<p style="font-size:0.84rem;color:var(--muted);margin:0 0 0.35rem"><strong>Limitations &amp; Costs:</strong> ' + esc(m.limitationsAndCosts) + '</p>' +
                  '<p style="font-size:0.84rem;margin:0"><strong>Plot Significance:</strong> ' + esc(m.plotSignificance) + '</p>' +
                '</div>'
              ).join("") +
            '</div>' +
          '</div>'
        ) : "") +

        (b.factions.length ? (
          '<div class="card" style="margin-top:1.1rem">' +
            '<h3>Factions &amp; Powers</h3>' +
            '<div class="card-grid">' +
              b.factions.map((f) =>
                '<div class="card" style="background:var(--bg)">' +
                  '<h3 style="margin:0 0 0.4rem">' + esc(f.name) + '</h3>' +
                  '<p style="font-size:0.88rem;margin:0 0 0.4rem"><strong>Goals:</strong> ' + esc(f.goals) + '</p>' +
                  '<p style="font-size:0.84rem;color:var(--muted);margin:0 0 0.35rem"><strong>Conflicts:</strong> ' + esc(f.conflicts) + '</p>' +
                  (f.keyMembers.length ? '<div class="meta-row">' + f.keyMembers.map((k) => '<span class="pill">' + esc(k) + '</span>').join("") + '</div>' : "") +
                '</div>'
              ).join("") +
            '</div>' +
          '</div>'
        ) : "") +

        '<div class="grid-2">' +
          '<div class="card">' +
            '<h3>Chronological Timeline</h3>' +
            '<ul class="clean">' +
              b.timeline.map((t) => '<li><strong>' + esc(t.eraOrChapter) + ':</strong> ' + esc(t.event) + ' <span style="color:var(--muted)">(' + esc(t.significance) + ')</span></li>').join("") +
            '</ul>' +
          '</div>' +
          '<div class="card">' +
            '<h3>Glossary</h3>' +
            '<ul class="clean">' +
              b.glossary.map((g) => '<li><strong>' + esc(g.term) + ':</strong> ' + esc(g.definition) + '</li>').join("") +
            '</ul>' +
          '</div>' +
        '</div>' +
        (Array.isArray(b.foreshadowingLedger) && b.foreshadowingLedger.length ? (
          '<div class="card" style="margin-top:1.1rem">' +
            '<h3>Foreshadowing &amp; Payoff Ledger (' + b.foreshadowingLedger.length + ')</h3>' +
            '<ul class="clean">' +
              b.foreshadowingLedger.map((entry) => {
                const setupHit = chapterById.get(entry.setupChapterId);
                const payoffHit = chapterById.get(entry.payoffChapterId);
                const setupBtn = setupHit
                  ? '<button type="button" class="fore-link" data-open-chapter="' + setupHit.idx + '">' + setupHit.ch.index + '. ' + esc(setupHit.ch.title) + '</button>'
                  : esc(entry.setupChapterId);
                const payoffBtn = payoffHit
                  ? '<button type="button" class="fore-link" data-open-chapter="' + payoffHit.idx + '">' + payoffHit.ch.index + '. ' + esc(payoffHit.ch.title) + '</button>'
                  : esc(entry.payoffChapterId);
                return '<li><span class="fore-tag">' + esc(entry.type) + '</span> ' + setupBtn + ' &rarr; ' + payoffBtn + ': ' + esc(entry.summary) + '</li>';
              }).join("") +
            '</ul>' +
          '</div>'
        ) : "");

      document.getElementById("panel-bible").innerHTML = html;
    }

    function renderContext() {
      const c = guide.externalContext;
      const html =
        '<div class="grid-2">' +
          '<div class="card"><h3>Publication History</h3><div class="prose">' + paras(c.publicationHistory) + '</div></div>' +
          '<div class="card"><h3>Author &amp; Universe Context</h3><div class="prose">' + paras(c.authorContext) + '</div></div>' +
          '<div class="card"><h3>Genre &amp; Literary Lineage</h3><div class="prose">' + paras(c.genreAndLiteraryLineage) + '</div></div>' +
          '<div class="card"><h3>Historical &amp; Cultural Context</h3><div class="prose">' + paras(c.historicalAndCulturalContext) + '</div></div>' +
        '</div>' +
        '<div class="card" style="margin-top:1.1rem"><h3>Critical Reception &amp; Standing</h3><div class="prose">' + paras(c.criticalReception) + '</div></div>' +
        (c.comparableWorks.length ? (
          '<div class="card" style="margin-top:1.1rem"><h3>Comparable Works</h3><div class="card-grid">' +
            c.comparableWorks.map((w) =>
              '<div class="card" style="background:var(--bg)">' +
                '<h3 style="margin:0 0 0.15rem">' + esc(w.title) + '</h3>' +
                '<div style="font-size:0.82rem;color:var(--accent);margin-bottom:0.45rem">' + esc(w.author) + '</div>' +
                '<p style="font-size:0.88rem;margin:0">' + esc(w.connection) + '</p>' +
              '</div>'
            ).join("") +
          '</div></div>'
        ) : "") +
        (c.sources.length ? (
          '<div class="card" style="margin-top:1.1rem"><h3>Grounded Web Sources</h3><ul class="clean">' +
            c.sources.map((s) => '<li><a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer" style="color:var(--accent)">' + esc(s.title) + '</a></li>').join("") +
          '</ul></div>'
        ) : "");
      document.getElementById("panel-context").innerHTML = html;
    }

    function renderAudit() {
      const v = guide.verification;
      const u = v.usage;
      const cachePct = u.totalInputTokens > 0 ? Math.round((u.cachedInputTokens / u.totalInputTokens) * 100) : 0;
      const snappedNote = v.snappedQuotes ? " (" + v.snappedQuotes + " snapped)" : "";
      const presetBits = [guide.meta.preset, guide.meta.serviceTier].filter(Boolean).join(" / ");
      const billedOut = u.totalOutputTokens + (u.totalThoughtTokens || 0);
      document.getElementById("audit-bar").innerHTML =
        '<span><strong>Coverage:</strong> ' + v.coveredChapters + '/' + v.expectedChapters + ' chapters · <strong>Verified quotes:</strong> ' + v.verifiedQuotes + '/' + v.totalQuotes + snappedNote + '</span>' +
        '<span><strong>Model:</strong> ' + esc(guide.meta.model) + (presetBits ? ' (' + esc(presetBits) + ')' : "") + ' · <strong>Est. Cost:</strong> ' + esc(estCostLabel) + ' · ' + u.apiCalls + ' calls · ' + u.totalInputTokens.toLocaleString() + ' in (' + cachePct + '% cached) · ' + billedOut.toLocaleString() + ' out · ' + u.durationSec + 's</span>';
    }

    function switchTab(tab) {
      state.tab = tab;
      document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
      document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === "panel-" + tab));
    }

    document.querySelectorAll(".tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    document.getElementById("theme-toggle").addEventListener("click", (e) => {
      const html = document.documentElement;
      const next = html.dataset.theme === "paper" ? "ink" : "paper";
      html.dataset.theme = next;
      e.target.textContent = next === "paper" ? "Ink Mode" : "Paper Mode";
    });

    document.getElementById("mode-toggle").addEventListener("click", (e) => {
      state.allChaptersMode = !state.allChaptersMode;
      e.target.textContent = state.allChaptersMode ? "All Chapters" : "Single View";
      renderChapters();
    });

    document.getElementById("search-input").addEventListener("input", (e) => {
      state.search = e.target.value.trim();
      if (state.search && state.tab !== "chapters") switchTab("chapters");
      renderChapters();
    });

    document.addEventListener("click", (e) => {
      const themeBtn = e.target.closest("[data-theme-id]");
      if (themeBtn) {
        state.activeTheme = themeBtn.dataset.themeId || null;
        renderChapters();
        return;
      }
      const jump = e.target.closest("[data-jump-idx]");
      if (jump) {
        state.activeChapterIdx = Number(jump.dataset.jumpIdx);
        state.activeTheme = null;
        state.allChaptersMode = false;
        document.getElementById("mode-toggle").textContent = "Single View";
        renderChapters();
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      const nav = e.target.closest("[data-nav]");
      if (nav) {
        if (nav.dataset.nav === "prev" && state.activeChapterIdx > 0) state.activeChapterIdx--;
        if (nav.dataset.nav === "next" && state.activeChapterIdx < guide.chapters.length - 1) state.activeChapterIdx++;
        renderChapters();
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      const openCh = e.target.closest("[data-open-chapter]");
      if (openCh) {
        state.activeChapterIdx = Number(openCh.dataset.openChapter);
        state.activeTheme = null;
        switchTab("chapters");
        renderChapters();
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      const roleBtn = e.target.closest("[data-role]");
      if (roleBtn) {
        state.charRole = roleBtn.dataset.role;
        renderBible();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (state.tab !== "chapters" || state.allChaptersMode || document.activeElement.tagName === "INPUT") return;
      if (e.key === "j" && state.activeChapterIdx < guide.chapters.length - 1) {
        state.activeChapterIdx++;
        renderChapters();
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else if (e.key === "k" && state.activeChapterIdx > 0) {
        state.activeChapterIdx--;
        renderChapters();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });

    renderOverview();
    renderChapters();
    renderThemes();
    renderBible();
    renderContext();
    renderAudit();
  })();
  </script>
</body>
</html>
`;
}
