//! The Tauri commands: each one hands its arguments to the matching `Core`
//! method, which validates them. Only frame capture needs the window itself.

use std::sync::Arc;

use tauri::{AppHandle, State};

use crate::core::Core;
use crate::error::Result;
use crate::settings::Settings;
use crate::transcript::{Transcript, YtDlpStatus};
use crate::vault::index::{Backlink, NoteSummary, SearchHit};
use crate::vault::note::NoteKind;
use crate::vault::{Capture, Note, TreeNode, VaultInfo};

type Atlas<'a> = State<'a, Arc<Core>>;

#[tauri::command]
#[specta::specta]
pub fn vault_info(core: Atlas<'_>) -> Result<VaultInfo> {
    core.vault_info()
}

#[tauri::command]
#[specta::specta]
pub fn vault_tree(core: Atlas<'_>) -> Result<Vec<TreeNode>> {
    core.vault_tree()
}

#[tauri::command]
#[specta::specta]
pub fn vault_reindex(core: Atlas<'_>) -> Result<VaultInfo> {
    core.vault_reindex()
}

#[tauri::command]
#[specta::specta]
pub fn note_read(core: Atlas<'_>, path: String) -> Result<Note> {
    core.note_read(&path)
}

#[tauri::command]
#[specta::specta]
pub fn note_save(core: Atlas<'_>, path: String, body: String) -> Result<NoteSummary> {
    core.note_save(&path, &body)
}

#[tauri::command]
#[specta::specta]
pub fn note_create(
    core: Atlas<'_>,
    folder: String,
    title: String,
    kind: NoteKind,
) -> Result<NoteSummary> {
    core.note_create(&folder, &title, kind)
}

#[tauri::command]
#[specta::specta]
pub fn folder_create(core: Atlas<'_>, parent: String, name: String) -> Result<String> {
    core.folder_create(&parent, &name)
}

#[tauri::command]
#[specta::specta]
pub fn notes_recent(core: Atlas<'_>, limit: u32) -> Result<Vec<NoteSummary>> {
    core.notes_recent(limit)
}

#[tauri::command]
#[specta::specta]
pub fn notes_search(core: Atlas<'_>, query: String, limit: u32) -> Result<Vec<SearchHit>> {
    core.notes_search(&query, limit)
}

#[tauri::command]
#[specta::specta]
pub fn entry_rename(core: Atlas<'_>, path: String, new_name: String) -> Result<String> {
    core.entry_rename(&path, &new_name)
}

#[tauri::command]
#[specta::specta]
pub fn entry_move(core: Atlas<'_>, path: String, to_folder: String) -> Result<String> {
    core.entry_move(&path, &to_folder)
}

#[tauri::command]
#[specta::specta]
pub fn entry_trash(core: Atlas<'_>, path: String) -> Result<()> {
    core.entry_trash(&path)
}

#[tauri::command]
#[specta::specta]
pub fn note_backlinks(core: Atlas<'_>, path: String) -> Result<Vec<Backlink>> {
    core.note_backlinks(&path)
}

#[tauri::command]
#[specta::specta]
pub fn link_resolve(core: Atlas<'_>, target: String) -> Result<Option<NoteSummary>> {
    core.link_resolve(&target)
}

#[tauri::command]
#[specta::specta]
pub fn settings_get(core: Atlas<'_>) -> Settings {
    core.settings_get()
}

#[tauri::command]
#[specta::specta]
pub fn vault_open(app: AppHandle, core: Atlas<'_>, path: Option<String>) -> Result<VaultInfo> {
    let info = core.vault_open(path.as_deref())?;
    if let Some(root) = core.vault_root() {
        crate::allow_vault_files(&app, &root);
    }
    Ok(info)
}

#[tauri::command]
#[specta::specta]
pub fn note_set_meta(
    core: Atlas<'_>,
    path: String,
    kind: NoteKind,
    tags: Vec<String>,
) -> Result<NoteSummary> {
    core.note_set_meta(&path, kind, &tags)
}

/// Recognises a YouTube link and looks up the video's title and channel.
#[tauri::command]
#[specta::specta]
pub async fn video_lookup(core: Atlas<'_>, url: String) -> Result<crate::youtube::VideoInfo> {
    core.video_lookup(&url).await
}

#[tauri::command]
#[specta::specta]
pub fn video_note_create(
    core: Atlas<'_>,
    folder: String,
    url: String,
    title: String,
) -> Result<NoteSummary> {
    core.video_note_create(&folder, &url, &title)
}

#[tauri::command]
#[specta::specta]
pub fn ytdlp_status(core: Atlas<'_>) -> Result<YtDlpStatus> {
    Ok(core.ytdlp_status())
}

#[tauri::command]
#[specta::specta]
pub async fn ytdlp_install(core: Atlas<'_>) -> Result<YtDlpStatus> {
    core.ytdlp_install().await
}

#[tauri::command]
#[specta::specta]
pub async fn transcript_get(core: Atlas<'_>, url: String, refresh: bool) -> Result<Transcript> {
    core.transcript_get(&url, refresh).await
}

/// Captures the video frame under `rect` and saves it beside the note.
#[tauri::command]
#[specta::specta]
pub async fn frame_capture(
    window: tauri::WebviewWindow,
    core: Atlas<'_>,
    note_path: String,
    rect: crate::capture::CaptureRect,
    seconds: f64,
) -> Result<Capture> {
    let image = crate::capture::grab(&window, &rect).await?;
    core.capture_save(&note_path, &image, seconds)
}
