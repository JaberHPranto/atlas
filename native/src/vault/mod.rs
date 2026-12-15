//! The vault: a folder of Markdown notes and whiteboards plus a rebuildable
//! SQLite index (notes only) in `<vault>/.atlas/index.db`. All file access
//! for notes and boards goes through here.

pub mod board;
pub mod index;
pub mod links;
pub mod note;
pub mod paths;
mod pictures;

use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::fs;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;
use walkdir::WalkDir;

use crate::error::{AppError, Result};
use index::{note_keys, Backlink, Index, NoteSummary, SearchHit};
use note::{Frontmatter, NoteKind};

const WELCOME: &str = include_str!("welcome.md");

/// A saved frame capture.
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Capture {
    /// Vault-relative path of the PNG.
    pub path: String,
    /// The image's path relative to the note, URL-encoded, for Markdown.
    pub src: String,
}

/// A whole note, as the editor needs it.
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub summary: NoteSummary,
    pub front: Frontmatter,
    /// Markdown body without the frontmatter.
    pub body: String,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct VaultInfo {
    pub root: String,
    pub note_count: u32,
}

/// One entry of the library tree: a folder with children, a note or a board.
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum TreeNode {
    Folder {
        name: String,
        path: String,
        children: Vec<TreeNode>,
    },
    Note {
        name: String,
        path: String,
        title: String,
        kind: NoteKind,
    },
    Board {
        name: String,
        path: String,
        title: String,
    },
}

/// Deletes the index an older version kept inside the vault (it is rebuilt
/// from the notes), unless that is the one in use.
fn remove_old_index(root: &Path, in_use: &Path) {
    let old = root.join(".atlas").join("index.db");
    if old == in_use {
        return;
    }
    for suffix in ["", "-wal", "-shm"] {
        let mut name = old.clone().into_os_string();
        name.push(suffix);
        let _ = fs::remove_file(name);
    }
}

pub struct Vault {
    root: PathBuf,
    index: Index,
    /// Content hashes of files Atlas itself just wrote, so the file watcher can
    /// tell our own saves from edits made in another app.
    own_writes: HashMap<PathBuf, u64>,
}

impl Vault {
    /// Opens a vault, creating the folder (with a welcome note) if it's new,
    /// and rebuilds the index from the files on disk.
    #[cfg(test)]
    pub fn open(root: impl Into<PathBuf>) -> Result<Self> {
        let root = root.into();
        let db = root.join(".atlas").join("index.db");
        Self::open_with_index(root, &db)
    }

    /// Like [`Vault::open`], with the index database at `db_path`. The app keeps
    /// it outside the vault, so a vault in a synced folder (Drive, OneDrive,
    /// Syncthing) never syncs a database that each machine rebuilds anyway.
    pub fn open_with_index(root: impl Into<PathBuf>, db_path: &Path) -> Result<Self> {
        let root = root.into();
        let is_new = !root.exists();
        fs::create_dir_all(root.join(".atlas"))?;
        fs::create_dir_all(root.join("_attachments"))?;
        if let Some(dir) = db_path.parent() {
            fs::create_dir_all(dir)?;
        }
        remove_old_index(&root, db_path);
        let index = Index::open(db_path)?;
        let mut vault = Self {
            root,
            index,
            own_writes: HashMap::new(),
        };
        if is_new {
            vault.seed()?;
        }
        vault.reindex()?;
        Ok(vault)
    }

