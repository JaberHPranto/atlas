//! A note on disk is YAML frontmatter followed by a Markdown body:
//!
//! ```text
//! ---
//! id: 01JF8...
//! title: URL shortener
//! kind: case-study
//! ---
//! # Body...
//! ```
//!
//! Frontmatter is optional so hand-written or imported Markdown still opens.

use serde::{Deserialize, Serialize};

use crate::error::{AppError, Result};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "kebab-case")]
pub enum NoteKind {
    #[default]
    Note,
    Concept,
    CaseStudy,
    Clip,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct Frontmatter {
    /// Stable ULID; survives renames and moves.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub id: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub title: String,
    #[serde(default)]
    pub kind: NoteKind,
    /// Where the note came from, usually a YouTube URL.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    /// Creation date as `YYYY-MM-DD`.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub created: String,
}

const FENCE: &str = "---";

/// Splits a file into frontmatter and body. A file without a leading `---`
/// fence has empty frontmatter and the whole text as body.
pub fn parse(text: &str) -> Result<(Frontmatter, String)> {
    let normalized = text.strip_prefix('\u{feff}').unwrap_or(text);
    let Some(rest) = normalized.strip_prefix(FENCE) else {
        return Ok((Frontmatter::default(), normalized.to_owned()));
    };
    let Some(rest) = rest
        .strip_prefix('\n')
        .or_else(|| rest.strip_prefix("\r\n"))
    else {
        return Ok((Frontmatter::default(), normalized.to_owned()));
    };
    let Some(end) = find_closing_fence(rest) else {
        return Ok((Frontmatter::default(), normalized.to_owned()));
    };
    let yaml = &rest[..end];
    let after = &rest[end + FENCE.len()..];
    // Drop the fence's own line break and the one blank line `render` adds.
    let body = strip_newline(strip_newline(after));
    let front: Frontmatter = if yaml.trim().is_empty() {
        Frontmatter::default()
    } else {
        serde_yaml_ng::from_str(yaml).map_err(|e| AppError::InvalidNote(e.to_string()))?
    };
    Ok((front, body.to_owned()))
}

fn strip_newline(text: &str) -> &str {
    text.strip_prefix("\r\n")
        .or_else(|| text.strip_prefix('\n'))
        .unwrap_or(text)
}

/// Finds the byte offset of a line that is exactly `---`.
fn find_closing_fence(rest: &str) -> Option<usize> {
    let mut offset = 0;
    for line in rest.split_inclusive('\n') {
        if line.trim_end_matches(['\r', '\n']) == FENCE {
            return Some(offset);
        }
        offset += line.len();
    }
    None
}

/// Writes frontmatter and body back into one file's text.
pub fn render(front: &Frontmatter, body: &str) -> Result<String> {
    let yaml = serde_yaml_ng::to_string(front).map_err(|e| AppError::InvalidNote(e.to_string()))?;
    let body = body.trim_start_matches('\n');
    Ok(format!("{FENCE}\n{yaml}{FENCE}\n\n{body}"))
}

/// First `# Heading` of a body, used as a title fallback for imported files.
pub fn first_heading(body: &str) -> Option<String> {
    body.lines()
        .find_map(|line| line.strip_prefix("# "))
        .map(|h| h.trim().to_owned())
        .filter(|h| !h.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_frontmatter_and_body() {
        let text = "---\nid: 01ABC\ntitle: URL shortener\nkind: case-study\ntags: [caching]\n---\n\n# Hello\n";
        let (front, body) = parse(text).unwrap();
        assert_eq!(front.id, "01ABC");
        assert_eq!(front.kind, NoteKind::CaseStudy);
        assert_eq!(front.tags, vec!["caching"]);
        assert_eq!(body, "# Hello\n");
    }

    #[test]
    fn plain_markdown_has_no_frontmatter() {
        let (front, body) = parse("# Just text\n---\nmore").unwrap();
        assert_eq!(front, Frontmatter::default());
        assert_eq!(body, "# Just text\n---\nmore");
    }

    #[test]
    fn unterminated_fence_is_treated_as_body() {
        let (front, body) = parse("---\ntitle: x\nno end").unwrap();
        assert_eq!(front, Frontmatter::default());
        assert!(body.starts_with("---"));
    }

    #[test]
    fn round_trips() {
        let front = Frontmatter {
            id: "01X".into(),
            title: "Rate limiter".into(),
            kind: NoteKind::Concept,
            source: Some("https://youtu.be/abc".into()),
            tags: vec!["system-design".into()],
            created: "2026-12-09".into(),
        };
        let text = render(&front, "Body text\n").unwrap();
        let (parsed, body) = parse(&text).unwrap();
        assert_eq!(parsed, front);
        assert_eq!(body, "Body text\n");
    }

    #[test]
    fn finds_first_heading() {
        assert_eq!(
            first_heading("intro\n# Title here\n## Sub"),
            Some("Title here".into())
        );
        assert_eq!(first_heading("no heading"), None);
    }
}
