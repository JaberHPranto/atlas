import {
  addTask,
  editTask,
  removeTask,
  tasksOf,
  toggleTask,
} from "@/core/tasks/markdown";
import {
  extractLinks,
  linkKey,
  noteKeys,
  rewriteLinks,
} from "@/core/vault/links";
import { formatTime, videoId, watchUrl } from "@/core/video/youtube";
import type { Chat, ChatEvent, ChatSend } from "./bindings";
import { VaultError } from "./errors";
import { mockAnswer, mockTitle, seedChats, summaryOf } from "./mock-chat";
import type {
  AiModel,
  AiSettings,
  AiStatus,
  Frontmatter,
  NoteAction,
  NoteKind,
  NoteSummary,
  Project,
  SearchHit,
  SyncStatus,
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
    "Builds on [[Consistent hashing]] for sharding and a [[Rate limiter]] at the edge.\n\n## Requirements\n\n- [x] Create short links and redirect fast\n- [x] About 100 reads for every write\n- [ ] Decide when links expire\n\n## Key generation\n\nTurn an auto-increment ID into base62. Seven characters cover about 3.5 trillion URLs, so we **never run out of keys**.\n",
  ],
  [
    "System Design",
    "Rate limiter",
    "case-study",
    "Token bucket vs sliding window. Used by the [[URL shortener]].\n",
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
  [
    "Projects",
    "Atlas",
    "note",
    "My study app.\n\n- [ ] Try AI clean-up on a real note @2026-12-11\n- [ ] Check Chrome app window memory @2026-12-09\n- [ ] Highlights and annotations @2026-12-18\n- [ ] Dictation with whisper.cpp\n- [x] Mermaid blocks and wireframe shapes\n- [x] AI provider and Settings\n",
  ],
  [
    "Projects",
    "Sippy Paws",
    "note",
    "- [ ] Reminder notifications\n- [ ] Streak widget on home\n- [ ] Fix timezone on journal dates\n",
  ],
  [
    "Projects",
    "OddPair",
    "note",
    "- [ ] Polish the invite flow\n- [ ] AI credits page @2026-12-20\n",
  ],
];

