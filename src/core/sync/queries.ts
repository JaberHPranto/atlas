import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { vault } from "@/core/platform";
import type { SyncStatus } from "@/core/platform/types";
import { vaultKeys } from "@/core/vault/queries";

const syncKeys = { status: ["sync", "status"] as const };

/** The sync repository, where the token is kept, and whether a sync can run. */
export const useSyncStatus = () =>
  useQuery({ queryKey: syncKeys.status, queryFn: () => vault.syncStatus() });

function useStatusMutation<T>(run: (input: T) => Promise<SyncStatus>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (status) => client.setQueryData(syncKeys.status, status),
  });
}

/** Chooses the repository (`owner/name`); null stops syncing. */
export const useSyncConfigure = () =>
  useStatusMutation((repo: string | null) => vault.syncConfigure(repo));

/** Saves the GitHub token (null removes it). */
export const useSyncSetToken = () =>
  useStatusMutation((token: string | null) => vault.syncSetToken(token));

/**
 * Syncs now. Notes may have come in, so the library is re-read; open notes are
 * only marked stale, like after an import, so the editor isn't pulled from
 * under the cursor.
 */
export const useSyncNow = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => vault.syncNow(),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: syncKeys.status });
      client.invalidateQueries({
        queryKey: vaultKeys.all,
        predicate: (query) => query.queryKey[1] !== "note",
      });
      client.invalidateQueries({
        queryKey: vaultKeys.all,
        predicate: (query) => query.queryKey[1] === "note",
        refetchType: "none",
      });
    },
  });
};
