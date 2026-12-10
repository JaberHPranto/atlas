import { convertFileSrc } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { commands, events } from "./bindings";
import { unwrap } from "./errors";
import type { VaultApi } from "./types";

export const tauriVault: VaultApi = {
  info: async () => unwrap(await commands.vaultInfo()),
  tree: async () => unwrap(await commands.vaultTree()),
  read: async (path) => unwrap(await commands.noteRead(path)),
  save: async (path, body) => unwrap(await commands.noteSave(path, body)),
  create: async (folder, title, kind) =>
    unwrap(await commands.noteCreate(folder, title, kind)),
  createFolder: async (parent, name) =>
    unwrap(await commands.folderCreate(parent, name)),
  recent: async (limit) => unwrap(await commands.notesRecent(limit)),
  search: async (query, limit) =>
    unwrap(await commands.notesSearch(query, limit)),
  rename: async (path, newName) =>
    unwrap(await commands.entryRename(path, newName)),
  move: async (path, toFolder) =>
    unwrap(await commands.entryMove(path, toFolder)),
  backlinks: async (path) => unwrap(await commands.noteBacklinks(path)),
  resolveLink: async (target) => unwrap(await commands.linkResolve(target)),
  onChange: (listener) => {
    // `listen` resolves later; stop as soon as it does if we were already told to.
    let stop: (() => void) | null = null;
    let stopped = false;
    events.vaultChanged
      .listen((event) => listener(event.payload.paths))
      .then((unlisten) => {
        if (stopped) {
          unlisten();
        } else {
          stop = unlisten;
        }
      });
    return () => {
      stopped = true;
      stop?.();
    };
  },
  open: async (path) => unwrap(await commands.vaultOpen(path)),
  pickFolder: async () => {
    const picked = await openDialog({
      directory: true,
      title: "Choose your Atlas vault folder",
    });
    return typeof picked === "string" ? picked : null;
  },
  settings: () => commands.settingsGet(),
  createVideoNote: async (folder, url, title) =>
    unwrap(await commands.videoNoteCreate(folder, url, title)),
  lookupVideo: async (url) => unwrap(await commands.videoLookup(url)),
  transcript: async (url, refresh) =>
    unwrap(await commands.transcriptGet(url, refresh)),
  installYtDlp: async () => unwrap(await commands.ytdlpInstall()),
  ytDlpStatus: async () => unwrap(await commands.ytdlpStatus()),
  captureFrame: async (notePath, rect, seconds) =>
    unwrap(await commands.frameCapture(notePath, rect, seconds)),
  fileUrl: (absolutePath) => convertFileSrc(absolutePath),
  saveFrame: async (notePath, pngBase64, seconds) =>
    unwrap(await commands.frameSave(notePath, pngBase64, seconds)),
  videoStreams: async (url) => unwrap(await commands.videoStreams(url)),
  setMeta: async (path, kind, tags) =>
    unwrap(await commands.noteSetMeta(path, kind, tags)),
  trash: async (path) => {
    unwrap(await commands.entryTrash(path));
  },
};
