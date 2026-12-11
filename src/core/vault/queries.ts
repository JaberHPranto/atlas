import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { Note, NoteKind, Project, Task } from "@/core/platform";
import { vault } from "@/core/platform";
import type { Box } from "@/core/video/tab-capture";
import { grabTabRegion } from "@/core/video/tab-capture";
import { videoId } from "@/core/video/youtube";
import { linkKey } from "./links";
import { srcFromNote } from "./paths";
import { flushPendingSaves } from "./pending-saves";

/** Query keys live in one place so invalidation stays consistent. */
export const vaultKeys = {
  all: ["vault"] as const,
  info: () => [...vaultKeys.all, "info"] as const,
  tree: () => [...vaultKeys.all, "tree"] as const,
  recent: (limit: number) => [...vaultKeys.all, "recent", limit] as const,
  note: (path: string) => [...vaultKeys.all, "note", path] as const,
  search: (query: string) => [...vaultKeys.all, "search", query] as const,
  link: (target: string) =>
    [...vaultKeys.all, "link", linkKey(target)] as const,
  backlinks: (path: string) => [...vaultKeys.all, "backlinks", path] as const,
  projects: () => [...vaultKeys.all, "projects"] as const,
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

/** Unpacks a zip into a folder of the vault; the whole library is then re-read. */
export const useImportZip = () =>
  useVaultMutation((input: { file: File; folder: string }) =>
    vault.importZip(input.file, input.folder)
  );

export const useCreateFolder = () =>
  useVaultMutation((input: { parent: string; name: string }) =>
    vault.createFolder(input.parent, input.name)
  );

export const useCreateBoard = () =>
  useVaultMutation((input: { folder: string; title: string }) =>
    vault.createBoard(input.folder, input.title)
  );

/**
 * A board's scene, read once when the board opens. Kept outside the vault's
 * keys, so vault changes never refetch it under the person drawing.
 */
export const useBoardScene = (path: string) =>
  useQuery({
    queryKey: ["board", path],
    queryFn: () => vault.readBoard(path),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });

/**
 * Adds a board's picture at the end of a note (where "Add to a note" puts it).
 * Waits for any unsaved typing in that note first, so nothing is lost.
 */
export function useAddBoardToNote() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      notePath: string;
      boardPath: string;
      title: string;
    }) => {
      await flushPendingSaves();
      const note = await vault.read(input.notePath);
      const src = srcFromNote(input.notePath, `${input.boardPath}.svg`);
      const body = `${note.body.trimEnd()}\n\n![${input.title}](${src})\n`;
      return vault.save(input.notePath, body);
    },
    onSuccess: (_summary, input) =>
      client.invalidateQueries({ queryKey: vaultKeys.note(input.notePath) }),
  });
}

/**
 * After `moved` was renamed or moved: notes may have had their links rewritten
 * (`[[links]]`, picture links), so the open one reloads now and the editor
 * shows the new text. Notes at the old place are left alone: their paths are
 * gone, and the page moves to the new path.
 */
function useMoveMutation<A extends { path: string }>(
  fn: (args: A) => Promise<string>
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (_newPath, input) => {
      const movedAway = (notePath: string) =>
        notePath === input.path || notePath.startsWith(`${input.path}/`);
      client.invalidateQueries({
        queryKey: vaultKeys.all,
        predicate: (query) => query.queryKey[1] !== "note",
      });
      client.invalidateQueries({
        queryKey: vaultKeys.all,
        predicate: (query) =>
          query.queryKey[1] === "note" && !movedAway(String(query.queryKey[2])),
      });
      client.invalidateQueries({
        queryKey: vaultKeys.all,
        predicate: (query) =>
          query.queryKey[1] === "note" && movedAway(String(query.queryKey[2])),
        refetchType: "none",
      });
    },
  });
}

/** The sketch board beside a video note (made on first use). */
export const useNoteSketch = (notePath: string, enabled: boolean) =>
  useQuery({
    queryKey: ["sketch", notePath],
    queryFn: () => vault.noteSketch(notePath),
    enabled,
    staleTime: Number.POSITIVE_INFINITY,
  });

export const useRenameEntry = () =>
  useMoveMutation((input: { path: string; newName: string }) =>
    vault.rename(input.path, input.newName)
  );

export const useMoveEntry = () =>
  useMoveMutation((input: { path: string; toFolder: string }) =>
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

export function useInstallYtDlp() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => vault.installYtDlp(),
    onSuccess: () => client.invalidateQueries({ queryKey: ["transcript"] }),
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

/**
 * Captures the video frame in the box `measure` returns (Chrome's tab
 * capture) and saves it beside the note.
 */
export const useCaptureFrame = (notePath: string) =>
  useMutation({
    mutationFn: async (input: { measure: () => Box | null; seconds: number }) =>
      vault.saveFrame(
        notePath,
        await grabTabRegion(input.measure),
        input.seconds
      ),
  });

/** Every project (a note in the Projects folder) with its tasks. */
export const useProjects = () =>
  useQuery({
    queryKey: vaultKeys.projects(),
    queryFn: () => vault.projects(),
  });

/**
 * A change to one project's tasks. The answer is the updated project, so the
 * list is patched in place instead of refetched. The note itself changed on
 * disk, so a cached copy is marked stale for the next time its editor opens.
 */
function useProjectMutation<A>(fn: (args: A) => Promise<Project>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (project) => {
      client.setQueryData<Project[]>(vaultKeys.projects(), (old) =>
        old?.map((p) => (p.path === project.path ? project : p))
      );
      client.invalidateQueries({
        queryKey: vaultKeys.note(project.path),
        refetchType: "none",
      });
      client.invalidateQueries({ queryKey: [...vaultKeys.all, "recent"] });
    },
    // A refused change usually means the note was edited since the list loaded.
    onError: () => client.invalidateQueries({ queryKey: vaultKeys.projects() }),
  });
}

interface TaskTarget {
  path: string;
  task: Task;
}

export const useAddTask = () =>
  useProjectMutation((input: { path: string; text: string }) =>
    vault.addTask(input.path, input.text)
  );

export const useToggleTask = () =>
  useProjectMutation((input: TaskTarget) =>
    vault.toggleTask(input.path, input.task)
  );

export const useEditTask = () =>
  useProjectMutation((input: TaskTarget & { text: string }) =>
    vault.editTask(input.path, input.task, input.text)
  );

export const useRemoveTask = () =>
  useProjectMutation((input: TaskTarget) =>
    vault.removeTask(input.path, input.task)
  );

/** A new project also adds a note and (the first time) the Projects folder. */
export const useCreateProject = () =>
  useVaultMutation((name: string) => vault.createProject(name));