    fn seed(&mut self) -> Result<()> {
        for folder in ["System Design", "AI Design", "Concepts"] {
            fs::create_dir_all(self.root.join(folder))?;
        }
        let front = Frontmatter {
            id: new_id(),
            title: "Welcome to Atlas".into(),
            kind: NoteKind::Note,
            created: today(),
            ..Frontmatter::default()
        };
        fs::write(
            self.root.join("Welcome to Atlas.md"),
            note::render(&front, WELCOME)?,
        )?;
        Ok(())
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn info(&self) -> Result<VaultInfo> {
        Ok(VaultInfo {
            root: self.root.to_string_lossy().into_owned(),
            note_count: self.index.count()?,
        })
    }

    /// Rebuilds the whole index from disk.
    pub fn reindex(&mut self) -> Result<()> {
        self.index.clear()?;
        let files: Vec<PathBuf> = WalkDir::new(&self.root)
            .into_iter()
            .filter_entry(|e| {
                e.depth() == 0 || !paths::is_ignored(&e.file_name().to_string_lossy())
            })
            .filter_map(std::result::Result::ok)
            .filter(|e| e.file_type().is_file() && e.path().extension().is_some_and(|x| x == "md"))
            .map(walkdir::DirEntry::into_path)
            .collect();
        for file in files {
            // One unreadable file must not stop the rest of the vault from indexing.
            if let Err(err) = self.index_file(&file) {
                eprintln!("atlas: skipped {}: {err}", file.display());
            }
        }
        Ok(())
    }

    fn index_file(&mut self, absolute: &Path) -> Result<NoteSummary> {
        let text = fs::read_to_string(absolute)?;
        let (front, body) = note::parse(&text)?;
        let summary = self.summarize(absolute, &front, &body)?;
        self.index.upsert(&summary, &body, &links::extract(&body))?;
        Ok(summary)
    }

    fn summarize(&self, absolute: &Path, front: &Frontmatter, body: &str) -> Result<NoteSummary> {
        let path = paths::to_relative(&self.root, absolute)
            .ok_or_else(|| AppError::InvalidPath(absolute.display().to_string()))?;
        let stem = absolute
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default();
        let title = if front.title.is_empty() {
            note::first_heading(body).unwrap_or(stem)
        } else {
            front.title.clone()
        };
        let folder = path
            .rsplit_once('/')
            .map(|(f, _)| f.to_owned())
            .unwrap_or_default();
        Ok(NoteSummary {
            // Files without an id (imports) are addressed by path until first save.
            id: if front.id.is_empty() {
                format!("path:{path}")
            } else {
                front.id.clone()
            },
            path,
            title,
            kind: front.kind,
            folder,
            source: front.source.clone(),
            tags: front.tags.clone(),
            updated_at: modified_secs(absolute),
        })
    }

    pub fn tree(&self) -> Result<Vec<TreeNode>> {
        self.read_dir(&self.root)
    }

    fn read_dir(&self, dir: &Path) -> Result<Vec<TreeNode>> {
        let mut folders = Vec::new();
        let mut notes = Vec::new();
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if paths::is_ignored(&name) {
                continue;
            }
            let absolute = entry.path();
            let Some(path) = paths::to_relative(&self.root, &absolute) else {
                continue;
            };
            if entry.file_type()?.is_dir() {
                let children = self.read_dir(&absolute)?;
                folders.push(TreeNode::Folder {
                    name,
                    path,
                    children,
                });
            } else if name.ends_with(".md") {
                let (title, kind) = match self.index.get(&path)? {
                    Some(s) => (s.title, s.kind),
                    None => (name.trim_end_matches(".md").to_owned(), NoteKind::Note),
                };
                notes.push(TreeNode::Note {
                    name,
                    path,
                    title,
                    kind,
                });
            } else if board::is_board(&name) {
                let title = name.trim_end_matches(board::BOARD_EXT).to_owned();
                notes.push(TreeNode::Board { name, path, title });
            }
        }
        let key = |n: &TreeNode| match n {
            TreeNode::Folder { name, .. }
            | TreeNode::Note { name, .. }
            | TreeNode::Board { name, .. } => name.to_lowercase(),
        };
        folders.sort_by_key(key);
        notes.sort_by_key(key);
        folders.extend(notes);
        Ok(folders)
    }

    pub fn read(&self, path: &str) -> Result<Note> {
        let absolute = paths::resolve_note(&self.root, path)?;
        let text = fs::read_to_string(&absolute)?;
        let (front, body) = note::parse(&text)?;
        let summary = self.summarize(&absolute, &front, &body)?;
        Ok(Note {
            summary,
            front,
            body,
        })
    }

    /// Saves a note's body, keeping (and completing) its frontmatter.
    pub fn save(&mut self, path: &str, body: &str) -> Result<NoteSummary> {
        let absolute = paths::resolve_note(&self.root, path)?;
        let existing = fs::read_to_string(&absolute)?;
        let (mut front, _) = note::parse(&existing)?;
        if front.id.is_empty() {
            front.id = new_id();
        }
        if front.created.is_empty() {
            front.created = today();
        }
        if front.title.is_empty() {
            front.title = note::first_heading(body).unwrap_or_else(|| stem_of(&absolute));
        }
        self.write(&absolute, &note::render(&front, body)?)?;
        self.index_file(&absolute)
    }

    /// Changes a note's kind and tags, leaving its body alone.
    pub fn set_meta(&mut self, path: &str, kind: NoteKind, tags: &[String]) -> Result<NoteSummary> {
        let absolute = paths::resolve_note(&self.root, path)?;
        let (mut front, body) = note::parse(&fs::read_to_string(&absolute)?)?;
        front.kind = kind;
        front.tags = note::clean_tags(tags);
        self.write(&absolute, &note::render(&front, &body)?)?;
        self.index_file(&absolute)
    }

    /// Creates a video note: kind `video`, `source` set to the watch URL.
    pub fn create_video(&mut self, folder: &str, title: &str, source: &str) -> Result<NoteSummary> {
        let note = self.create(folder, title, NoteKind::Video)?;
        let absolute = paths::resolve_note(&self.root, &note.path)?;
        let (mut front, body) = note::parse(&fs::read_to_string(&absolute)?)?;
        front.source = Some(source.to_owned());
        self.write(&absolute, &note::render(&front, &body)?)?;
        self.index_file(&absolute)
    }

    /// Creates a new note in `folder` (vault-relative, "" for the root).
    pub fn create(&mut self, folder: &str, title: &str, kind: NoteKind) -> Result<NoteSummary> {
        let dir = paths::resolve(&self.root, folder)?;
        if !dir.is_dir() {
            return Err(AppError::NotFound(folder.to_owned()));
        }
        let stem = paths::file_stem_for(title);
        let absolute = unique_path(&dir, &stem);
        let front = Frontmatter {
            id: new_id(),
            title: if title.trim().is_empty() {
                stem
            } else {
                title.trim().to_owned()
            },
            kind,
            created: today(),
            ..Frontmatter::default()
        };
        self.write(&absolute, &note::render(&front, "")?)?;
        self.index_file(&absolute)
    }

