import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { NoteKind } from "@/core/platform";
import { vault } from "@/core/platform";

/** Query keys live in one place so invalidation stays consistent. */
const vaultKeys = {
  all: ["vault"] as const,
  info: () => [...vaultKeys.all, "info"] as const,
  tree: () => [...vaultKeys.all, "tree"] as const,
  recent: (limit: number) => [...vaultKeys.all, "recent", limit] as const,
  note: (path: string) => [...vaultKeys.all, "note", path] as const,
  search: (query: string) => [...vaultKeys.all, "search", query] as const,
};

export const useVaultInfo = () =>
  useQuery({ queryKey: vaultKeys.info(), queryFn: () => vault.info() });

export const useVaultTree = () =>
  useQuery({ queryKey: vaultKeys.tree(), queryFn: () => vault.tree() });

export const useRecentNotes = (limit = 6) =>
  useQuery({
    queryKey: vaultKeys.recent(limit),
    queryFn: () => vault.recent(limit),
  });

export const useNote = (path: string) =>
  useQuery({
    queryKey: vaultKeys.note(path),
    queryFn: () => vault.read(path),
    // The editor owns the text once loaded; don't refetch under the cursor.
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });

export const useSearch = (query: string) =>
  useQuery({
    queryKey: vaultKeys.search(query),
    queryFn: () => vault.search(query, 30),
    enabled: query.trim().length > 0,
    placeholderData: (previous) => previous,
  });

export function useSaveNote(path: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => vault.save(path, body),
    onSuccess: () => {
      // Titles and order may change; the open note itself stays as the editor has it.
      client.invalidateQueries({ queryKey: vaultKeys.tree() });
      client.invalidateQueries({ queryKey: [...vaultKeys.all, "recent"] });
      client.invalidateQueries({ queryKey: [...vaultKeys.all, "search"] });
    },
  });
}

export function useCreateNote() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { folder: string; title: string; kind: NoteKind }) =>
      vault.create(input.folder, input.title, input.kind),
    onSuccess: () => client.invalidateQueries({ queryKey: vaultKeys.all }),
  });
}

/**
 * Shared by every structural change: the tree, lists and search all move with
 * it. Open notes are left alone: their editor owns the text, and refetching a
 * note at a path that no longer exists would only fail and retry.
 */
function useVaultMutation<A, R>(fn: (args: A) => Promise<R>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      client.invalidateQueries({
        queryKey: vaultKeys.all,
        predicate: (query) => query.queryKey[1] !== "note",
      });
    },
  });
}

export const useCreateFolder = () =>
  useVaultMutation((input: { parent: string; name: string }) =>
    vault.createFolder(input.parent, input.name)
  );

export const useRenameEntry = () =>
  useVaultMutation((input: { path: string; newName: string }) =>
    vault.rename(input.path, input.newName)
  );

export const useMoveEntry = () =>
  useVaultMutation((input: { path: string; toFolder: string }) =>
    vault.move(input.path, input.toFolder)
  );

export const useTrashEntry = () =>
  useVaultMutation((path: string) => vault.trash(path));
