//! The vault: a folder of Markdown notes plus a rebuildable SQLite index in
//! `<vault>/.atlas/index.db`. All file access for notes goes through here.

pub mod index;
pub mod note;
pub mod paths;

use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;
use walkdir::WalkDir;

use crate::error::{AppError, Result};
use index::{Index, NoteSummary, SearchHit};
use note::{Frontmatter, NoteKind};

const WELCOME: &str = include_str!("welcome.md");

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

/// One entry of the library tree: a folder with children, or a note.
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
}

pub struct Vault {
    root: PathBuf,
    index: Index,
}

impl Vault {
    /// Opens a vault, creating the folder (with a welcome note) if it's new,
    /// and rebuilds the index from the files on disk.
    pub fn open(root: impl Into<PathBuf>) -> Result<Self> {
        let root = root.into();
        let is_new = !root.exists();
        fs::create_dir_all(root.join(".atlas"))?;
        fs::create_dir_all(root.join("_attachments"))?;
        let index = Index::open(&root.join(".atlas").join("index.db"))?;
        let mut vault = Self { root, index };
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
        self.index.upsert(&summary, &body)?;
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
            }
        }
        let key = |n: &TreeNode| match n {
            TreeNode::Folder { name, .. } | TreeNode::Note { name, .. } => name.to_lowercase(),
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
        write_atomic(&absolute, &note::render(&front, body)?)?;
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
        fs::write(&absolute, note::render(&front, "")?)?;
        self.index_file(&absolute)
    }

    pub fn create_folder(&self, parent: &str, name: &str) -> Result<String> {
        let dir = paths::resolve(&self.root, parent)?;
        let stem = paths::file_stem_for(name);
        let absolute = dir.join(&stem);
        fs::create_dir_all(&absolute)?;
        paths::to_relative(&self.root, &absolute).ok_or(AppError::InvalidPath(stem))
    }

    pub fn recent(&self, limit: u32) -> Result<Vec<NoteSummary>> {
        self.index.recent(limit)
    }

    pub fn search(&self, query: &str, limit: u32) -> Result<Vec<SearchHit>> {
        self.index.search(query, limit)
    }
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
                TreeNode::Folder { name, .. } | TreeNode::Note { name, .. } => name.as_str(),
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
    fn rejects_paths_outside_the_vault() {
        let (_dir, mut vault) = temp_vault();
        assert!(vault.read("../secret.md").is_err());
        assert!(vault.save("/etc/x.md", "nope").is_err());
        assert!(vault.create("../", "x", NoteKind::Note).is_err());
    }
}