    /// Creates a folder inside `parent` ("" for the root). Fails if it exists.
    pub fn create_folder(&self, parent: &str, name: &str) -> Result<String> {
        let dir = paths::resolve(&self.root, parent)?;
        if !dir.is_dir() {
            return Err(AppError::NotFound(parent.to_owned()));
        }
        let stem = checked_name(name)?;
        let absolute = dir.join(&stem);
        if absolute.exists() {
            return Err(AppError::AlreadyExists(stem));
        }
        fs::create_dir(&absolute)?;
        self.relative(&absolute)
    }

    /// Renames a note or folder in place and returns its new path. Renaming a
    /// note also updates its frontmatter title, so the title and file agree.
    /// Links to the renamed note (or to notes in a renamed folder) are updated.
    pub fn rename(&mut self, path: &str, new_name: &str) -> Result<String> {
        let source = self.existing_entry(path)?;
        let before = self.index.notes_under(path)?;
        let parent = source.parent().unwrap_or(&self.root).to_path_buf();
        let is_board = source.is_file() && board::is_board(path);
        let is_note = source.is_file() && !is_board;
        let display = new_name
            .trim()
            .trim_end_matches(".md")
            .trim_end_matches(board::BOARD_EXT)
            .trim()
            .to_owned();
        let stem = checked_name(&display)?;
        let target = if is_note {
            parent.join(format!("{stem}.md"))
        } else if is_board {
            parent.join(format!("{stem}{}", board::BOARD_EXT))
        } else {
            parent.join(&stem)
        };
        if target != source {
            // A case-only rename ("api" to "API") is allowed on case-insensitive disks.
            let case_only =
                target.to_string_lossy().to_lowercase() == source.to_string_lossy().to_lowercase();
            if target.exists() && !case_only {
                return Err(AppError::AlreadyExists(self.relative(&target)?));
            }
            fs::rename(&source, &target)?;
            if is_board {
                move_preview(&source, &target)?;
            }
        }
        if is_note {
            let text = fs::read_to_string(&target)?;
            let (mut front, body) = note::parse(&text)?;
            front.title = display;
            self.write(&target, &note::render(&front, &body)?)?;
        }
        let new_path = self.reindex_moved(path, &target)?;
        self.relink(&before, path, &new_path)?;
        self.relink_pictures(path, &new_path)?;
        Ok(new_path)
    }

    /// Moves a note or folder into `to_folder` ("" for the root) and returns
    /// its new path. A folder can't move into itself or its own subfolders.
    /// Path-style links (`[[Folder/Note]]`) to what moved are updated.
    pub fn move_entry(&mut self, path: &str, to_folder: &str) -> Result<String> {
        let source = self.existing_entry(path)?;
        let dest_dir = paths::resolve(&self.root, to_folder)?;
        if !dest_dir.is_dir() {
            return Err(AppError::NotFound(to_folder.to_owned()));
        }
        if dest_dir.starts_with(&source) {
            return Err(AppError::InvalidPath(format!(
                "can't move {path} into itself"
            )));
        }
        let name = source
            .file_name()
            .ok_or_else(|| AppError::InvalidPath(path.to_owned()))?;
        let target = dest_dir.join(name);
        if target == source {
            return Ok(path.to_owned());
        }
        if target.exists() {
            return Err(AppError::AlreadyExists(self.relative(&target)?));
        }
        let before = self.index.notes_under(path)?;
        fs::rename(&source, &target)?;
        if board::is_board(path) {
            move_preview(&source, &target)?;
        }
        let new_path = self.reindex_moved(path, &target)?;
        self.relink(&before, path, &new_path)?;
        self.relink_pictures(path, &new_path)?;
        Ok(new_path)
    }

    /// Moves a note or folder into `.atlas/trash/<id>/`, so a delete can be
    /// undone by hand. Nothing is erased from disk.
    pub fn trash(&mut self, path: &str) -> Result<()> {
        let source = self.existing_entry(path)?;
        let name = source
            .file_name()
            .ok_or_else(|| AppError::InvalidPath(path.to_owned()))?;
        let bin = self.root.join(".atlas").join("trash").join(new_id());
        fs::create_dir_all(&bin)?;
        fs::rename(&source, bin.join(name))?;
        if board::is_board(path) {
            move_preview(&source, &bin.join(name))?;
        }
        self.index.remove_prefix(path)
    }

    /// Writes a note atomically and remembers it as our own write.
    fn write(&mut self, absolute: &Path, contents: &str) -> Result<()> {
        write_atomic(absolute, contents)?;
        self.own_writes
            .insert(absolute.to_path_buf(), content_hash(contents));
        Ok(())
    }

