//! Starting Atlas: run the server (if it isn't already) and open the window.
//!
//! The first `atlas` binds the port, writes the session token to a file only
//! this user can read, opens Chrome on `/login?token=…` and serves until no
//! window has been open for a minute. A second `atlas` finds the port taken
//! by Atlas, reads the token and only opens another window.

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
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
            open_window(&login_url(token.trim()))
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
    if open {
        open_window(&login_url(&token))?;
    } else {
        println!(
            "Atlas is serving {ORIGIN}\nOpen it signed in: {}",
            login_url(&token)
        );
    }
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let runtime = tokio::runtime::Runtime::new().map_err(|e| e.to_string())?;
    runtime.block_on(async move {
        let listener = tokio::net::TcpListener::from_std(listener).map_err(|e| e.to_string())?;
        let core = Core::start(dirs);
        server::serve(Server::new(core, token), listener, open)
            .await
            .map_err(|e| e.to_string())
    })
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

/// Opens `url` as a Chrome app window (no tabs or address bar), or in the
/// default browser if Chrome isn't installed.
fn open_window(url: &str) -> Outcome {
    let quiet = |command: &mut Command| {
        command
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map(drop)
    };
    if let Some(chrome) = find_chrome() {
        return quiet(Command::new(chrome).arg(format!("--app={url}")))
            .map_err(|e| format!("could not start Chrome: {e}"));
    }
    eprintln!("atlas: Chrome not found; opening the default browser instead");
    #[cfg(windows)]
    let opened = quiet(Command::new("cmd").args(["/C", "start", "", url]));
    #[cfg(not(windows))]
    let opened = quiet(Command::new("xdg-open").arg(url));
    opened.map_err(|e| format!("could not open a browser: {e}"))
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
