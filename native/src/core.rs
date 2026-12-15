//! Atlas's core: the open vault, its watcher, settings and tools, with one
//! method per operation the UI can ask for. Nothing here knows how the UI is
//! connected (the local server in `server.rs`), so the transport stays a
//! thin layer that calls these methods. Every method validates its own input.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, Weak};

use tokio::sync::broadcast;

use crate::ai::{AiModel, AiProvider, AiSettings, AiStatus, Prompt, Route};
use crate::error::{AppError, Result};
use crate::secrets::Secrets;
use crate::settings::Settings;
use crate::sync::{SyncReport, SyncStatus};
use crate::tasks::{self, Project, PROJECTS_FOLDER};
use crate::transcript::{Transcript, YtDlpStatus};
use crate::vault::index::{Backlink, NoteSummary, SearchHit};
use crate::vault::note::NoteKind;
use crate::vault::{Capture, Note, TreeNode, Vault, VaultInfo};
use crate::watcher::{VaultChanged, VaultWatcher};

/// Upper bound for list sizes requested by the UI.
const MAX_LIMIT: u32 = 200;
/// Upper bound for search queries and link targets, in bytes.
const MAX_QUERY: usize = 500;
/// Longest project name, in characters.
const MAX_NAME: usize = 100;

/// A project note and the tasks written in its `body`.
fn project_of(summary: &NoteSummary, body: &str) -> Project {
    Project {
        path: summary.path.clone(),
        title: summary.title.clone(),
        tasks: tasks::tasks_of(body),
    }
}
/// The app's identifier: names its config and data folders. It matches the
/// old Tauri identifier, so settings and downloaded tools carry over.
const APP_ID: &str = "dev.pranto.atlas";

/// While alive, a chat counts as answering; dropping it (done, failed or
/// stopped) frees the chat for the next question.
struct Answering<'a>(&'a Core, String);

impl Drop for Answering<'_> {
    fn drop(&mut self) {
        if let Ok(mut answering) = self.0.answering.lock() {
            answering.remove(&self.1);
        }
    }
}

/// The AI provider in settings, ready to send to.
enum Provider {
    ClaudeCode { bin: PathBuf, model: Option<String> },
    OpenRouter { key: String, model: String },
}

impl Provider {
    /// Answers with `model` instead of the one in settings.
    fn with_model(self, model: Option<String>) -> Self {
        let Some(model) = model else {
            return self;
        };
        match self {
            Self::ClaudeCode { bin, .. } => Self::ClaudeCode {
                bin,
                model: Some(model),
            },
            Self::OpenRouter { key, .. } => Self::OpenRouter { key, model },
        }
    }

    fn kind(&self) -> AiProvider {
        match self {
            Self::ClaudeCode { .. } => AiProvider::ClaudeCode,
            Self::OpenRouter { .. } => AiProvider::OpenRouter,
        }
    }

    /// The model that will answer, as a chat records it.
    fn model_id(&self) -> Option<&str> {
        match self {
            Self::ClaudeCode { model, .. } => model.as_deref(),
            Self::OpenRouter { model, .. } => Some(model),
        }
    }

    fn route(&self) -> Route<'_> {
        match self {
            Self::ClaudeCode { bin, model } => Route::ClaudeCode {
                bin,
                model: model.as_deref(),
            },
            Self::OpenRouter { key, model } => Route::OpenRouter {
                base: crate::ai::OPENROUTER_URL,
                key,
                model,
            },
        }
    }
}

/// Folders Atlas uses outside the vault.
#[derive(Debug, Clone)]
pub struct Dirs {
    /// Settings live here (`settings.json`).
    pub config: PathBuf,
    /// Downloaded tools live here (`bin/yt-dlp`).
    pub data: PathBuf,
    /// Where a new vault goes when none was chosen.
    pub default_vault: PathBuf,
}

impl Dirs {
    /// The OS's usual folders: `~/.config/<id>`, `~/.local/share/<id>` and
    /// `~/Documents/Atlas` on Linux; `%APPDATA%\<id>` and `Documents\Atlas`
    /// on Windows.
    pub fn from_os() -> Self {
        let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("."));
        Self {
            config: dirs::config_dir()
                .unwrap_or_else(|| home.join(".config"))
                .join(APP_ID),
            data: dirs::data_dir()
                .unwrap_or_else(|| home.join(".local/share"))
                .join(APP_ID),
            default_vault: dirs::document_dir().unwrap_or(home).join("Atlas"),
        }
    }

    /// Where the search index of the vault at `root` lives: next to the app's
    /// other data, one file per vault folder, never inside the vault itself.
    pub fn index_path(&self, root: &Path) -> PathBuf {
        // FNV-1a over the folder's path: stable across runs, no extra crate.
        let hash = root
            .to_string_lossy()
            .bytes()
            .fold(0xcbf2_9ce4_8422_2325_u64, |h, b| {
                (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3)
            });
        self.data.join("index").join(format!("{hash:016x}.db"))
    }

    fn bin(&self) -> PathBuf {
        self.data.join("bin")
    }
}