const WHITESPACE = /\s+/u;
const LEADING_HASH = /^#+/u;
const MARKDOWN_MARKS = /[#*_`>]|- \[[ x]\]/gu;
const UNSAFE_NAME = /[/\\:*?"<>|#]/gu;
const MD_EXT = /\.md$/u;
const RESERVED = new Set(["_attachments", "_clips", ".atlas"]);

let counter = 0;
const nextId = () => {
  counter += 1;
  return `mock-${Date.now().toString(36)}-${counter.toString(36)}`;
};
const MOCK_TRANSCRIPT = [
  "Hi everyone, today we're designing a chat app like WhatsApp.",
  "Let's start with the requirements: one-to-one chat, group chat, and online status.",
  "We expect about fifty million daily users sending forty messages each.",
  "Messages go through a WebSocket gateway that keeps one connection per device.",
  "The gateway publishes each message to a queue, partitioned by conversation id.",
  "Fan-out workers read the queue and deliver to every member of the conversation.",
  "Offline members get the message later from the inbox table when they reconnect.",
  "For storage we use a wide-column store keyed by conversation and time.",
  "Presence is a separate service with heartbeats every thirty seconds.",
  "Finally, let's talk about end-to-end encryption and what the server can't see.",
].map((text, i) => ({ start: 12 + i * 47, text }));

const BOARD_EXT = ".excalidraw";
const AFTER_SPACE = /(?<= )/u;
const MOCK_ROOT = "~/Documents/Atlas (browser mock)";
const nowSecs = () => Math.floor(Date.now() / 1000);

/** Runs `fn` asynchronously, turning a throw into a rejected promise like a real IPC call. */
const later = <T>(fn: () => T): Promise<T> => Promise.resolve().then(fn);

const fail = (
  kind: "notFound" | "invalidPath" | "alreadyExists" | "invalidNote",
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

const MOCK_MODELS: AiModel[] = [
  {
    id: "anthropic/claude-sonnet-4.5",
    name: "Anthropic: Claude Sonnet 4.5",
    vision: true,
  },
  { id: "deepseek/deepseek-chat", name: "DeepSeek: V3", vision: false },
  { id: "google/gemini-2.5-pro", name: "Google: Gemini 2.5 Pro", vision: true },
  { id: "openai/gpt-5", name: "OpenAI: GPT-5", vision: true },
];

/** Stand-in answers for the AI note actions, enough to exercise the review. */
function mockNoteAction(action: NoteAction, markdown: string): string {
  if (action === "summarize") {
    return "A short summary of this note, written by the mock AI.";
  }
  if (action === "diagram") {
    return "flowchart LR\n  Note --> Diagram";
  }
  return markdown
    .replaceAll("recieve", "receive")
    .replaceAll("teh ", "the ")
    .replaceAll(MOCK_DOUBLE_SPACE, " ");
}

const MOCK_DOUBLE_SPACE = / {2,}/gu;

export function createMockVault(): VaultApi {
  const ai: { settings: AiSettings; hasKey: boolean } = {
    settings: {
      provider: "claudeCode",
      claudeModel: null,
      openrouterModel: null,
    },
    hasKey: false,
  };
  const syncState: {
    repo: string | null;
    token: boolean;
    lastSynced: string | null;
  } = {
    repo: null,
    token: false,
    lastSynced: null,
  };
  const syncStatus = (): SyncStatus => ({
    repo: syncState.repo,
    token: syncState.token ? "file" : null,
    git: "git version 2.43.0 (browser mock)",
    lastSynced: syncState.lastSynced,
    ready: syncState.repo !== null && syncState.token,
  });
  const chats = new Map<string, Chat>(
    seedChats(nowSecs()).map((c) => [c.id, c])
  );
  const chatImages = new Map<string, string>();
  /** Chats answering now; `chatStop` takes one out to stop it. */
  const answering = new Set<string>();
  const wait = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));

  /** Starts or continues a chat for `send`, with the user's turn added. */
  const chatFor = (send: ChatSend, text: string): Chat => {
    const chat: Chat = send.id
      ? structuredClone(getChat(send.id))
      : {
          id: `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}`,
          title: mockTitle(text),
          updatedAt: nowSecs(),
          model: null,
          note: null,
          turns: [],
        };
    const index = chat.turns.length;
    const names = send.images.map((data, i) => {
      const name = `${index}-${i}.png`;
      chatImages.set(`${chat.id}/${name}`, data);
      return name;
    });
    chat.turns.push({ role: "user", text, images: names });
    return chat;
  };

  /** Streams a canned answer word by word, like the real server's events. */
  const mockChatStream = async (
    send: ChatSend,
    onEvent: (event: ChatEvent) => void,
    signal?: AbortSignal
  ) => {
    await wait(250);
    const text = send.text.trim();
    if (!(text || send.images.length > 0)) {
      onEvent({
        type: "error",
        error: { kind: "invalidNote", message: "type a message first" },
      });
      return;
    }
    if (!aiStatus().ready) {
      onEvent({
        type: "error",
        error: {
          kind: "invalidNote",
          message: "the AI provider isn't set up yet",
        },
      });
      return;
    }
    const chat = chatFor(send, text);
    const { settings } = aiStatus();
    const { provider } = settings;
    const used =
      send.model ??
      (provider === "openRouter"
        ? settings.openrouterModel
        : settings.claudeModel);
    const about = send.note ? notes.get(send.note)?.summary : undefined;
    const answer = mockAnswer(
      `${text} (${used ?? "default model"}${about ? `, about ${about.title}` : ""})`
    );
    answering.add(chat.id);
    onEvent({ type: "start", id: chat.id, title: chat.title });
    const words = answer.split(AFTER_SPACE);
    let sent = "";
    const step = async (i: number): Promise<void> => {
      if (i >= words.length || !answering.has(chat.id) || signal?.aborted) {
        return;
      }
      sent += words[i];
      onEvent({ type: "delta", text: words[i] ?? "" });
      await wait(25);
      return step(i + 1);
    };
    await step(0);
    answering.delete(chat.id);
    chat.turns.push({ role: "assistant", text: sent.trim(), images: [] });
    chat.model = used ? { provider, id: used } : null;
    chat.note = about ? { path: about.path, title: about.title } : null;
    chat.updatedAt = nowSecs();
    chats.set(chat.id, chat);
    onEvent({ type: "done", chat: structuredClone(chat) });
  };
  const getChat = (id: string): Chat =>
    chats.get(id) ?? fail("notFound", `chat ${id}`);

  const aiStatus = (): AiStatus => ({
    settings: ai.settings,
    claudePath: "/home/you/.local/bin/claude",
    openrouterKey: ai.hasKey ? "keychain" : null,
    ready:
      ai.settings.provider === "claudeCode" ||
      (ai.hasKey && ai.settings.openrouterModel !== null),
  });
  const captures = new Map<string, string>();
  const folders = new Set([
    "System Design",
    "AI Design",
    "Concepts",
    "Projects",
  ]);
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

  // A video note, so the study view can be tried in a browser.
  const demo = notes.get(
    put(
      "System Design",
      "Design a chat app (video)",
      "video",
      "The talk starts with requirements at [1:05](https://www.youtube.com/watch?v=xyWdyqP0dUQ&t=65s), then fans out messages through a queue.\n",
      nowSecs() - 30
    ).path
  );
  if (demo) {
    demo.front = { ...demo.front, source: watchUrl("xyWdyqP0dUQ") };
    demo.summary = { ...demo.summary, source: watchUrl("xyWdyqP0dUQ") };
  }

  const getNote = (path: string) => notes.get(path) ?? fail("notFound", path);
  /** Boards: path → Excalidraw scene text. Their pictures live in `captures`. */
  const boards = new Map<string, string>();
  const exists = (path: string) =>
    notes.has(path) || folders.has(path) || boards.has(path);
  const emptyScene = () =>
    JSON.stringify({ type: "excalidraw", version: 2, elements: [] });
  const uniqueBoard = (folder: string, title: string) => {
    const stem = checkedName(title);
    let path = join(folder, `${stem}.excalidraw`);
    for (let n = 2; exists(path); n += 1) {
      path = join(folder, `${stem} ${n}.excalidraw`);
    }
    return path;
  };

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
    const boardFiles: TreeNode[] = [...boards.keys()]
      .filter((p) => parentOf(p) === folder)
      .map((p) => ({
        type: "board",
        name: baseName(p),
        path: p,
        title: baseName(p).replace(BOARD_EXT, ""),
      }));
    return [...subfolders, ...files, ...boardFiles].sort((a, b) =>
      a.type === "folder" || b.type === "folder"
        ? 0
        : a.name.localeCompare(b.name)
    );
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

  /** Notes whose links point at `path` by any of its keys. */
  const linkersOf = (path: string) => {
    const keys = new Set(noteKeys(path, getNote(path).summary.title));
    return [...notes.values()].flatMap((n) => {
      if (n.summary.path === path) {
        return [];
      }
      const hit = extractLinks(n.body).find((l) => keys.has(linkKey(l.target)));
      return hit ? [{ note: n.summary, context: hit.line }] : [];
    });
  };

  /** Projects: the notes directly in `Projects`, with the tasks written in them. */
  const projectOf = (note: MockNote): Project => ({
    path: note.summary.path,
    title: note.summary.title,
    tasks: tasksOf(note.body),
  });
  const editProject = (path: string, change: (body: string) => string) => {
    if (
      !(
        path.startsWith("Projects/") &&
        path.endsWith(".md") &&
        !path.slice("Projects/".length).includes("/")
      )
    ) {
      fail("invalidPath", `${path} is not a project`);
    }
    const note = getNote(path);
    note.body = change(note.body);
    note.summary = { ...note.summary, updatedAt: nowSecs() };
    return projectOf(note);
  };

  const resolveLink = (target: string) => {
    const key = linkKey(target);
    const all = [...notes.values()].map((n) => n.summary);
    const by = (i: number) =>
      all.find((s) => noteKeys(s.path, s.title)[i] === key);
    return key ? (by(1) ?? by(0) ?? by(2) ?? null) : null;
  };

  /** Rewrites links after notes moved: `moved` pairs old path and title with the new path. */
  const relink = (moved: { from: string; title: string; to: string }[]) => {
    const renames = new Map<string, string>();
    for (const { from, title, to } of moved) {
      const [oldStem, oldPath, oldTitle] = noteKeys(from, title);
      const note = getNote(to);
      const [newStem, newPath, newTitle] = noteKeys(to, note.summary.title);
      const stemTarget = baseName(to).replace(MD_EXT, "");
      if (oldPath !== newPath) {
        renames.set(oldPath, to.replace(MD_EXT, ""));
      }
      if (oldStem !== newStem) {
        renames.set(oldStem, stemTarget);
      }
      if (oldTitle !== newTitle) {
        renames.set(oldTitle, stemTarget);
      }
    }
    if (renames.size === 0) {
      return;
    }
    for (const n of notes.values()) {
      n.body = rewriteLinks(n.body, renames);
    }
  };

  const movedFrom = (from: string, to: string) =>
    [...notes.values()]
      .filter((n) => isWithin(n.summary.path, from))
      .map((n) => ({
        from: n.summary.path,
        title: n.summary.title,
        to: to + n.summary.path.slice(from.length),
      }));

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
    const moved = movedFrom(path, target);
    relocate(path, target);
    if (isNote) {
      const note = getNote(target);
      note.front = { ...note.front, title: display };
      note.summary = { ...note.summary, title: display };
    }
    relink(moved);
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
    const moved = movedFrom(path, target);
    relocate(path, target);
    relink(moved);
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
        root: MOCK_ROOT,
        noteCount: notes.size,
      })),
    tree: () => later(() => children("")),
    createBoard: (folder, title) =>
      later(() => {
        if (folder && !folders.has(folder)) {
          fail("notFound", folder);
        }
        const path = uniqueBoard(folder, title);
        boards.set(path, emptyScene());
        return path;
      }),
    createNoteBoard: (notePath, title) =>
      later(() => {
        const stem = baseName(getNote(notePath).summary.path).replace(
          MD_EXT,
          ""
        );
        const path = uniqueBoard(`_attachments/${stem}`, title);
        boards.set(path, emptyScene());
        const depth = notePath.split("/").length - 1;
        return { path, src: `${"../".repeat(depth)}${encodeURI(path)}.svg` };
      }),
    noteSketch: (notePath) =>
      later(() => {
        const stem = baseName(getNote(notePath).summary.path).replace(
          MD_EXT,
          ""
        );
        const path = `_attachments/${stem}/Sketch${BOARD_EXT}`;
        if (!boards.has(path)) {
          boards.set(path, emptyScene());
        }
        return path;
      }),
    readBoard: (path) =>
      later(() => boards.get(path) ?? fail("notFound", path)),
    saveBoard: (path, scene, preview) =>
      later(() => {
        if (!boards.has(path)) {
          fail("notFound", path);
        }
        boards.set(path, scene);
        if (preview) {
          captures.set(
            `${path}.svg`,
            `data:image/svg+xml;charset=utf-8,${encodeURIComponent(preview)}`
          );
        }
      }),
    projects: () =>
      later(() =>
        [...notes.values()]
          .filter((n) => n.summary.folder === "Projects")
          .sort((a, b) =>
            a.summary.title
              .toLowerCase()
              .localeCompare(b.summary.title.toLowerCase())
          )
          .map(projectOf)
      ),
    createProject: (name) =>
      later(() => {
        const title = name.trim();
        if (!title || [...title].length > 100) {
          fail("invalidNote", "a project needs a short name");
        }
        folders.add("Projects");
        return projectOf(getNote(create("Projects", title, "note").path));
      }),
    addTask: (path, text) =>
      later(() => editProject(path, (b) => addTask(b, text))),
    toggleTask: (path, task) =>
      later(() => editProject(path, (b) => toggleTask(b, task))),
    editTask: (path, task, text) =>
      later(() => editProject(path, (b) => editTask(b, task, text))),
    removeTask: (path, task) =>
      later(() => editProject(path, (b) => removeTask(b, task))),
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
    trash: (path) =>
      later(() => {
        if (boards.delete(path)) {
          captures.delete(`${path}.svg`);
          return;
        }
        trash(path);
      }),
    lookupVideo: (url) =>
      later(() => {
        const id =
          videoId(url) ?? fail("invalidNote", "that isn't a YouTube link");
        return {
          id,
          url: watchUrl(id),
          title: "System design interview: chat app",
          channel: "Mock channel",
        };
      }),
    createVideoNote: (folder, url, title) =>
      later(() => {
        const id =
          videoId(url) ?? fail("invalidNote", "that isn't a YouTube link");
        const summary = create(
          folder,
          title.trim() || `YouTube ${id}`,
          "video"
        );
        const note = getNote(summary.path);
        note.front = { ...note.front, source: watchUrl(id) };
        note.summary = { ...note.summary, source: watchUrl(id) };
        return note.summary;
      }),
    transcript: (url) =>
      later(() => {
        const id =
          videoId(url) ?? fail("invalidNote", "that isn't a YouTube link");
        return { videoId: id, language: "en", segments: MOCK_TRANSCRIPT };
      }),
    installYtDlp: () => later(() => ({ path: "/mock/bin/yt-dlp" })),
    ytDlpStatus: () => later(() => ({ path: "/mock/bin/yt-dlp" })),
    saveFrame: (notePath, pngBase64, seconds) =>
      later(() => {
        const note = getNote(notePath);
        const stem = baseName(note.summary.path).replace(MD_EXT, "");
        const time = formatTime(seconds).replaceAll(":", "-");
        const path = `_attachments/${stem}/${stem} ${time}.png`;
        captures.set(path, `data:image/png;base64,${pngBase64}`);
        const depth = notePath.split("/").length - 1;
        return { path, src: `${"../".repeat(depth)}${encodeURI(path)}` };
      }),
    fileUrl: (absolutePath) => {
      const path = absolutePath.startsWith(`${MOCK_ROOT}/`)
        ? absolutePath.slice(MOCK_ROOT.length + 1)
        : absolutePath;
      return captures.get(path) ?? absolutePath;
    },
    setMeta: (path, kind, tags) =>
      later(() => {
        const note = getNote(path);
        const seen = new Set<string>();
        const clean = tags
          .map((t) =>
            t
              .trim()
              .replace(LEADING_HASH, "")
              .split(WHITESPACE)
              .filter(Boolean)
              .join("-")
          )
          .filter((t) => {
            const key = t.toLowerCase();
            const fresh = t !== "" && !seen.has(key);
            seen.add(key);
            return fresh;
          });
        note.front = { ...note.front, kind, tags: clean };
        note.summary = {
          ...note.summary,
          kind,
          tags: clean,
          updatedAt: nowSecs(),
        };
        return note.summary;
      }),
    backlinks: (path) => later(() => linkersOf(path)),
    // The browser mock has no disk to watch and no folders to pick.
    onChange: () => () => undefined,
    open: () => later(() => ({ root: MOCK_ROOT, noteCount: notes.size })),
    pickFolder: () => later(() => null),
    exportUrl: () => "#",
    syncConfigure: (repo) =>
      later(() => {
        syncState.repo = repo;
        return syncStatus();
      }),
    syncSetToken: (token) =>
      later(() => {
        syncState.token = token !== null;
        return syncStatus();
      }),
    syncStatus: () => later(syncStatus),
    syncNow: () =>
      later(() => {
        syncState.lastSynced = "2026-12-11 12:00";
        return { uploaded: 2, downloaded: 1, conflicts: 0 };
      }),
    importZip: () => later(() => ({ added: 0, renamed: 0, skipped: 0 })),
    settings: () =>
      later(() => ({
        vaultPath: null,
        ai: ai.settings,
        sync: { repo: syncState.repo, lastSynced: syncState.lastSynced },
      })),
    aiStatus: () => later(aiStatus),
    aiConfigure: (settings) =>
      later(() => {
        ai.settings = settings;
        return aiStatus();
      }),
    aiSetKey: (key) =>
      later(() => {
        if (key !== null && key.trim().length < 10) {
          fail("invalidNote", "that doesn't look like an API key");
        }
        ai.hasKey = key !== null;
        return aiStatus();
      }),
    aiModels: () => later(() => MOCK_MODELS),
    aiNote: (action, _title, markdown) =>
      new Promise((resolve) => setTimeout(resolve, 400)).then(() =>
        mockNoteAction(action, markdown)
      ),
    aiTest: () =>
      later(() =>
        aiStatus().ready
          ? "Hello, Atlas! Ready when you are."
          : fail("invalidNote", "the AI provider isn't set up yet")
      ),
    chatList: () =>
      later(() =>
        [...chats.values()]
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .map(summaryOf)
      ),
    chatGet: (id) => later(() => structuredClone(getChat(id))),
    chatDelete: (id) =>
      later(() => {
        chats.delete(id);
        return null;
      }),
    chatStream: (send, onEvent, signal) =>
      mockChatStream(send, onEvent, signal),
    chatStop: (id) =>
      later(() => {
        const running = answering.has(id);
        answering.delete(id);
        return running;
      }),
    chatImageUrl: (chat, name) => chatImages.get(`${chat}/${name}`) ?? "",
    chatSaveNote: (id) =>
      later(() => {
        const chat = getChat(id);
        folders.add("Chats");
        const summary = create("Chats", chat.title, "note");
        const note = getNote(summary.path);
        note.body = chat.turns
          .map((t) =>
            t.role === "user"
              ? t.text
                  .split("\n")
                  .map((l) => (l.trim() ? `> ${l}` : ">"))
                  .join("\n")
              : t.text
          )
          .join("\n\n");
        return note.summary;
      }),
    resolveLink: (target) => later(() => resolveLink(target)),
  };
}