    /// Brings the index up to date after files changed on disk (from the file
    /// watcher). Returns the vault-relative paths that changed because of
    /// another app; changes that are only echoes of Atlas's own writes are
    /// dropped. Folder renames arrive as a removed and an added path.
    pub fn sync_paths(&mut self, changed: &[PathBuf]) -> Result<Vec<String>> {
        let mut outside = Vec::new();
        for absolute in changed {
            let Some(path) = paths::to_relative(&self.root, absolute) else {
                continue;
            };
            // Skip the vault itself, Atlas's own folders and our temp files.
            if path.is_empty() || path.split('/').any(paths::is_ignored) || path.ends_with(".tmp") {
                continue;
            }
            let is_markdown = path.ends_with(".md");
            let is_board = board::is_board(&path);
            if absolute.is_file() {
                if !(is_markdown || is_board) {
                    continue;
                }
                let text = fs::read_to_string(absolute)?;
                if self.own_writes.get(absolute) == Some(&content_hash(&text)) {
                    self.own_writes.remove(absolute);
                    continue;
                }
                // Boards aren't indexed; the UI only needs to hear of them.
                if is_markdown {
                    if let Err(err) = self.index_file(absolute) {
                        eprintln!("atlas: skipped {}: {err}", absolute.display());
                        continue;
                    }
                }
            } else if absolute.is_dir() {
                for file in markdown_files(absolute) {
                    if let Err(err) = self.index_file(&file) {
                        eprintln!("atlas: skipped {}: {err}", file.display());
                    }
                }
            } else {
                // Gone: drop it (a note, or everything under a folder).
                self.own_writes.remove(absolute);
                self.index.remove_prefix(&path)?;
            }
            outside.push(path);
        }
        Ok(outside)
    }

    /// Resolves a path that must already exist and must not be the root.
    fn existing_entry(&self, path: &str) -> Result<PathBuf> {
        if path.is_empty() {
            return Err(AppError::InvalidPath("the vault root".into()));
        }
        let absolute = paths::resolve(&self.root, path)?;
        if !absolute.exists() {
            return Err(AppError::NotFound(path.to_owned()));
        }
        Ok(absolute)
    }

    fn relative(&self, absolute: &Path) -> Result<String> {
        paths::to_relative(&self.root, absolute)
            .ok_or_else(|| AppError::InvalidPath(absolute.display().to_string()))
    }

    /// After a rename or move: drop the old paths and index everything now at `target`.
    fn reindex_moved(&mut self, old_path: &str, target: &Path) -> Result<String> {
        self.index.remove_prefix(old_path)?;
        let files: Vec<PathBuf> = if target.is_dir() {
            markdown_files(target)
        } else if target.extension().is_some_and(|ext| ext == "md") {
            vec![target.to_path_buf()]
        } else {
            // A board: files, not notes, so nothing to index.
            Vec::new()
        };
        for file in files {
            if let Err(err) = self.index_file(&file) {
                eprintln!("atlas: skipped {}: {err}", file.display());
            }
        }
        self.relative(target)
    }

    /// After `old_prefix` became `new_prefix`: rewrites links in every note that
    /// pointed at one of the `moved` notes by a name that no longer matches.
    fn relink(&mut self, moved: &[NoteSummary], old_prefix: &str, new_prefix: &str) -> Result<()> {
        let mut renames: Vec<(String, String)> = Vec::new();
        for old in moved {
            let new_path = format!("{new_prefix}{}", &old.path[old_prefix.len()..]);
            let Some(new) = self.index.get(&new_path)? else {
                continue;
            };
            let (old_stem, old_path, old_title) = note_keys(old);
            let (new_stem, new_path_key, new_title) = note_keys(&new);
            let stem_target = stem_of(Path::new(&new.path));
            let path_target = new.path.trim_end_matches(".md").to_owned();
            if old_path != new_path_key {
                renames.push((old_path, path_target));
            }
            if old_stem != new_stem {
                renames.push((old_stem, stem_target.clone()));
            }
            if old_title != new_title {
                renames.push((old_title, stem_target));
            }
        }
        if renames.is_empty() {
            return Ok(());
        }
        let keys: Vec<String> = renames.iter().map(|(k, _)| k.clone()).collect();
        for source in self.index.sources_linking_to(&keys)? {
            let absolute = paths::resolve_note(&self.root, &source)?;
            let text = fs::read_to_string(&absolute)?;
            let (front, body) = note::parse(&text)?;
            let rewritten = links::rewrite(&body, |key| {
                renames
                    .iter()
                    .find(|(old, _)| old == key)
                    .map(|(_, new)| new.clone())
            });
            if let Some(body) = rewritten {
                self.write(&absolute, &note::render(&front, &body)?)?;
                self.index_file(&absolute)?;
            }
        }
        Ok(())
    }

