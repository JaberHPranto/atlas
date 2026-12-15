//! Atlas's native side. Rust owns the vault (files + index) and everything
//! heavy or secret; the React UI runs in a Chrome app window and calls the
//! local server (`server`), which hands every request to `core::Core`.

mod ai;
mod archive;
mod capture;
mod chat;
mod core;
mod error;
mod launch;
mod secrets;
mod server;
mod settings;
mod sync;
mod tasks;
mod transcript;
mod vault;
mod watcher;
mod youtube;

pub use launch::{launch, serve_in_foreground};

#[cfg(test)]
mod bindings {
    use crate::{
        ai, archive, chat, secrets, settings, sync, tasks, transcript, vault, watcher, youtube,
    };

    /// Regenerates `src/core/platform/bindings.ts`, the types the UI shares
    /// with Rust. Run with `pnpm bindings`.
    #[test]
    fn export_bindings() {
        let mut types = specta::TypeCollection::default();
        types
            .register::<crate::error::AppError>()
            .register::<vault::VaultInfo>()
            .register::<vault::TreeNode>()
            .register::<vault::Note>()
            .register::<vault::Capture>()
            .register::<vault::note::NoteKind>()
            .register::<vault::index::NoteSummary>()
            .register::<vault::index::SearchHit>()
            .register::<vault::index::Backlink>()
            .register::<settings::Settings>()
            .register::<ai::AiStatus>()
            .register::<ai::AiModel>()
            .register::<ai::NoteAction>()
            .register::<chat::Chat>()
            .register::<chat::ChatSummary>()
            .register::<chat::ChatModel>()
            .register::<chat::ChatSend>()
            .register::<chat::ChatEvent>()
            .register::<secrets::SecretPlace>()
            .register::<archive::ImportReport>()
            .register::<sync::SyncSettings>()
            .register::<sync::SyncReport>()
            .register::<sync::SyncStatus>()
            .register::<tasks::Task>()
            .register::<tasks::Project>()
            .register::<transcript::Transcript>()
            .register::<transcript::YtDlpStatus>()
            .register::<youtube::VideoInfo>()
            .register::<watcher::VaultChanged>();
        specta_typescript::Typescript::default()
            .export_to("../src/core/platform/bindings.ts", &types)
            .expect("failed to export TypeScript bindings");
    }
}
