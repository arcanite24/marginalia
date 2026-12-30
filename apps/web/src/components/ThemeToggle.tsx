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
    >
      {nextLabel} theme
    </button>
  );
}
