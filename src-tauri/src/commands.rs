//! Every command the frontend can call. Each one validates its input (path
//! rules live in `vault::paths`) and returns `crate::error::Result`.

use std::sync::Mutex;

use tauri::{AppHandle, State};

use crate::error::{AppError, Result};
use crate::settings::Settings;
use crate::transcript::{Transcript, YtDlpStatus};
use crate::vault::index::{Backlink, NoteSummary, SearchHit};
use crate::vault::note::NoteKind;
use crate::vault::{Note, TreeNode, Vault, VaultInfo};

/// The open vault. `None` only if opening failed at startup.
pub struct AppState {
    pub vault: Mutex<Option<Vault>>,
    /// Keeps the file watcher alive; replaced when the vault moves.
    pub watcher: Mutex<Option<crate::watcher::VaultWatcher>>,
    /// Local proxy for playing videos without YouTube's player (Linux).
    pub streams: Option<crate::stream::StreamProxy>,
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
    crate::allow_vault_files(&app, &root);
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

/// Where Atlas keeps tools it downloads (yt-dlp).
fn bin_dir(app: &AppHandle) -> Result<std::path::PathBuf> {
    use tauri::Manager;
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("bin"))
        .map_err(|e| AppError::Io(e.to_string()))
}

#[tauri::command]
#[specta::specta]
pub fn ytdlp_status(app: AppHandle) -> Result<YtDlpStatus> {
    let path = crate::transcript::find_ytdlp(&bin_dir(&app)?);
    Ok(YtDlpStatus {
        path: path.map(|p| p.to_string_lossy().into_owned()),
    })
}

/// Downloads the official yt-dlp release into Atlas's data folder.
#[tauri::command]
#[specta::specta]
pub async fn ytdlp_install(app: AppHandle) -> Result<YtDlpStatus> {
    let path = crate::transcript::install_ytdlp(&bin_dir(&app)?).await?;
    Ok(YtDlpStatus {
        path: Some(path.to_string_lossy().into_owned()),
    })
}

/// The transcript of the YouTube video at `url`: from the cache, or fetched
/// with yt-dlp (and cached). `refresh` skips the cache.
#[tauri::command]
#[specta::specta]
pub async fn transcript_get(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    refresh: bool,
) -> Result<Transcript> {
    let video_id = crate::youtube::video_id(&url)
        .ok_or_else(|| AppError::InvalidNote("that isn't a YouTube link".into()))?;
    if !refresh {
        if let Some(cached) = with_vault(&state, |v| v.cached_transcript(&video_id))? {
            return Ok(cached);
        }
    }
    let ytdlp = crate::transcript::find_ytdlp(&bin_dir(&app)?)
        .ok_or_else(|| AppError::NotFound("yt-dlp".into()))?;
    // yt-dlp takes seconds; run it off the async threads, without holding the vault.
    let id = video_id.clone();
    let transcript =
        tauri::async_runtime::spawn_blocking(move || crate::transcript::fetch(&ytdlp, &id))
            .await
            .map_err(|e| AppError::Io(e.to_string()))??;
    with_vault(&state, |v| v.cache_transcript(&transcript))?;
    Ok(transcript)
}

/// Captures the video frame under `rect` and saves it beside the note.
#[tauri::command]
#[specta::specta]
pub async fn frame_capture(
    window: tauri::WebviewWindow,
    state: State<'_, AppState>,
    note_path: String,
    rect: crate::capture::CaptureRect,
    seconds: f64,
) -> Result<crate::vault::Capture> {
    if !seconds.is_finite() {
        return Err(AppError::InvalidNote("bad time".into()));
    }
    let image = crate::capture::grab(&window, &rect).await?;
    with_vault(&state, |v| v.save_capture(&note_path, &image, seconds))
}

/// Direct streams for the YouTube video at `url`, served from a local proxy.
/// Used where YouTube's own player won't play (WebKitGTK on Linux).
#[tauri::command]
#[specta::specta]
pub async fn video_streams(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
) -> Result<crate::stream::VideoStreams> {
    let video_id = crate::youtube::video_id(&url)
        .ok_or_else(|| AppError::InvalidNote("that isn't a YouTube link".into()))?;
    let proxy = state
        .streams
        .as_ref()
        .ok_or_else(|| AppError::Io("the video player couldn't start".into()))?;
    let ytdlp = crate::transcript::find_ytdlp(&bin_dir(&app)?)
        .ok_or_else(|| AppError::NotFound("yt-dlp".into()))?;
    let picked = tauri::async_runtime::spawn_blocking(move || {
        crate::stream::find_streams(&ytdlp, &video_id)
    })
    .await
    .map_err(|e| AppError::Io(e.to_string()))??;
    Ok(crate::stream::VideoStreams {
        video: proxy.register(picked.video),
        audio: picked.audio.map(|a| proxy.register(a)),
        height: picked.height,
    })
}

/// Saves a frame the app drew itself (its own player, PNG as base64) beside
/// the note. Used where the page can read the video's pixels directly.
#[tauri::command]
#[specta::specta]
pub fn frame_save(
    state: State<'_, AppState>,
    note_path: String,
    png_base64: String,
    seconds: f64,
) -> Result<crate::vault::Capture> {
    use base64::Engine as _;
    if !seconds.is_finite() {
        return Err(AppError::InvalidNote("bad time".into()));
    }
    // 40 MB of base64 is far beyond any real frame; refuse anything bigger.
    if png_base64.len() > 40_000_000 {
        return Err(AppError::InvalidNote("that frame is too large".into()));
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(png_base64.trim())
        .map_err(|_| AppError::InvalidNote("that frame isn't valid image data".into()))?;
    let image = image::load_from_memory_with_format(&bytes, image::ImageFormat::Png)
        .map_err(|_| AppError::InvalidNote("that frame isn't a PNG".into()))?
        .to_rgba8();
    with_vault(&state, |v| v.save_capture(&note_path, &image, seconds))
}
