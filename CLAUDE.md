# CLAUDE.md

Guidance for AI assistants (and humans) working on Atlas. Read this before changing code.

## What this is

Atlas is a Tauri 2 desktop study app: a vault of Markdown notes, a YouTube study view, a
whiteboard and AI helpers. React 19 + TypeScript (strict) for the UI, Rust for everything
that touches files, the network, secrets or heavy work. Owner: a frontend developer, so keep
frontend code idiomatic and the Rust side small, tested and well commented.

## Commands

```bash
pnpm check                    # typecheck + Biome (Ultracite) + Vitest. Must pass.
pnpm lint:fix                 # format + autofix
pnpm app:dev                  # run the desktop app
pnpm dev                      # UI only in a browser (vault is mocked)
pnpm bindings                 # regenerate src/core/platform/bindings.ts from Rust
cd src-tauri && cargo test
cd src-tauri && cargo clippy --all-targets -- -D warnings
```

A change is done when `pnpm check` passes, plus `cargo test`, `cargo clippy` and
`cargo fmt --check` if Rust changed. Commits follow Conventional Commits (commitlint).

## Architecture rule

**Rust owns the vault; React is only the view.** Files, the SQLite index, AI calls,
transcripts, capture, dictation, backup and secrets live in `src-tauri`. The UI calls typed
commands and never sees an API key.

| Path                        | Responsibility                                  | Rules                                                                                                                                                    |
| --------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src-tauri/src/vault/`      | Notes on disk, frontmatter, SQLite FTS index    | Files are the source of truth; the index must be rebuildable. Every path from the UI goes through `vault::paths::resolve*`.                              |
| `src-tauri/src/core.rs`     | Every operation the UI can ask for              | One method per operation; validate every argument here, return `crate::error::Result`. No transport code: Tauri and the local server only call these.    |
| `src-tauri/src/commands.rs` | Tauri commands (until the local server lands)   | One-line wrappers over `Core`; add `#[specta::specta]`, register in `lib.rs::specta_builder`, then run `pnpm bindings`.                                  |
| `src/core/platform/`        | The only code allowed to import `@tauri-apps/*` | `bindings.ts` is generated; never edit it. Every API needs a mock in `mocks.ts` so `pnpm dev` works in a browser.                                        |
| `src/core/vault/`           | TanStack Query hooks and pure helpers for notes | Query keys live in `vaultKeys`. Pure helpers get Vitest tests.                                                                                           |
| `src/design/`               | Tokens, components, paper details               | No raw colours in features: use tokens/Tailwind theme names. Paper details follow the brand doc's limits (one sticky, two handwritten notes per screen). |
| `src/features/<area>/`      | Screens: shell, home, note, search              | Features import UI from `@/design` and data from `@/core/*`, never from another feature.                                                                 |

## Style

- Modern + paper: floating panels, pill controls, soft surfaces; ruled paper for note bodies,
  paperclips for attached things, index cards for choices. No doodles or illustrations in
  the chrome.
- Fonts: Outfit (display), Plus Jakarta Sans (UI and notes), JetBrains Mono (code, keys,
  timestamps), Caveat only for short handwritten notes.
- Icons: Hugeicons via `@/design`'s `Icon`. Never emoji in the interface.
- Dark is the reference theme; every token has a light value.
