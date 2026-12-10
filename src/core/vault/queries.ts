import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { CaptureRect, Note, NoteKind } from "@/core/platform";
import { vault } from "@/core/platform";
import { videoId } from "@/core/video/youtube";
import { linkKey } from "./links";

/** Query keys live in one place so invalidation stays consistent. */
const vaultKeys = {
  all: ["vault"] as const,
  info: () => [...vaultKeys.all, "info"] as const,
  tree: () => [...vaultKeys.all, "tree"] as const,
  recent: (limit: number) => [...vaultKeys.all, "recent", limit] as const,
  note: (path: string) => [...vaultKeys.all, "note", path] as const,
  search: (query: string) => [...vaultKeys.all, "search", query] as const,
  link: (target: string) =>
    [...vaultKeys.all, "link", linkKey(target)] as const,
  backlinks: (path: string) => [...vaultKeys.all, "backlinks", path] as const,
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

/** The note a `[[link]]` points to; `null` while no note matches. */
export const useResolveLink = (target: string) =>
  useQuery({
    queryKey: vaultKeys.link(target),
    queryFn: () => vault.resolveLink(target),
    staleTime: 30_000,
  });

export const useBacklinks = (path: string) =>
  useQuery({
    queryKey: vaultKeys.backlinks(path),
    queryFn: () => vault.backlinks(path),
  });

export function useSaveNote(path: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => vault.save(path, body),
    onSuccess: (summary, body) => {
      // Keep the cached note in step, so reopening it shows what was typed.
      client.setQueryData<Note>(vaultKeys.note(path), (old) =>
        old ? { ...old, summary, body } : old
      );
      // Titles and order may change; the open note itself stays as the editor has it.
      client.invalidateQueries({ queryKey: vaultKeys.tree() });
      client.invalidateQueries({ queryKey: [...vaultKeys.all, "recent"] });
      client.invalidateQueries({ queryKey: [...vaultKeys.all, "search"] });
      client.invalidateQueries({ queryKey: [...vaultKeys.all, "backlinks"] });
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
      // Renames can rewrite links inside other notes: mark them stale so they
      // reload next time they open, without refetching the open one now.
      client.invalidateQueries({
        queryKey: vaultKeys.all,
        predicate: (query) => query.queryKey[1] === "note",
        refetchType: "none",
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

export function useSetNoteMeta(path: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { kind: NoteKind; tags: string[] }) =>
      vault.setMeta(path, input.kind, input.tags),
    onSuccess: (summary) => {
      client.setQueryData<Note>(vaultKeys.note(path), (old) =>
        old
          ? {
              ...old,
              summary,
              front: { ...old.front, kind: summary.kind, tags: summary.tags },
            }
          : old
      );
      client.invalidateQueries({
        queryKey: vaultKeys.all,
        predicate: (q) => q.queryKey[1] !== "note",
      });
    },
  });
}

export const useTrashEntry = () =>
  useVaultMutation((path: string) => vault.trash(path));

/**
 * Keeps the UI in step with notes changed outside Atlas (another editor, a sync
 * client, git). Mount once, near the root.
 */
export function useVaultChanges() {
  const client = useQueryClient();
  useEffect(
    () =>
      vault.onChange((paths) => {
        client.invalidateQueries({
          queryKey: vaultKeys.all,
          predicate: (query) => query.queryKey[1] !== "note",
        });
        // Changed notes reload (an open editor picks up the new text); a
        // deleted note's query is dropped so it isn't refetched.
        for (const path of paths) {
          client.invalidateQueries({
            queryKey: [...vaultKeys.all, "note"],
            predicate: (query) => {
              const notePath = String(query.queryKey[2] ?? "");
              return notePath === path || notePath.startsWith(`${path}/`);
            },
          });
        }
      }),
    [client]
  );
}

/** App settings (the vault folder). */
export const useSettings = () =>
  useQuery({ queryKey: ["settings"], queryFn: () => vault.settings() });

/** Switches to another vault folder (null: the default one). Everything reloads. */
export function useOpenVault() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (path: string | null) => vault.open(path),
    onSuccess: () => {
      client.removeQueries({ queryKey: vaultKeys.all });
      client.invalidateQueries();
    },
  });
}

/** Looks up a YouTube link (title, channel) while the user types; null for non-links. */
export const useVideoLookup = (url: string) =>
  useQuery({
    queryKey: ["video", videoId(url)],
    queryFn: () => vault.lookupVideo(url),
    enabled: videoId(url) !== null,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

/** A video's transcript; `refresh` refetches with yt-dlp. */
export function useTranscript(url: string | null) {
  const client = useQueryClient();
  const key = ["transcript", url ? videoId(url) : null];
  const query = useQuery({
    queryKey: key,
    queryFn: () => vault.transcript(url ?? "", false),
    enabled: url !== null,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  const refresh = useMutation({
    mutationFn: () => vault.transcript(url ?? "", true),
    onSuccess: (transcript) => client.setQueryData(key, transcript),
  });
  return { query, refresh };
}

/**
 * Direct streams for a video (Atlas's own player). Stream links expire after
 * some hours, so they're never treated as fresh for long.
 */
export const useVideoStreams = (url: string, enabled: boolean) =>
  useQuery({
    queryKey: ["video-streams", videoId(url)],
    queryFn: () => vault.videoStreams(url),
    enabled,
    staleTime: 30 * 60_000,
    retry: false,
  });

export function useInstallYtDlp() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => vault.installYtDlp(),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["transcript"] });
      client.invalidateQueries({ queryKey: ["video-streams"] });
    },
  });
}

export function useCreateVideoNote() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { folder: string; url: string; title: string }) =>
      vault.createVideoNote(input.folder, input.url, input.title),
    onSuccess: () => client.invalidateQueries({ queryKey: vaultKeys.all }),
  });
}

/** Saves a frame Atlas's own player drew (PNG, base64) beside the note. */
export const useSaveFrame = (notePath: string) =>
  useMutation({
    mutationFn: (input: { pngBase64: string; seconds: number }) =>
      vault.saveFrame(notePath, input.pngBase64, input.seconds),
  });

/** Captures the video frame under the player and saves it beside the note. */
export const useCaptureFrame = (notePath: string) =>
  useMutation({
    mutationFn: (input: { rect: CaptureRect; seconds: number }) =>
      vault.captureFrame(notePath, input.rect, input.seconds),
  });
