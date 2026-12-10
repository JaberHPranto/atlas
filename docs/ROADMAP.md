# Roadmap

Each milestone ends with something usable for real study sessions. Requirements (R1–R19)
and decisions live in the SRS doc; this file tracks build order.

## M0 · Foundations

- [x] Tauri 2 + Vite + React + TypeScript, pnpm, Ultracite (Biome), Lefthook, commitlint, Knip, Vitest
- [x] PawsDev tokens, Modern + paper components (index card, paperclip, pencil line, sticky note)
- [x] Rust vault: Markdown + frontmatter, safe paths, atomic writes, SQLite FTS5 index
- [x] Typed commands with tauri-specta; browser mock for UI work
- [x] App shell, library tree, home, note editor (TipTap, Markdown in/out, autosave), search
- [x] Windows build: `.ico` icon, LF line endings
- [ ] First run on the desktop: verify the vault on a real machine, app icon in the launcher

## M1 · Notes, complete (R1–R5)

- [x] `[[links]]` with autocomplete, backlinks panel, rename updates links
- [x] File watcher (`notify`) so edits outside Atlas show up
- [x] Folders: create, rename, move, trash; VS Code-style keyboard and drag and drop
- [x] Editable note title (renames the file)
- [x] Slash menu, block handle, selection toolbar, tables, code blocks (lowlight)
- [x] Command palette (Ctrl K) replacing the search page
- [x] Zen mode, light theme toggle, settings (vault location)
- [x] Note kind picker and tags in the note header; unknown frontmatter kept

## M2 · Study a video (R6, R8, R9)

- [x] Study a YouTube link: player beside the note, `Alt T` inserts a timestamp chip, chips seek
- [x] Transcripts via yt-dlp (found on PATH or downloaded on request), cached in SQLite; transcript panel
- [x] Frame capture into `_attachments` (WebKitGTK snapshot on Linux, xcap on Windows/macOS), snapshots strip
- [ ] Try on real machines: the embed in each OS webview, capture on Windows and macOS

## M3 · Whiteboard (R7, R12 rendering, R16)

- [x] Excalidraw boards (standalone and embedded), themed to Atlas
- [x] Export a board as PNG; add a board to a note as its picture
- [ ] Sketch beside the note while studying a video (Video / Board switch)
- [ ] Mermaid blocks in the editor; static wireframe shape library

## M4 · AI and capture (R10–R13, R17)

- [ ] Provider adapter in Rust: Claude Code CLI (`claude -p`) and OpenRouter; keys in the keychain
- [ ] AI clean-up with a reviewable diff, summaries, Mermaid diagrams from notes
- [ ] Highlights and annotations on your own notes
- [ ] Local dictation with whisper.cpp

## M5 · Import, export, backup (R18, R19)

- [ ] Export the vault or a folder as .zip; import Markdown / Obsidian / Notion exports
- [ ] Google Drive backup (drive.file scope, snapshots, restore)

## M6 · Ask Atlas and the web clipper (R14, R15)

- [ ] Local embeddings (fastembed) + sqlite-vec; chat with notes with citations
- [ ] Chrome extension: clip a page or a selection into the vault

## M7 · Polish

- [ ] Empty states and the welcome screen from the design canvas
- [ ] Light theme pass, accessibility pass, performance on large vaults
- [ ] Packaging (.deb, AppImage), updater, release workflow
