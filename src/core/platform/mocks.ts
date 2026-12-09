import { VaultError } from "./errors";
import type {
  Frontmatter,
  NoteKind,
  NoteSummary,
  SearchHit,
  TreeNode,
  VaultApi,
} from "./types";

/**
 * An in-memory vault for `pnpm dev` in a plain browser and for tests. It mirrors
 * the Rust behaviour closely enough for UI work; Rust tests cover the real rules.
 */
interface MockNote {
  body: string;
  front: Frontmatter;
  summary: NoteSummary;
}

const SEED: [string, string, NoteKind, string][] = [
  [
    "System Design",
    "URL shortener",
    "case-study",
    "## Requirements\n\n- [x] Create short links and redirect fast\n- [x] About 100 reads for every write\n- [ ] Decide when links expire\n\n## Key generation\n\nTurn an auto-increment ID into base62. Seven characters cover about 3.5 trillion URLs, so we **never run out of keys**.\n",
  ],
  [
    "System Design",
    "Rate limiter",
    "case-study",
    "Token bucket vs sliding window.\n",
  ],
  [
    "AI Design",
    "Eval harness",
    "case-study",
    "Golden sets, judges and regressions.\n",
  ],
  [
    "Concepts",
    "Consistent hashing",
    "concept",
    "Virtual nodes keep rebalancing small.\n",
  ],
];

let counter = 0;
const nextId = () => {
  counter += 1;
  return `mock-${Date.now().toString(36)}-${counter.toString(36)}`;
};
const WHITESPACE = /\s+/u;
const MARKDOWN_MARKS = /[#*_`>]|- \[[ x]\]/gu;

/** Runs `fn` asynchronously, turning a throw into a rejected promise like a real IPC call. */
const later = <T>(fn: () => T): Promise<T> => Promise.resolve().then(fn);

function makeNote(
  folder: string,
  title: string,
  kind: NoteKind,
  body: string,
  updatedAt: number
) {
  const path = folder ? `${folder}/${title}.md` : `${title}.md`;
  const id = nextId();
  const front: Frontmatter = {
    id,
    title,
    kind,
    source: null,
    tags: [],
    created: "2026-12-09",
  };
  const summary: NoteSummary = {
    id,
    path,
    title,
    kind,
    folder,
    source: null,
    tags: [],
    updatedAt,
  };
  return { summary, front, body } satisfies MockNote;
}

export function createMockVault(): VaultApi {
  const folders = new Set(["System Design", "AI Design", "Concepts"]);
  const notes = new Map<string, MockNote>();
  const now = Math.floor(Date.now() / 1000);
  SEED.forEach(([folder, title, kind, body], i) => {
    const note = makeNote(folder, title, kind, body, now - i * 3600);
    notes.set(note.summary.path, note);
  });

  const get = (path: string) => {
    const note = notes.get(path);
    if (!note) {
      throw new VaultError({ kind: "notFound", message: path });
    }
    return note;
  };

  const tree = (): TreeNode[] => {
    const folderNodes: TreeNode[] = [...folders].sort().map((folder) => ({
      type: "folder",
      name: folder,
      path: folder,
      children: [...notes.values()]
        .filter((n) => n.summary.folder === folder)
        .sort((a, b) => a.summary.title.localeCompare(b.summary.title))
        .map((n) => ({
          type: "note",
          name: `${n.summary.title}.md`,
          path: n.summary.path,
          title: n.summary.title,
          kind: n.summary.kind,
        })),
    }));
    const rootNotes: TreeNode[] = [...notes.values()]
      .filter((n) => n.summary.folder === "")
      .map((n) => ({
        type: "note",
        name: `${n.summary.title}.md`,
        path: n.summary.path,
        title: n.summary.title,
        kind: n.summary.kind,
      }));
    return [...folderNodes, ...rootNotes];
  };

  const create = (folder: string, title: string, kind: NoteKind) => {
    if (folder && !folders.has(folder)) {
      throw new VaultError({ kind: "notFound", message: folder });
    }
    const base = title.trim() || "Untitled";
    let name = base;
    let n = 2;
    while (notes.has(folder ? `${folder}/${name}.md` : `${name}.md`)) {
      name = `${base} ${n}`;
      n += 1;
    }
    const note = makeNote(
      folder,
      name,
      kind,
      "",
      Math.floor(Date.now() / 1000)
    );
    notes.set(note.summary.path, note);
    return note.summary;
  };

  const search = (query: string, limit: number): SearchHit[] => {
    const words = query.toLowerCase().split(WHITESPACE).filter(Boolean);
    if (words.length === 0) {
      return [];
    }
    return [...notes.values()]
      .filter((n) => {
        const text = `${n.summary.title} ${n.body}`.toLowerCase();
        return words.every((w) => text.includes(w));
      })
      .slice(0, limit)
      .map((n) => ({
        note: n.summary,
        snippet: n.body.replace(MARKDOWN_MARKS, "").slice(0, 120),
      }));
  };

  return {
    info: () =>
      later(() => ({
        root: "~/Documents/Atlas (browser mock)",
        noteCount: notes.size,
      })),
    tree: () => later(tree),
    read: (path) => later(() => structuredClone(get(path))),
    save: (path, body) =>
      later(() => {
        const note = get(path);
        note.body = body;
        note.summary = {
          ...note.summary,
          updatedAt: Math.floor(Date.now() / 1000),
        };
        return note.summary;
      }),
    create: (folder, title, kind) => later(() => create(folder, title, kind)),
    createFolder: (parent, name) =>
      later(() => {
        const path = parent ? `${parent}/${name}` : name;
        folders.add(path);
        return path;
      }),
    recent: (limit) =>
      later(() =>
        [...notes.values()]
          .map((n) => n.summary)
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .slice(0, limit)
      ),
    search: (query, limit) => later(() => search(query, limit)),
  };
}
