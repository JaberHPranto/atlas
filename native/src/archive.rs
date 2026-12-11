//! Moving a vault (or one folder of it) in and out as a `.zip`.
//!
//! The vault is plain files, so an export is a zip of them and an import
//! unpacks one, so it also takes a zipped Markdown folder, an Obsidian vault
//! or a Notion export. Imports never overwrite: a file that differs from the
//! one already there is kept next to it under an "(imported)" name.
//! Everything in an archive is untrusted: names are checked one component at
//! a time and sizes are capped.

use std::fs;
use std::io::{Cursor, Read};
use std::path::Path;

use serde::Serialize;
use walkdir::WalkDir;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::error::{AppError, Result};
use crate::vault::paths;

/// Most entries and bytes an import accepts, so a hostile zip can't fill the disk.
const MAX_ENTRIES: usize = 50_000;
const MAX_FILE_BYTES: u64 = 100 * 1024 * 1024;
const MAX_TOTAL_BYTES: u64 = 2 * 1024 * 1024 * 1024;

/// What an import did.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    /// New files written.
    pub added: u32,
    /// Files that clashed with a different file and were kept under a new name.
    pub renamed: u32,
    /// Identical files already there, and entries that can't be used.
    pub skipped: u32,
}

fn bad_zip(err: impl std::fmt::Display) -> AppError {
    AppError::InvalidNote(format!("not a usable zip file: {err}"))
}

/// Zips `folder` of the vault at `root` ("" for all of it). Names inside the
/// archive are relative to that folder. Atlas's own folder and hidden files
/// are left out; attachments are included.
pub fn export(root: &Path, folder: &str) -> Result<Vec<u8>> {
    let base = paths::resolve(root, folder)?;
    if !base.is_dir() {
        return Err(AppError::NotFound(folder.to_owned()));
    }
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let walk = WalkDir::new(&base).follow_links(false).into_iter();
    for entry in
        walk.filter_entry(|e| e.depth() == 0 || !e.file_name().to_string_lossy().starts_with('.'))
    {
        let entry = entry.map_err(|e| AppError::Io(e.to_string()))?;
        if !entry.file_type().is_file() {
            continue;
        }
        let Some(name) = paths::to_relative(&base, entry.path()) else {
            continue;
        };
        zip.start_file(name, options).map_err(bad_zip)?;
        let mut file = fs::File::open(entry.path())?;
        std::io::copy(&mut file, &mut zip)?;
    }
    Ok(zip.finish().map_err(bad_zip)?.into_inner())
}

/// A Notion export names things "Page 0123…ef" (a space and 32 hex digits); drop the id.
fn without_notion_id(part: &str) -> String {
    let (stem, ext) = match part.rfind('.') {
        Some(i) if i > 0 => part.split_at(i),
        _ => (part, ""),
    };
    let bytes = stem.as_bytes();
    let has_id = bytes.len() > 33
        && bytes[bytes.len() - 33] == b' '
        && bytes[bytes.len() - 32..].iter().all(u8::is_ascii_hexdigit);
    if has_id {
        format!("{}{ext}", stem[..stem.len() - 33].trim_end())
    } else {
        part.to_owned()
    }
}

/// The usable parts of an archive entry's name, or `None` if it should be skipped:
/// hidden files, `__MACOSX`, `..`, names with characters a file can't have on
/// Windows, and anything else that isn't a plain relative path.
fn entry_parts(name: &str) -> Option<Vec<String>> {
    const UNSAFE: [char; 8] = [':', '*', '?', '"', '<', '>', '|', '\0'];
    let mut parts = Vec::new();
    for part in name.replace('\\', "/").split('/').filter(|p| !p.is_empty()) {
        if part == "." || part == ".." || part.starts_with('.') || part == "__MACOSX" {
            return None;
        }
        if part.chars().any(|c| UNSAFE.contains(&c) || c.is_control()) {
            return None;
        }
        parts.push(part.to_owned());
    }
    (!parts.is_empty()).then_some(parts)
}

/// `Note.md` → `Note (imported).md`, then `Note (imported 2).md`, … for `tag` "imported".
pub(crate) fn free_name(dir: &Path, file: &str, tag: &str) -> std::path::PathBuf {
    let (stem, ext) = match file.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s, format!(".{e}")),
        _ => (file, String::new()),
    };
    for n in 1.. {
        let label = if n == 1 {
            tag.to_owned()
        } else {
            format!("{tag} {n}")
        };
        let candidate = dir.join(format!("{stem} ({label}){ext}"));
        if !candidate.exists() {
            return candidate;
        }
    }
    unreachable!("an unused name always turns up")
}

