import { beforeEach, describe, expect, it } from "vitest";
import {
  currentPrefs,
  resolvedTheme,
  setTheme,
  setZen,
  toggleSidebar,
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
    expect(JSON.parse(localStorage.getItem("atlas.ui") ?? "{}")).toMatchObject({
      theme: "light",
    });
    toggleTheme();
    expect(resolvedTheme()).toBe("dark");
  });

  it("toggles and remembers the sidebar", () => {
    const before = currentPrefs().sidebar;
    toggleSidebar();
    expect(currentPrefs().sidebar).toBe(!before);
    expect(JSON.parse(localStorage.getItem("atlas.ui") ?? "{}")).toMatchObject({
      sidebar: !before,
    });
    toggleSidebar();
  });

  it("toggles zen mode", () => {
    toggleZen();
    expect(currentPrefs().zen).toBe(true);
    toggleZen();
    expect(currentPrefs().zen).toBe(false);
    expect(resolvedTheme("system")).toBe("dark");
  });
});
