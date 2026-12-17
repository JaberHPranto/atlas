//! The local server: serves the UI and the API on `127.0.0.1:4317` to Atlas's
//! Chrome window, and nothing else.
//!
//! Every route checks, in order:
//! 1. `Host` is Atlas's own address (blocks DNS rebinding: a website that
//!    points its own name at this machine).
//! 2. `Origin`, when sent, is Atlas's own (blocks other sites in the browser
//!    calling the API).
//! 3. API routes carry the session cookie, set by `/login?token=…` with the
//!    token made at start-up (blocks other programs and pages that can reach
//!    the port but never saw the token).

use std::convert::Infallible;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, Path, Query, Request, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::middleware::{self, Next};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Redirect, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::Value;
use tokio_stream::wrappers::errors::BroadcastStreamRecvError;
use tokio_stream::wrappers::BroadcastStream;
use tokio_stream::{Stream, StreamExt};

use crate::core::Core;
use crate::error::{AppError, Result};

/// Fixed, because the UI keeps its preferences in `localStorage`, which
/// belongs to the exact origin (host and port).
pub const PORT: u16 = 4317;
/// The address the window opens; the only origin the server trusts.
pub const ORIGIN: &str = "http://127.0.0.1:4317";
const HOSTS: [&str; 2] = ["127.0.0.1:4317", "localhost:4317"];
const COOKIE: &str = "atlas_session";
/// With no window open for this long, a launcher-started server exits.
const IDLE_EXIT: Duration = Duration::from_secs(60);
/// Big enough for a full-HD frame sent as base64 PNG.
const MAX_BODY: usize = 48 * 1024 * 1024;
/// A zip to import may be larger than an ordinary request.
const IMPORT_BODY: usize = 512 * 1024 * 1024;

/// Vault files are data, never pages: an SVG opened on its own must not run
/// scripts with Atlas's origin.
const FILE_CSP: &str =
    "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:";

/// The pages the browser loads, carried over from the old desktop app's rules:
/// YouTube frames and thumbnails, nothing else from the outside. No `eval`:
/// Excalidraw then embeds whole fonts in board pictures instead of subsets,
/// and its CDN fallback for fonts is blocked (they're served locally).
const CSP: &str = "default-src 'self'; img-src 'self' data: blob: https://i.ytimg.com; \
    style-src 'self' 'unsafe-inline'; font-src 'self' data:; \
    frame-src https://www.youtube-nocookie.com https://www.youtube.com; connect-src 'self'";

/// The built UI (`pnpm build` → `dist/`), inside the binary.
#[derive(rust_embed::RustEmbed)]
#[folder = "../dist"]
#[allow_missing = true]
struct Ui;

pub struct Server {
    core: Arc<Core>,
    token: String,
    /// Open windows (event streams), and when the last one closed.
    windows: AtomicUsize,
    last_window: Mutex<Instant>,
    /// True while the Chrome that Atlas started is running (see `launch`).
    /// Its window can lose its event stream for a while (sleep, Chrome
    /// discarding a hidden page) without being closed, so the server stays up.
    browser_running: Arc<AtomicBool>,
}

impl Server {
    pub fn new(core: Arc<Core>, token: String) -> Arc<Self> {
        Arc::new(Self {
            core,
            token,
            windows: AtomicUsize::new(0),
            last_window: Mutex::new(Instant::now()),
            browser_running: Arc::new(AtomicBool::new(false)),
        })
    }

    /// Set to false when the Chrome process Atlas started exits.
    pub fn browser_running(&self) -> Arc<AtomicBool> {
        self.browser_running.clone()
    }

    /// True once Atlas's Chrome has exited and no window has been open for
    /// `IDLE_EXIT`.
    fn idle(&self) -> bool {
        !self.browser_running.load(Ordering::SeqCst)
            && self.windows.load(Ordering::SeqCst) == 0
            && self
                .last_window
                .lock()
                .map(|at| at.elapsed() >= IDLE_EXIT)
                .unwrap_or(false)
    }
}

/// A random session token: 32 bytes from the OS, as hex.
pub fn new_token() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("the OS random source failed");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Serves until the process ends, or, with `exit_when_idle`, until no window
/// has been open for a minute.
pub async fn serve(
    server: Arc<Server>,
    listener: tokio::net::TcpListener,
    exit_when_idle: bool,
) -> std::io::Result<()> {
    let watch = server.clone();
    let idle = async move {
        if !exit_when_idle {
            return std::future::pending().await;
        }
        loop {
            tokio::time::sleep(Duration::from_secs(5)).await;
            if watch.idle() {
                return;
            }
        }
    };
    axum::serve(listener, router(server))
        .with_graceful_shutdown(idle)
        .await
}

