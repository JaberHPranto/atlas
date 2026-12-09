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

export { VaultError } from "./errors";
export type * from "./types";