    /// After `old` (a note, board, picture or folder) became `new`: rewrites
    /// picture links in every note so they still find their files, both links
    /// to anything that moved and links in notes that moved themselves.
    fn relink_pictures(&mut self, old: &str, new: &str) -> Result<()> {
        let under = |path: &str, prefix: &str| {
            path.strip_prefix(prefix)
                .filter(|rest| rest.is_empty() || rest.starts_with('/'))
                .map(str::to_owned)
        };
        // A board's picture moves with it.
        let old_picture = board::is_board(old).then(|| format!("{old}.svg"));
        let moved = |path: &str| {
            if old_picture.as_deref() == Some(path) {
                return Some(format!("{new}.svg"));
            }
            under(path, old).map(|rest| format!("{new}{rest}"))
        };
        for note in self.index.all_notes()? {
            let old_path = under(&note.path, new)
                .map_or_else(|| note.path.clone(), |rest| format!("{old}{rest}"));
            let (old_dir, new_dir) = (
                pictures::folder_of(&old_path),
                pictures::folder_of(&note.path),
            );
            let absolute = paths::resolve_note(&self.root, &note.path)?;
            let text = fs::read_to_string(&absolute)?;
            let (front, body) = note::parse(&text)?;
            if let Some(body) = pictures::relink(&body, old_dir, new_dir, moved) {
                self.write(&absolute, &note::render(&front, &body)?)?;
                self.index_file(&absolute)?;
            }
        }
        Ok(())
    }

    /// Saves a captured frame for the note at `note_path` into
    /// `_attachments/<note name>/` and returns where it went.
    pub fn save_capture(
        &self,
        note_path: &str,
        image: &image::RgbaImage,
        seconds: f64,
    ) -> Result<Capture> {
        let note = paths::resolve_note(&self.root, note_path)?;
        let stem = stem_of(&note);
        let dir = self.root.join("_attachments").join(&stem);
        fs::create_dir_all(&dir)?;
        let (bytes, ext) = crate::capture::encode(image)?;
        let file = crate::capture::capture_path(&dir, &stem, seconds, ext);
        let tmp = file.with_extension(format!("{ext}.tmp"));
        fs::write(&tmp, bytes)?;
        fs::rename(&tmp, &file)?;
        let path = self.relative(&file)?;
        let depth = note_path.matches('/').count();
        let src = format!("{}{}", "../".repeat(depth), encode_path(&path));
        Ok(Capture { path, src })
    }

    /// Writes `bytes` as `name` in the note's attachment folder (a free name
    /// if it's taken) and returns where it went, like a capture.
    pub fn save_attachment(&self, note_path: &str, name: &str, bytes: &[u8]) -> Result<Capture> {
        let note = paths::resolve_note(&self.root, note_path)?;
        let stem = stem_of(&note);
        let dir = self.root.join("_attachments").join(&stem);
        fs::create_dir_all(&dir)?;
        let name = checked_name(name)?;
        let first = dir.join(&name);
        let file = if first.exists() {
            crate::archive::free_name(&dir, &name, "copy")
        } else {
            first
        };
        fs::write(&file, bytes)?;
        let path = self.relative(&file)?;
        let depth = note_path.matches('/').count();
        let src = format!("{}{}", "../".repeat(depth), encode_path(&path));
        Ok(Capture { path, src })
    }

    pub fn cached_transcript(
        &self,
        video_id: &str,
    ) -> Result<Option<crate::transcript::Transcript>> {
        self.index.transcript(video_id)
    }

    pub fn cache_transcript(&mut self, transcript: &crate::transcript::Transcript) -> Result<()> {
        let now = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| i64::try_from(d.as_secs()).unwrap_or_default())
            .unwrap_or_default();
        self.index.store_transcript(transcript, now)
    }

    /// The note a `[[link]]` target points to, if any.
    /// The notes directly inside `folder` (not in its subfolders), by title.
    pub fn notes_in(&self, folder: &str) -> Result<Vec<NoteSummary>> {
        let mut notes: Vec<NoteSummary> = self
            .index
            .notes_under(folder)?
            .into_iter()
            .filter(|n| n.folder == folder)
            .collect();
        notes.sort_by_key(|n| n.title.to_lowercase());
        Ok(notes)
    }

    pub fn resolve_link(&self, target: &str) -> Result<Option<NoteSummary>> {
        self.index.resolve(target)
    }

    pub fn backlinks(&self, path: &str) -> Result<Vec<Backlink>> {
        paths::resolve_note(&self.root, path)?;
        self.index.backlinks(path)
    }

    pub fn recent(&self, limit: u32) -> Result<Vec<NoteSummary>> {
        self.index.recent(limit)
    }

    pub fn search(&self, query: &str, limit: u32) -> Result<Vec<SearchHit>> {
        self.index.search(query, limit)
    }
}

/// Every Markdown file under `dir`, skipping hidden and Atlas-owned folders.
fn markdown_files(dir: &Path) -> Vec<PathBuf> {
    WalkDir::new(dir)
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !paths::is_ignored(&e.file_name().to_string_lossy()))
        .filter_map(std::result::Result::ok)
        .filter(|e| e.file_type().is_file() && e.path().extension().is_some_and(|x| x == "md"))
        .map(walkdir::DirEntry::into_path)
        .collect()
}

/// A user-typed name made safe for disk; rejects empty and reserved names.
fn checked_name(name: &str) -> Result<String> {
    if name.trim().is_empty() {
        return Err(AppError::InvalidPath("a name is required".into()));
    }
    let stem = paths::file_stem_for(name);
    if paths::is_ignored(&stem) {
        return Err(AppError::InvalidPath(format!("{stem} is reserved")));
    }
    Ok(stem)
}

