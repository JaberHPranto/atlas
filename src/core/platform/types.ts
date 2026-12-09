/** Shared shapes, re-exported from the generated bindings so features never import them directly. */
import type {
  Backlink,
  Note,
  NoteKind,
  NoteSummary,
  SearchHit,
  TreeNode,
  VaultInfo,
} from "./bindings";

export type {
  AppError,
  Backlink,
  Frontmatter,
  Note,
  NoteKind,
  NoteSummary,
  SearchHit,
  TreeNode,
  VaultInfo,
} from "./bindings";

/** Everything the UI can ask the vault. Implemented by Tauri and by the browser mock. */
export interface VaultApi {
  /** Notes that link to the note at `path`. */
  backlinks: (path: string) => Promise<Backlink[]>;
  create: (
    folder: string,
    title: string,
    kind: NoteKind
  ) => Promise<NoteSummary>;
  createFolder: (parent: string, name: string) => Promise<string>;
  info: () => Promise<VaultInfo>;
  /** Moves a note or folder into `toFolder` ("" is the root); resolves to its new path. */
  move: (path: string, toFolder: string) => Promise<string>;
  read: (path: string) => Promise<Note>;
  recent: (limit: number) => Promise<NoteSummary[]>;
  /** Renames a note or folder; resolves to its new path. */
  rename: (path: string, newName: string) => Promise<string>;
  /** The note a `[[link]]` target points to, or null if none matches yet. */
  resolveLink: (target: string) => Promise<NoteSummary | null>;
  save: (path: string, body: string) => Promise<NoteSummary>;
  search: (query: string, limit: number) => Promise<SearchHit[]>;
  /** Moves a note or folder to the vault's trash. */
  trash: (path: string) => Promise<void>;
  tree: () => Promise<TreeNode[]>;
}
