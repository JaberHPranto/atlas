import { beforeEach, describe, expect, it } from "vitest";
import {
  currentPrefs,
  resolvedTheme,
  setTheme,
  setZen,
  toggleTheme,
  toggleZen,
} from "./prefs";

describe("ui prefs", () => {
  beforeEach(() => {
    setTheme("dark");
    setZen(false);
  });

  it("toggles and remembers the theme on <html>", () => {
    toggleTheme();
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(JSON.parse(localStorage.getItem("atlas.ui") ?? "{}")).toEqual({
      theme: "light",
    });
    toggleTheme();
    expect(resolvedTheme()).toBe("dark");
  });

  it("toggles zen mode", () => {
    toggleZen();
    expect(currentPrefs().zen).toBe(true);
    toggleZen();
    expect(currentPrefs().zen).toBe(false);
    expect(resolvedTheme("system")).toBe("dark");
  });
});
