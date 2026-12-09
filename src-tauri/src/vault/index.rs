//! SQLite index over the vault. The Markdown files are the source of truth;
//! this index can be thrown away and rebuilt at any time. It powers the
//! library list, "recent notes" and full-text search (FTS5).

use std::path::Path;

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use super::note::NoteKind;
use crate::error::Result;

/// What the index knows about one note.
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct NoteSummary {
    pub id: String,
    pub path: String,
    pub title: String,
    pub kind: NoteKind,
    pub folder: String,
    pub source: Option<String>,
    pub tags: Vec<String>,
    /// Last modified, seconds since the Unix epoch. Exported as a JS number
    /// (safe until the year 285,000,000).
    #[specta(type = f64)]
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub note: NoteSummary,
    /// A short excerpt; matched words are wrapped in `\u{2}` … `\u{3}`.
    pub snippet: String,
}

pub struct Index {
    conn: Connection,
}

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS notes (
    path       TEXT PRIMARY KEY,
    id         TEXT NOT NULL,
    title      TEXT NOT NULL,
    kind       TEXT NOT NULL,
    folder     TEXT NOT NULL,
    source     TEXT,
    tags       TEXT NOT NULL DEFAULT '[]',
    updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS notes_updated ON notes(updated_at DESC);
CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
    path UNINDEXED, title, body, tokenize = 'unicode61 remove_diacritics 2'
);
";

impl Index {
    /// Opens (or creates) the index database at `db_path`.
    pub fn open(db_path: &Path) -> Result<Self> {
        let conn = Connection::open(db_path)?;
        Self::init(conn)
    }

    /// An in-memory index, for tests.
    #[cfg(test)]
    pub fn in_memory() -> Result<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(conn: Connection) -> Result<Self> {
        conn.pragma_update_and_check(None, "journal_mode", "WAL", |_| Ok(()))?;
        conn.execute_batch(SCHEMA)?;
        Ok(Self { conn })
    }

    /// Removes everything, before a full rebuild.
    pub fn clear(&mut self) -> Result<()> {
        self.conn
            .execute_batch("DELETE FROM notes; DELETE FROM notes_fts;")?;
        Ok(())
    }