pub fn router(server: Arc<Server>) -> Router {
    let api = Router::new()
        .route("/events", get(events))
        .route("/files", get(file))
        .route("/chat-image", get(chat_image))
        .route("/chat-stream", post(chat_stream))
        .route("/export", get(export))
        .route(
            "/import",
            post(import).layer(DefaultBodyLimit::max(IMPORT_BODY)),
        )
        .route("/{command}", post(call))
        .route_layer(middleware::from_fn_with_state(
            server.clone(),
            require_session,
        ));
    Router::new()
        .route(
            "/api/health",
            get(|| async { Json(serde_json::json!({ "app": "atlas" })) }),
        )
        .route("/login", get(login))
        .nest("/api", api)
        .fallback(get(asset))
        .layer(DefaultBodyLimit::max(MAX_BODY))
        .layer(middleware::from_fn(check_host_and_origin))
        .with_state(server)
}

async fn check_host_and_origin(request: Request, next: Next) -> Response {
    let headers = request.headers();
    let host_ok = headers
        .get(header::HOST)
        .and_then(|h| h.to_str().ok())
        .is_some_and(|h| HOSTS.contains(&h));
    let origin_ok = headers.get(header::ORIGIN).is_none_or(|o| {
        o.to_str()
            .is_ok_and(|o| HOSTS.iter().any(|h| o == format!("http://{h}")))
    });
    if host_ok && origin_ok {
        next.run(request).await
    } else {
        StatusCode::FORBIDDEN.into_response()
    }
}

async fn require_session(
    State(server): State<Arc<Server>>,
    request: Request,
    next: Next,
) -> Response {
    if session_of(request.headers()).is_some_and(|t| same(t, &server.token)) {
        next.run(request).await
    } else {
        StatusCode::UNAUTHORIZED.into_response()
    }
}

fn session_of(headers: &HeaderMap) -> Option<&str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .find_map(|pair| pair.trim().strip_prefix(COOKIE)?.strip_prefix('='))
}

/// Compares in time that doesn't depend on where the strings differ.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && a.bytes()
            .zip(b.bytes())
            .fold(0, |acc, (x, y)| acc | (x ^ y))
            == 0
}

#[derive(Deserialize)]
struct Login {
    token: String,
}

/// The launcher opens `/login?token=…`; a matching token sets the session
/// cookie and goes to the app, so the token leaves the address bar at once.
async fn login(State(server): State<Arc<Server>>, Query(login): Query<Login>) -> Response {
    if !same(&login.token, &server.token) {
        return (StatusCode::UNAUTHORIZED, "Open Atlas from its launcher.").into_response();
    }
    let cookie = format!(
        "{COOKIE}={}; HttpOnly; SameSite=Strict; Path=/",
        server.token
    );
    let mut response = Redirect::to("/").into_response();
    if let Ok(value) = HeaderValue::from_str(&cookie) {
        response.headers_mut().insert(header::SET_COOKIE, value);
    }
    response
}

/// `POST /api/<command>` with the arguments as a JSON object.
async fn call(
    State(server): State<Arc<Server>>,
    Path(command): Path<String>,
    body: Bytes,
) -> Response {
    let args = if body.is_empty() {
        Ok(Value::Object(serde_json::Map::new()))
    } else {
        serde_json::from_slice(&body).map_err(|e| bad_request(&e))
    };
    match args {
        Ok(args) => match dispatch(&server.core, &command, args).await {
            Ok(value) => Json(value).into_response(),
            Err(err) => error_response(err),
        },
        Err(err) => error_response(err),
    }
}

fn error_response(err: AppError) -> Response {
    let status = match err {
        AppError::NotFound(_) => StatusCode::NOT_FOUND,
        AppError::InvalidPath(_) | AppError::InvalidNote(_) => StatusCode::BAD_REQUEST,
        AppError::AlreadyExists(_) | AppError::VaultClosed => StatusCode::CONFLICT,
        AppError::Io(_) | AppError::Index(_) => StatusCode::INTERNAL_SERVER_ERROR,
        AppError::Ai(_) => StatusCode::BAD_GATEWAY,
    };
    (status, Json(err)).into_response()
}

fn bad_request(err: &impl std::fmt::Display) -> AppError {
    AppError::InvalidNote(format!("bad request: {err}"))
}

fn parse<T: DeserializeOwned>(args: Value) -> Result<T> {
    serde_json::from_value(args).map_err(|e| bad_request(&e))
}

fn to_json<T: serde::Serialize>(value: T) -> Result<Value> {
    serde_json::to_value(value).map_err(|e| AppError::Io(e.to_string()))
}

