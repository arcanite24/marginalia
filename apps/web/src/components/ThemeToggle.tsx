import { useEffect, useState } from "react";

type Scheme = "light" | "dark";

function getSystemScheme(): Scheme {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function readRenderedScheme(): Scheme {
  if (typeof document === "undefined") return "light";
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta?.content === "dark") return "dark";
  if (meta?.content === "light") return "light";
  return getSystemScheme();
}

export default function ThemeToggle() {
  const [rendered, setRendered] = useState<Scheme>("light");

  useEffect(() => {
    setRendered(readRenderedScheme());

    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onSystemChange = () => setRendered(readRenderedScheme());
    mq.addEventListener("change", onSystemChange);

    const onStorage = (e: StorageEvent) => {
      if (e.key !== "color-scheme") return;
      const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
      if (meta) {
        meta.content = e.newValue === "light" || e.newValue === "dark" ? e.newValue : "light dark";
      }
      setRendered(readRenderedScheme());
    };
    window.addEventListener("storage", onStorage);

    return () => {
      mq.removeEventListener("change", onSystemChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const toggle = () => {
    const current = readRenderedScheme();
    const target: Scheme = current === "dark" ? "light" : "dark";
    const system = getSystemScheme();
    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');

    try {
      if (target === system) {
        localStorage.removeItem("color-scheme");
        if (meta) meta.content = "light dark";
      } else {
        localStorage.setItem("color-scheme", target);
        if (meta) meta.content = target;
      }
    } catch {
      if (meta) meta.content = target;
    }

    setRendered(target);
  };

  const nextLabel = rendered === "dark" ? "Paper" : "Ink";

  return (
    <button
      type="button"
      className="scheme-toggle"
      onClick={toggle}
      aria-label={`Switch to ${nextLabel} reading theme`}
      title={`Switch to ${nextLabel} reading theme`}
    >
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        {rendered === "dark" ? (
          <g stroke="currentColor" strokeWidth="1.6">
            <circle cx="8" cy="8" r="3.2" />
            <line x1="8" y1="1.2" x2="8" y2="3" />
            <line x1="8" y1="13" x2="8" y2="14.8" />
            <line x1="1.2" y1="8" x2="3" y2="8" />
            <line x1="13" y1="8" x2="14.8" y2="8" />
          </g>
        ) : (
          <path
            d="M12.5 9.8A5.5 5.5 0 0 1 6.2 3.5a5.5 5.5 0 1 0 6.3 6.3Z"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="miter"
          />
        )}
      </svg>
      <span>{rendered === "dark" ? "PAPER" : "INK"}</span>
    </button>
  );
}
