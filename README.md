# Atlas

A calm, local-first study desk for learning system design and AI design from YouTube,
blogs and AI chats. Watch, take timestamped notes and sketch the design on one page.
Your notes are plain Markdown files on your own computer.

Atlas is a Tauri 2 desktop app (Linux first, macOS later) with a React + TypeScript UI
and a Rust core. Its look is **Modern + paper**, part of the PawsDev family alongside
Burrow and Sippy Paws.

## Status

Milestone **M0 · Foundations** is in progress. See [docs/ROADMAP.md](docs/ROADMAP.md).

What works today:

- A vault of Markdown notes in `~/Documents/Atlas` (override with `ATLAS_VAULT=/path`)
- Library tree, home screen, recent notes
- Note editor (TipTap) that reads and writes Markdown with frontmatter, with autosave
- Full-text search (SQLite FTS5), `Ctrl K` from anywhere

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