pub struct Core {
    dirs: Dirs,
    /// The open vault. `None` only if opening failed at startup.
    vault: Mutex<Option<Vault>>,
    /// Keeps the file watcher alive; replaced when the vault moves.
    watcher: Mutex<Option<VaultWatcher>>,
    /// Tells every connected window which notes changed on disk.
    changes: broadcast::Sender<VaultChanged>,
    /// Itself, for the watcher's callback (weak, so dropping the core stops it).
    this: Weak<Core>,
    /// API keys: the keychain, else a private file under the data folder.
    secrets: Secrets,
    /// Chats answering right now, each with its stop flag.
    answering: Mutex<std::collections::HashMap<String, Arc<std::sync::atomic::AtomicBool>>>,
}

impl Core {
    /// Opens the vault (`$ATLAS_VAULT`, else the folder in settings, else the
    /// default) and starts watching it. A vault that fails to open is logged,
    /// not fatal: the UI can still pick another folder.
    pub fn start(dirs: Dirs) -> Arc<Self> {
        let root = std::env::var_os("ATLAS_VAULT")
            .map(PathBuf::from)
            .or_else(|| {
                crate::settings::load(&dirs.config)
                    .vault_path
                    .map(PathBuf::from)
            })
            .unwrap_or_else(|| dirs.default_vault.clone());
        let vault = Vault::open_with_index(&root, &dirs.index_path(&root))
            .map_err(|err| eprintln!("atlas: could not open vault at {}: {err}", root.display()))
            .ok();
        let opened = vault.is_some();
        let core = Arc::new_cyclic(|this| Self {
            vault: Mutex::new(vault),
            watcher: Mutex::new(None),
            changes: broadcast::channel(64).0,
            this: this.clone(),
            secrets: Secrets::new(dirs.data.join("secrets")),
            answering: Mutex::default(),
            dirs,
        });
        if opened {
            core.watch(&root);
        }
        core
    }

    /// Changes to notes on disk, for one window to forward to its UI.
    pub fn subscribe(&self) -> broadcast::Receiver<VaultChanged> {
        self.changes.subscribe()
    }

    /// The open vault's folder, if one is open.
    pub fn vault_root(&self) -> Option<PathBuf> {
        self.vault
            .lock()
            .ok()?
            .as_ref()
            .map(|v| v.root().to_path_buf())
    }

    fn with_vault<T>(&self, f: impl FnOnce(&mut Vault) -> Result<T>) -> Result<T> {
        let mut guard = self
            .vault
            .lock()
            .map_err(|_| AppError::Index("vault lock poisoned".into()))?;
        let vault = guard.as_mut().ok_or(AppError::VaultClosed)?;
        f(vault)
    }

    fn watch(&self, root: &std::path::Path) {
        let this = self.this.clone();
        let watching = crate::watcher::watch(root, move |changed| {
            if let Some(core) = this.upgrade() {
                core.on_disk_change(changed);
            }
        });
        // Swap outside the vault lock; dropping the old watcher stops it.
        let old = self
            .watcher
            .lock()
            .map(|mut guard| std::mem::replace(&mut *guard, watching));
        drop(old);
    }

    /// Applies files changed outside Atlas to the index and tells the windows.
    fn on_disk_change(&self, changed: &[PathBuf]) {
        let synced = self.with_vault(|vault| {
            // Events for a vault that was swapped out meanwhile are stale.
            let current: Vec<PathBuf> = changed
                .iter()
                .filter(|p| p.starts_with(vault.root()))
                .cloned()
                .collect();
            vault.sync_paths(&current)
        });
        match synced {
            // No window listening is fine: the send just has no receivers.
            Ok(paths) if !paths.is_empty() => drop(self.changes.send(VaultChanged { paths })),
            Ok(_) => {}
            Err(err) => eprintln!("atlas: could not sync changed files: {err}"),
        }
    }

    pub fn vault_info(&self) -> Result<VaultInfo> {
        self.with_vault(|v| v.info())
    }

