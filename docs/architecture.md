# Architecture

## Processes

Atlas is one binary, `atlas`, that runs a server on `127.0.0.1:4317` and opens the UI in
a Chrome app window.

```
Chrome app window                        atlas (native/)
─────────────────                        ───────────────
features/*  ──▶ core/vault (Query) ──▶   core/platform/http.ts ──HTTP──▶ server.rs
                                          (types: bindings.ts)    SSE ◀──    │ host, origin, cookie checks
                                                                             ▼
                                                                         core.rs   one method per operation
                                                                             │
                                                                 vault/
                                                                  ├─ paths.rs   safe vault-relative paths
                                                                  ├─ note.rs    frontmatter + body
                                                                  ├─ links.rs   [[wiki links]]: parse, rewrite
                                                                  ├─ index.rs   SQLite: notes, FTS5, links
                                                                  └─ mod.rs     Vault: files, rename/move, relink, sync
                                                                 watcher.rs     notify → sync → VaultChanged
                                                                 youtube.rs     video ids, oEmbed title lookup
                                                                 transcript.rs  yt-dlp → json3/VTT → merged lines
                                                                 capture.rs     checks and names frame captures
                                                                 settings.rs    settings.json (vault folder)
                                                                 launch.rs      start or reuse the server, open Chrome
```

- The page never touches the file system. It calls `POST /api/<command>` with JSON
  arguments; the types it shares with Rust are generated into
  `src/core/platform/bindings.ts` by specta (`pnpm bindings`).
- Notes changed on disk reach the page as Server-Sent Events (`GET /api/events`).
- Vault files (captures, pasted images) load from `GET /api/files?path=…`, which serves
  only files inside the open vault.
- The server trusts only its own window: `Host` and `Origin` must be Atlas's own address,
  and API calls need the session cookie that `/login?token=…` sets. The launcher makes a
  new token each start and keeps it in a file only the user can read
  (`~/.local/share/dev.pranto.atlas/session`), so a second launch can open another window.
- A server started by the launcher exits a minute after its last window closes;
  `atlas serve` runs until stopped.
- `pnpm dev` (and tests) use an in-memory mock with the same API instead of the server.

## The vault

```
~/Documents/Atlas/
  System Design/URL shortener.md    # frontmatter + Markdown
  _attachments/                      # screenshots, exported boards (M2+)
  .atlas/trash/                      # deleted notes (nothing is erased)
```

Notes are YAML frontmatter (`id`, `title`, `kind`, `source`, `tags`, `created`) plus a
Markdown body. Files without frontmatter (imports, hand-written files) still open; they get
an id on first save. Saves are atomic (write to a temp file, then rename).

The index is rebuilt from disk on startup. It lives outside the vault, in
`<data dir>/index/<hash of the vault path>.db`, so a vault in a synced folder (OneDrive, Dropbox,
Drive, Syncthing) syncs only notes, boards and pictures, never a database each machine rebuilds.
An index an older version left in `.atlas/` is deleted on open. It holds one row per note plus an FTS5 table over
title and body; search turns each typed word into a quoted prefix term, so user input can
never be parsed as FTS syntax.

## Boards

A whiteboard is an Excalidraw scene saved as `<name>.excalidraw` (plain JSON; excalidraw.com
opens it), with a picture of it beside it, `<name>.excalidraw.svg`, rewritten on every save.

- Boards in the library sit in folders like notes. A board made with `/board` in a note
  belongs to that note and lives in `_attachments/<note name>/`, like captures.
- A note shows a board through its picture, as ordinary Markdown
  (`![Message flow](Message%20flow.excalidraw.svg)`), so notes read fine in any Markdown
  app. Atlas recognises the suffix, draws a board block with **Edit board**, and opens the
  board over the note.
- Rename, move and trash take the picture along, and every note's picture links are rewritten
  to follow (also when a note itself moves, so its captures keep showing). Boards aren't in
  the search index; the command palette matches them by name.
- The picture is drawn light on a clear background; in the dark theme the note darkens it
  with the same filter Excalidraw uses, so it matches the board.
- A video note has its own sketch board, `_attachments/<note name>/Sketch.excalidraw`, made the
  first time the note switches to Board (Alt B). The video stays mounted (hidden) so it keeps
  playing; "Snapshot into note" saves the board as a capture at the video's current time.
- Every board's Library panel has the Atlas wireframe shapes (`src/features/board/wireframes.ts`):
  buttons, a text field, checkbox, toggle, avatar, image, card, list, nav bar, tabs, dialog,
  a browser window and a phone. They're built in code, so nothing is saved per board.
