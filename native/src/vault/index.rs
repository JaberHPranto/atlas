//! SQLite index over the vault. The Markdown files are the source of truth;
//! this index can be thrown away and rebuilt at any time. It powers the
//! library list, "recent notes", full-text search (FTS5) and backlinks.

use std::path::Path;

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use super::links::{link_key, FoundLink};
use super::note::NoteKind;
use crate::error::Result;
use crate::transcript::Transcript;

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

/// A note that links to another, with the line the link sits on.
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Backlink {
    pub note: NoteSummary,
    pub context: String,
}

pub struct Index {
    conn: Connection,
}

/// Bump when the schema changes: the index is a cache, so an old one is dropped
/// and rebuilt from the files.
const SCHEMA_VERSION: i64 = 2;

const DROP_ALL: &str = "
DROP TABLE IF EXISTS notes;
DROP TABLE IF EXISTS notes_fts;
DROP TABLE IF EXISTS links;
";

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS notes (
    path       TEXT PRIMARY KEY,
    id         TEXT NOT NULL,
    title      TEXT NOT NULL,
    kind       TEXT NOT NULL,
    folder     TEXT NOT NULL,
    source     TEXT,
    tags       TEXT NOT NULL DEFAULT '[]',
    updated_at INTEGER NOT NULL,
    -- Link keys this note answers to (see links::link_key).
    key_stem   TEXT NOT NULL,
    key_path   TEXT NOT NULL,
    key_title  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS notes_updated ON notes(updated_at DESC);
CREATE INDEX IF NOT EXISTS notes_key_stem ON notes(key_stem);
CREATE TABLE IF NOT EXISTS links (
    source  TEXT NOT NULL,
    target  TEXT NOT NULL,
    context TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS links_target ON links(target);
CREATE INDEX IF NOT EXISTS links_source ON links(source);
-- A cache of fetched transcripts. Not derived from the vault's files, so
-- schema bumps and rebuilds leave it alone.
CREATE TABLE IF NOT EXISTS transcripts (
    video_id   TEXT PRIMARY KEY,
    language   TEXT NOT NULL,
    segments   TEXT NOT NULL,
    fetched_at INTEGER NOT NULL
);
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
        let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        if version != SCHEMA_VERSION {
            conn.execute_batch(DROP_ALL)?;
            conn.pragma_update(None, "user_version", SCHEMA_VERSION)?;
        }
        conn.execute_batch(SCHEMA)?;
        Ok(Self { conn })
    }

    /// Removes everything, before a full rebuild.
    pub fn clear(&mut self) -> Result<()> {
        self.conn
            .execute_batch("DELETE FROM notes; DELETE FROM notes_fts; DELETE FROM links;")?;
        Ok(())
    }

    /// Inserts or replaces one note, its searchable text and its outgoing links.
    pub fn upsert(&mut self, note: &NoteSummary, body: &str, links: &[FoundLink]) -> Result<()> {
        let tx = self.conn.transaction()?;
        let tags = serde_json::to_string(&note.tags).unwrap_or_else(|_| "[]".into());
        let (key_stem, key_path, key_title) = note_keys(note);
        tx.execute(
            "INSERT INTO notes (path, id, title, kind, folder, source, tags, updated_at,
                                key_stem, key_path, key_title)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
             ON CONFLICT(path) DO UPDATE SET id = ?2, title = ?3, kind = ?4, folder = ?5,
               source = ?6, tags = ?7, updated_at = ?8, key_stem = ?9, key_path = ?10,
               key_title = ?11",
            params![
                note.path,
                note.id,
                note.title,
                note.kind.as_str(),
                note.folder,
                note.source,
                tags,
                note.updated_at,
                key_stem,
                key_path,
                key_title
            ],
        )?;
        tx.execute("DELETE FROM links WHERE source = ?1", params![note.path])?;
        for link in links {
            tx.execute(
                "INSERT INTO links (source, target, context) VALUES (?1, ?2, ?3)",
                params![note.path, link_key(&link.target), link.context],
            )?;
        }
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
        for (table, column) in [
            ("notes", "path"),
            ("notes_fts", "path"),
            ("links", "source"),
        ] {
            tx.execute(
                &format!("DELETE FROM {table} WHERE {column} = ?1 OR substr({column}, 1, ?3) = ?2"),
                params![prefix, folder_prefix, len],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Every indexed note at `prefix` or under it (a note path or folder path).
    pub fn notes_under(&self, prefix: &str) -> Result<Vec<NoteSummary>> {
        let folder_prefix = format!("{prefix}/");
        let len = i64::try_from(folder_prefix.chars().count()).unwrap_or(i64::MAX);
        let mut stmt = self.conn.prepare(&format!(
            "{SELECT_NOTE} WHERE path = ?1 OR substr(path, 1, ?3) = ?2"
        ))?;
        let rows = stmt.query_map(params![prefix, folder_prefix, len], row_to_summary)?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Every note in the index.
    pub fn all_notes(&self) -> Result<Vec<NoteSummary>> {
        let mut stmt = self.conn.prepare(SELECT_NOTE)?;
        let rows = stmt.query_map([], row_to_summary)?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    pub fn get(&self, path: &str) -> Result<Option<NoteSummary>> {
        let mut stmt = self
            .conn
            .prepare(&format!("{SELECT_NOTE} WHERE path = ?1"))?;
        Ok(stmt.query_row(params![path], row_to_summary).optional()?)
    }

    /// The note a link target points to. A file name or path beats a title,
    /// and among equal matches the shortest path wins, so links stay stable.
    pub fn resolve(&self, target: &str) -> Result<Option<NoteSummary>> {
        let key = link_key(target);
        if key.is_empty() {
            return Ok(None);
        }
        let mut stmt = self.conn.prepare(&format!(
            "{SELECT_NOTE} WHERE key_path = ?1 OR key_stem = ?1 OR key_title = ?1
             ORDER BY (key_path = ?1) DESC, (key_stem = ?1) DESC, length(path), path
             LIMIT 1"
        ))?;
        Ok(stmt.query_row(params![key], row_to_summary).optional()?)
    }

    /// Notes linking to the note at `path`, one entry per linking note (its
    /// first matching line), most recently edited first.
    pub fn backlinks(&self, path: &str) -> Result<Vec<Backlink>> {
        let Some(note) = self.get(path)? else {
            return Ok(Vec::new());
        };
        let (key_stem, key_path, key_title) = note_keys(&note);
        let mut stmt = self.conn.prepare(
            "SELECT n.path, n.id, n.title, n.kind, n.folder, n.source, n.tags, n.updated_at,
                    min(l.rowid), l.context
             FROM links l JOIN notes n ON n.path = l.source
             WHERE l.target IN (?1, ?2, ?3) AND l.source != ?4
             GROUP BY n.path
             ORDER BY n.updated_at DESC",
        )?;
        let rows = stmt.query_map(params![key_stem, key_path, key_title, path], |row| {
            Ok(Backlink {
                note: row_to_summary(row)?,
                context: row.get(9)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Paths of notes with a link whose key is one of `keys`.
    pub fn sources_linking_to(&self, keys: &[String]) -> Result<Vec<String>> {
        let mut stmt = self
            .conn
            .prepare("SELECT DISTINCT source FROM links WHERE target = ?1")?;
        let mut sources = Vec::new();
        for key in keys {
            let rows = stmt.query_map(params![key], |r| r.get::<_, String>(0))?;
            for source in rows {
                let source = source?;
                if !sources.contains(&source) {
                    sources.push(source);
                }
            }
        }
        Ok(sources)
    }

    /// A cached transcript, if this video's was fetched before.
    pub fn transcript(&self, video_id: &str) -> Result<Option<Transcript>> {
        let row: Option<(String, String)> = self
            .conn
            .query_row(
                "SELECT language, segments FROM transcripts WHERE video_id = ?1",
                params![video_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        Ok(row.and_then(|(language, segments)| {
            // A cache entry that no longer parses is treated as missing.
            serde_json::from_str(&segments)
                .ok()
                .map(|segments| Transcript {
                    video_id: video_id.to_owned(),
                    language,
                    segments,
                })
        }))
    }

    pub fn store_transcript(&mut self, transcript: &Transcript, fetched_at: i64) -> Result<()> {
        let segments = serde_json::to_string(&transcript.segments)
            .map_err(|e| crate::error::AppError::Index(e.to_string()))?;
        self.conn.execute(
            "INSERT INTO transcripts (video_id, language, segments, fetched_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(video_id) DO UPDATE SET language = ?2, segments = ?3, fetched_at = ?4",
            params![transcript.video_id, transcript.language, segments, fetched_at],
        )?;
        Ok(())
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

/// The link keys a note answers to: file name, path, title.
pub fn note_keys(note: &NoteSummary) -> (String, String, String) {
    let key_path = link_key(&note.path);
    let key_stem = key_path
        .rsplit_once('/')
        .map_or_else(|| key_path.clone(), |(_, stem)| stem.to_owned());
    (key_stem, key_path, link_key(&note.title))
}

fn row_to_summary(row: &rusqlite::Row<'_>) -> rusqlite::Result<NoteSummary> {
    let tags: String = row.get(6)?;
    let kind: String = row.get(3)?;
    Ok(NoteSummary {
        path: row.get(0)?,
        id: row.get(1)?,
        title: row.get(2)?,
        kind: NoteKind::from_name(&kind),
        folder: row.get(4)?,
        source: row.get(5)?,
        tags: serde_json::from_str(&tags).unwrap_or_default(),
        updated_at: row.get(7)?,
    })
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
                &[],
            )
            .unwrap();
        index
            .upsert(
                &summary("b.md", "API gateway", 2),
                "The gateway applies rate limiting.",
                &[],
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
        index
            .upsert(&summary("a.md", "Notes", 1), "body", &[])
            .unwrap();
        assert!(index.search("\" OR * NEAR(", 10).is_ok());
        assert!(index.search("   ", 10).unwrap().is_empty());
    }

    #[test]
    fn upsert_replaces_and_remove_deletes() {
        let mut index = Index::in_memory().unwrap();
        index
            .upsert(&summary("a.md", "Old", 1), "old body", &[])
            .unwrap();
        index
            .upsert(&summary("a.md", "New", 3), "new body", &[])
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
        index
            .upsert(&summary("Design/a.md", "A", 1), "", &[])
            .unwrap();
        index
            .upsert(&summary("Design/Sub/b.md", "B", 1), "", &[])
            .unwrap();
        index
            .upsert(&summary("Design Patterns/c.md", "C", 1), "", &[])
            .unwrap();
        index.remove_prefix("Design").unwrap();
        assert_eq!(index.count().unwrap(), 1);
        assert!(index.get("Design Patterns/c.md").unwrap().is_some());
    }

    fn links(targets: &[&str]) -> Vec<FoundLink> {
        targets
            .iter()
            .map(|t| FoundLink {
                target: (*t).to_owned(),
                context: format!("see {t}"),
            })
            .collect()
    }

    #[test]
    fn resolves_by_path_then_stem_then_title() {
        let mut index = Index::in_memory().unwrap();
        index
            .upsert(&summary("Deep/Cache.md", "Caching", 1), "", &[])
            .unwrap();
        index
            .upsert(&summary("Cache.md", "Cache basics", 1), "", &[])
            .unwrap();
        index
            .upsert(&summary("Other.md", "Queues", 1), "", &[])
            .unwrap();
        assert_eq!(index.resolve("cache").unwrap().unwrap().path, "Cache.md");
        assert_eq!(
            index.resolve("Deep/Cache").unwrap().unwrap().path,
            "Deep/Cache.md"
        );
        assert_eq!(index.resolve("QUEUES").unwrap().unwrap().path, "Other.md");
        assert!(index.resolve("nope").unwrap().is_none());
    }

    #[test]
    fn backlinks_match_any_key_once_per_source_and_drop_with_source() {
        let mut index = Index::in_memory().unwrap();
        index
            .upsert(&summary("Cache.md", "Caching", 1), "", &[])
            .unwrap();
        index
            .upsert(
                &summary("a.md", "A", 2),
                "",
                &links(&["Cache", "caching#ttl"]),
            )
            .unwrap();
        index
            .upsert(&summary("Dir/b.md", "B", 3), "", &links(&["Cache.md"]))
            .unwrap();
        index
            .upsert(&summary("c.md", "C", 4), "", &links(&["Elsewhere"]))
            .unwrap();
        let back = index.backlinks("Cache.md").unwrap();
        let paths: Vec<_> = back.iter().map(|b| b.note.path.as_str()).collect();
        assert_eq!(paths, ["Dir/b.md", "a.md"]);
        assert_eq!(back[1].context, "see Cache");
        index.remove_prefix("Dir").unwrap();
        assert_eq!(index.backlinks("Cache.md").unwrap().len(), 1);
        assert_eq!(
            index.sources_linking_to(&["cache".into()]).unwrap(),
            ["a.md"]
        );
    }

    #[test]
    fn caches_transcripts_across_clears() {
        use crate::transcript::Segment;
        let mut index = Index::in_memory().unwrap();
        assert!(index.transcript("abc").unwrap().is_none());
        let transcript = Transcript {
            video_id: "abc".into(),
            language: "en".into(),
            segments: vec![Segment {
                start: 1.5,
                text: "hello".into(),
            }],
        };
        index.store_transcript(&transcript, 10).unwrap();
        index.clear().unwrap();
        assert_eq!(index.transcript("abc").unwrap(), Some(transcript));
    }

    #[test]
    fn recent_is_newest_first() {
        let mut index = Index::in_memory().unwrap();
        index.upsert(&summary("a.md", "A", 1), "", &[]).unwrap();
        index.upsert(&summary("b.md", "B", 5), "", &[]).unwrap();
        let recent = index.recent(10).unwrap();
        assert_eq!(recent[0].path, "b.md");
        assert_eq!(recent[0].tags, vec!["caching"]);
    }
}