/// Percent-encodes a vault path for a Markdown link (spaces, `(`, `)`, `#`, …),
/// keeping `/` and Unicode letters readable.
fn encode_path(path: &str) -> String {
    path.chars()
        .map(|c| match c {
            ' ' => "%20".to_owned(),
            '(' => "%28".to_owned(),
            ')' => "%29".to_owned(),
            '#' => "%23".to_owned(),
            '%' => "%25".to_owned(),
            '?' => "%3F".to_owned(),
            '<' => "%3C".to_owned(),
            '>' => "%3E".to_owned(),
            _ => c.to_string(),
        })
        .collect()
}

fn content_hash(text: &str) -> u64 {
    let mut hasher = DefaultHasher::new();
    text.hash(&mut hasher);
    hasher.finish()
}

fn new_id() -> String {
    ulid::Ulid::new().to_string()
}

fn today() -> String {
    let format = time::macros::format_description!("[year]-[month]-[day]");
    time::OffsetDateTime::now_utc()
        .date()
        .format(&format)
        .unwrap_or_default()
}

/// Moves a board's picture along with the board, if it has one yet.
fn move_preview(from_board: &Path, to_board: &Path) -> Result<()> {
    let from = board::preview_of(from_board);
    if from.is_file() {
        fs::rename(from, board::preview_of(to_board))?;
    }
    Ok(())
}

fn stem_of(path: &Path) -> String {
    path.file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "Untitled".into())
}

fn modified_secs(path: &Path) -> i64 {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .and_then(|d| i64::try_from(d.as_secs()).ok())
        .unwrap_or_default()
}

/// `dir/stem.md`, or `dir/stem 2.md`, `dir/stem 3.md`… if taken.
fn unique_path(dir: &Path, stem: &str) -> PathBuf {
    let first = dir.join(format!("{stem}.md"));
    if !first.exists() {
        return first;
    }
    (2..)
        .map(|n| dir.join(format!("{stem} {n}.md")))
        .find(|p| !p.exists())
        .unwrap_or(first)
}

