/** Shared shapes, re-exported from the generated bindings so features never import them directly. */
import type {
  Note,
  NoteKind,
  NoteSummary,
  SearchHit,
  TreeNode,
  VaultInfo,
} from "./bindings";

export type {
  AppError,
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
  save: (path: string, body: string) => Promise<NoteSummary>;
  search: (query: string, limit: number) => Promise<SearchHit[]>;
  /** Moves a note or folder to the vault's trash. */
  trash: (path: string) => Promise<void>;
  tree: () => Promise<TreeNode[]>;
}
