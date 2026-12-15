/** Shared shapes, re-exported from the generated bindings so features never import them directly. */
import type {
  AiModel,
  AiSettings,
  AiStatus,
  Backlink,
  Capture,
  Chat,
  ChatEvent,
  ChatSend,
  ChatSummary,
  ImportReport,
  Note,
  NoteAction,
  NoteKind,
  NoteSummary,
  Project,
  SearchHit,
  Settings,
  SyncReport,
  SyncStatus,
  Task,
  Transcript,
  TreeNode,
  VaultInfo,
  VideoInfo,
  YtDlpStatus,
} from "./bindings";

export type {
  AiModel,
  AiProvider,
  AiSettings,
  AiStatus,
  AppError,
  Backlink,
  Capture,
  Chat,
  ChatEvent,
  ChatModel,
  ChatNote,
  ChatRole,
  ChatSend,
  ChatSummary,
  ChatTurn,
  Frontmatter,
  ImportReport,
  Note,
  NoteAction,
  NoteKind,
  NoteSummary,
  Priority,
  Project,
  SearchHit,
  SecretPlace,
  Segment,
  Settings,
  SyncReport,
  SyncStatus,
  Task,
  Transcript,
  TreeNode,
  VaultInfo,
  VideoInfo,
  YtDlpStatus,
} from "./bindings";

