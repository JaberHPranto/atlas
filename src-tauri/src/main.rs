// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    linux_webkit_workaround();
    atlas_lib::run();
}

/// WebKitGTK's DMA-BUF renderer shows a blank white window on some Linux
/// setups (often NVIDIA; see tauri-apps/tauri#9394). Turn it off unless the
/// user set the variable themselves: `WEBKIT_DISABLE_DMABUF_RENDERER=0`
/// brings the faster renderer back. Runs first, before any thread exists,
/// because the variable must be set before the webview starts.
fn linux_webkit_workaround() {
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
}
