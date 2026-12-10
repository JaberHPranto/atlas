/** Shared shapes, re-exported from the generated bindings so features never import them directly. */
import type {
  Backlink,
  Capture,
  CaptureRect,
  Note,
  NoteKind,
  NoteSummary,
  SearchHit,
  Settings,
  Transcript,
  TreeNode,
  VaultInfo,
  VideoInfo,
  VideoStreams,
  YtDlpStatus,
} from "./bindings";

export type {
  AppError,
  Backlink,
  Capture,
  CaptureRect,
  Frontmatter,
  Note,
  NoteKind,
  NoteSummary,
  SearchHit,
  Segment,
  Settings,
  Transcript,
  TreeNode,
  VaultInfo,
  VideoInfo,
  VideoStreams,
  YtDlpStatus,
} from "./bindings";

/** Everything the UI can ask the vault. Implemented by Tauri and by the browser mock. */
export interface VaultApi {
  /** Notes that link to the note at `path`. */
  backlinks: (path: string) => Promise<Backlink[]>;
  /**
   * Captures the video frame under `rect` (the player, in CSS pixels) and
   * saves it beside the note at `notePath`.
   */
  captureFrame: (
    notePath: string,
    rect: CaptureRect,
    seconds: number
  ) => Promise<Capture>;
  create: (
    folder: string,
    title: string,
    kind: NoteKind
  ) => Promise<NoteSummary>;
  createFolder: (parent: string, name: string) => Promise<string>;
  /** Creates a video note in `folder` for the YouTube link `url`. */
  createVideoNote: (
    folder: string,
    url: string,
    title: string
  ) => Promise<NoteSummary>;
  /** A URL the webview can load for a file inside the vault (an image). */
  fileUrl: (absolutePath: string) => string;
  info: () => Promise<VaultInfo>;
  /** Downloads the official yt-dlp release for Atlas to use. */
  installYtDlp: () => Promise<YtDlpStatus>;
  /** Recognises a YouTube link and looks up its title (null title if offline). */
  lookupVideo: (url: string) => Promise<VideoInfo>;
  /** Moves a note or folder into `toFolder` ("" is the root); resolves to its new path. */
  move: (path: string, toFolder: string) => Promise<string>;
  /**
   * Calls `listener` with the paths that changed outside Atlas (another app
   * edited, added or removed notes). Returns a function that stops listening.
   */
  onChange: (listener: (paths: string[]) => void) => () => void;
  /** Opens the vault at `path` (null: the default folder) and remembers it. */
  open: (path: string | null) => Promise<VaultInfo>;
  /** Asks the user for a folder; null if they cancel or there is no picker. */
  pickFolder: () => Promise<string | null>;
  read: (path: string) => Promise<Note>;
  recent: (limit: number) => Promise<NoteSummary[]>;
  /** Renames a note or folder; resolves to its new path. */
  rename: (path: string, newName: string) => Promise<string>;
  /** The note a `[[link]]` target points to, or null if none matches yet. */
  resolveLink: (target: string) => Promise<NoteSummary | null>;
  save: (path: string, body: string) => Promise<NoteSummary>;
  /**
   * Saves a frame the app drew itself (PNG, base64, no `data:` prefix)
   * beside the note at `notePath`.
   */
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
  /**
   * The transcript of a YouTube video, cached after the first fetch. Fails
   * with `notFound` "yt-dlp" when yt-dlp isn't installed.
   */
  transcript: (url: string, refresh: boolean) => Promise<Transcript>;
  /** Moves a note or folder to the vault's trash. */
  trash: (path: string) => Promise<void>;
  tree: () => Promise<TreeNode[]>;
  /**
   * Direct streams for a YouTube video, served locally: for playing it in
   * Atlas's own player where YouTube's player won't play.
   */
  videoStreams: (url: string) => Promise<VideoStreams>;
  ytDlpStatus: () => Promise<YtDlpStatus>;
}
