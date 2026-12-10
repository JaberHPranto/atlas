import { useSyncExternalStore } from "react";

export type ThemeChoice = "dark" | "light" | "system";

interface UiPrefs {
  /** The left sidebar (library) is open. Remembered across launches. */
  sidebar: boolean;
  theme: ThemeChoice;
  /** Zen mode: sidebar and chrome hidden, just the page. Not remembered across launches. */
  zen: boolean;
}

const STORAGE_KEY = "atlas.ui";
const THEMES: ThemeChoice[] = ["dark", "light", "system"];

/** The remembered part of the preferences; bad or missing storage gives defaults. */
function loadSaved(): Pick<UiPrefs, "theme" | "sidebar"> {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as {
      theme?: unknown;
      sidebar?: unknown;
    };
    return {
      theme: THEMES.includes(saved.theme as ThemeChoice)
        ? (saved.theme as ThemeChoice)
        : "dark",
      sidebar: saved.sidebar !== false,
    };
  } catch {
    return { theme: "dark", sidebar: true };
  }
}

let prefs: UiPrefs = { ...loadSaved(), zen: false };
const listeners = new Set<() => void>();

function set(next: Partial<UiPrefs>) {
  prefs = { ...prefs, ...next };
  if (next.theme !== undefined || next.sidebar !== undefined) {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ theme: prefs.theme, sidebar: prefs.sidebar })
      );
    } catch {
      // Storage can be unavailable; the choice still applies for this session.
    }
  }
  if (next.theme) {
    applyTheme();
  }
  for (const listener of listeners) {
    listener();
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Reads one preference and re-renders when it changes. */
export function useUiPref<K extends keyof UiPrefs>(key: K): UiPrefs[K] {
  return useSyncExternalStore(subscribe, () => prefs[key]);
}

/** The current preferences, outside React (keyboard shortcuts, tests). */
export const currentPrefs = (): Readonly<UiPrefs> => prefs;

export const setTheme = (theme: ThemeChoice) => set({ theme });
export const setZen = (zen: boolean) => set({ zen });
export const toggleZen = () => set({ zen: !prefs.zen });
export const toggleSidebar = () => set({ sidebar: !prefs.sidebar });

/** Dark → light → dark, resolving "system" to what the OS shows now. */
export function toggleTheme() {
  set({ theme: resolvedTheme() === "dark" ? "light" : "dark" });
}

const systemQuery = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: light)")
    : null;

export function resolvedTheme(theme = prefs.theme): "dark" | "light" {
  if (theme === "system") {
    return systemQuery()?.matches ? "light" : "dark";
  }
  return theme;
}

/** Puts the current theme on `<html data-theme>`. Call once at startup. */
export function applyTheme() {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = resolvedTheme();
  }
}

systemQuery()?.addEventListener("change", () => {
  if (prefs.theme === "system") {
    applyTheme();
  }
});
