//! Watches the vault folder so notes edited in another app (an editor, a
//! sync client, git) show up in Atlas without a restart.
//!
//! Events are debounced, applied to the index through `Vault::sync_paths`, and
//! the UI is told which paths changed with a `VaultChanged` event.

use std::path::{Path, PathBuf};
use std::time::Duration;

use notify_debouncer_mini::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{new_debouncer, DebounceEventResult, Debouncer};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tauri_specta::Event;

use crate::commands::AppState;

/// Sent to the UI after files changed outside Atlas.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type, Event)]
#[serde(rename_all = "camelCase")]
pub struct VaultChanged {
    /// Vault-relative paths of notes or folders that changed.
    pub paths: Vec<String>,
}

/// A running watcher; dropping it stops watching.
pub type VaultWatcher = Debouncer<RecommendedWatcher>;

/// Starts watching `root`. Returns `None` (and logs) if the OS refuses, since
/// Atlas still works without live updates.
pub fn watch(app: &AppHandle, root: &Path) -> Option<VaultWatcher> {
    let handle = app.clone();
    let result = new_debouncer(
        Duration::from_millis(400),
        move |result: DebounceEventResult| match result {
            Ok(events) => {
                let changed: Vec<PathBuf> = events.into_iter().map(|e| e.path).collect();
                on_change(&handle, &changed);
            }
            Err(err) => eprintln!("atlas: file watcher error: {err}"),
        },
    );
    let mut debouncer = match result {
        Ok(d) => d,
        Err(err) => {
            eprintln!("atlas: could not start the file watcher: {err}");
            return None;
        }
    };
    if let Err(err) = debouncer.watcher().watch(root, RecursiveMode::Recursive) {
        eprintln!("atlas: could not watch {}: {err}", root.display());
        return None;
    }
    Some(debouncer)
}

fn on_change(app: &AppHandle, changed: &[PathBuf]) {
    let state = app.state::<AppState>();
    let paths = {
        let Ok(mut guard) = state.vault.lock() else {
            return;
        };
        let Some(vault) = guard.as_mut() else {
            return;
        };
        // Events for a vault that was swapped out meanwhile are stale.
        let current: Vec<PathBuf> = changed
            .iter()
            .filter(|p| p.starts_with(vault.root()))
            .cloned()
            .collect();
        match vault.sync_paths(&current) {
            Ok(paths) => paths,
            Err(err) => {
                eprintln!("atlas: could not sync changed files: {err}");
                return;
            }
        }
    };
    if !paths.is_empty() {
        if let Err(err) = (VaultChanged { paths }).emit(app) {
            eprintln!("atlas: could not notify the UI: {err}");
        }
    }
}
