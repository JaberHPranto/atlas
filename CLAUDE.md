# CLAUDE.md

Guidance for AI assistants (and humans) working on Atlas. Read this before changing code.

## What this is

Atlas is a local study app: a vault of Markdown notes, a YouTube study view, a whiteboard
and AI helpers. One Rust binary (`native/`) serves the React 19 + TypeScript (strict) UI to
a Chrome app window on `127.0.0.1:4317`; Rust does everything that touches files, the
network, secrets or heavy work. Owner: a frontend developer, so keep
frontend code idiomatic and the Rust side small, tested and well commented.

## Commands

```bash
pnpm check                    # typecheck + Biome (Ultracite) + Vitest. Must pass.
pnpm lint:fix                 # format + autofix
pnpm app:dev                  # real server + Vite (hot reload)
pnpm dev                      # UI only in a browser (vault is mocked)
pnpm app:build                # UI + release binary (native/target/release/atlas)
pnpm install:local            # build and install for this user, with a launcher entry
pnpm bindings                 # regenerate src/core/platform/bindings.ts from Rust
cd native && cargo test
cd native && cargo clippy --all-targets -- -D warnings
```

A change is done when `pnpm check` passes, plus `cargo test`, `cargo clippy` and
`cargo fmt --check` if Rust changed. Commits follow Conventional Commits (commitlint).

## Architecture rule

**Rust owns the vault; React is only the view.** Files, the SQLite index, AI calls,
transcripts, capture saving, dictation, backup and secrets live in `native`. The UI calls
the local server and never sees an API key.

| Path                   | Responsibility                                  | Rules                                                                                                                                                                           |
| ---------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `native/src/vault/`    | Notes on disk, frontmatter, SQLite FTS index    | Files are the source of truth; the index must be rebuildable. Every path from the UI goes through `vault::paths::resolve*`.                                                     |
| `native/src/core.rs`   | Every operation the UI can ask for              | One method per operation; validate every argument here, return `crate::error::Result`. No HTTP code here.                                                                       |
| `native/src/server.rs` | The local server (`POST /api/<command>`)        | Add a command to `dispatch` (camelCase args) and to `http.ts`; new shared types go in `lib.rs::bindings`, then `pnpm bindings`. Never weaken the host, origin or cookie checks. |
| `src/core/platform/`   | The UI's only way to the server                 | `bindings.ts` is generated; never edit it. Every API needs a mock in `mocks.ts` so `pnpm dev` works without the server.                                                         |
| `src/core/vault/`      | TanStack Query hooks and pure helpers for notes | Query keys live in `vaultKeys`. Pure helpers get Vitest tests.                                                                                                                  |
| `src/design/`          | Tokens, components, paper details               | No raw colours in features: use tokens/Tailwind theme names. Paper details follow the brand doc's limits (one sticky, two handwritten notes per screen).                        |
| `src/features/<area>/` | Screens: shell, home, note, search              | Features import UI from `@/design` and data from `@/core/*`, never from another feature.                                                                                        |

## Style

- Modern + paper: floating panels, pill controls, soft surfaces; ruled paper for note bodies,
  paperclips for attached things, index cards for choices. No doodles or illustrations in
  the chrome.
- Fonts: Outfit (display), Plus Jakarta Sans (UI and notes), JetBrains Mono (code, keys,
  timestamps), Caveat only for short handwritten notes.
- Icons: Hugeicons via `@/design`'s `Icon`. Never emoji in the interface.
- Dark is the reference theme; every token has a light value.