/// Writes to a temp file next to the target, then renames, so a crash mid-save
/// never leaves a half-written note.
fn write_atomic(path: &Path, contents: &str) -> Result<()> {
    let tmp = path.with_extension("md.tmp");
    fs::write(&tmp, contents)?;
    fs::rename(&tmp, path)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_vault() -> (tempfile::TempDir, Vault) {
        let dir = tempfile::tempdir().unwrap();
        let vault = Vault::open(dir.path().join("vault")).unwrap();
        (dir, vault)
    }

    #[test]
    fn new_vault_is_seeded_and_indexed() {
        let (_dir, vault) = temp_vault();
        assert_eq!(vault.info().unwrap().note_count, 1);
        let tree = vault.tree().unwrap();
        let names: Vec<_> = tree
            .iter()
            .map(|n| match n {
                TreeNode::Folder { name, .. }
                | TreeNode::Note { name, .. }
                | TreeNode::Board { name, .. } => name.as_str(),
            })
            .collect();
        assert_eq!(
            names,
            [
                "AI Design",
                "Concepts",
                "System Design",
                "Welcome to Atlas.md"
            ]
        );
    }

    #[test]
    fn create_save_read_and_search() {
        let (_dir, mut vault) = temp_vault();
        let created = vault
            .create("System Design", "URL shortener", NoteKind::CaseStudy)
            .unwrap();
        assert_eq!(created.path, "System Design/URL shortener.md");
        assert_eq!(created.folder, "System Design");

        vault
            .save(
                &created.path,
                "Turn an ID into base62 so we never run out of keys.\n",
            )
            .unwrap();
        let note = vault.read(&created.path).unwrap();
        assert_eq!(note.front.kind, NoteKind::CaseStudy);
        assert_eq!(note.front.id, created.id);
        assert!(note.body.starts_with("Turn an ID"));

        let hits = vault.search("base62", 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].note.title, "URL shortener");

        let second = vault
            .create("System Design", "URL shortener", NoteKind::Note)
            .unwrap();
        assert_eq!(second.path, "System Design/URL shortener 2.md");
    }

    #[test]
    fn imported_markdown_without_frontmatter_gets_one_on_save() {
        let (dir, mut vault) = temp_vault();
        let file = dir.path().join("vault/Concepts/CAP.md");
        fs::write(&file, "# CAP theorem\n\nPick two.\n").unwrap();
        vault.reindex().unwrap();
        let summary = vault.read("Concepts/CAP.md").unwrap().summary;
        assert_eq!(summary.title, "CAP theorem");
        assert!(summary.id.starts_with("path:"));

        let saved = vault
            .save("Concepts/CAP.md", "# CAP theorem\n\nPick two.\n")
            .unwrap();
        assert!(!saved.id.starts_with("path:"));
        let text = fs::read_to_string(&file).unwrap();
        assert!(text.starts_with("---\nid: "));
    }

    #[test]
    fn rename_note_updates_file_title_and_index() {
        let (dir, mut vault) = temp_vault();
        let note = vault.create("Concepts", "CAP", NoteKind::Concept).unwrap();
        vault.save(&note.path, "Pick two.\n").unwrap();
        let new_path = vault.rename(&note.path, "CAP theorem").unwrap();
        assert_eq!(new_path, "Concepts/CAP theorem.md");
        assert!(!dir.path().join("vault/Concepts/CAP.md").exists());
        let read = vault.read(&new_path).unwrap();
        assert_eq!(read.front.title, "CAP theorem");
        assert_eq!(read.front.id, note.id);
        assert_eq!(vault.search("pick", 10).unwrap()[0].note.path, new_path);
    }

    #[test]
    fn rename_refuses_to_overwrite() {
        let (_dir, mut vault) = temp_vault();
        let a = vault.create("Concepts", "A", NoteKind::Note).unwrap();
        vault.create("Concepts", "B", NoteKind::Note).unwrap();
        assert!(matches!(
            vault.rename(&a.path, "B"),
            Err(AppError::AlreadyExists(_))
        ));
        assert!(matches!(
            vault.rename(&a.path, "  "),
            Err(AppError::InvalidPath(_))
        ));
        assert!(matches!(
            vault.rename(&a.path, "_attachments"),
            Err(AppError::InvalidPath(_))
        ));
    }

    #[test]
    fn rename_and_move_folders_reindex_children() {
        let (_dir, mut vault) = temp_vault();
        let note = vault
            .create("System Design", "Cache", NoteKind::Note)
            .unwrap();
        let folder = vault.rename("System Design", "Architecture").unwrap();
        assert_eq!(folder, "Architecture");
        assert!(vault.read("Architecture/Cache.md").is_ok());
        assert!(vault.read(&note.path).is_err());

        let moved = vault.move_entry("Architecture", "Concepts").unwrap();
        assert_eq!(moved, "Concepts/Architecture");
        let recent: Vec<_> = vault
            .recent(10)
            .unwrap()
            .into_iter()
            .map(|n| n.path)
            .collect();
        assert!(recent.contains(&"Concepts/Architecture/Cache.md".to_owned()));
        assert!(!recent.iter().any(|p| p.starts_with("Architecture/")));
    }

    #[test]
    fn move_rejects_cycles_and_collisions() {
        let (_dir, mut vault) = temp_vault();
        vault.create_folder("Concepts", "Inner").unwrap();
        assert!(vault.move_entry("Concepts", "Concepts/Inner").is_err());
        assert!(vault.move_entry("Concepts", "Concepts").is_err());
        let a = vault.create("", "Dup", NoteKind::Note).unwrap();
        vault.create("Concepts", "Dup", NoteKind::Note).unwrap();
        assert!(matches!(
            vault.move_entry(&a.path, "Concepts"),
            Err(AppError::AlreadyExists(_))
        ));
        assert_eq!(vault.move_entry(&a.path, "").unwrap(), a.path);
    }

    #[test]
    fn renaming_a_note_rewrites_links_to_it() {
        let (_dir, mut vault) = temp_vault();
        let target = vault.create("", "Rate limiter", NoteKind::Note).unwrap();
        let a = vault.create("", "A", NoteKind::Note).unwrap();
        vault
            .save(
                &a.path,
                "See [[rate limiter|limits]] and [[Rate limiter#Algorithms]].\n`[[Rate limiter]]`",
            )
            .unwrap();
        assert_eq!(vault.backlinks(&target.path).unwrap().len(), 1);

        let renamed = vault.rename(&target.path, "Token bucket").unwrap();
        let body = vault.read(&a.path).unwrap().body;
        assert!(body.contains("[[Token bucket|limits]]"));
        assert!(body.contains("[[Token bucket#Algorithms]]"));
        assert!(body.contains("`[[Rate limiter]]`"), "code is untouched");
        assert_eq!(vault.backlinks(&renamed).unwrap()[0].note.path, a.path);
    }

    #[test]
    fn moving_a_folder_rewrites_path_links_only() {
        let (_dir, mut vault) = temp_vault();
        vault.create_folder("", "Old").unwrap();
        vault.create_folder("", "New").unwrap();
        vault.create("Old", "Cache", NoteKind::Note).unwrap();
        let a = vault.create("", "A", NoteKind::Note).unwrap();
        vault.save(&a.path, "[[Old/Cache]] and [[Cache]]").unwrap();
        vault.move_entry("Old", "New").unwrap();
        assert_eq!(
            vault.read(&a.path).unwrap().body.trim(),
            "[[New/Old/Cache]] and [[Cache]]"
        );
        assert_eq!(
            vault.resolve_link("cache").unwrap().unwrap().path,
            "New/Old/Cache.md"
        );
    }

    #[test]
    fn sync_ignores_own_writes_and_picks_up_outside_edits() {
        let (_dir, mut vault) = temp_vault();
        let root = vault.root().to_path_buf();
        let note = vault.create("", "Queue", NoteKind::Note).unwrap();
        vault.save(&note.path, "first").unwrap();
        let file = root.join("Queue.md");
        assert!(vault
            .sync_paths(std::slice::from_ref(&file))
            .unwrap()
            .is_empty());

        fs::write(&file, "---\ntitle: Queue\n---\nedited in vim [[Other]]\n").unwrap();
        let outside = root.join("Outside.md");
        fs::write(&outside, "# From elsewhere\n").unwrap();
        let changed = vault
            .sync_paths(&[file.clone(), outside.clone(), root.join(".atlas/x")])
            .unwrap();
        assert_eq!(changed, ["Queue.md", "Outside.md"]);
        assert_eq!(vault.search("vim", 5).unwrap().len(), 1);
        assert_eq!(
            vault.resolve_link("from elsewhere").unwrap().unwrap().path,
            "Outside.md"
        );

        fs::remove_file(&outside).unwrap();
        assert_eq!(vault.sync_paths(&[outside]).unwrap(), ["Outside.md"]);
        assert!(vault.resolve_link("Outside").unwrap().is_none());
    }

    #[test]
    fn set_meta_changes_kind_and_tags_only() {
        let (_dir, mut vault) = temp_vault();
        let note = vault.create("", "Kafka", NoteKind::Note).unwrap();
        vault.save(&note.path, "Partitions and offsets.").unwrap();
        let updated = vault
            .set_meta(
                &note.path,
                NoteKind::Concept,
                &["#streaming".into(), "Streaming".into()],
            )
            .unwrap();
        assert_eq!(updated.kind, NoteKind::Concept);
        assert_eq!(updated.tags, ["streaming"]);
        assert_eq!(
            vault.read(&note.path).unwrap().body,
            "Partitions and offsets."
        );
    }

    #[test]
    fn captures_are_saved_beside_the_note_with_a_relative_src() {
        let (_dir, mut vault) = temp_vault();
        let note = vault
            .create("System Design", "Chat app (talk)", NoteKind::Video)
            .unwrap();
        let capture = vault
            .save_capture(&note.path, &image::RgbaImage::new(32, 18), 754.0)
            .unwrap();
        assert_eq!(
            capture.path,
            "_attachments/Chat app (talk)/Chat app (talk) 12-34.png"
        );
        assert_eq!(
            capture.src,
            "../_attachments/Chat%20app%20%28talk%29/Chat%20app%20%28talk%29%2012-34.png"
        );
        assert!(vault.root().join(&capture.path).is_file());
        assert!(vault
            .save_capture("../outside.md", &image::RgbaImage::new(1, 1), 0.0)
            .is_err());
    }

    #[test]
    fn photographic_frames_are_saved_as_smaller_jpegs_and_drawings_stay_png() {
        let (_dir, mut vault) = temp_vault();
        let note = vault
            .create("System Design", "Talk", NoteKind::Video)
            .unwrap();
        // A smooth gradient with a little grain, like a video frame.
        let photo = image::RgbaImage::from_fn(320, 180, |x, y| {
            let grain = (x * 7 + y * 13) % 5;
            image::Rgba([(x / 2 + grain) as u8, (y + grain) as u8, 120, 255])
        });
        let shot = vault.save_capture(&note.path, &photo, 10.0).unwrap();
        assert!(shot.path.ends_with("Talk 00-10.jpg"), "{}", shot.path);
        let bytes = std::fs::read(vault.root().join(&shot.path)).unwrap();
        assert_eq!(&bytes[..2], [0xFF, 0xD8]);
        // Flat colour with sharp edges: PNG stores it smaller and cleaner.
        let drawing = image::RgbaImage::from_fn(320, 180, |x, _| {
            if x < 160 {
                image::Rgba([255, 255, 255, 255])
            } else {
                image::Rgba([0, 0, 0, 255])
            }
        });
        let flat = vault.save_capture(&note.path, &drawing, 20.0).unwrap();
        assert!(flat.path.ends_with("Talk 00-20.png"), "{}", flat.path);
    }

    #[test]
    fn trash_moves_out_of_the_vault_and_index() {
        let (dir, mut vault) = temp_vault();
        vault.create("AI Design", "RAG", NoteKind::Note).unwrap();
        vault.trash("AI Design").unwrap();
        assert!(!dir.path().join("vault/AI Design").exists());
        assert!(vault
            .recent(10)
            .unwrap()
            .iter()
            .all(|n| !n.path.starts_with("AI Design/")));
        let trash = dir.path().join("vault/.atlas/trash");
        let bin = fs::read_dir(&trash)
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        assert!(bin.join("AI Design/RAG.md").exists());
        assert!(vault.trash("").is_err());
    }

    #[test]
    fn create_folder_validates() {
        let (_dir, vault) = temp_vault();
        assert_eq!(vault.create_folder("", "Papers").unwrap(), "Papers");
        assert!(matches!(
            vault.create_folder("", "Papers"),
            Err(AppError::AlreadyExists(_))
        ));
        assert!(vault.create_folder("Nope", "X").is_err());
    }

    #[test]
    fn rejects_paths_outside_the_vault() {
        let (_dir, mut vault) = temp_vault();
        assert!(vault.read("../secret.md").is_err());
        assert!(vault.save("/etc/x.md", "nope").is_err());
        assert!(vault.create("../", "x", NoteKind::Note).is_err());
    }
}
