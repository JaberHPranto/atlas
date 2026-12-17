# Atlas

A calm, local-first study desk for learning system design and AI design from YouTube,
blogs and AI chats. Watch, take timestamped notes and sketch the design on one page.
Your notes are plain Markdown files on your own computer.

Atlas runs on Linux and Windows: one `atlas` binary (Rust) serves a React + TypeScript
UI to a Chrome app window on your own machine. Its look is **Modern + paper**, part of the PawsDev family alongside
Burrow and Sippy Paws.

## Status

**M0** and **M1** are done; **M2 · Study a video** is in review. See [docs/ROADMAP.md](docs/ROADMAP.md).

What works today:

- A vault of plain Markdown notes in `~/Documents/Atlas`, or any folder you pick in
  Settings (`ATLAS_VAULT=/path` overrides both). Edits from other apps show up live.
- VS Code-style library: inline create (`Ctrl N`, `Ctrl Shift N`), `F2` rename, drag and
  drop, `Delete` to a recoverable trash
- Notion-style editor: `/` blocks, block handle (drag, turn into, duplicate), selection
  toolbar, tables, to-dos, code highlighting, `==highlights==`, `:` emoji
- `[[Wiki links]]` with autocomplete, a "Linked from" panel, and links that follow renames
- `Ctrl K` command palette: full-text search (SQLite FTS5) and commands
- Collapsible sidebar (`Ctrl B`), zen mode (`Ctrl .`), dark and light themes, settings (`Ctrl ,`)
- Study a YouTube video: the player sits beside the note; `Alt T` drops a timestamp,
  `Alt S` captures the frame, and the transcript follows playback (needs
  [yt-dlp](https://github.com/yt-dlp/yt-dlp), which Atlas can download for you)

## Run it

Atlas needs [Google Chrome](https://www.google.com/chrome/) for its window.

```bash
pnpm install
pnpm install:local
```

That builds Atlas and installs it for your user: on Linux `~/.local/bin/atlas` and an
**Atlas** entry in the app menu; on Windows `%LOCALAPPDATA%\Programs\Atlas` and a Start
menu shortcut. Run it again after `git pull` to update.

`atlas` starts the server if it isn't running and opens a window; running it again opens
another window. The server stops a minute after the last window closes.

The window runs in Atlas's own Chrome profile, separate from your everyday Chrome, so
Chrome never brings back an Atlas window after a reboot without the server behind it
(that showed up as "could not connect to localhost"). Open Atlas from the app menu instead.

Boards (whiteboards) are Excalidraw drawings saved in your vault next to your notes.
Make one from the library or the home page, or type `/board` in a note to sketch right
there; **Add to a note** puts a library board into any note. In a video note, `Alt B` swaps the video
for the note's own sketch board while the video keeps playing; **Snapshot into note** drops the
sketch in at the current time.

The first `Alt S` capture asks to share Atlas's tab: pick it, and later captures are
instant until you leave the video.

## Develop

Requires Node 22+, pnpm 10 and Rust 1.85+. No system libraries are needed.

```bash
pnpm install
pnpm app:dev          # the real server + Vite with hot reload, opens in your browser
pnpm dev              # UI only, with an in-memory mock vault
pnpm check            # typecheck + lint + tests (run before every commit)
pnpm bindings         # regenerate TypeScript types after changing a Rust type
cd native && cargo test && cargo clippy --all-targets -- -D warnings
```

## Docs

- [docs/ROADMAP.md](docs/ROADMAP.md): milestones M0–M7
- [docs/architecture.md](docs/architecture.md): how the app is put together
- [CLAUDE.md](CLAUDE.md): rules for working in this codebase