    pub fn vault_tree(&self) -> Result<Vec<TreeNode>> {
        self.with_vault(|v| v.tree())
    }

    pub fn vault_reindex(&self) -> Result<VaultInfo> {
        self.with_vault(|v| {
            v.reindex()?;
            v.info()
        })
    }

    pub fn note_read(&self, path: &str) -> Result<Note> {
        self.with_vault(|v| v.read(path))
    }

    pub fn note_save(&self, path: &str, body: &str) -> Result<NoteSummary> {
        self.with_vault(|v| v.save(path, body))
    }

    pub fn note_create(&self, folder: &str, title: &str, kind: NoteKind) -> Result<NoteSummary> {
        self.with_vault(|v| v.create(folder, title, kind))
    }

    pub fn folder_create(&self, parent: &str, name: &str) -> Result<String> {
        self.with_vault(|v| v.create_folder(parent, name))
    }

    pub fn notes_recent(&self, limit: u32) -> Result<Vec<NoteSummary>> {
        self.with_vault(|v| v.recent(limit.min(MAX_LIMIT)))
    }

    pub fn notes_search(&self, query: &str, limit: u32) -> Result<Vec<SearchHit>> {
        if query.len() > MAX_QUERY {
            return Err(AppError::InvalidNote("search query too long".into()));
        }
        self.with_vault(|v| v.search(query, limit.min(MAX_LIMIT)))
    }

    pub fn entry_rename(&self, path: &str, new_name: &str) -> Result<String> {
        self.with_vault(|v| v.rename(path, new_name))
    }

    pub fn entry_move(&self, path: &str, to_folder: &str) -> Result<String> {
        self.with_vault(|v| v.move_entry(path, to_folder))
    }

    /// Moves a note or folder to the vault's trash (`.atlas/trash`); nothing is erased.
    pub fn entry_trash(&self, path: &str) -> Result<()> {
        self.with_vault(|v| v.trash(path))
    }

    /// Notes that link to the note at `path`.
    pub fn note_backlinks(&self, path: &str) -> Result<Vec<Backlink>> {
        self.with_vault(|v| v.backlinks(path))
    }

    /// The note a `[[link]]` points to, or `None` if no note matches yet.
    pub fn link_resolve(&self, target: &str) -> Result<Option<NoteSummary>> {
        if target.len() > MAX_QUERY {
            return Err(AppError::InvalidNote("link target too long".into()));
        }
        self.with_vault(|v| v.resolve_link(target))
    }

    /// Sets a note's kind and tags (tags are cleaned: no `#`, no duplicates).
    pub fn note_set_meta(
        &self,
        path: &str,
        kind: NoteKind,
        tags: &[String],
    ) -> Result<NoteSummary> {
        self.with_vault(|v| v.set_meta(path, kind, tags))
    }

    // ---- Tasks: checkbox lines in the notes of the Projects folder ----

    /// Every project (a note in `Projects`) with its tasks.
    pub fn projects_list(&self) -> Result<Vec<Project>> {
        self.with_vault(|v| {
            v.notes_in(PROJECTS_FOLDER)?
                .iter()
                .map(|summary| {
                    let note = v.read(&summary.path)?;
                    Ok(project_of(summary, &note.body))
                })
                .collect()
        })
    }

    /// The vault, or one folder of it, as a zip.
    pub fn vault_export(&self, folder: &str) -> Result<Vec<u8>> {
        self.with_vault(|v| crate::archive::export(v.root(), folder))
    }

    /// Unpacks a zip into `folder` of the vault, then re-reads the vault.
    pub fn vault_import(&self, folder: &str, zip: Vec<u8>) -> Result<crate::archive::ImportReport> {
        self.with_vault(|v| {
            let report = crate::archive::import(v.root(), folder, zip)?;
            v.reindex()?;
            Ok(report)
        })
    }

