//! Whiteboards: Excalidraw scenes saved as `<name>.excalidraw` (plain JSON,
//! the format excalidraw.com opens) with a picture of the board beside them,
//! `<name>.excalidraw.svg`. Notes show a board through that picture
//! (`![Message flow](Message%20flow.excalidraw.svg)`), so they read fine in
//! any Markdown app; Atlas recognises the suffix and offers to edit it.
//!
//! A board in the library is any `.excalidraw` file outside Atlas's own
//! folders. A board made inside a note lives in `_attachments/<note name>/`,
//! like captures, and belongs to that note.

use std::fs;
use std::path::{Path, PathBuf};

use super::{checked_name, encode_path, paths, stem_of, Capture, Vault};
use crate::error::{AppError, Result};

pub const BOARD_EXT: &str = ".excalidraw";
const PREVIEW_EXT: &str = ".svg";
/// Scenes hold pasted images as data URLs; 50 MB is plenty and stops runaways.
const MAX_SCENE: usize = 50 * 1024 * 1024;
const MAX_PREVIEW: usize = 20 * 1024 * 1024;

/// A board with nothing on it yet.
const EMPTY_SCENE: &str = r#"{
  "type": "excalidraw",
  "version": 2,
  "source": "atlas",
  "elements": [],
  "appState": {},
  "files": {}
}
"#;

pub fn is_board(path: &str) -> bool {
    path.ends_with(BOARD_EXT)
}

/// The picture saved beside a board: `X.excalidraw` → `X.excalidraw.svg`.
pub fn preview_of(board: &Path) -> PathBuf {
    let mut name = board.as_os_str().to_owned();
    name.push(PREVIEW_EXT);
    PathBuf::from(name)
}

/// `dir/stem.excalidraw`, or `dir/stem 2.excalidraw`… if taken.
fn unique_board_path(dir: &Path, stem: &str) -> PathBuf {
    let first = dir.join(format!("{stem}{BOARD_EXT}"));
    if !first.exists() {
        return first;
    }
    (2..)
        .map(|n| dir.join(format!("{stem} {n}{BOARD_EXT}")))
        .find(|p| !p.exists())
        .unwrap_or(first)
}

/// Checks a scene from the UI: a JSON object that says it is Excalidraw.
fn check_scene(scene: &str) -> Result<()> {
    if scene.len() > MAX_SCENE {
        return Err(AppError::InvalidNote("the board is too large".into()));
    }
    let value: serde_json::Value = serde_json::from_str(scene)
        .map_err(|e| AppError::InvalidNote(format!("not a board: {e}")))?;
    if value.get("type").and_then(|t| t.as_str()) != Some("excalidraw") {
        return Err(AppError::InvalidNote("not an Excalidraw board".into()));
    }
    Ok(())
}

/// Checks a board picture from the UI: an SVG document of sane size.
fn check_preview(svg: &str) -> Result<()> {
    if svg.len() > MAX_PREVIEW {
        return Err(AppError::InvalidNote(
            "the board picture is too large".into(),
        ));
    }
    let start = svg.trim_start();
    if !(start.starts_with("<svg") || start.starts_with("<?xml")) {
        return Err(AppError::InvalidNote(
            "the board picture isn't an SVG".into(),
        ));
    }
    Ok(())
}

impl Vault {
    fn resolve_board(&self, path: &str) -> Result<PathBuf> {
        if !is_board(path) {
            return Err(AppError::InvalidPath(format!("{path} is not a board")));
        }
        paths::resolve(&self.root, path)
    }

    /// Creates an empty board named `title` in `folder` ("" for the root) and
    /// returns its path.
    pub fn create_board(&mut self, folder: &str, title: &str) -> Result<String> {
        let dir = paths::resolve(&self.root, folder)?;
        if !dir.is_dir() {
            return Err(AppError::NotFound(folder.to_owned()));
        }
        let stem = checked_name(title)?;
        let file = unique_board_path(&dir, &stem);
        self.write(&file, EMPTY_SCENE)?;
        self.relative(&file)
    }

    /// Creates an empty board for the note at `note_path`, in its
    /// `_attachments` folder. Returns the board's path and the `src` of its
    /// picture relative to the note, for Markdown.
    pub fn create_note_board(&mut self, note_path: &str, title: &str) -> Result<Capture> {
        let note = paths::resolve_note(&self.root, note_path)?;
        let dir = self.root.join("_attachments").join(stem_of(&note));
        fs::create_dir_all(&dir)?;
        let file = unique_board_path(&dir, &checked_name(title)?);
        self.write(&file, EMPTY_SCENE)?;
        let path = self.relative(&file)?;
        let depth = note_path.matches('/').count();
        let src = format!("{}{}{PREVIEW_EXT}", "../".repeat(depth), encode_path(&path));
        Ok(Capture { path, src })
    }

