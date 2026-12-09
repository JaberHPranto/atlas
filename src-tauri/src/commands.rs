//! Every command the frontend can call. Each one validates its input (path
//! rules live in `vault::paths`) and returns `crate::error::Result`.

use std::sync::Mutex;

use tauri::{AppHandle, State};

use crate::error::{AppError, Result};
use crate::settings::Settings;
use crate::vault::index::{Backlink, NoteSummary, SearchHit};
use crate::vault::note::NoteKind;
use crate::vault::{Note, TreeNode, Vault, VaultInfo};

/// The open vault. `None` only if opening failed at startup.
pub struct AppState {
    pub vault: Mutex<Option<Vault>>,
    /// Keeps the file watcher alive; replaced when the vault moves.
    pub watcher: Mutex<Option<crate::watcher::VaultWatcher>>,
}

fn with_vault<T>(
    state: &State<'_, AppState>,
    f: impl FnOnce(&mut Vault) -> Result<T>,
) -> Result<T> {
    let mut guard = state
        .vault
        .lock()
        .map_err(|_| AppError::Index("vault lock poisoned".into()))?;
    let vault = guard.as_mut().ok_or(AppError::VaultClosed)?;
    f(vault)
}

/// Upper bound for list sizes requested by the UI.
const MAX_LIMIT: u32 = 200;

#[tauri::command]
#[specta::specta]
pub fn vault_info(state: State<'_, AppState>) -> Result<VaultInfo> {
    with_vault(&state, |v| v.info())
}

#[tauri::command]
#[specta::specta]
pub fn vault_tree(state: State<'_, AppState>) -> Result<Vec<TreeNode>> {
    with_vault(&state, |v| v.tree())
}

#[tauri::command]
#[specta::specta]
pub fn vault_reindex(state: State<'_, AppState>) -> Result<VaultInfo> {
    with_vault(&state, |v| {
        v.reindex()?;
        v.info()
    })
}

#[tauri::command]
#[specta::specta]
pub fn note_read(state: State<'_, AppState>, path: String) -> Result<Note> {
    with_vault(&state, |v| v.read(&path))
}

#[tauri::command]
#[specta::specta]
pub fn note_save(state: State<'_, AppState>, path: String, body: String) -> Result<NoteSummary> {
    with_vault(&state, |v| v.save(&path, &body))
}

#[tauri::command]
#[specta::specta]
pub fn note_create(
    state: State<'_, AppState>,
    folder: String,
    title: String,
    kind: NoteKind,
) -> Result<NoteSummary> {
    with_vault(&state, |v| v.create(&folder, &title, kind))
}

#[tauri::command]
#[specta::specta]
pub fn folder_create(state: State<'_, AppState>, parent: String, name: String) -> Result<String> {
    with_vault(&state, |v| v.create_folder(&parent, &name))
}

#[tauri::command]
#[specta::specta]
pub fn notes_recent(state: State<'_, AppState>, limit: u32) -> Result<Vec<NoteSummary>> {
    with_vault(&state, |v| v.recent(limit.min(MAX_LIMIT)))
}

#[tauri::command]
#[specta::specta]
pub fn notes_search(
    state: State<'_, AppState>,
    query: String,
    limit: u32,
) -> Result<Vec<SearchHit>> {
    if query.len() > 500 {
        return Err(AppError::InvalidNote("search query too long".into()));
    }
    with_vault(&state, |v| v.search(&query, limit.min(MAX_LIMIT)))
}

#[tauri::command]
#[specta::specta]
pub fn entry_rename(state: State<'_, AppState>, path: String, new_name: String) -> Result<String> {
    with_vault(&state, |v| v.rename(&path, &new_name))
}

#[tauri::command]
#[specta::specta]
pub fn entry_move(state: State<'_, AppState>, path: String, to_folder: String) -> Result<String> {
    with_vault(&state, |v| v.move_entry(&path, &to_folder))
}

/// Moves a note or folder to the vault's trash (`.atlas/trash`); nothing is erased.
#[tauri::command]
#[specta::specta]
pub fn entry_trash(state: State<'_, AppState>, path: String) -> Result<()> {
    with_vault(&state, |v| v.trash(&path))
}

/// Notes that link to the note at `path`.
#[tauri::command]
#[specta::specta]
pub fn note_backlinks(state: State<'_, AppState>, path: String) -> Result<Vec<Backlink>> {
    with_vault(&state, |v| v.backlinks(&path))
}

/// The note a `[[link]]` points to, or `None` if no note matches yet.
#[tauri::command]
#[specta::specta]
pub fn link_resolve(state: State<'_, AppState>, target: String) -> Result<Option<NoteSummary>> {
    if target.len() > 500 {
        return Err(AppError::InvalidNote("link target too long".into()));
    }
    with_vault(&state, |v| v.resolve_link(&target))
}

#[tauri::command]
#[specta::specta]
pub fn settings_get(app: AppHandle) -> Settings {
    crate::settings::load(&app)
}

/// Opens (or creates) the vault at `path`, or the default location when
/// `path` is `None`, remembers the choice and watches the new folder.
#[tauri::command]
#[specta::specta]
pub fn vault_open(
    app: AppHandle,
    state: State<'_, AppState>,
    path: Option<String>,
) -> Result<VaultInfo> {
    let root = match &path {
        Some(p) => crate::settings::checked_vault_dir(p)?,
        None => crate::default_vault_root(&app),
    };
    // Open first, so a bad folder leaves the current vault untouched.
    let opened = Vault::open(&root)?;
    let info = opened.info()?;
    *state
        .vault
        .lock()
        .map_err(|_| AppError::Index("vault lock poisoned".into()))? = Some(opened);
    // Swap the watcher outside the vault lock: the old one may be mid-event.
    let watching = crate::watcher::watch(&app, &root);
    let old = std::mem::replace(
        &mut *state
            .watcher
            .lock()
            .map_err(|_| AppError::Index("watcher lock poisoned".into()))?,
        watching,
    );
    drop(old);
    let mut settings = crate::settings::load(&app);
    settings.vault_path = path.map(|_| root.to_string_lossy().into_owned());
    crate::settings::save(&app, &settings)?;
    Ok(info)
}

/// Sets a note's kind and tags (tags are cleaned: no `#`, no duplicates).
#[tauri::command]
#[specta::specta]
pub fn note_set_meta(
    state: State<'_, AppState>,
    path: String,
    kind: NoteKind,
    tags: Vec<String>,
) -> Result<NoteSummary> {
    with_vault(&state, |v| v.set_meta(&path, kind, &tags))
}

/// Recognises a YouTube link and looks up the video's title and channel.
#[tauri::command]
#[specta::specta]
pub async fn video_lookup(url: String) -> Result<crate::youtube::VideoInfo> {
    if url.len() > 2_000 {
        return Err(AppError::InvalidNote("link too long".into()));
    }
    crate::youtube::lookup(&url).await
}

/// Creates a note for studying the video at `url` in `folder`.
#[tauri::command]
#[specta::specta]
pub fn video_note_create(
    state: State<'_, AppState>,
    folder: String,
    url: String,
    title: String,
) -> Result<NoteSummary> {
    let id = crate::youtube::video_id(&url)
        .ok_or_else(|| AppError::InvalidNote("that isn't a YouTube link".into()))?;
    let title = if title.trim().is_empty() {
        format!("YouTube {id}")
    } else {
        title
    };
    with_vault(&state, |v| {
        v.create_video(&folder, &title, &crate::youtube::watch_url(&id))
    })
}
