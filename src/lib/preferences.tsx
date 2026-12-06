import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

export type ThemePref = "system" | "light" | "dark";
export type MapAppearance = "queueless" | "satellite";
export const ACCENTS = ["blue", "emerald", "orange", "purple", "pink", "teal"] as const;
export type Accent = (typeof ACCENTS)[number];

const STORAGE_KEY = "queueless:prefs";
export interface Prefs {
  theme: ThemePref;
  accent: Accent;
  mapAppearance: MapAppearance;
}
const DEFAULTS: Prefs = { theme: "system", accent: "blue", mapAppearance: "queueless" };

export function parsePrefs(raw: string | null): Prefs {
  try {
    const value: unknown = JSON.parse(raw ?? "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return { ...DEFAULTS };
    const p = value as Record<string, unknown>;
    return {
      theme: (["system", "light", "dark"] as readonly unknown[]).includes(p["theme"])
        ? (p["theme"] as ThemePref)
        : DEFAULTS.theme,
      accent: (ACCENTS as readonly unknown[]).includes(p["accent"])
        ? (p["accent"] as Accent)
        : DEFAULTS.accent,
      mapAppearance: p["mapAppearance"] === "satellite" ? "satellite" : DEFAULTS.mapAppearance,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

function apply(p: Prefs) {
  const root = document.documentElement;
  const dark =
    p.theme === "dark" ||
    (p.theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  root.classList.toggle("dark", dark);
  root.dataset["accent"] = p.accent;
}

/** Inline script run before paint to avoid a theme flash. */
export const prefsBootScript = `(function(){try{var p=JSON.parse(localStorage.getItem("${STORAGE_KEY}")||"{}");var t=p.theme||"system";var d=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);document.documentElement.dataset.accent=p.accent||"blue";}catch(e){}})();`;

const Ctx = createContext<{
  prefs: Prefs;
  setTheme: (t: ThemePref) => void;
  setAccent: (a: Accent) => void;
  setMapAppearance: (appearance: MapAppearance) => void;
} | null>(null);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(STORAGE_KEY);
    } catch {
      /* Storage can be unavailable in private browsing. */
    }
    setPrefs(parsePrefs(stored));
    setHydrated(true);
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    apply(prefs);
    if (prefs.theme !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const on = () => apply(prefs);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [prefs, hydrated]);
  const update = useCallback((patch: Partial<Prefs>) => {
    setPrefs((p) => {
      const n = { ...p, ...patch };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(n));
      } catch {
        /* Keep the choice for this session. */
      }
      return n;
    });
  }, []);
  return (
    <Ctx.Provider
      value={{
        prefs,
        setTheme: (theme) => update({ theme }),
        setAccent: (accent) => update({ accent }),
        setMapAppearance: (mapAppearance) => update({ mapAppearance }),
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function usePreferences() {
  const c = useContext(Ctx);
  if (!c) throw new Error("usePreferences must be used inside PreferencesProvider");
  return c;
}