    /// The sketch board beside a video note (`_attachments/<note>/Sketch.excalidraw`),
    /// made empty the first time it's asked for. Returns its path.
    pub fn note_sketch(&mut self, note_path: &str) -> Result<String> {
        let note = paths::resolve_note(&self.root, note_path)?;
        if !note.is_file() {
            return Err(AppError::NotFound(note_path.to_owned()));
        }
        let dir = self.root.join("_attachments").join(stem_of(&note));
        let file = dir.join(format!("Sketch{BOARD_EXT}"));
        if !file.is_file() {
            fs::create_dir_all(&dir)?;
            self.write(&file, EMPTY_SCENE)?;
        }
        self.relative(&file)
    }

    /// The board's scene, as the JSON text on disk.
    pub fn read_board(&self, path: &str) -> Result<String> {
        Ok(fs::read_to_string(self.resolve_board(path)?)?)
    }

    /// Saves a board's scene and, when given, its picture.
    pub fn save_board(&mut self, path: &str, scene: &str, preview: Option<&str>) -> Result<()> {
        let file = self.resolve_board(path)?;
        if !file.is_file() {
            return Err(AppError::NotFound(path.to_owned()));
        }
        check_scene(scene)?;
        if let Some(svg) = preview {
            check_preview(svg)?;
        }
        self.write(&file, scene)?;
        if let Some(svg) = preview {
            self.write(&preview_of(&file), svg)?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vault() -> (tempfile::TempDir, Vault) {
        let dir = tempfile::tempdir().unwrap();
        let vault = Vault::open(dir.path().join("vault")).unwrap();
        (dir, vault)
    }

    const SVG: &str = r#"<svg xmlns="http://www.w3.org/2000/svg"></svg>"#;

    #[test]
    fn creates_reads_and_saves_boards_with_a_picture() {
        let (dir, mut vault) = vault();
        // The welcome vault already has a "System Design" folder.
        let path = vault.create_board("System Design", "Chat app").unwrap();
        assert_eq!(path, "System Design/Chat app.excalidraw");
        assert_eq!(
            vault.create_board("System Design", "Chat app").unwrap(),
            "System Design/Chat app 2.excalidraw"
        );
        assert!(vault
            .read_board(&path)
            .unwrap()
            .contains(r#""type": "excalidraw""#));

        let scene = r#"{"type":"excalidraw","elements":[{"id":"a"}]}"#;
        vault.save_board(&path, scene, Some(SVG)).unwrap();
        assert_eq!(vault.read_board(&path).unwrap(), scene);
        let picture = dir
            .path()
            .join("vault/System Design/Chat app.excalidraw.svg");
        assert_eq!(fs::read_to_string(picture).unwrap(), SVG);
    }

    #[test]
    fn refuses_bad_scenes_pictures_and_paths() {
        let (_dir, mut vault) = vault();
        let path = vault.create_board("", "Board").unwrap();
        assert!(vault.save_board(&path, "not json", None).is_err());
        assert!(vault
            .save_board(&path, r#"{"type":"other"}"#, None)
            .is_err());
        let scene = r#"{"type":"excalidraw"}"#;
        assert!(vault.save_board(&path, scene, Some("<html>")).is_err());
        assert!(vault
            .save_board("Welcome to Atlas.md", scene, None)
            .is_err());
        assert!(vault.save_board("../x.excalidraw", scene, None).is_err());
        assert!(vault.save_board("Missing.excalidraw", scene, None).is_err());
        assert!(vault.read_board("Welcome to Atlas.md").is_err());
        assert!(vault.create_board("Nope", "Board").is_err());
    }

    #[test]
    fn boards_show_in_the_tree_and_keep_their_picture_through_moves() {
        let (dir, mut vault) = vault();
        let root = dir.path().join("vault");
        vault.create_folder("", "Sketches").unwrap();
        let path = vault.create_board("", "Flow").unwrap();
        let scene = r#"{"type":"excalidraw"}"#;
        vault.save_board(&path, scene, Some(SVG)).unwrap();
        let tree = serde_json::to_string(&vault.tree().unwrap()).unwrap();
        assert!(tree.contains(r#""type":"board","name":"Flow.excalidraw""#));
        assert!(!tree.contains("Flow.excalidraw.svg"));

        let renamed = vault.rename(&path, "Message flow").unwrap();
        assert_eq!(renamed, "Message flow.excalidraw");
        assert!(root.join("Message flow.excalidraw.svg").is_file());
        assert!(!root.join("Flow.excalidraw.svg").exists());

        let moved = vault.move_entry(&renamed, "Sketches").unwrap();
        assert_eq!(moved, "Sketches/Message flow.excalidraw");
        assert!(root.join("Sketches/Message flow.excalidraw.svg").is_file());

        vault.trash(&moved).unwrap();
        assert!(!root.join("Sketches/Message flow.excalidraw").exists());
        assert!(!root.join("Sketches/Message flow.excalidraw.svg").exists());
    }

    #[test]
    fn boards_changed_by_other_apps_are_reported_but_own_saves_are_not() {
        let (dir, mut vault) = vault();
        let path = vault.create_board("", "Flow").unwrap();
        let file = dir.path().join("vault").join(&path);
        assert!(vault
            .sync_paths(std::slice::from_ref(&file))
            .unwrap()
            .is_empty());
        fs::write(&file, r#"{"type":"excalidraw","elements":[1]}"#).unwrap();
        assert_eq!(vault.sync_paths(&[file]).unwrap(), [path]);
    }

    #[test]
    fn notes_keep_finding_a_board_through_renames_and_moves() {
        let (_dir, mut vault) = vault();
        let board = vault.create_board("", "Flow").unwrap();
        vault
            .save_board(&board, r#"{"type":"excalidraw"}"#, Some(SVG))
            .unwrap();
        let note = vault
            .create(
                "System Design",
                "Chat app",
                crate::vault::note::NoteKind::Note,
            )
            .unwrap();
        vault
            .save(&note.path, "Sketch:\n\n![Flow](../Flow.excalidraw.svg)\n")
            .unwrap();
        let body = |vault: &Vault| vault.read(&note.path).unwrap().body;

        let renamed = vault.rename(&board, "Message flow").unwrap();
        assert!(body(&vault).contains("![Flow](../Message%20flow.excalidraw.svg)"));

        vault.create_folder("", "Boards").unwrap();
        vault.move_entry(&renamed, "Boards").unwrap();
        assert!(body(&vault).contains("![Flow](../Boards/Message%20flow.excalidraw.svg)"));

        // Moving the folder that holds it.
        vault.create_folder("", "Archive").unwrap();
        vault.move_entry("Boards", "Archive").unwrap();
        assert!(body(&vault).contains("![Flow](../Archive/Boards/Message%20flow.excalidraw.svg)"));
    }

    #[test]
    fn a_moved_note_keeps_its_captures() {
        let (_dir, mut vault) = vault();
        let note = vault
            .create("", "Chat app", crate::vault::note::NoteKind::Note)
            .unwrap();
        vault
            .save(
                &note.path,
                "![3:00 · Feedback](_attachments/Chat%20app/f.png)\n",
            )
            .unwrap();
        let moved = vault.move_entry(&note.path, "System Design").unwrap();
        assert!(vault
            .read(&moved)
            .unwrap()
            .body
            .contains("![3:00 · Feedback](../_attachments/Chat%20app/f.png)"));
    }

    #[test]
    fn a_video_note_has_one_sketch_board_made_on_first_use() {
        let (_dir, mut vault) = vault();
        let note = vault
            .create("", "Chat app", crate::vault::note::NoteKind::Note)
            .unwrap();
        let sketch = vault.note_sketch(&note.path).unwrap();
        assert_eq!(sketch, "_attachments/Chat app/Sketch.excalidraw");
        let scene = r#"{"type":"excalidraw","elements":[{"id":"a"}]}"#;
        vault.save_board(&sketch, scene, None).unwrap();
        // Asking again returns the same board, drawing kept.
        assert_eq!(vault.note_sketch(&note.path).unwrap(), sketch);
        assert_eq!(vault.read_board(&sketch).unwrap(), scene);
        assert!(vault.note_sketch("Missing.md").is_err());
        assert!(vault.note_sketch("x.excalidraw").is_err());
    }

    #[test]
    fn note_boards_live_with_the_note_and_link_to_their_picture() {
        let (dir, mut vault) = vault();
        // The welcome vault already has a "System Design" folder.
        let note = vault
            .create(
                "System Design",
                "Chat app",
                crate::vault::note::NoteKind::Note,
            )
            .unwrap();
        let made = vault.create_note_board(&note.path, "Message flow").unwrap();
        assert_eq!(made.path, "_attachments/Chat app/Message flow.excalidraw");
        assert_eq!(
            made.src,
            "../_attachments/Chat%20app/Message%20flow.excalidraw.svg"
        );
        assert!(dir.path().join("vault").join(&made.path).is_file());
        // Not in the library: _attachments is Atlas's own folder.
        let tree = serde_json::to_string(&vault.tree().unwrap()).unwrap();
        assert!(!tree.contains("Message flow"));
    }
}
