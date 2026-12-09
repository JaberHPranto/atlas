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
 * the Rust behaviour closely enough for UI work; Rust tests cover the real rules
 * (path safety, frontmatter, the on-disk trash).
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

const WHITESPACE = /\s+/u;
const MARKDOWN_MARKS = /[#*_`>]|- \[[ x]\]/gu;
const UNSAFE_NAME = /[/\\:*?"<>|#]/gu;
const MD_EXT = /\.md$/u;
const RESERVED = new Set(["_attachments", "_clips", ".atlas"]);

let counter = 0;
const nextId = () => {
  counter += 1;
  return `mock-${Date.now().toString(36)}-${counter.toString(36)}`;
};
const nowSecs = () => Math.floor(Date.now() / 1000);

/** Runs `fn` asynchronously, turning a throw into a rejected promise like a real IPC call. */
const later = <T>(fn: () => T): Promise<T> => Promise.resolve().then(fn);

const fail = (
  kind: "notFound" | "invalidPath" | "alreadyExists",
  message: string
): never => {
  throw new VaultError({ kind, message });
};

const join = (folder: string, name: string) =>
  folder ? `${folder}/${name}` : name;
const parentOf = (path: string) => path.split("/").slice(0, -1).join("/");
const baseName = (path: string) => path.split("/").at(-1) ?? path;
const isWithin = (path: string, folder: string) =>
  path === folder || path.startsWith(`${folder}/`);

/** Mirrors `checked_name` in Rust: required, safe characters, not reserved. */
function checkedName(name: string): string {
  const cleaned = name
    .replace(UNSAFE_NAME, " ")
    .split(WHITESPACE)
    .filter(Boolean)
    .join(" ");
  if (!cleaned) {
    fail("invalidPath", "a name is required");
  }
  if (RESERVED.has(cleaned) || cleaned.startsWith(".")) {
    fail("invalidPath", `${cleaned} is reserved`);
  }
  return cleaned;
}

export function createMockVault(): VaultApi {
  const folders = new Set(["System Design", "AI Design", "Concepts"]);
  const notes = new Map<string, MockNote>();

  const put = (
    folder: string,
    title: string,
    kind: NoteKind,
    body: string,
    updatedAt: number
  ) => {
    const path = join(folder, `${title}.md`);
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
    notes.set(path, { summary, front, body });
    return summary;
  };
  for (const [i, [folder, title, kind, body]] of SEED.entries()) {
    put(folder, title, kind, body, nowSecs() - i * 3600);
  }

  const getNote = (path: string) => notes.get(path) ?? fail("notFound", path);
  const exists = (path: string) => notes.has(path) || folders.has(path);

  const children = (folder: string): TreeNode[] => {
    const subfolders: TreeNode[] = [...folders]
      .filter((f) => parentOf(f) === folder)
      .sort((a, b) => a.localeCompare(b))
      .map((f) => ({
        type: "folder",
        name: baseName(f),
        path: f,
        children: children(f),
      }));
    const files: TreeNode[] = [...notes.values()]
      .filter((n) => n.summary.folder === folder)
      .sort((a, b) => a.summary.path.localeCompare(b.summary.path))
      .map((n) => ({
        type: "note",
        name: baseName(n.summary.path),
        path: n.summary.path,
        title: n.summary.title,
        kind: n.summary.kind,
      }));
    return [...subfolders, ...files];
  };

  /** Re-homes every folder and note under `from` to `to`. */
  const relocate = (from: string, to: string) => {
    for (const f of [...folders]) {
      if (isWithin(f, from)) {
        folders.delete(f);
        folders.add(to + f.slice(from.length));
      }
    }
    for (const [path, note] of [...notes]) {
      if (isWithin(path, from)) {
        notes.delete(path);
        const newPath = to + path.slice(from.length);
        note.summary = {
          ...note.summary,
          path: newPath,
          folder: parentOf(newPath),
        };
        notes.set(newPath, note);
      }
    }
  };

  const create = (folder: string, title: string, kind: NoteKind) => {
    if (folder && !folders.has(folder)) {
      fail("notFound", folder);
    }
    const base = title.trim() || "Untitled";
    let name = base;
    let n = 2;
    while (notes.has(join(folder, `${name}.md`))) {
      name = `${base} ${n}`;
      n += 1;
    }
    return put(folder, name, kind, "", nowSecs());
  };

  const rename = (path: string, newName: string) => {
    const display = newName.trim().replace(MD_EXT, "").trim();
    const stem = checkedName(display);
    const isNote = notes.has(path);
    if (!(isNote || folders.has(path))) {
      fail("notFound", path);
    }
    const target = join(parentOf(path), isNote ? `${stem}.md` : stem);
    if (target !== path && exists(target)) {
      fail("alreadyExists", target);
    }
    relocate(path, target);
    if (isNote) {
      const note = getNote(target);
      note.front = { ...note.front, title: display };
      note.summary = { ...note.summary, title: display };
    }
    return target;
  };

  const move = (path: string, toFolder: string) => {
    if (!exists(path)) {
      fail("notFound", path);
    }
    if (toFolder && !folders.has(toFolder)) {
      fail("notFound", toFolder);
    }
    if (isWithin(toFolder, path)) {
      fail("invalidPath", `can't move ${path} into itself`);
    }
    const target = join(toFolder, baseName(path));
    if (target === path) {
      return path;
    }
    if (exists(target)) {
      fail("alreadyExists", target);
    }
    relocate(path, target);
    return target;
  };

  const trash = (path: string) => {
    if (!(path && exists(path))) {
      fail("notFound", path);
    }
    for (const f of [...folders]) {
      if (isWithin(f, path)) {
        folders.delete(f);
      }
    }
    for (const p of [...notes.keys()]) {
      if (isWithin(p, path)) {
        notes.delete(p);
      }
    }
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
    tree: () => later(() => children("")),
    read: (path) => later(() => structuredClone(getNote(path))),
    save: (path, body) =>
      later(() => {
        const note = getNote(path);
        note.body = body;
        note.summary = { ...note.summary, updatedAt: nowSecs() };
        return note.summary;
      }),
    create: (folder, title, kind) => later(() => create(folder, title, kind)),
    createFolder: (parent, name) =>
      later(() => {
        if (parent && !folders.has(parent)) {
          fail("notFound", parent);
        }
        const path = join(parent, checkedName(name));
        if (exists(path)) {
          fail("alreadyExists", path);
        }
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
    rename: (path, newName) => later(() => rename(path, newName)),
    move: (path, toFolder) => later(() => move(path, toFolder)),
    trash: (path) => later(() => trash(path)),
  };
}