    /// Makes a new project note called `name`, creating the folder if needed.
    pub fn project_create(&self, name: &str) -> Result<Project> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > MAX_NAME {
            return Err(AppError::InvalidNote("a project needs a short name".into()));
        }
        self.with_vault(|v| {
            match v.create_folder("", PROJECTS_FOLDER) {
                Ok(_) | Err(AppError::AlreadyExists(_)) => {}
                Err(err) => return Err(err),
            }
            let summary = v.create(PROJECTS_FOLDER, name, NoteKind::Note)?;
            Ok(project_of(&summary, ""))
        })
    }

    /// Changes the task lines of a project note: `change` gets the body and
    /// returns the new one. Read, change and save happen under one lock.
    fn edit_project(
        &self,
        path: &str,
        change: impl FnOnce(&str) -> Result<String>,
    ) -> Result<Project> {
        let in_projects = path
            .strip_prefix(PROJECTS_FOLDER)
            .and_then(|rest| rest.strip_prefix('/'))
            .is_some_and(|name| name.ends_with(".md") && !name.contains('/'));
        if !in_projects {
            return Err(AppError::InvalidPath(format!("{path} is not a project")));
        }
        self.with_vault(|v| {
            let body = change(&v.read(path)?.body)?;
            let summary = v.save(path, &body)?;
            Ok(project_of(&summary, &body))
        })
    }

    pub fn task_add(&self, path: &str, text: &str) -> Result<Project> {
        self.edit_project(path, |body| tasks::add(body, text))
    }

    pub fn task_toggle(&self, path: &str, index: u32, title: &str) -> Result<Project> {
        self.edit_project(path, |body| tasks::toggle(body, index, title))
    }

    pub fn task_edit(&self, path: &str, index: u32, title: &str, text: &str) -> Result<Project> {
        self.edit_project(path, |body| tasks::edit(body, index, title, text))
    }

    pub fn task_remove(&self, path: &str, index: u32, title: &str) -> Result<Project> {
        self.edit_project(path, |body| tasks::remove(body, index, title))
    }

    pub fn settings_get(&self) -> Settings {
        crate::settings::load(&self.dirs.config)
    }

    /// Opens (or creates) the vault at `path`, or the default location when
    /// `path` is `None`, remembers the choice and watches the new folder.
    pub fn vault_open(&self, path: Option<&str>) -> Result<VaultInfo> {
        let root = match path {
            Some(p) => crate::settings::checked_vault_dir(p)?,
            None => self.dirs.default_vault.clone(),
        };
        // Open first, so a bad folder leaves the current vault untouched.
        let opened = Vault::open_with_index(&root, &self.dirs.index_path(&root))?;
        let info = opened.info()?;
        *self
            .vault
            .lock()
            .map_err(|_| AppError::Index("vault lock poisoned".into()))? = Some(opened);
        self.watch(&root);
        let mut settings = crate::settings::load(&self.dirs.config);
        settings.vault_path = path.map(|_| root.to_string_lossy().into_owned());
        crate::settings::save(&self.dirs.config, &settings)?;
        Ok(info)
    }

    /// Creates an empty board in `folder` ("" for the root); returns its path.
    pub fn board_create(&self, folder: &str, title: &str) -> Result<String> {
        self.with_vault(|v| v.create_board(folder, title))
    }

    /// Creates an empty board that belongs to the note at `note_path`; returns
    /// its path and the Markdown `src` of its picture.
    pub fn note_board_create(&self, note_path: &str, title: &str) -> Result<Capture> {
        self.with_vault(|v| v.create_note_board(note_path, title))
    }

    /// The sketch board beside a video note, made on first use; returns its path.
    pub fn note_sketch(&self, note_path: &str) -> Result<String> {
        self.with_vault(|v| v.note_sketch(note_path))
    }

    /// A board's scene (Excalidraw JSON).
    pub fn board_read(&self, path: &str) -> Result<String> {
        self.with_vault(|v| v.read_board(path))
    }

    /// Saves a board's scene and, when given, the SVG picture notes show.
    pub fn board_save(&self, path: &str, scene: &str, preview: Option<&str>) -> Result<()> {
        self.with_vault(|v| v.save_board(path, scene, preview))
    }

    // ---------------------------------------------------------------- sync

    /// The sync repository, where the token is kept, and whether a sync can run.
    pub async fn sync_status(&self) -> Result<SyncStatus> {
        let sync = crate::settings::load(&self.dirs.config).sync;
        let secrets = self.secrets.clone();
        let token = tokio::task::spawn_blocking(move || secrets.get(crate::sync::TOKEN_SECRET))
            .await
            .map_err(|err| AppError::Io(err.to_string()))??;
        let git = crate::sync::git_version();
        Ok(SyncStatus {
            ready: sync.repo.is_some() && token.is_some() && git.is_some(),
            repo: sync.repo,
            token: token.map(|(_, place)| place),
            git,
            last_synced: sync.last_synced,
        })
    }

    /// Chooses the repository to sync with, or stops syncing when `repo` is `None`.
    pub async fn sync_configure(&self, repo: Option<&str>) -> Result<SyncStatus> {
        let repo = repo.map(crate::sync::checked_repo).transpose()?;
        let mut settings = crate::settings::load(&self.dirs.config);
        settings.sync = crate::sync::SyncSettings {
            repo,
            last_synced: None,
        };
        crate::settings::save(&self.dirs.config, &settings)?;
        self.sync_status().await
    }

    /// Stores the GitHub token, or forgets it when `token` is `None`.
    pub async fn sync_set_token(&self, token: Option<&str>) -> Result<SyncStatus> {
        let token = token
            .map(crate::sync::checked_token)
            .transpose()?
            .map(str::to_string);
        let secrets = self.secrets.clone();
        tokio::task::spawn_blocking(move || match token {
            Some(token) => secrets.set(crate::sync::TOKEN_SECRET, &token).map(|_| ()),
            None => secrets.delete(crate::sync::TOKEN_SECRET),
        })
        .await
        .map_err(|err| AppError::Io(err.to_string()))??;
        self.sync_status().await
    }

    /// Commits this machine's changes, merges the remote's, pushes, and re-reads the vault.
    pub async fn sync_now(&self) -> Result<SyncReport> {
        let status = self.sync_status().await?;
        let (Some(repo), Some(_)) = (status.repo, status.token) else {
            return Err(AppError::InvalidNote(
                "set a repository and a token first".into(),
            ));
        };
        if status.git.is_none() {
            return Err(AppError::Io(
                "Git isn't installed. Install it from git-scm.com and try again.".into(),
            ));
        }
        let root = self.vault_root().ok_or(AppError::VaultClosed)?;
        let git_dir = crate::sync::git_dir(&self.dirs.data, &root);
        let secrets = self.secrets.clone();
        let url = format!("https://github.com/{repo}.git");
        let report = tokio::task::spawn_blocking(move || {
            let token = secrets
                .get(crate::sync::TOKEN_SECRET)?
                .map(|(token, _)| token);
            crate::sync::run(&root, &git_dir, &url, token.as_deref())
        })
        .await
        .map_err(|err| AppError::Io(err.to_string()))??;
        self.with_vault(Vault::reindex)?;
        let mut settings = crate::settings::load(&self.dirs.config);
        settings.sync.last_synced = Some(crate::sync::now_stamp());
        crate::settings::save(&self.dirs.config, &settings)?;
        Ok(report)
    }

    // ------------------------------------------------------------------ AI

    /// The AI settings, where the CLI and the key are, and whether it can answer.
    pub async fn ai_status(&self) -> Result<AiStatus> {
        let settings = crate::settings::load(&self.dirs.config).ai;
        let secrets = self.secrets.clone();
        // The keychain can block (an unlock prompt), so not on the async thread.
        let key = tokio::task::spawn_blocking(move || secrets.get(crate::ai::OPENROUTER_SECRET))
            .await
            .map_err(|err| AppError::Io(err.to_string()))??;
        let claude_path = crate::ai::find_claude();
        let ready = match settings.provider {
            AiProvider::ClaudeCode => claude_path.is_some(),
            AiProvider::OpenRouter => key.is_some() && settings.openrouter_model.is_some(),
        };
        Ok(AiStatus {
            settings,
            claude_path: claude_path.map(|p| p.to_string_lossy().into_owned()),
            openrouter_key: key.map(|(_, place)| place),
            ready,
        })
    }

    /// Saves the provider and model choice.
    pub async fn ai_configure(&self, ai: AiSettings) -> Result<AiStatus> {
        let mut settings = crate::settings::load(&self.dirs.config);
        settings.ai = ai.validated()?;
        crate::settings::save(&self.dirs.config, &settings)?;
        self.ai_status().await
    }

    /// Stores the OpenRouter key, or forgets it when `key` is `None`.
    pub async fn ai_set_key(&self, key: Option<&str>) -> Result<AiStatus> {
        let key = key
            .map(crate::ai::checked_key)
            .transpose()?
            .map(str::to_string);
        let secrets = self.secrets.clone();
        tokio::task::spawn_blocking(move || match key {
            Some(key) => secrets.set(crate::ai::OPENROUTER_SECRET, &key).map(|_| ()),
            None => secrets.delete(crate::ai::OPENROUTER_SECRET),
        })
        .await
        .map_err(|err| AppError::Io(err.to_string()))??;
        self.ai_status().await
    }

    /// The models OpenRouter offers (a public list; no key needed).
    pub async fn ai_models(&self) -> Result<Vec<AiModel>> {
        crate::ai::openrouter_models(crate::ai::OPENROUTER_URL).await
    }

    /// Asks the chosen provider for one short line, to show it works.
    pub async fn ai_test(&self) -> Result<String> {
        let prompt = Prompt {
            system: "You are checking that a connection works. Reply with one short, friendly sentence and nothing else.".into(),
            user: "Say hello to Atlas, a study notes app.".into(),
        };
        self.ai_complete(&prompt).await
    }

    /// Runs a note action on `markdown` (the note, or the part selected) and
    /// returns the proposal; the UI shows it for review before anything changes.
    pub async fn ai_note(
        &self,
        action: crate::ai::NoteAction,
        title: &str,
        markdown: &str,
    ) -> Result<String> {
        let prompt = crate::ai::note_prompt(action, title, markdown);
        let answer = self.ai_complete(&prompt).await?;
        let tidy = crate::ai::tidy_answer(action, &answer);
        if tidy.is_empty() {
            return Err(AppError::Ai("the model sent an empty answer".into()));
        }
        Ok(tidy)
    }

    /// Sends a prompt to the provider in settings.
    pub async fn ai_complete(&self, prompt: &Prompt) -> Result<String> {
        let provider = self.ai_provider().await?;
        crate::ai::complete(provider.route(), prompt).await
    }

    /// The provider in settings, with the CLI path or key it needs.
    async fn ai_provider(&self) -> Result<Provider> {
        let settings = crate::settings::load(&self.dirs.config).ai;
        match settings.provider {
            AiProvider::ClaudeCode => {
                let bin = crate::ai::find_claude().ok_or_else(|| {
                    AppError::Ai("Claude Code isn't installed (no `claude` command found)".into())
                })?;
                Ok(Provider::ClaudeCode {
                    bin,
                    model: settings.claude_model,
                })
            }
            AiProvider::OpenRouter => {
                let model = settings
                    .openrouter_model
                    .ok_or_else(|| AppError::Ai("pick an OpenRouter model in Settings".into()))?;
                let secrets = self.secrets.clone();
                let key =
                    tokio::task::spawn_blocking(move || secrets.get(crate::ai::OPENROUTER_SECRET))
                        .await
                        .map_err(|err| AppError::Io(err.to_string()))??
                        .ok_or_else(|| AppError::Ai("add an OpenRouter key in Settings".into()))?
                        .0;
                Ok(Provider::OpenRouter { key, model })
            }
        }
    }

    // ---------------------------------------------------------------- chats

    fn chats(&self) -> crate::chat::Store {
        crate::chat::Store::new(self.dirs.data.join("chats"))
    }

    /// Every AI chat, newest first.
    pub fn chat_list(&self) -> Result<Vec<crate::chat::ChatSummary>> {
        self.chats().list()
    }

    pub fn chat_get(&self, id: &str) -> Result<crate::chat::Chat> {
        self.chats().get(id)
    }

    pub fn chat_delete(&self, id: &str) -> Result<()> {
        self.chats().delete(id)
    }

    /// Asks something in a chat and reports as it goes through `report`:
    /// `start`, the answer piece by piece, then `done` with the saved chat
    /// (or `stopped`). Nothing is saved unless an answer comes, so a failed
    /// send leaves the chat as it was. A stopped answer keeps what came.
    /// An `Err` is for the caller to report.
    pub async fn chat_stream(
        &self,
        send: crate::chat::ChatSend,
        report: &(dyn Fn(crate::chat::ChatEvent) + Send + Sync),
    ) -> Result<()> {
        use crate::chat::{Chat, ChatEvent, ChatModel, ChatTurn};
        let pictures = crate::chat::checked_pictures(&send.images)?;
        let text = crate::chat::checked_message(&send.text, !pictures.is_empty())?;
        let model = crate::ai::checked_model(send.model)?;
        let note = match send.note.as_deref() {
            Some(path) => Some(self.note_read(path)?),
            None => None,
        };
        let store = self.chats();
        let mut chat = match send.id.as_deref() {
            Some(id) => store.get(id)?,
            None => Chat {
                id: crate::chat::new_id(),
                title: crate::chat::title_from(&text),
                updated_at: crate::chat::now(),
                model: None,
                note: None,
                turns: Vec::new(),
            },
        };
        let stop = self.start_answering(&chat.id)?;
        let _done = Answering(self, chat.id.clone());

        chat.turns.push(ChatTurn::user(text));
        let provider = self.ai_provider().await?.with_model(model);
        let system = note.as_ref().map_or_else(
            || crate::chat::SYSTEM.to_owned(),
            |n| crate::chat::system_with_note(&n.front.title, &n.body),
        );
        let sent = crate::chat::recent(&chat.turns, |turn| store.image_bytes(&chat.id, turn));
        let messages = store.messages(&chat.id, sent, &pictures)?;
        report(ChatEvent::Start {
            id: chat.id.clone(),
            title: chat.title.clone(),
        });
        let streamed = crate::ai::chat_stream(provider.route(), &system, &messages, &mut |piece| {
            report(ChatEvent::Delta {
                text: piece.to_owned(),
            });
            !stop.load(std::sync::atomic::Ordering::Relaxed)
        })
        .await?;
        if streamed.text.trim().is_empty() {
            report(ChatEvent::Stopped);
            return Ok(());
        }
        let index = chat.turns.len() - 1;
        chat.turns[index].images = store.save_images(&chat.id, index, &pictures)?;
        chat.turns.push(ChatTurn::assistant(streamed.text.trim()));
        chat.model = provider.model_id().map(|id| ChatModel {
            provider: provider.kind(),
            id: id.to_owned(),
        });
        chat.note = note.map(|n| crate::chat::ChatNote {
            path: n.summary.path,
            title: n.front.title,
        });
        chat.updated_at = crate::chat::now();
        store.save(&chat)?;
        report(ChatEvent::Done { chat });
        Ok(())
    }

    /// Marks chat `id` as answering; one answer at a time per chat.
    fn start_answering(&self, id: &str) -> Result<Arc<std::sync::atomic::AtomicBool>> {
        let mut answering = self
            .answering
            .lock()
            .map_err(|_| AppError::Ai("chat lock poisoned".into()))?;
        if answering.contains_key(id) {
            return Err(AppError::InvalidNote("this chat is still answering".into()));
        }
        let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
        answering.insert(id.to_owned(), stop.clone());
        Ok(stop)
    }

    /// Stops chat `id`'s answer where it is; `false` if none was running.
    pub fn chat_stop(&self, id: &str) -> bool {
        self.answering
            .lock()
            .ok()
            .and_then(|answering| answering.get(id).cloned())
            .is_some_and(|stop| {
                stop.store(true, std::sync::atomic::Ordering::Relaxed);
                true
            })
    }

    /// A picture sent in a chat, for showing it.
    pub fn chat_image(&self, id: &str, name: &str) -> Result<Vec<u8>> {
        self.chats().read_image(id, name)
    }

    /// Copies a chat into the vault as a note in `Chats/`, its pictures into
    /// the note's attachments, and returns the note.
    pub fn chat_save_note(&self, id: &str) -> Result<NoteSummary> {
        let store = self.chats();
        let chat = store.get(id)?;
        self.with_vault(|v| {
            match v.create_folder("", "Chats") {
                Ok(_) | Err(AppError::AlreadyExists(_)) => {}
                Err(err) => return Err(err),
            }
            let note = v.create("Chats", &chat.title, NoteKind::Note)?;
            let mut links = std::collections::HashMap::new();
            for name in chat.turns.iter().flat_map(|t| &t.images) {
                if let Ok(bytes) = store.read_image(id, name) {
                    links.insert(
                        name.clone(),
                        v.save_attachment(&note.path, name, &bytes)?.src,
                    );
                }
            }
            let body = crate::chat::to_markdown(&chat, |name| links.get(name).cloned());
            v.save(&note.path, &body)
        })
    }

    /// Recognises a YouTube link and looks up the video's title and channel.
    pub async fn video_lookup(&self, url: &str) -> Result<crate::youtube::VideoInfo> {
        if url.len() > 2_000 {
            return Err(AppError::InvalidNote("link too long".into()));
        }
        crate::youtube::lookup(url).await
    }

    /// Creates a note for studying the video at `url` in `folder`.
    pub fn video_note_create(&self, folder: &str, url: &str, title: &str) -> Result<NoteSummary> {
        let id = crate::youtube::video_id(url)
            .ok_or_else(|| AppError::InvalidNote("that isn't a YouTube link".into()))?;
        let title = if title.trim().is_empty() {
            format!("YouTube {id}")
        } else {
            title.to_owned()
        };
        self.with_vault(|v| v.create_video(folder, &title, &crate::youtube::watch_url(&id)))
    }

    pub fn ytdlp_status(&self) -> YtDlpStatus {
        YtDlpStatus {
            path: crate::transcript::find_ytdlp(&self.dirs.bin())
                .map(|p| p.to_string_lossy().into_owned()),
        }
    }

    /// Downloads the official yt-dlp release into Atlas's data folder.
    pub async fn ytdlp_install(&self) -> Result<YtDlpStatus> {
        let path = crate::transcript::install_ytdlp(&self.dirs.bin()).await?;
        Ok(YtDlpStatus {
            path: Some(path.to_string_lossy().into_owned()),
        })
    }

    /// The transcript of the YouTube video at `url`: from the cache, or fetched
    /// with yt-dlp (and cached). `refresh` skips the cache.
    pub async fn transcript_get(&self, url: &str, refresh: bool) -> Result<Transcript> {
        let video_id = crate::youtube::video_id(url)
            .ok_or_else(|| AppError::InvalidNote("that isn't a YouTube link".into()))?;
        if !refresh {
            if let Some(cached) = self.with_vault(|v| v.cached_transcript(&video_id))? {
                return Ok(cached);
            }
        }
        let ytdlp = crate::transcript::find_ytdlp(&self.dirs.bin())
            .ok_or_else(|| AppError::NotFound("yt-dlp".into()))?;
        // yt-dlp takes seconds; run it off the async threads, without holding the vault.
        let transcript =
            tokio::task::spawn_blocking(move || crate::transcript::fetch(&ytdlp, &video_id))
                .await
                .map_err(|e| AppError::Io(e.to_string()))??;
        self.with_vault(|v| v.cache_transcript(&transcript))?;
        Ok(transcript)
    }

    /// Saves a captured video frame beside the note at `note_path`.
    pub fn capture_save(
        &self,
        note_path: &str,
        image: &image::RgbaImage,
        seconds: f64,
    ) -> Result<Capture> {
        if !seconds.is_finite() {
            return Err(AppError::InvalidNote("bad time".into()));
        }
        self.with_vault(|v| v.save_capture(note_path, image, seconds))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn core_in(tmp: &std::path::Path) -> Arc<Core> {
        Core::start(Dirs {
            config: tmp.join("config"),
            data: tmp.join("data"),
            default_vault: tmp.join("vault"),
        })
    }

    #[test]
    fn opens_the_default_vault_and_validates_input() {
        let tmp = tempfile::tempdir().unwrap();
        let core = core_in(tmp.path());
        assert_eq!(core.vault_root(), Some(tmp.path().join("vault")));
        let long = "x".repeat(MAX_QUERY + 1);
        assert!(matches!(
            core.notes_search(&long, 10),
            Err(AppError::InvalidNote(_))
        ));
        assert!(matches!(
            core.link_resolve(&long),
            Err(AppError::InvalidNote(_))
        ));
        assert!(core.video_note_create("", "not a link", "").is_err());
    }

    #[test]
    fn the_index_lives_outside_the_vault_so_a_synced_vault_has_no_database() {
        let tmp = tempfile::tempdir().unwrap();
        let core = core_in(tmp.path());
        let root = core.vault_root().unwrap();
        // An index an older version left in the vault is removed on open.
        let old = root.join(".atlas").join("index.db");
        std::fs::write(&old, "old").unwrap();
        core.vault_open(Some(&root.to_string_lossy())).unwrap();
        assert!(!old.exists());
        assert!(core.dirs.index_path(&root).is_file());
        assert_ne!(
            core.dirs.index_path(&root),
            core.dirs.index_path(&tmp.path().join("other"))
        );
    }

    #[test]
    fn vault_open_switches_folders_and_remembers_the_choice() {
        let tmp = tempfile::tempdir().unwrap();
        let core = core_in(tmp.path());
        let other = tmp.path().join("other");
        core.vault_open(Some(&other.to_string_lossy())).unwrap();
        assert_eq!(core.vault_root(), Some(other.clone()));
        assert_eq!(
            core.settings_get().vault_path.as_deref(),
            Some(other.to_string_lossy().as_ref())
        );
        assert!(core.vault_open(Some("relative")).is_err());
        // A bad folder leaves the open vault as it was.
        assert_eq!(core.vault_root(), Some(other));
    }

    #[test]
    fn notes_changed_on_disk_reach_subscribers() {
        let tmp = tempfile::tempdir().unwrap();
        let core = core_in(tmp.path());
        let mut changes = core.subscribe();
        std::fs::write(tmp.path().join("vault/Outside.md"), "# Outside\n").unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
        loop {
            match changes.try_recv() {
                Ok(event) if event.paths.iter().any(|p| p == "Outside.md") => break,
                _ if std::time::Instant::now() > deadline => panic!("no change event"),
                _ => std::thread::sleep(std::time::Duration::from_millis(50)),
            }
        }
    }
}
