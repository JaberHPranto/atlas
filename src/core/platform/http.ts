import type {
  AppError,
  ChatEvent,
  ChatSend,
  ImportReport,
  VaultChanged,
} from "./bindings";
import { VaultError } from "./errors";
import { sseReader } from "./sse";
import type { VaultApi } from "./types";

/**
 * Calls the local Atlas server: `POST /api/<command>` with the arguments as
 * JSON. The session cookie goes along by itself (same origin); a failure
 * comes back as an `AppError` body and is thrown as a `VaultError`.
 */
async function call<T>(
  command: string,
  args: Record<string, unknown> = {}
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/${command}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
  } catch (cause) {
    throw new VaultError(
      {
        kind: "io",
        message: "Atlas isn't running. Open it again from the launcher.",
      },
      { cause }
    );
  }
  return (await readAnswer(response)) as T;
}

/** `POST /api/chat-stream`, read event by event as the answer arrives. */
async function chatStream(
  send: ChatSend,
  onEvent: (event: ChatEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  let response: Response;
  try {
    response = await fetch("/api/chat-stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(send),
      signal,
    });
  } catch (cause) {
    if (signal?.aborted) {
      return;
    }
    throw new VaultError(
      {
        kind: "io",
        message: "Atlas isn't running. Open it again from the launcher.",
      },
      { cause }
    );
  }
  if (!(response.ok && response.body)) {
    await readAnswer(response);
    return;
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  const read = sseReader((data) => onEvent(JSON.parse(data) as ChatEvent));
  const pump = async (): Promise<void> => {
    const { value, done } = await reader.read();
    if (done) {
      return;
    }
    read(value);
    return pump();
  };
  try {
    await pump();
  } catch (cause) {
    if (!signal?.aborted) {
      throw cause;
    }
  }
}

/** The JSON of a good answer; anything else is thrown as a `VaultError`. */
async function readAnswer(response: Response): Promise<unknown> {
  if (response.ok) {
    return await response.json();
  }
  if (response.status === 401) {
    throw new VaultError({
      kind: "io",
      message:
        "This window's session ended. Open Atlas again from the launcher.",
    });
  }
  const error = (await response.json().catch(() => null)) as AppError | null;
  throw new VaultError(
    error ?? { kind: "io", message: `request failed (${response.status})` }
  );
}

export const httpVault: VaultApi = {
  syncConfigure: (repo) => call("sync_configure", { repo }),
  syncNow: () => call("sync_now"),
  syncSetToken: (token) => call("sync_set_token", { token }),
  syncStatus: () => call("sync_status"),
  exportUrl: (folder) => `/api/export?folder=${encodeURIComponent(folder)}`,
  importZip: async (file, folder) => {
    let response: Response;
    try {
      response = await fetch(
        `/api/import?folder=${encodeURIComponent(folder)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/zip" },
          body: file,
        }
      );
    } catch (cause) {
      throw new VaultError(
        {
          kind: "io",
          message: "Atlas isn't running. Open it again from the launcher.",
        },
        { cause }
      );
    }
    return (await readAnswer(response)) as ImportReport;
  },
  addTask: (path, text) => call("task_add", { path, text }),
  createProject: (name) => call("project_create", { name }),
  editTask: (path, task, text) =>
    call("task_edit", { path, index: task.index, title: task.title, text }),
  projects: () => call("projects_list"),
  removeTask: (path, task) =>
    call("task_remove", { path, index: task.index, title: task.title }),
  toggleTask: (path, task) =>
    call("task_toggle", { path, index: task.index, title: task.title }),
  aiConfigure: (ai) => call("ai_configure", { ai }),
  aiModels: () => call("ai_models"),
  aiNote: (action, title, markdown) =>
    call("ai_note", { action, title, markdown }),
  aiSetKey: (key) => call("ai_set_key", { key }),
  aiStatus: () => call("ai_status"),
  aiTest: () => call("ai_test"),
  chatDelete: (id) => call("chat_delete", { id }),
  chatGet: (id) => call("chat_get", { id }),
  chatList: () => call("chat_list"),
  chatSaveNote: (id) => call("chat_save_note", { id }),
  chatStream: (send, onEvent, signal) => chatStream(send, onEvent, signal),
  chatStop: (id) => call("chat_stop", { id }),
  chatImageUrl: (chat, name) =>
    `/api/chat-image?chat=${encodeURIComponent(chat)}&name=${encodeURIComponent(name)}`,
  info: () => call("vault_info"),
  tree: () => call("vault_tree"),
  read: (path) => call("note_read", { path }),
  save: (path, body) => call("note_save", { path, body }),
  create: (folder, title, kind) => call("note_create", { folder, title, kind }),
  createFolder: (parent, name) => call("folder_create", { parent, name }),
  recent: (limit) => call("notes_recent", { limit }),
  search: (query, limit) => call("notes_search", { query, limit }),
  rename: (path, newName) => call("entry_rename", { path, newName }),
  move: (path, toFolder) => call("entry_move", { path, toFolder }),
  backlinks: (path) => call("note_backlinks", { path }),
  createBoard: (folder, title) => call("board_create", { folder, title }),
  createNoteBoard: (notePath, title) =>
    call("note_board_create", { notePath, title }),
  noteSketch: (notePath) => call("note_sketch", { notePath }),
  readBoard: (path) => call("board_read", { path }),
  saveBoard: async (path, scene, preview) => {
    await call("board_save", { path, scene, preview });
  },
  resolveLink: (target) => call("link_resolve", { target }),
  onChange: (listener) => {
    // The browser reconnects by itself; "resync" means changes were missed.
    const events = new EventSource("/api/events");
    events.addEventListener("vaultChanged", (event) => {
      listener((JSON.parse(event.data) as VaultChanged).paths);
    });
    events.addEventListener("resync", () => listener([]));
    return () => events.close();
  },
  open: (path) => call("vault_open", { path }),
  pickFolder: () => call("vault_pick_folder"),
  settings: () => call("settings_get"),
  createVideoNote: (folder, url, title) =>
    call("video_note_create", { folder, url, title }),
  lookupVideo: (url) => call("video_lookup", { url }),
  transcript: (url, refresh) => call("transcript_get", { url, refresh }),
  installYtDlp: () => call("ytdlp_install"),
  ytDlpStatus: () => call("ytdlp_status"),
  saveFrame: (notePath, pngBase64, seconds) =>
    call("frame_save", { notePath, pngBase64, seconds }),
  fileUrl: (absolutePath) =>
    `/api/files?path=${encodeURIComponent(absolutePath)}`,
  setMeta: (path, kind, tags) => call("note_set_meta", { path, kind, tags }),
  trash: async (path) => {
    await call("entry_trash", { path });
  },
};