/** Everything the UI can ask the vault. Implemented by the local server (http.ts) and by the browser mock. */
export interface VaultApi {
  /** Adds a task to a project; `text` may end with `@YYYY-MM-DD`. Resolves to the updated project. */
  addTask: (path: string, text: string) => Promise<Project>;
  /** Saves which AI provider and model answer. */
  aiConfigure: (ai: AiSettings) => Promise<AiStatus>;
  /** The models OpenRouter offers. */
  aiModels: () => Promise<AiModel[]>;
  /**
   * Cleans up, summarizes or draws a diagram of `markdown` (a note or part of
   * one). Resolves to the proposal: Markdown, a summary, or Mermaid source.
   */
  aiNote: (
    action: NoteAction,
    title: string,
    markdown: string
  ) => Promise<string>;
  /** Stores the OpenRouter key in the keychain (null forgets it). The key never comes back. */
  aiSetKey: (key: string | null) => Promise<AiStatus>;
  /** The AI settings and whether the chosen provider can answer. */
  aiStatus: () => Promise<AiStatus>;
  /** Asks the chosen provider for one line, to show it works. */
  aiTest: () => Promise<string>;
  /** Notes that link to the note at `path`. */
  backlinks: (path: string) => Promise<Backlink[]>;
  /** Deletes an AI chat. */
  chatDelete: (id: string) => Promise<null>;
  /** One AI chat with all its messages. */
  chatGet: (id: string) => Promise<Chat>;
  /** Where to load picture `name` of chat `chat` from (an `<img>` src). */
  chatImageUrl: (chat: string, name: string) => string;
  /** Every AI chat, newest first. */
  chatList: () => Promise<ChatSummary[]>;
  /** Copies a chat into the vault as a note in `Chats/`. */
  chatSaveNote: (id: string) => Promise<NoteSummary>;
  /** Stops chat `id`'s answer where it is; false if none was running. */
  chatStop: (id: string) => Promise<boolean>;
  /**
   * Asks something in a chat and calls `onEvent` as it goes: `start`, the
   * answer in `delta` pieces, then `done`, `stopped` or `error`. Resolves
   * when the stream ends. Aborting `signal` only stops listening; the
   * answer still finishes and is saved (use `chatStop` to cut it short).
   */
  chatStream: (
    send: ChatSend,
    onEvent: (event: ChatEvent) => void,
    signal?: AbortSignal
  ) => Promise<void>;
  create: (
    folder: string,
    title: string,
    kind: NoteKind
  ) => Promise<NoteSummary>;
  /** Creates an empty board in `folder` ("" for the root); returns its path. */
  createBoard: (folder: string, title: string) => Promise<string>;
  createFolder: (parent: string, name: string) => Promise<string>;
  /** Creates an empty board that belongs to a note; `src` is its picture, for Markdown. */
  createNoteBoard: (notePath: string, title: string) => Promise<Capture>;
  /** Makes a project (a note in the Projects folder) called `name`. */
  createProject: (name: string) => Promise<Project>;
  /** Creates a video note in `folder` for the YouTube link `url`. */
  createVideoNote: (
    folder: string,
    url: string,
    title: string
  ) => Promise<NoteSummary>;
  /** Changes a task's text (and due date). `task` is the task as the UI last saw it. */
  editTask: (path: string, task: Task, text: string) => Promise<Project>;
  /** The address that downloads the vault, or one folder of it ("" for all), as a zip. */
  exportUrl: (folder: string) => string;
  /** A URL the webview can load for a file inside the vault (an image). */
  fileUrl: (absolutePath: string) => string;
  /** Unpacks a zip into `folder` ("" for the top). Never overwrites; clashes keep both. */
  importZip: (file: File, folder: string) => Promise<ImportReport>;
  info: () => Promise<VaultInfo>;
  /** Downloads the official yt-dlp release for Atlas to use. */
  installYtDlp: () => Promise<YtDlpStatus>;
  /** Recognises a YouTube link and looks up its title (null title if offline). */
  lookupVideo: (url: string) => Promise<VideoInfo>;
  /** Moves a note or folder into `toFolder` ("" is the root); resolves to its new path. */
  move: (path: string, toFolder: string) => Promise<string>;
  /** The sketch board beside a video note, made on first use; returns its path. */
  noteSketch: (notePath: string) => Promise<string>;
  /**
   * Calls `listener` with the paths that changed outside Atlas (another app
   * edited, added or removed notes). Returns a function that stops listening.
   */
  onChange: (listener: (paths: string[]) => void) => () => void;
  /** Opens the vault at `path` (null: the default folder) and remembers it. */
  open: (path: string | null) => Promise<VaultInfo>;
  /** Asks the user for a folder; null if they cancel or there is no picker. */
  pickFolder: () => Promise<string | null>;
  /** Every project with its tasks. */
  projects: () => Promise<Project[]>;
  read: (path: string) => Promise<Note>;
  /** A board's scene: Excalidraw JSON, as text. */
  readBoard: (path: string) => Promise<string>;
  recent: (limit: number) => Promise<NoteSummary[]>;
  /** Deletes a task's line. */
  removeTask: (path: string, task: Task) => Promise<Project>;
  /** Renames a note or folder; resolves to its new path. */
  rename: (path: string, newName: string) => Promise<string>;
  /** The note a `[[link]]` target points to, or null if none matches yet. */
  resolveLink: (target: string) => Promise<NoteSummary | null>;
  save: (path: string, body: string) => Promise<NoteSummary>;
  /** Saves a board's scene and, when given, the SVG picture notes show. */
  saveBoard: (
    path: string,
    scene: string,
    preview: string | null
  ) => Promise<void>;
  /**
   * Captures the video frame under `rect` (the player, in CSS pixels) and
   * saves it beside the note at `notePath`.
   */
  /** Saves a video frame (PNG, base64 without the `data:` prefix) beside the note. */
  saveFrame: (
    notePath: string,
    pngBase64: string,
    seconds: number
  ) => Promise<Capture>;
  search: (query: string, limit: number) => Promise<SearchHit[]>;
  /** Sets a note's kind and tags; tags come back cleaned (no `#`, no duplicates). */
  setMeta: (
    path: string,
    kind: NoteKind,
    tags: string[]
  ) => Promise<NoteSummary>;
  settings: () => Promise<Settings>;
  /** Chooses the GitHub repository (`owner/name`) the vault syncs with; null stops syncing. */
  syncConfigure: (repo: string | null) => Promise<SyncStatus>;
  /** Commits this machine's changes, merges the other machine's, pushes, and re-reads the vault. */
  syncNow: () => Promise<SyncReport>;
  /** Stores the GitHub token (null removes it). It never comes back to the UI. */
  syncSetToken: (token: string | null) => Promise<SyncStatus>;
  /** The sync repository, where the token is kept, and whether Git and everything needed is there. */
  syncStatus: () => Promise<SyncStatus>;
  /** Ticks or unticks a task. */
  toggleTask: (path: string, task: Task) => Promise<Project>;
  /**
   * The transcript of a YouTube video, cached after the first fetch. Fails
   * with `notFound` "yt-dlp" when yt-dlp isn't installed.
   */
  transcript: (url: string, refresh: boolean) => Promise<Transcript>;
  /** Moves a note or folder to the vault's trash. */
  trash: (path: string) => Promise<void>;
  tree: () => Promise<TreeNode[]>;
  ytDlpStatus: () => Promise<YtDlpStatus>;
}