- Notes draw ` ```mermaid ` blocks (`/diagram`) with Mermaid, loaded only when one appears,
  themed from the Atlas tokens with `securityLevel: "strict"`. The source shows while the
  cursor is in the block; the file keeps the plain fenced block.
- Excalidraw loads only when a board opens. Its fonts are served by Atlas
  (`/excalidraw/fonts/`); the 13 MB CJK font is left out.

## Links

`[[Target]]`, `[[Target#Heading]]` and `[[Target|label]]` follow Obsidian: `Target` is a
note's file name or vault path, matched without case. Links inside code are ignored. The
index keeps one row per link (`links(source, target, context)`) and three keys per note
(file name, path, title), which is all backlinks and link resolution need.

Renaming or moving a note rewrites links to it in every other note, keeping headings and
labels; a move only changes path-style links, since file-name links still match.

## Outside edits

A debounced `notify` watcher (`watcher.rs`) sends changed paths to `Vault::sync_paths`,
which reindexes or drops them. Atlas remembers a hash of every file it writes, so its own
saves don't come back as "outside" changes. The UI gets a `VaultChanged` event, refreshes
lists, and reloads an open note whose file changed; the editor ignores echoes of its own
saves.

The index schema has a version (`PRAGMA user_version`); an old index is dropped and
rebuilt from the files, since the files are the source of truth.

## Studying a video

A video note is a note with `kind: video` and `source:` set to the watch URL. The
player is a `youtube-nocookie.com` embed driven through its postMessage API
(`features/note/video/player.ts`), so no YouTube script runs in the app and messages
from other origins are ignored.

Everything a video note adds is plain Markdown:

- a timestamp: `[12:34](https://www.youtube.com/watch?v=ID&t=754s)`
- a capture: `![12:34](../_attachments/Note/Note 12-34.jpg)` (`.png` for flat pictures) (path relative to the note)
- a picture's layout, only when it isn't the default: `![12:34](…png "full width")`.
  Captures default to small (beside the next paragraph when the column has room),
  other pictures to full width.

Transcripts come from yt-dlp (Atlas's data folder, else `PATH`) and are cached in the
index database's `transcripts` table, which index rebuilds leave alone.

The player's pixels belong to another origin, so the page can't read them directly.
Captures use Chrome's tab capture instead: Chrome asks once to share the tab, the page
crops the frame to the player and sends it as a PNG; Rust checks it, then saves a JPEG instead when that is under 70% of the PNG (photographic frames, usually 3-5x smaller; slides and drawings stay PNG).
The capture stream closes when the study view does.

## AI

Every AI feature builds a prompt in Rust (`native/src/ai.rs`) and calls `Core::ai_complete`;
the provider is a setting (Settings → AI):

- **Claude Code** runs the user's own `claude` CLI once per request: `claude -p
  --output-format json --tools "" --strict-mcp-config --no-session-persistence`, from an
  empty temporary folder, with the material on stdin. No tools, no MCP servers, no project
  files, so it can only read and answer. It uses the user's Claude subscription; Atlas holds
  no key. The CLI is found on `PATH` or in the usual install folders (`$ATLAS_CLAUDE`
  overrides).
- **OpenRouter** is one HTTPS call to `/chat/completions` with the user's key and model.

**Note actions** (`ai_note`: clean up, summarize, diagram) take the note's Markdown, or the
top-level blocks the selection touches, and return a proposal: revised Markdown, a summary,
or Mermaid source. Rust builds the prompts and strips a code fence a model wraps round its
answer. The UI reviews the proposal in the note itself (`src/features/note/ai/`): the answer
is parsed with the editor's own Markdown parser, diffed block by block (a paragraph edited
in place is diffed word by word), and drawn as decorations, so nothing in the note changes
until a change is kept. Keeping one replaces its blocks in one undoable step; the note is
read-only while the model works and while a review is open, and an outside change to the
note ends the review. A summary is proposed as a `> **Summary:**` quote at the top, a
diagram as a ` ```mermaid ` block after the note.

**Chat** (`native/src/chat.rs`, `src/features/chat/`) is a conversation with the model.
Each chat is a JSON file in the data folder (`<data>/chats/<id>.json`), outside the vault,
so chats aren't notes, aren't searched and don't sync; ids are made in Rust and checked
before they touch a path. "Save as note" copies a chat into `Chats/` in the vault (questions
as quotes, answers as they came). Answers render with `MarkdownView` from `@/design`: a
read-only TipTap with the note typography, updated in place, where raw HTML can't survive
the schema.

Answers **stream**. `POST /api/chat-stream` takes a `ChatSend` and answers with server-sent
`ChatEvent`s: `start` (the chat id), `delta` pieces, then `done` with the saved chat,
`stopped` or `error`. The send runs on its own task, so closing the page doesn't lose the
answer: it finishes and is saved. `chat_stop` sets the chat's stop flag; what came so far is
kept (nothing is saved if nothing came). One answer runs per chat at a time. Claude Code
runs with `--output-format stream-json --verbose --include-partial-messages` and Atlas reads
its `text_delta` events (the final `result` line is the answer of record); OpenRouter gets
`"stream": true` and Atlas reads its `data:` lines, whole lines only, since a chunk can end
inside a character. Only the newest turns that fit (about 200 kB of text) go along. In the
UI, `src/core/chat/live.ts` keeps sends in flight outside React, so the chat page and the
panel show the same answer and it keeps arriving while you look elsewhere; pieces are drawn
every 60 ms.

The **chat panel** (`ChatPanel`, mounted at the app root) slides in on any page with Alt+C,
the chat button on a note, the palette, or **Ask** on a selection, which quotes the selected
text (links keep their text). On a note it offers the note as context: a chip above the box
that can be taken off. The note's path goes with the send and Rust reads it fresh from the
vault (through the usual path checks) into the instructions, up to 100,000 characters; the
chat remembers it. On a wide window the page makes room for the panel.

A chat's **model** is picked under the message box: Claude Code's aliases (`opus`, `sonnet`,
`haiku`) or any OpenRouter model, searchable, with the ones that take pictures marked (from
OpenRouter's `input_modalities`). The choice goes with each send, is checked as a plain id,
and the chat remembers it with its provider; "from Settings" means the setting's model.

**Pictures** (up to four a message, 5 MB each) come from the clip button, a paste or a drop.
The browser scales anything over 2048 px (`src/core/chat/pictures.ts`); Rust decodes them and
accepts only PNG, JPEG, GIF or WebP by their first bytes, never by name or claimed type. They
are saved, after the answer, as `<data>/chats/<id>/<turn>-<n>.<ext>` and served by
`GET /api/chat-image?chat=&name=` (both parts checked against the names Atlas makes, behind
the session cookie). Later questions re-send earlier pictures while they fit a 20 MB budget.
OpenRouter gets them as `image_url` data URLs. For Claude Code a chat with pictures switches
to `--input-format stream-json --output-format stream-json --verbose`: the conversation goes
as one user message of text and image blocks, and the answer is the `result` line. "Save as
note" copies the pictures into the note's attachments.

The OpenRouter key lives in the OS keychain (`native/src/secrets.rs`: Secret Service on
Linux, Credential Manager on Windows). Where no keychain runs, it goes to a 0600 file under
the data folder and Settings says so (`ATLAS_SECRET_STORE=file` forces this). The key is
written and checked by Rust only: the UI can set or remove it and learns only where it is
kept. Model names are checked as plain ids, so one can never pass as a CLI flag.

## Tasks

A project is a note in the `Projects` folder and its tasks are the top-level `- [ ]` /
`- [x]` lines in it, so the same file is a note you can write in and a task list. Trailing words, in any
order, are metadata: `#tag`, `!high` / `!medium` / `!low` and `@YYYY-MM-DD` (the due date).
A task is written back as `title #tags !priority @date`; look-alike words in the middle of a
title stay in the title. `native/src/tasks.rs` reads and edits those lines as plain
text (code fences, sub-lists and the rest of the note are left alone, line endings are kept);
`Core` reads, changes and saves the note under one vault lock and answers with the updated
project. An edit names a task by its position and its title, so a view that is out of date
gets an error and reloads instead of changing the wrong line. Only notes directly inside
`Projects` take task edits. The UI has a page per project (`/project/Projects/<name>.md`) and
an All tasks view (`/tasks`) grouped by project; the browser mock keeps a TypeScript copy of
the line rules in `src/core/tasks/markdown.ts`.

### Managing tasks from Claude Code

`scripts/atlas-mcp.mjs` is a small MCP server (stdio, no dependencies) so Claude Code can
list, add, edit and tick project tasks, and search and read notes. It is only another client of
the running app: it reads the session token from the private `session` file in the data
folder, logs in like the window does and calls `POST /api/<command>`, so the host, cookie and
path checks all still apply and Rust still owns the vault. It never changes notes other than
project tasks and never deletes a task. Atlas has to be open; otherwise the tools say so.
Add it once with `claude mcp add atlas -- node /path/to/atlas/scripts/atlas-mcp.mjs`.

## Export and import

`native/src/archive.rs` zips the vault, or one folder, for `GET /api/export?folder=`, and unpacks
a zip for `POST /api/import?folder=` (the body is the zip). Both sit behind the usual host,
origin and cookie checks. Every entry name is checked a part at a time (no `..`, absolute paths,
hidden files, `__MACOSX` or Windows-unsafe characters), sizes and entry counts are capped, and an
import never overwrites: an identical file is skipped and a different one is kept as
`Name (imported).md`. Notion's trailing ids are dropped from names, so Markdown folders, Obsidian
vaults and Notion exports all import the same way. After an import the vault is re-read.

## GitHub sync

`native/src/sync.rs` runs the system `git` on demand (Settings → Sync with GitHub). The
repository's data lives outside the vault (`<data>/sync/<hash>.git`, vault as work tree, hidden
files excluded), so the vault gains no `.git`. A sync commits this machine's changes, fetches the
remote, merges, and pushes. Different lines of one note merge cleanly; the same lines on both sides
keep this machine's version and write the other as `Name (conflict).md`. The token is a secret
like the OpenRouter key and goes to git only through an environment variable. Git settings that
could change bytes (line endings, signing) are overridden per command.

## Errors

Every command returns `Result<T, AppError>`. `AppError` serialises as `{ kind, message }`;
`core/platform` turns it into a thrown `VaultError`, which TanStack Query treats as an error.
