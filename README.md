# Atlas

A calm, local-first study desk for learning system design and AI design from YouTube,
blogs and AI chats. Watch, take timestamped notes and sketch the design on one page.
Your notes are plain Markdown files on your own computer.

Atlas is a Tauri 2 desktop app (Linux first, macOS later) with a React + TypeScript UI
and a Rust core. Its look is **Modern + paper**, part of the PawsDev family alongside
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

## Linux notes

Atlas turns off WebKitGTK's DMA-BUF renderer at startup, because on some setups
(often NVIDIA) it leaves the window blank and white. If your machine draws fine
without that, run with `WEBKIT_DISABLE_DMABUF_RENDERER=0` to keep the faster
renderer.

YouTube's own player refuses WebKitGTK, so on Linux Atlas plays videos itself: yt-dlp
finds the video's direct streams and a small proxy on `127.0.0.1` serves them to the
player. Videos then need yt-dlp, plus the GStreamer codecs WebKitGTK decodes with:

```bash
sudo apt install gstreamer1.0-plugins-good gstreamer1.0-plugins-bad \
  gstreamer1.0-plugins-ugly gstreamer1.0-libav
```

To try either player anywhere, set `localStorage["atlas.player"]` to `"direct"` or
`"youtube"` in the dev tools.

## Develop

Requires Node 22+, pnpm 10, Rust 1.80+ and the
[Tauri Linux prerequisites](https://v2.tauri.app/start/prerequisites/#linux)
(`libwebkit2gtk-4.1-dev`, `build-essential`, `libssl-dev`, `librsvg2-dev`).

```bash
pnpm install
pnpm app:dev          # the desktop app
pnpm dev              # UI only, in a browser, with an in-memory mock vault
pnpm check            # typecheck + lint + tests (run before every commit)
pnpm bindings         # regenerate TypeScript bindings after changing a Rust command
cd src-tauri && cargo test && cargo clippy --all-targets -- -D warnings
```

## Docs

- [docs/ROADMAP.md](docs/ROADMAP.md): milestones M0–M7
- [docs/architecture.md](docs/architecture.md): how the app is put together
- [CLAUDE.md](CLAUDE.md): rules for working in this codebase
