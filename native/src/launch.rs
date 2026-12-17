//! Starting Atlas: run the server (if it isn't already) and open the window.
//!
//! The first `atlas` binds the port, writes the session token to a file only
//! this user can read, opens Chrome on `/login?token=…` and serves until that
//! Chrome has exited and no window has been open for a minute. A second
//! `atlas` finds the port taken by Atlas, reads the token and only opens
//! another window.
//!
//! The window runs in Atlas's own Chrome profile (`<data>/chrome`), not the
//! user's. Otherwise their everyday Chrome restores the Atlas window after a
//! reboot ("continue where you left off") while the server isn't running, and
//! it shows "could not connect to localhost". Only `atlas` starts this
//! profile, and it always starts the server first.

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use crate::core::{Core, Dirs};
use crate::server::{self, Server, ORIGIN, PORT};

type Outcome = Result<(), String>;

/// `atlas`: open a window, starting the server first if needed.
pub fn launch() -> Outcome {
    let dirs = Dirs::from_os();
    match TcpListener::bind(address()) {
        Ok(listener) => run(dirs, listener, true),
        Err(err) if err.kind() == std::io::ErrorKind::AddrInUse => {
            if !atlas_is_listening() {
                return Err(format!("port {PORT} is used by another program"));
            }
            let token = std::fs::read_to_string(session_file(&dirs))
                .map_err(|e| format!("Atlas is running but its session file is unreadable: {e}"))?;
            open_window(&dirs, &login_url(token.trim())).map(drop)
        }
        Err(err) => Err(format!("could not listen on port {PORT}: {err}")),
    }
}

/// `atlas serve`: the server alone, until stopped (Ctrl+C).
pub fn serve_in_foreground() -> Outcome {
    let listener = TcpListener::bind(address())
        .map_err(|e| format!("could not listen on port {PORT} (is Atlas already running?): {e}"))?;
    run(Dirs::from_os(), listener, false)
}

fn address() -> SocketAddr {
    SocketAddr::from(([127, 0, 0, 1], PORT))
}

fn login_url(token: &str) -> String {
    format!("{ORIGIN}/login?token={token}")
}

fn run(dirs: Dirs, listener: TcpListener, open: bool) -> Outcome {
    let token = server::new_token();
    write_session(&session_file(&dirs), &token)
        .map_err(|e| format!("could not write the session file: {e}"))?;
    // The port is already bound, so the window can open before we serve:
    // its first request waits in the listen queue.
    let browser = if open {
        open_window(&dirs, &login_url(&token))?
    } else {
        println!(
            "Atlas is serving {ORIGIN}\nOpen it signed in: {}",
            login_url(&token)
        );
        None
    };
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let runtime = tokio::runtime::Runtime::new().map_err(|e| e.to_string())?;
    runtime.block_on(async move {
        let listener = tokio::net::TcpListener::from_std(listener).map_err(|e| e.to_string())?;
        let core = Core::start(dirs);
        let server = Server::new(core, token);
        if let Some(child) = browser {
            watch_browser(child, &server.browser_running());
        }
        server::serve(server, listener, open)
            .await
            .map_err(|e| e.to_string())
    })
}

/// Marks the browser as running until `child` exits. If Atlas's profile was
/// already open, Chrome hands the window to that process and this one exits
/// at once; the event-stream count then decides, as it does without Chrome.
fn watch_browser(mut child: Child, running: &Arc<AtomicBool>) {
    running.store(true, Ordering::SeqCst);
    let running = running.clone();
    std::thread::spawn(move || {
        let _ = child.wait();
        running.store(false, Ordering::SeqCst);
    });
}

/// Atlas's own Chrome profile, kept apart from the user's everyday Chrome.
fn chrome_profile(dirs: &Dirs) -> PathBuf {
    dirs.data.join("chrome")
}

/// The token, for a second launch to open a window onto the running server.
fn session_file(dirs: &Dirs) -> PathBuf {
    dirs.data.join("session")
}

fn write_session(path: &Path, token: &str) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        options.mode(0o600);
        // An older file keeps its mode on open, so set it explicitly too.
        if path.exists() {
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))?;
        }
    }
    options.open(path)?.write_all(token.as_bytes())
}

/// True if the program on the port answers like Atlas.
fn atlas_is_listening() -> bool {
    let Ok(mut stream) = TcpStream::connect_timeout(&address(), Duration::from_secs(2)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let request =
        format!("GET /api/health HTTP/1.1\r\nHost: 127.0.0.1:{PORT}\r\nConnection: close\r\n\r\n");
    let mut reply = String::new();
    stream.write_all(request.as_bytes()).is_ok()
        && stream.read_to_string(&mut reply).is_ok()
        && reply.contains(r#""app":"atlas""#)
}

/// Opens `url` as a Chrome app window (no tabs or address bar) in Atlas's own
/// profile, or in the default browser if Chrome isn't installed. Returns the
/// Chrome process, so the server can stay up while it runs.
fn open_window(dirs: &Dirs, url: &str) -> Result<Option<Child>, String> {
    let quiet = |command: &mut Command| {
        command
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
    };
    if let Some(chrome) = find_chrome() {
        return quiet(Command::new(chrome).args(chrome_args(&chrome_profile(dirs), url)))
            .map(Some)
            .map_err(|e| format!("could not start Chrome: {e}"));
    }
    eprintln!("atlas: Chrome not found; opening the default browser instead");
    #[cfg(windows)]
    let opened = quiet(Command::new("cmd").args(["/C", "start", "", url]));
    #[cfg(not(windows))]
    let opened = quiet(Command::new("xdg-open").arg(url));
    opened
        .map(drop)
        .map(|()| None)
        .map_err(|e| format!("could not open a browser: {e}"))
}

fn chrome_args(profile: &Path, url: &str) -> Vec<String> {
    vec![
        format!("--app={url}"),
        format!("--user-data-dir={}", profile.display()),
        // A fresh profile would otherwise greet the user and ask to be default.
        "--no-first-run".into(),
        "--no-default-browser-check".into(),
        // Window class on X11, so the dock groups it under Atlas's own icon.
        "--class=Atlas".into(),
    ]
}

fn find_chrome() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]
            .iter()
            .filter_map(std::env::var_os)
            .map(|base| PathBuf::from(base).join(r"Google\Chrome\Application\chrome.exe"))
            .find(|p| p.is_file())
    }
    #[cfg(not(windows))]
    {
        let path = std::env::var_os("PATH")?;
        [
            "google-chrome-stable",
            "google-chrome",
            "chromium",
            "chromium-browser",
        ]
        .iter()
        .flat_map(|name| std::env::split_paths(&path).map(move |dir| dir.join(name)))
        .find(|p| p.is_file())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_uses_atlas_own_chrome_profile() {
        let args = chrome_args(
            Path::new("/data/atlas/chrome"),
            "http://127.0.0.1:4317/login",
        );
        assert_eq!(args[0], "--app=http://127.0.0.1:4317/login");
        assert!(args.contains(&"--user-data-dir=/data/atlas/chrome".to_owned()));
        assert!(args.contains(&"--no-first-run".to_owned()));
    }

    #[test]
    fn session_file_is_private_and_replaced() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("data/session");
        write_session(&file, "first").unwrap();
        write_session(&file, "second").unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "second");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&file).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
    }
}