    /// Inserts or replaces one note and its searchable text.
    pub fn upsert(&mut self, note: &NoteSummary, body: &str) -> Result<()> {
        let tx = self.conn.transaction()?;
        let tags = serde_json::to_string(&note.tags).unwrap_or_else(|_| "[]".into());
        tx.execute(
            "INSERT INTO notes (path, id, title, kind, folder, source, tags, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(path) DO UPDATE SET id = ?2, title = ?3, kind = ?4, folder = ?5,
               source = ?6, tags = ?7, updated_at = ?8",
            params![
                note.path,
                note.id,
                note.title,
                kind_to_str(note.kind),
                note.folder,
                note.source,
                tags,
                note.updated_at
            ],
        )?;
        tx.execute("DELETE FROM notes_fts WHERE path = ?1", params![note.path])?;
        tx.execute(
            "INSERT INTO notes_fts (path, title, body) VALUES (?1, ?2, ?3)",
            params![note.path, note.title, body],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Drops a note, or every note under a folder, from the index. `prefix` is
    /// a note path or a folder path; matching is by whole path segments, so
    /// removing "Design" never touches "Design Patterns/x.md".
    pub fn remove_prefix(&mut self, prefix: &str) -> Result<()> {
        let folder_prefix = format!("{prefix}/");
        let len = i64::try_from(folder_prefix.chars().count()).unwrap_or(i64::MAX);
        let tx = self.conn.transaction()?;
        for table in ["notes", "notes_fts"] {
            tx.execute(
                &format!("DELETE FROM {table} WHERE path = ?1 OR substr(path, 1, ?3) = ?2"),
                params![prefix, folder_prefix, len],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn get(&self, path: &str) -> Result<Option<NoteSummary>> {
        let mut stmt = self
            .conn
            .prepare(&format!("{SELECT_NOTE} WHERE path = ?1"))?;
        Ok(stmt.query_row(params![path], row_to_summary).optional()?)
    }

    pub fn count(&self) -> Result<u32> {
        Ok(self
            .conn
            .query_row("SELECT COUNT(*) FROM notes", [], |r| r.get(0))?)
    }

    /// Most recently edited notes first.
    pub fn recent(&self, limit: u32) -> Result<Vec<NoteSummary>> {
        let mut stmt = self
            .conn
            .prepare(&format!("{SELECT_NOTE} ORDER BY updated_at DESC LIMIT ?1"))?;
        let rows = stmt.query_map(params![limit], row_to_summary)?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Full-text search over titles and bodies. Each word of `query` matches as
    /// a prefix, so typing "rate lim" finds "Rate limiter".
    pub fn search(&self, query: &str, limit: u32) -> Result<Vec<SearchHit>> {
        let Some(fts_query) = to_fts_query(query) else {
            return Ok(Vec::new());
        };
        let mut stmt = self.conn.prepare(
            "SELECT n.path, n.id, n.title, n.kind, n.folder, n.source, n.tags, n.updated_at,
                    snippet(notes_fts, 2, char(2), char(3), '…', 12)
             FROM notes_fts JOIN notes n ON n.path = notes_fts.path
             WHERE notes_fts MATCH ?1
             ORDER BY bm25(notes_fts, 0.0, 8.0, 1.0)
             LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![fts_query, limit], |row| {
            Ok(SearchHit {
                note: row_to_summary(row)?,
                snippet: row.get(8)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }
}

const SELECT_NOTE: &str =
    "SELECT path, id, title, kind, folder, source, tags, updated_at FROM notes";

fn row_to_summary(row: &rusqlite::Row<'_>) -> rusqlite::Result<NoteSummary> {
    let tags: String = row.get(6)?;
    let kind: String = row.get(3)?;
    Ok(NoteSummary {
        path: row.get(0)?,
        id: row.get(1)?,
        title: row.get(2)?,
        kind: kind_from_str(&kind),
        folder: row.get(4)?,
        source: row.get(5)?,
        tags: serde_json::from_str(&tags).unwrap_or_default(),
        updated_at: row.get(7)?,
    })
}

fn kind_to_str(kind: NoteKind) -> &'static str {
    match kind {
        NoteKind::Note => "note",
        NoteKind::Concept => "concept",
        NoteKind::CaseStudy => "case-study",
        NoteKind::Clip => "clip",
    }
}

fn kind_from_str(kind: &str) -> NoteKind {
    match kind {
        "concept" => NoteKind::Concept,
        "case-study" => NoteKind::CaseStudy,
        "clip" => NoteKind::Clip,
        _ => NoteKind::Note,
    }
}

/// Turns free text into a safe FTS5 query: every word becomes a quoted prefix
/// term, so user input can never be parsed as FTS syntax.
fn to_fts_query(query: &str) -> Option<String> {
    let terms: Vec<String> = query
        .split_whitespace()
        .map(|word| word.replace('"', ""))
        .filter(|word| !word.is_empty())
        .map(|word| format!("\"{word}\"*"))
        .collect();
    if terms.is_empty() {
        None
    } else {
        Some(terms.join(" "))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn summary(path: &str, title: &str, updated_at: i64) -> NoteSummary {
        NoteSummary {
            id: format!("id-{path}"),
            path: path.into(),
            title: title.into(),
            kind: NoteKind::CaseStudy,
            folder: "System Design".into(),
            source: None,
            tags: vec!["caching".into()],
            updated_at,
        }
    }

    #[test]
    fn searches_by_prefix_and_ranks_titles_first() {
        let mut index = Index::in_memory().unwrap();
        index
            .upsert(
                &summary("a.md", "Rate limiter", 1),
                "Token bucket and sliding window.",
            )
            .unwrap();
        index
            .upsert(
                &summary("b.md", "API gateway", 2),
                "The gateway applies rate limiting.",
            )
            .unwrap();
        let hits = index.search("rate lim", 10).unwrap();
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0].note.title, "Rate limiter");
        assert!(hits[1].snippet.contains('\u{2}'));
    }

    #[test]
    fn hostile_queries_are_safe() {
        let mut index = Index::in_memory().unwrap();
        index.upsert(&summary("a.md", "Notes", 1), "body").unwrap();
        assert!(index.search("\" OR * NEAR(", 10).is_ok());
        assert!(index.search("   ", 10).unwrap().is_empty());
    }

    #[test]
    fn upsert_replaces_and_remove_deletes() {
        let mut index = Index::in_memory().unwrap();
        index
            .upsert(&summary("a.md", "Old", 1), "old body")
            .unwrap();
        index
            .upsert(&summary("a.md", "New", 3), "new body")
            .unwrap();
        assert_eq!(index.count().unwrap(), 1);
        assert_eq!(index.get("a.md").unwrap().unwrap().title, "New");
        assert!(index.search("old", 10).unwrap().is_empty());
        index.remove_prefix("a.md").unwrap();
        assert_eq!(index.count().unwrap(), 0);
    }

    #[test]
    fn remove_prefix_matches_whole_segments() {
        let mut index = Index::in_memory().unwrap();
        index.upsert(&summary("Design/a.md", "A", 1), "").unwrap();
        index
            .upsert(&summary("Design/Sub/b.md", "B", 1), "")
            .unwrap();
        index
            .upsert(&summary("Design Patterns/c.md", "C", 1), "")
            .unwrap();
        index.remove_prefix("Design").unwrap();
        assert_eq!(index.count().unwrap(), 1);
        assert!(index.get("Design Patterns/c.md").unwrap().is_some());
    }

    #[test]
    fn recent_is_newest_first() {
        let mut index = Index::in_memory().unwrap();
        index.upsert(&summary("a.md", "A", 1), "").unwrap();
        index.upsert(&summary("b.md", "B", 5), "").unwrap();
        let recent = index.recent(10).unwrap();
        assert_eq!(recent[0].path, "b.md");
        assert_eq!(recent[0].tags, vec!["caching"]);
    }
}