/// Runs one command. Argument names match the UI's (camelCase); `Core`
/// validates their values.
async fn dispatch(core: &Core, command: &str, args: Value) -> Result<Value> {
    #[derive(Deserialize)]
    struct PathArg {
        path: String,
    }
    #[derive(Deserialize)]
    struct Limit {
        limit: u32,
    }
    #[derive(Deserialize)]
    struct Save {
        path: String,
        body: String,
    }
    #[derive(Deserialize)]
    struct Create {
        folder: String,
        title: String,
        kind: crate::vault::note::NoteKind,
    }
    #[derive(Deserialize)]
    struct Folder {
        parent: String,
        name: String,
    }
    #[derive(Deserialize)]
    struct Search {
        query: String,
        limit: u32,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Rename {
        path: String,
        new_name: String,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Move {
        path: String,
        to_folder: String,
    }
    #[derive(Deserialize)]
    struct Target {
        target: String,
    }
    #[derive(Deserialize)]
    struct Open {
        path: Option<String>,
    }
    #[derive(Deserialize)]
    struct Meta {
        path: String,
        kind: crate::vault::note::NoteKind,
        tags: Vec<String>,
    }
    #[derive(Deserialize)]
    struct Url {
        url: String,
    }
    #[derive(Deserialize)]
    struct ChatId {
        id: String,
    }
    #[derive(Deserialize)]
    struct VideoNote {
        folder: String,
        url: String,
        title: String,
    }
    #[derive(Deserialize)]
    struct TranscriptArgs {
        url: String,
        refresh: bool,
    }
    #[derive(Deserialize)]
    struct NewBoard {
        folder: String,
        title: String,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct NoteBoard {
        note_path: String,
        title: String,
    }
    #[derive(Deserialize)]
    struct SaveBoard {
        path: String,
        scene: String,
        preview: Option<String>,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Frame {
        note_path: String,
        png_base64: String,
        seconds: f64,
    }

    match command {
        "vault_info" => to_json(core.vault_info()?),
        "vault_tree" => to_json(core.vault_tree()?),
        "vault_reindex" => to_json(core.vault_reindex()?),
        "vault_open" => to_json(core.vault_open(parse::<Open>(args)?.path.as_deref())?),
        "vault_pick_folder" => to_json(pick_folder().await?),
        "note_read" => to_json(core.note_read(&parse::<PathArg>(args)?.path)?),
        "note_save" => {
            let a: Save = parse(args)?;
            to_json(core.note_save(&a.path, &a.body)?)
        }
        "note_create" => {
            let a: Create = parse(args)?;
            to_json(core.note_create(&a.folder, &a.title, a.kind)?)
        }
        "folder_create" => {
            let a: Folder = parse(args)?;
            to_json(core.folder_create(&a.parent, &a.name)?)
        }
        "notes_recent" => to_json(core.notes_recent(parse::<Limit>(args)?.limit)?),
        "notes_search" => {
            let a: Search = parse(args)?;
            to_json(core.notes_search(&a.query, a.limit)?)
        }
        "entry_rename" => {
            let a: Rename = parse(args)?;
            to_json(core.entry_rename(&a.path, &a.new_name)?)
        }
        "entry_move" => {
            let a: Move = parse(args)?;
            to_json(core.entry_move(&a.path, &a.to_folder)?)
        }
        "entry_trash" => to_json(core.entry_trash(&parse::<PathArg>(args)?.path)?),
        "note_backlinks" => to_json(core.note_backlinks(&parse::<PathArg>(args)?.path)?),
        "link_resolve" => to_json(core.link_resolve(&parse::<Target>(args)?.target)?),
        "note_set_meta" => {
            let a: Meta = parse(args)?;
            to_json(core.note_set_meta(&a.path, a.kind, &a.tags)?)
        }
        "settings_get" => to_json(core.settings_get()),
        "ai_status" => to_json(core.ai_status().await?),
        "ai_configure" => {
            #[derive(Deserialize)]
            struct Configure {
                ai: crate::ai::AiSettings,
            }
            to_json(core.ai_configure(parse::<Configure>(args)?.ai).await?)
        }
        "ai_set_key" => {
            #[derive(Deserialize)]
            struct Key {
                key: Option<String>,
            }
            to_json(core.ai_set_key(parse::<Key>(args)?.key.as_deref()).await?)
        }
        "sync_status" => to_json(core.sync_status().await?),
        "sync_configure" => {
            #[derive(Deserialize)]
            struct Repo {
                repo: Option<String>,
            }
            to_json(
                core.sync_configure(parse::<Repo>(args)?.repo.as_deref())
                    .await?,
            )
        }
        "sync_set_token" => {
            #[derive(Deserialize)]
            struct Token {
                token: Option<String>,
            }
            to_json(
                core.sync_set_token(parse::<Token>(args)?.token.as_deref())
                    .await?,
            )
        }
        "sync_now" => to_json(core.sync_now().await?),
        "projects_list" => to_json(core.projects_list()?),
        "project_create" => {
            #[derive(Deserialize)]
            struct Name {
                name: String,
            }
            to_json(core.project_create(&parse::<Name>(args)?.name)?)
        }
        "task_add" => {
            #[derive(Deserialize)]
            struct Add {
                path: String,
                text: String,
            }
            let a: Add = parse(args)?;
            to_json(core.task_add(&a.path, &a.text)?)
        }
        "task_toggle" | "task_remove" => {
            #[derive(Deserialize)]
            struct Pick {
                path: String,
                index: u32,
                title: String,
            }
            let a: Pick = parse(args)?;
            to_json(if command == "task_toggle" {
                core.task_toggle(&a.path, a.index, &a.title)?
            } else {
                core.task_remove(&a.path, a.index, &a.title)?
            })
        }
        "task_edit" => {
            #[derive(Deserialize)]
            struct Edit {
                path: String,
                index: u32,
                title: String,
                text: String,
            }
            let a: Edit = parse(args)?;
            to_json(core.task_edit(&a.path, a.index, &a.title, &a.text)?)
        }
        "ai_models" => to_json(core.ai_models().await?),
        "ai_test" => to_json(core.ai_test().await?),
        "ai_note" => {
            #[derive(Deserialize)]
            struct NoteArgs {
                action: crate::ai::NoteAction,
                title: String,
                markdown: String,
            }
            let a: NoteArgs = parse(args)?;
            to_json(core.ai_note(a.action, &a.title, &a.markdown).await?)
        }
        "chat_list" => to_json(core.chat_list()?),
        "chat_get" => to_json(core.chat_get(&parse::<ChatId>(args)?.id)?),
        "chat_delete" => to_json(core.chat_delete(&parse::<ChatId>(args)?.id)?),
        "chat_save_note" => to_json(core.chat_save_note(&parse::<ChatId>(args)?.id)?),
        "chat_stop" => to_json(core.chat_stop(&parse::<ChatId>(args)?.id)),
        "video_lookup" => to_json(core.video_lookup(&parse::<Url>(args)?.url).await?),
        "video_note_create" => {
            let a: VideoNote = parse(args)?;
            to_json(core.video_note_create(&a.folder, &a.url, &a.title)?)
        }
        "ytdlp_status" => to_json(core.ytdlp_status()),
        "ytdlp_install" => to_json(core.ytdlp_install().await?),
        "transcript_get" => {
            let a: TranscriptArgs = parse(args)?;
            to_json(core.transcript_get(&a.url, a.refresh).await?)
        }
        "frame_save" => {
            let a: Frame = parse(args)?;
            let image = crate::capture::decode_png(&a.png_base64)?;
            to_json(core.capture_save(&a.note_path, &image, a.seconds)?)
        }
        "board_create" => {
            let a: NewBoard = parse(args)?;
            to_json(core.board_create(&a.folder, &a.title)?)
        }
        "note_board_create" => {
            let a: NoteBoard = parse(args)?;
            to_json(core.note_board_create(&a.note_path, &a.title)?)
        }
        "note_sketch" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Sketch {
                note_path: String,
            }
            to_json(core.note_sketch(&parse::<Sketch>(args)?.note_path)?)
        }
        "board_read" => to_json(core.board_read(&parse::<PathArg>(args)?.path)?),
        "board_save" => {
            let a: SaveBoard = parse(args)?;
            to_json(core.board_save(&a.path, &a.scene, a.preview.as_deref())?)
        }
        _ => Err(AppError::NotFound(format!("command {command}"))),
    }
}

/// Asks the desktop for a folder (the portal on Linux, the system dialog on
/// Windows). `None` when cancelled.
async fn pick_folder() -> Result<Option<String>> {
    let picked = rfd::AsyncFileDialog::new()
        .set_title("Choose your Atlas vault folder")
        .pick_folder()
        .await;
    Ok(picked.map(|f| f.path().to_string_lossy().into_owned()))
}

/// Counts an open window for as long as its event stream lives.
struct WindowGuard(Arc<Server>);

impl WindowGuard {
    fn new(server: Arc<Server>) -> Self {
        server.windows.fetch_add(1, Ordering::SeqCst);
        Self(server)
    }
}

impl Drop for WindowGuard {
    fn drop(&mut self) {
        self.0.windows.fetch_sub(1, Ordering::SeqCst);
        if let Ok(mut at) = self.0.last_window.lock() {
            *at = Instant::now();
        }
    }
}

/// `GET /api/events`: notes changed on disk, as Server-Sent Events. A
/// `resync` event means some were missed and the UI should refetch.
async fn events(
    State(server): State<Arc<Server>>,
) -> Sse<impl Stream<Item = std::result::Result<Event, Infallible>>> {
    let guard = WindowGuard::new(server.clone());
    let stream = BroadcastStream::new(server.core.subscribe()).map(move |message| {
        let _window = &guard;
        Ok(match message {
            Ok(change) => Event::default()
                .event("vaultChanged")
                .json_data(change)
                .unwrap_or_else(|_| Event::default().event("resync")),
            Err(BroadcastStreamRecvError::Lagged(_)) => Event::default().event("resync"),
        })
    });
    Sse::new(stream).keep_alive(KeepAlive::default())
}

#[derive(Deserialize)]
struct FileQuery {
    path: String,
}

/// `GET /api/files?path=<absolute path>`: a file inside the open vault
/// (captures, pasted images). Anything outside it is refused.
async fn file(State(server): State<Arc<Server>>, Query(query): Query<FileQuery>) -> Response {
    let Some(path) = inside_vault(&server.core, &query.path) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    match tokio::fs::read(&path).await {
        Ok(bytes) => {
            let mime = mime_guess::from_path(&path).first_or_octet_stream();
            (
                [
                    (header::CONTENT_TYPE, mime.essence_str().to_owned()),
                    (header::CACHE_CONTROL, "no-cache".to_owned()),
                    (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_owned()),
                    (header::CONTENT_SECURITY_POLICY, FILE_CSP.to_owned()),
                ],
                bytes,
            )
                .into_response()
        }
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

/// `POST /api/chat-stream`: asks something in a chat and streams what
/// happens as server-sent events (see `ChatEvent`). The answer runs on its
/// own task, so closing the page doesn't lose it: it still finishes and is
/// saved; only `chat_stop` cuts it short.
async fn chat_stream(
    State(server): State<Arc<Server>>,
    Json(send): Json<crate::chat::ChatSend>,
) -> Sse<impl Stream<Item = std::result::Result<Event, Infallible>>> {
    let (tx, rx) = tokio::sync::mpsc::unbounded_channel::<crate::chat::ChatEvent>();
    let core = server.core.clone();
    tokio::spawn(async move {
        let report = move |event| {
            // The page may be gone; the answer goes on and is saved anyway.
            let _ = tx.send(event);
        };
        if let Err(error) = core.chat_stream(send, &report).await {
            report(crate::chat::ChatEvent::Error { error });
        }
    });
    let stream = tokio_stream::wrappers::UnboundedReceiverStream::new(rx).map(|event| {
        Ok(Event::default()
            .json_data(event)
            .unwrap_or_else(|_| Event::default().data("{}")))
    });
    Sse::new(stream).keep_alive(KeepAlive::default())
}

#[derive(Deserialize)]
struct ChatImageQuery {
    chat: String,
    name: String,
}

/// `GET /api/chat-image?chat=<id>&name=<file>`: a picture sent in a chat.
/// Both parts are checked against the names Atlas makes.
async fn chat_image(
    State(server): State<Arc<Server>>,
    Query(query): Query<ChatImageQuery>,
) -> Response {
    match server.core.chat_image(&query.chat, &query.name) {
        Ok(bytes) => {
            let mime = mime_guess::from_path(&query.name).first_or_octet_stream();
            (
                [
                    (header::CONTENT_TYPE, mime.essence_str().to_owned()),
                    (header::CACHE_CONTROL, "private, max-age=86400".to_owned()),
                    (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_owned()),
                    (header::CONTENT_SECURITY_POLICY, FILE_CSP.to_owned()),
                ],
                bytes,
            )
                .into_response()
        }
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

#[derive(Deserialize)]
struct FolderQuery {
    #[serde(default)]
    folder: String,
}

/// `GET /api/export?folder=` sends the vault (or one folder) as a zip download.
async fn export(State(server): State<Arc<Server>>, Query(query): Query<FolderQuery>) -> Response {
    let core = server.core.clone();
    let folder = query.folder.clone();
    let zipped = tokio::task::spawn_blocking(move || core.vault_export(&folder)).await;
    match zipped {
        Ok(Ok(bytes)) => {
            let name = query
                .folder
                .rsplit('/')
                .next()
                .filter(|n| !n.is_empty())
                .unwrap_or("Atlas");
            let safe: String = name
                .chars()
                .filter(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '_'))
                .collect();
            (
                [
                    (header::CONTENT_TYPE, "application/zip".to_owned()),
                    (
                        header::CONTENT_DISPOSITION,
                        format!("attachment; filename=\"{safe}.zip\""),
                    ),
                    (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_owned()),
                ],
                bytes,
            )
                .into_response()
        }
        Ok(Err(err)) => error_response(err),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

/// `POST /api/import?folder=` takes a zip as the request body and unpacks it.
async fn import(
    State(server): State<Arc<Server>>,
    Query(query): Query<FolderQuery>,
    body: axum::body::Bytes,
) -> Response {
    let core = server.core.clone();
    let done =
        tokio::task::spawn_blocking(move || core.vault_import(&query.folder, body.to_vec())).await;
    match done {
        Ok(Ok(report)) => match to_json(report) {
            Ok(value) => Json(value).into_response(),
            Err(err) => error_response(err),
        },
        Ok(Err(err)) => error_response(err),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

/// The real path of `path` if it is a file inside the open vault.
fn inside_vault(core: &Core, path: &str) -> Option<PathBuf> {
    let root = core.vault_root()?.canonicalize().ok()?;
    let real = PathBuf::from(path).canonicalize().ok()?;
    (real.starts_with(&root) && real.is_file()).then_some(real)
}

/// The UI's files; any other path gets `index.html` (the router runs in the page).
async fn asset(request: Request) -> Response {
    let path = request.uri().path().trim_start_matches('/');
    let (name, file) = match Ui::get(path) {
        Some(file) if !path.is_empty() => (path, file),
        _ => match Ui::get("index.html") {
            Some(file) => ("index.html", file),
            None => return (
                StatusCode::SERVICE_UNAVAILABLE,
                "The UI isn't built into this binary: run `pnpm build`, then build Atlas again.",
            )
                .into_response(),
        },
    };
    let mime = mime_guess::from_path(name).first_or_octet_stream();
    let mut response = (
        [(header::CONTENT_TYPE, mime.essence_str().to_owned())],
        file.data.into_owned(),
    )
        .into_response();
    let headers = response.headers_mut();
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    if name == "index.html" {
        headers.insert(
            header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_static(CSP),
        );
        headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    } else if name.starts_with("assets/") {
        // Vite puts a content hash in these names, so they never change.
        headers.insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("public, max-age=31536000, immutable"),
        );
    }
    response
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    fn app(tmp: &std::path::Path) -> (Router, Arc<Core>) {
        let core = Core::start(crate::core::Dirs {
            config: tmp.join("config"),
            data: tmp.join("data"),
            default_vault: tmp.join("vault"),
        });
        (router(Server::new(core.clone(), "secret".into())), core)
    }

    fn request(method: &str, uri: &str) -> axum::http::request::Builder {
        Request::builder()
            .method(method)
            .uri(uri)
            .header(header::HOST, "127.0.0.1:4317")
    }

    async fn body(response: Response) -> String {
        let bytes = response.into_body().collect().await.unwrap().to_bytes();
        String::from_utf8_lossy(&bytes).into_owned()
    }

    #[tokio::test]
    async fn refuses_other_hosts_and_origins() {
        let tmp = tempfile::tempdir().unwrap();
        let (app, _) = app(tmp.path());
        let rebound = Request::builder()
            .uri("/api/health")
            .header(header::HOST, "evil.example:4317")
            .body(Body::empty())
            .unwrap();
        let res = app.clone().oneshot(rebound).await.unwrap();
        assert_eq!(res.status(), StatusCode::FORBIDDEN);
        let cross = request("POST", "/api/vault_info")
            .header(header::ORIGIN, "https://evil.example")
            .header(header::COOKIE, "atlas_session=secret")
            .body(Body::empty())
            .unwrap();
        let res = app.clone().oneshot(cross).await.unwrap();
        assert_eq!(res.status(), StatusCode::FORBIDDEN);
        let ok = request("GET", "/api/health").body(Body::empty()).unwrap();
        assert_eq!(app.oneshot(ok).await.unwrap().status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn api_needs_the_session_cookie_that_login_sets() {
        let tmp = tempfile::tempdir().unwrap();
        let (app, _) = app(tmp.path());
        let bare = request("POST", "/api/vault_info")
            .body(Body::empty())
            .unwrap();
        assert_eq!(
            app.clone().oneshot(bare).await.unwrap().status(),
            StatusCode::UNAUTHORIZED
        );
        let wrong = request("GET", "/login?token=guess")
            .body(Body::empty())
            .unwrap();
        assert_eq!(
            app.clone().oneshot(wrong).await.unwrap().status(),
            StatusCode::UNAUTHORIZED
        );
        let login = request("GET", "/login?token=secret")
            .body(Body::empty())
            .unwrap();
        let res = app.clone().oneshot(login).await.unwrap();
        let cookie = res.headers()[header::SET_COOKIE]
            .to_str()
            .unwrap()
            .to_owned();
        assert!(cookie.contains("HttpOnly") && cookie.contains("SameSite=Strict"));
        let authed = request("POST", "/api/vault_info")
            .header(header::COOKIE, cookie.split(';').next().unwrap())
            .body(Body::empty())
            .unwrap();
        let res = app.oneshot(authed).await.unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        assert!(body(res).await.contains("noteCount"));
    }

    #[tokio::test]
    async fn commands_validate_and_map_errors_to_statuses() {
        let tmp = tempfile::tempdir().unwrap();
        let (app, _) = app(tmp.path());
        let send = |uri: &str, json: &str| {
            request("POST", uri)
                .header(header::COOKIE, "atlas_session=secret")
                .body(Body::from(json.to_owned()))
                .unwrap()
        };
        let created = app
            .clone()
            .oneshot(send(
                "/api/note_create",
                r#"{"folder":"","title":"Queues","kind":"note"}"#,
            ))
            .await
            .unwrap();
        assert_eq!(created.status(), StatusCode::OK);
        let missing = app
            .clone()
            .oneshot(send("/api/note_read", r#"{"path":"Nope.md"}"#))
            .await
            .unwrap();
        assert_eq!(missing.status(), StatusCode::NOT_FOUND);
        assert!(body(missing).await.contains(r#""kind":"notFound""#));
        let escape = app
            .clone()
            .oneshot(send("/api/note_read", r#"{"path":"../etc/passwd"}"#))
            .await
            .unwrap();
        assert_eq!(escape.status(), StatusCode::BAD_REQUEST);
        let malformed = app
            .clone()
            .oneshot(send("/api/note_read", "{"))
            .await
            .unwrap();
        assert_eq!(malformed.status(), StatusCode::BAD_REQUEST);
        let unknown = app.oneshot(send("/api/rm_rf", "{}")).await.unwrap();
        assert_eq!(unknown.status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn boards_round_trip_through_the_api() {
        let tmp = tempfile::tempdir().unwrap();
        let (app, core) = app(tmp.path());
        let send = |uri: &str, json: String| {
            request("POST", uri)
                .header(header::COOKIE, "atlas_session=secret")
                .body(Body::from(json))
                .unwrap()
        };
        let res = app
            .clone()
            .oneshot(send(
                "/api/board_create",
                r#"{"folder":"","title":"Flow"}"#.into(),
            ))
            .await
            .unwrap();
        assert_eq!(body(res).await, r#""Flow.excalidraw""#);
        let save = serde_json::json!({
            "path": "Flow.excalidraw",
            "scene": r#"{"type":"excalidraw","elements":[]}"#,
            "preview": "<svg></svg>",
        });
        let res = app
            .clone()
            .oneshot(send("/api/board_save", save.to_string()))
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let res = app
            .oneshot(send(
                "/api/board_read",
                r#"{"path":"Flow.excalidraw"}"#.into(),
            ))
            .await
            .unwrap();
        assert!(body(res).await.contains("excalidraw"));
        assert!(core
            .vault_root()
            .unwrap()
            .join("Flow.excalidraw.svg")
            .is_file());
    }

    #[tokio::test]
    async fn projects_and_tasks_are_checkbox_lines_in_notes() {
        let tmp = tempfile::tempdir().unwrap();
        let (app, core) = app(tmp.path());
        let send = |uri: &str, json: &str| {
            request("POST", uri)
                .header(header::COOKIE, "atlas_session=secret")
                .body(Body::from(json.to_owned()))
                .unwrap()
        };
        let created = app
            .clone()
            .oneshot(send("/api/project_create", r#"{"name":"Atlas"}"#))
            .await
            .unwrap();
        let created = body(created).await;
        assert!(
            created.contains(r#""path":"Projects/Atlas.md""#),
            "{created}"
        );
        assert!(created.contains(r#""tasks":[]"#), "{created}");

        let added = app
            .clone()
            .oneshot(send(
                "/api/task_add",
                r#"{"path":"Projects/Atlas.md","text":"Ship it @2026-12-18"}"#,
            ))
            .await
            .unwrap();
        let added = body(added).await;
        assert!(added.contains(r#""title":"Ship it""#), "{added}");
        assert!(added.contains(r#""due":"2026-12-18""#), "{added}");

        let toggled = app
            .clone()
            .oneshot(send(
                "/api/task_toggle",
                r#"{"path":"Projects/Atlas.md","index":0,"title":"Ship it"}"#,
            ))
            .await
            .unwrap();
        assert!(body(toggled).await.contains(r#""done":true"#));
        let file =
            std::fs::read_to_string(core.vault_root().unwrap().join("Projects/Atlas.md")).unwrap();
        assert!(file.contains("- [x] Ship it @2026-12-18"), "{file}");

        // A view that saw an older list can't change the wrong line.
        let stale = app
            .clone()
            .oneshot(send(
                "/api/task_toggle",
                r#"{"path":"Projects/Atlas.md","index":0,"title":"Old title"}"#,
            ))
            .await
            .unwrap();
        assert_eq!(stale.status(), StatusCode::BAD_REQUEST);

        // Only notes in Projects take tasks.
        let elsewhere = app
            .clone()
            .oneshot(send(
                "/api/task_add",
                r#"{"path":"Welcome to Atlas.md","text":"Nope"}"#,
            ))
            .await
            .unwrap();
        assert_eq!(elsewhere.status(), StatusCode::BAD_REQUEST);
        let nested = app
            .clone()
            .oneshot(send(
                "/api/task_add",
                r#"{"path":"Projects/../Welcome to Atlas.md","text":"Nope"}"#,
            ))
            .await
            .unwrap();
        assert_eq!(nested.status(), StatusCode::BAD_REQUEST);

        let list = app.oneshot(send("/api/projects_list", "{}")).await.unwrap();
        let list = body(list).await;
        assert!(list.contains(r#""title":"Atlas""#), "{list}");
        assert!(!list.contains("Welcome"), "{list}");
    }

    #[tokio::test]
    async fn ai_settings_and_key_go_through_the_api_without_the_key_coming_back() {
        let tmp = tempfile::tempdir().unwrap();
        let (app, _core) = app(tmp.path());
        let send = |uri: &str, json: &str| {
            request("POST", uri)
                .header(header::COOKIE, "atlas_session=secret")
                .body(Body::from(json.to_string()))
                .unwrap()
        };
        let set = app
            .clone()
            .oneshot(send("/api/ai_set_key", r#"{"key":"sk-or-v1-0123456789"}"#))
            .await
            .unwrap();
        assert_eq!(set.status(), StatusCode::OK);
        let status = body(set).await;
        assert!(status.contains(r#""openrouterKey":"file""#), "{status}");
        assert!(
            !status.contains("sk-or-v1"),
            "the key must never reach the UI"
        );
        let configure =
            r#"{"ai":{"provider":"openRouter","openrouterModel":"anthropic/claude-haiku"}}"#;
        let res = app
            .clone()
            .oneshot(send("/api/ai_configure", configure))
            .await
            .unwrap();
        assert!(body(res).await.contains(r#""ready":true"#));
        let sneaky =
            r#"{"ai":{"provider":"claudeCode","claudeModel":"--dangerously-skip-permissions"}}"#;
        let res = app
            .clone()
            .oneshot(send("/api/ai_configure", sneaky))
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::BAD_REQUEST);
        let bad_key = app
            .clone()
            .oneshot(send("/api/ai_set_key", r#"{"key":"has spaces in it"}"#))
            .await
            .unwrap();
        assert_eq!(bad_key.status(), StatusCode::BAD_REQUEST);
        let cleared = app
            .oneshot(send("/api/ai_set_key", r#"{"key":null}"#))
            .await
            .unwrap();
        assert!(body(cleared).await.contains(r#""openrouterKey":null"#));
    }

    #[tokio::test]
    async fn github_sync_is_configured_through_the_api_and_the_token_never_comes_back() {
        let tmp = tempfile::tempdir().unwrap();
        let (app, _core) = app(tmp.path());
        let send = |path: &str, json: &str| {
            request("POST", path)
                .header(header::COOKIE, "atlas_session=secret")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(json.to_owned()))
                .unwrap()
        };
        // Nothing is set up yet, so a sync is refused with a clear message.
        let early = app
            .clone()
            .oneshot(send("/api/sync_now", "{}"))
            .await
            .unwrap();
        assert_eq!(early.status(), StatusCode::BAD_REQUEST);
        let bad = app
            .clone()
            .oneshot(send("/api/sync_configure", r#"{"repo":"not a repo"}"#))
            .await
            .unwrap();
        assert_eq!(bad.status(), StatusCode::BAD_REQUEST);
        let set = app
            .clone()
            .oneshot(send(
                "/api/sync_configure",
                r#"{"repo":"https://github.com/me/notes.git"}"#,
            ))
            .await
            .unwrap();
        assert!(body(set).await.contains(r#""repo":"me/notes""#));
        let token = app
            .clone()
            .oneshot(send(
                "/api/sync_set_token",
                r#"{"token":"github_pat_0123456789abcdef"}"#,
            ))
            .await
            .unwrap();
        assert_eq!(token.status(), StatusCode::OK);
        let status = body(token).await;
        assert!(status.contains(r#""token":"file""#), "{status}");
        assert!(
            !status.contains("github_pat"),
            "the token must never reach the UI"
        );
        let short = app
            .oneshot(send("/api/sync_set_token", r#"{"token":"short"}"#))
            .await
            .unwrap();
        assert_eq!(short.status(), StatusCode::BAD_REQUEST);
    }

    #[tokio::test]
    async fn the_vault_exports_as_a_zip_and_imports_one_back() {
        let tmp = tempfile::tempdir().unwrap();
        let (app, core) = app(tmp.path());
        std::fs::write(core.vault_root().unwrap().join("Extra.md"), "extra").unwrap();
        let get = request("GET", "/api/export")
            .header(header::COOKIE, "atlas_session=secret")
            .body(Body::empty())
            .unwrap();
        let res = app.clone().oneshot(get).await.unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(res.headers()[header::CONTENT_TYPE], "application/zip");
        let zip = http_body_util::BodyExt::collect(res.into_body())
            .await
            .unwrap()
            .to_bytes();
        assert_eq!(&zip[..2], b"PK");

        // Without the cookie there is no export and no import.
        let denied = request("POST", "/api/import")
            .body(Body::from(zip.clone()))
            .unwrap();
        assert_eq!(
            app.clone().oneshot(denied).await.unwrap().status(),
            StatusCode::UNAUTHORIZED
        );
        let post = request("POST", "/api/import?folder=Imported")
            .header(header::COOKIE, "atlas_session=secret")
            .body(Body::from(zip))
            .unwrap();
        let res = app.clone().oneshot(post).await.unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        assert!(body(res).await.contains(r#""added":"#));
        assert!(core
            .vault_root()
            .unwrap()
            .join("Imported/Extra.md")
            .is_file());

        let junk = request("POST", "/api/import")
            .header(header::COOKIE, "atlas_session=secret")
            .body(Body::from("not a zip"))
            .unwrap();
        assert_eq!(
            app.clone().oneshot(junk).await.unwrap().status(),
            StatusCode::BAD_REQUEST
        );
    }

    #[tokio::test]
    async fn files_are_served_only_from_inside_the_vault() {
        let tmp = tempfile::tempdir().unwrap();
        let (app, core) = app(tmp.path());
        let inside = core.vault_root().unwrap().join("pic.png");
        std::fs::write(&inside, b"png").unwrap();
        let outside = tmp.path().join("secret.txt");
        std::fs::write(&outside, b"secret").unwrap();
        let get = |p: &std::path::Path| {
            request("GET", &format!("/api/files?path={}", p.display()))
                .header(header::COOKIE, "atlas_session=secret")
                .body(Body::empty())
                .unwrap()
        };
        let res = app.clone().oneshot(get(&inside)).await.unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(res.headers()[header::CONTENT_TYPE], "image/png");
        let csp = res.headers()[header::CONTENT_SECURITY_POLICY]
            .to_str()
            .unwrap();
        assert!(csp.starts_with("sandbox"));
        let res = app.clone().oneshot(get(&outside)).await.unwrap();
        assert_eq!(res.status(), StatusCode::NOT_FOUND);
        let sneaky = core.vault_root().unwrap().join("../secret.txt");
        assert_eq!(
            app.oneshot(get(&sneaky)).await.unwrap().status(),
            StatusCode::NOT_FOUND
        );
    }

    #[test]
    fn tokens_are_random_and_compared_whole() {
        let (a, b) = (new_token(), new_token());
        assert_eq!(a.len(), 64);
        assert_ne!(a, b);
        assert!(same(&a, &a.clone()));
        assert!(!same(&a, &b));
        assert!(!same(&a, &a[..63]));
    }
}
