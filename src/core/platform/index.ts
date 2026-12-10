/**
 * The UI's way to the vault. Features import `vault` from here. A built app
 * talks to the local Atlas server; `pnpm dev` uses an in-memory mock with the
 * same API unless started with `pnpm app:dev` (the real server behind Vite).
 */
import { httpVault } from "./http";
import { createMockVault } from "./mocks";
import type { VaultApi } from "./types";

const useServer =
  import.meta.env.PROD || import.meta.env.VITE_ATLAS_SERVER === "1";

export const vault: VaultApi = useServer ? httpVault : createMockVault();

export { VaultError } from "./errors";
export type * from "./types";