/// Unpacks `zip` into `folder` of the vault at `root` ("" for its top).
pub fn import(root: &Path, folder: &str, zip: Vec<u8>) -> Result<ImportReport> {
    let target = paths::resolve(root, folder)?;
    let mut archive = ZipArchive::new(Cursor::new(zip)).map_err(bad_zip)?;
    if archive.len() > MAX_ENTRIES {
        return Err(AppError::InvalidNote(format!(
            "the zip has more than {MAX_ENTRIES} files"
        )));
    }
    let mut report = ImportReport::default();
    let mut total: u64 = 0;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(bad_zip)?;
        if entry.is_dir() {
            continue;
        }
        let Some(parts) = entry_parts(entry.name()) else {
            report.skipped += 1;
            continue;
        };
        if entry.size() > MAX_FILE_BYTES {
            report.skipped += 1;
            continue;
        }
        // Read at most one byte past the cap: the declared size can lie.
        let mut bytes = Vec::new();
        entry
            .by_ref()
            .take(MAX_FILE_BYTES + 1)
            .read_to_end(&mut bytes)?;
        if bytes.len() as u64 > MAX_FILE_BYTES {
            report.skipped += 1;
            continue;
        }
        total += bytes.len() as u64;
        if total > MAX_TOTAL_BYTES {
            return Err(AppError::InvalidNote("the zip is too big to import".into()));
        }
        let mut dest = target.clone();
        let (file, folders) = parts.split_last().expect("entry_parts is never empty");
        for part in folders {
            dest.push(without_notion_id(part));
        }
        let file = without_notion_id(file);
        fs::create_dir_all(&dest)?;
        let path = dest.join(&file);
        if path.is_file() {
            if fs::read(&path)? == bytes {
                report.skipped += 1;
                continue;
            }
            fs::write(free_name(&dest, &file, "imported"), &bytes)?;
            report.renamed += 1;
        } else {
            fs::write(&path, &bytes)?;
            report.added += 1;
        }
    }
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vault(dir: &Path) -> std::path::PathBuf {
        let root = dir.join("v");
        fs::create_dir_all(root.join("Notes/Deep")).unwrap();
        fs::create_dir_all(root.join("_attachments")).unwrap();
        fs::create_dir_all(root.join(".atlas")).unwrap();
        fs::write(root.join("Notes/A.md"), "alpha").unwrap();
        fs::write(root.join("Notes/Deep/B.md"), "beta").unwrap();
        fs::write(root.join("_attachments/p.png"), [1, 2, 3]).unwrap();
        fs::write(root.join(".atlas/secret"), "x").unwrap();
        root
    }

    fn zip_of(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        for (name, data) in files {
            zip.start_file(*name, SimpleFileOptions::default()).unwrap();
            std::io::Write::write_all(&mut zip, data).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    #[test]
    fn export_then_import_rebuilds_the_files_and_leaves_atlas_data_out() {
        let tmp = tempfile::tempdir().unwrap();
        let root = vault(tmp.path());
        let bytes = export(&root, "").unwrap();
        let names: Vec<String> = ZipArchive::new(Cursor::new(bytes.clone()))
            .unwrap()
            .file_names()
            .map(str::to_owned)
            .collect();
        assert!(names.contains(&"Notes/Deep/B.md".to_owned()));
        assert!(names.contains(&"_attachments/p.png".to_owned()));
        assert!(!names.iter().any(|n| n.contains(".atlas")));

        let other = tmp.path().join("other");
        fs::create_dir_all(&other).unwrap();
        let report = import(&other, "", bytes).unwrap();
        assert_eq!(report.added, 3);
        assert_eq!(
            fs::read_to_string(other.join("Notes/A.md")).unwrap(),
            "alpha"
        );
    }

    #[test]
    fn a_folder_exports_relative_to_itself_and_imports_into_another_folder() {
        let tmp = tempfile::tempdir().unwrap();
        let root = vault(tmp.path());
        let bytes = export(&root, "Notes").unwrap();
        let report = import(&root, "Copy", bytes).unwrap();
        assert_eq!(report.added, 2);
        assert!(root.join("Copy/Deep/B.md").is_file());
        assert!(export(&root, "Missing").is_err());
        assert!(export(&root, "../x").is_err());
    }

    #[test]
    fn importing_never_overwrites_and_skips_identical_files() {
        let tmp = tempfile::tempdir().unwrap();
        let root = vault(tmp.path());
        let report = import(
            &root,
            "Notes",
            zip_of(&[("A.md", b"alpha"), ("Deep/B.md", b"changed")]),
        )
        .unwrap();
        assert_eq!((report.added, report.renamed, report.skipped), (0, 1, 1));
        assert_eq!(
            fs::read_to_string(root.join("Notes/Deep/B.md")).unwrap(),
            "beta"
        );
        assert_eq!(
            fs::read_to_string(root.join("Notes/Deep/B (imported).md")).unwrap(),
            "changed"
        );
        import(&root, "Notes", zip_of(&[("Deep/B.md", b"changed again")])).unwrap();
        assert!(root.join("Notes/Deep/B (imported 2).md").is_file());
    }

    #[test]
    fn hostile_names_are_skipped() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("v");
        fs::create_dir_all(&root).unwrap();
        let report = import(
            &root,
            "",
            zip_of(&[
                ("../escape.md", b"x"),
                ("/abs.md", b"x"),
                ("a/../../b.md", b"x"),
                (".obsidian/app.json", b"x"),
                ("__MACOSX/._a.md", b"x"),
                ("C:evil.md", b"x"),
                ("ok.md", b"fine"),
            ]),
        )
        .unwrap();
        assert_eq!(report.added, 2, "{report:?}");
        assert_eq!(report.skipped, 5);
        assert!(!tmp.path().join("escape.md").exists());
        assert!(import(&root, "..", zip_of(&[("a.md", b"x")])).is_err());
        assert!(import(&root, "", b"not a zip".to_vec()).is_err());
    }

    #[test]
    fn notion_ids_are_dropped_from_names() {
        let id = "0123456789abcdef0123456789abcdef";
        assert_eq!(without_notion_id(&format!("Plan {id}.md")), "Plan.md");
        assert_eq!(without_notion_id(&format!("Folder {id}")), "Folder");
        assert_eq!(without_notion_id("Plan.md"), "Plan.md");
        assert_eq!(
            without_notion_id("Just words here and there now 123.md"),
            "Just words here and there now 123.md"
        );
    }
}
