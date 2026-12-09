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
  read: (path: string) => Promise<Note>;
  recent: (limit: number) => Promise<NoteSummary[]>;
  save: (path: string, body: string) => Promise<NoteSummary>;
  search: (query: string, limit: number) => Promise<SearchHit[]>;
  tree: () => Promise<TreeNode[]>;
}
