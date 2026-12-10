/**
 * The only module allowed to touch Tauri. Features import `vault` from here;
 * outside the desktop app (`pnpm dev` in a browser, tests) it falls back to an
 * in-memory mock with the same API.
 */
import { createMockVault } from "./mocks";
import { tauriVault } from "./tauri";
import type { VaultApi } from "./types";

export const isTauri = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const vault: VaultApi = isTauri() ? tauriVault : createMockVault();

/**
 * Play videos in Atlas's own player (direct streams via yt-dlp) instead of
 * YouTube's embedded player. On by default in the Linux desktop app, where
 * WebKitGTK won't play YouTube's player; `localStorage["atlas.player"]`
 * set to "direct" or "youtube" overrides it (for trying either anywhere).
 */
export function prefersDirectVideo(): boolean {
  try {
    const choice = localStorage.getItem("atlas.player");
    if (choice === "direct" || choice === "youtube") {
      return choice === "direct";
    }
  } catch {
    // No storage: fall through to the default.
  }
  return (
    isTauri() &&
    typeof navigator !== "undefined" &&
    navigator.userAgent.includes("Linux")
  );
}

export { VaultError } from "./errors";
export type * from "./types";
