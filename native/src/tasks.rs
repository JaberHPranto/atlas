//! Tasks are plain checkbox lines in a project note (`- [ ] Write the intro`).
//! A project is a note in the `Projects` folder, so the same file is both a note
//! you can write in and a task list. This module reads and edits those lines as
//! text; nothing else in the note is touched. Saving goes through the vault.
//!
//! A task can end with any of these, in any order: tags (`#work`), a priority
//! (`!high`, `!medium` or `!low`) and a due date (`@2026-12-18`):
//! `- [ ] Ship it #work !high @2026-12-18`.

use serde::Serialize;

use crate::error::{AppError, Result};

/// The folder whose notes are projects.
pub const PROJECTS_FOLDER: &str = "Projects";

/// Longest task text accepted, in characters.
const MAX_TASK_CHARS: usize = 300;

/// Longest tag, without its `#`.
const MAX_TAG_CHARS: usize = 30;

/// How much a task matters.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum Priority {
    Low,
    Medium,
    High,
}

/// One checkbox line of a project note.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    /// Position among the note's tasks, counting from 0. Edits name a task by
    /// this and by its title, so a stale view can't change the wrong line.
    pub index: u32,
    /// The text without the due date.
    pub title: String,
    pub done: bool,
    /// `YYYY-MM-DD`, if the line has an `@YYYY-MM-DD`.
    pub due: Option<String>,
    pub priority: Option<Priority>,
    /// Tags without the `#`, in the order written.
    pub tags: Vec<String>,
}

/// A project note with its tasks.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub path: String,
    pub title: String,
    pub tasks: Vec<Task>,
}

/// A checkbox line found in a note.
struct Found {
    /// Index into the note's lines.
    line: usize,
    done: bool,
    /// Everything after `- [ ] `, trimmed (the due date still attached).
    text: String,
}

/// The lines of `body`, each keeping its own line ending.
fn lines_of(body: &str) -> Vec<&str> {
    body.split_inclusive('\n').collect()
}

/// A line without its `\n` or `\r\n`.
fn content(line: &str) -> &str {
    line.trim_end_matches(['\n', '\r'])
}

/// Top-level `- [ ]` / `- [x]` lines, skipping fenced code. Indented lines
/// (sub-lists) and empty checkboxes are not tasks.
fn scan(lines: &[&str]) -> Vec<Found> {
    let mut found = Vec::new();
    let mut in_fence = false;
    for (line, raw) in lines.iter().enumerate() {
        let text = content(raw);
        let trimmed = text.trim_start();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            in_fence = !in_fence;
            continue;
        }
        if in_fence {
            continue;
        }
        let Some(rest) = text.strip_prefix("- [") else {
            continue;
        };
        let done = match rest.chars().next() {
            Some(' ') => false,
            Some('x' | 'X') => true,
            _ => continue,
        };
        let Some(after) = rest[1..].strip_prefix("] ") else {
            continue;
        };
        let after = after.trim();
        if after.is_empty() {
            continue;
        }
        found.push(Found {
            line,
            done,
            text: after.to_owned(),
        });
    }
    found
}

/// Whether `s` looks like `YYYY-MM-DD` (not checked against the calendar).
fn is_date(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return false;
    }
    let digits = b
        .iter()
        .enumerate()
        .all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit());
    if !digits {
        return false;
    }
    let month: u32 = s[5..7].parse().unwrap_or(0);
    let day: u32 = s[8..10].parse().unwrap_or(0);
    (1..=12).contains(&month) && (1..=31).contains(&day)
}

/// What follows a task's title: a due date, a priority and tags.
#[derive(Default)]
struct Meta<'a> {
    title: &'a str,
    due: Option<&'a str>,
    priority: Option<Priority>,
    tags: Vec<&'a str>,
}

fn priority_of(token: &str) -> Option<Priority> {
    let word = token.strip_prefix('!')?;
    [
        ("high", Priority::High),
        ("medium", Priority::Medium),
        ("low", Priority::Low),
    ]
    .into_iter()
    .find(|(name, _)| word.eq_ignore_ascii_case(name))
    .map(|(_, priority)| priority)
}

/// `#word`: starts with a letter, then letters, digits, `_` or `-`. So `#12`
/// (an issue number) stays part of the title.
fn tag_of(token: &str) -> Option<&str> {
    let tag = token.strip_prefix('#')?;
    let mut chars = tag.chars();
    let valid = chars.next().is_some_and(|c| c.is_ascii_alphabetic())
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        && tag.len() <= MAX_TAG_CHARS;
    valid.then_some(tag)
}

/// Peels `@date`, `!priority` and `#tag` words off the end of `text`, in any
/// order. The title keeps at least one word, and a second date or priority
/// stays in the title.
fn split_meta(text: &str) -> Meta<'_> {
    let mut meta = Meta {
        title: text.trim(),
        ..Meta::default()
    };
    while let Some((rest, token)) = meta.title.rsplit_once(' ') {
        if rest.trim().is_empty() {
            break;
        }
        if let Some(date) = token.strip_prefix('@').filter(|d| is_date(d)) {
            if meta.due.is_some() {
                break;
            }
            meta.due = Some(date);
        } else if let Some(priority) = priority_of(token) {
            if meta.priority.is_some() {
                break;
            }
            meta.priority = Some(priority);
        } else if let Some(tag) = tag_of(token) {
            meta.tags.insert(0, tag);
        } else {
            break;
        }
        meta.title = rest.trim_end();
    }
    meta
}

/// The tasks of a note body, in order.
pub fn tasks_of(body: &str) -> Vec<Task> {
    let lines = lines_of(body);
    scan(&lines)
        .into_iter()
        .zip(0u32..)
        .map(|(f, index)| {
            let meta = split_meta(&f.text);
            Task {
                index,
                title: meta.title.to_owned(),
                done: f.done,
                due: meta.due.map(str::to_owned),
                priority: meta.priority,
                tags: meta.tags.into_iter().map(str::to_owned).collect(),
            }
        })
        .collect()
}

/// A task's text as typed: one line, not empty, not huge.
fn checked_text(text: &str) -> Result<&str> {
    let text = text.trim();
    if text.is_empty() {
        return Err(AppError::InvalidNote("a task needs some text".into()));
    }
    if text.contains(['\n', '\r']) {
        return Err(AppError::InvalidNote("a task is a single line".into()));
    }
    if text.chars().count() > MAX_TASK_CHARS {
        return Err(AppError::InvalidNote(format!(
            "a task is at most {MAX_TASK_CHARS} characters"
        )));
    }
    Ok(text)
}

/// Finds task `index`, making sure it still has the title the caller saw.
fn locate(lines: &[&str], index: u32, expected_title: &str) -> Result<Found> {
    let found = scan(lines)
        .into_iter()
        .nth(index as usize)
        .ok_or_else(|| AppError::InvalidNote("that task is gone; reload the project".into()))?;
    if split_meta(&found.text).title != expected_title {
        return Err(AppError::InvalidNote(
            "that task changed; reload the project".into(),
        ));
    }
    Ok(found)
}

/// Adds `- [ ] text` after the note's last task (or at the end if it has none).
pub fn add(body: &str, text: &str) -> Result<String> {
    let text = checked_text(text)?;
    let mut lines: Vec<String> = lines_of(body).iter().map(|l| (*l).to_owned()).collect();
    let last_task = scan(&lines_of(body)).last().map(|f| f.line);
    let new_line = format!("- [ ] {text}\n");
    match last_task {
        Some(at) => {
            if !lines[at].ends_with('\n') {
                lines[at].push('\n');
            }
            lines.insert(at + 1, new_line);
        }
        None => {
            if let Some(last) = lines.last_mut() {
                if !last.ends_with('\n') {
                    last.push('\n');
                }
                // A blank line keeps the new list apart from the text above it.
                if !content(last).is_empty() {
                    lines.push("\n".into());
                }
            }
            lines.push(new_line);
        }
    }
    Ok(lines.concat())
}

/// Rewrites task `index` (which must still be titled `expected_title`).
fn rewrite(
    body: &str,
    index: u32,
    expected_title: &str,
    change: impl FnOnce(&Found, &str) -> Option<String>,
) -> Result<String> {
    let lines = lines_of(body);
    let found = locate(&lines, index, expected_title)?;
    let raw = lines[found.line];
    let ending = &raw[content(raw).len()..];
    let replacement = change(&found, ending);
    let mut out = String::with_capacity(body.len() + 16);
    for (i, line) in lines.iter().enumerate() {
        if i != found.line {
            out.push_str(line);
        } else if let Some(new) = &replacement {
            out.push_str(new);
        }
    }
    Ok(out)
}

/// Ticks or unticks a task.
pub fn toggle(body: &str, index: u32, expected_title: &str) -> Result<String> {
    rewrite(body, index, expected_title, |found, ending| {
        let mark = if found.done { ' ' } else { 'x' };
        Some(format!("- [{mark}] {}{ending}", found.text))
    })
}

/// Replaces a task's text (and so its due date), keeping its checkbox.
pub fn edit(body: &str, index: u32, expected_title: &str, text: &str) -> Result<String> {
    let text = checked_text(text)?;
    rewrite(body, index, expected_title, |found, ending| {
        let mark = if found.done { 'x' } else { ' ' };
        Some(format!("- [{mark}] {text}{ending}"))
    })
}

/// Deletes a task's line.
pub fn remove(body: &str, index: u32, expected_title: &str) -> Result<String> {
    rewrite(body, index, expected_title, |_, _| None)
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOTE: &str = "Intro text\n\n- [ ] Write intro @2026-12-18\n- [x] Pick a name\n- [ ] Ship it\n\nMore text\n";

    fn titles(body: &str) -> Vec<(String, bool, Option<String>)> {
        tasks_of(body)
            .into_iter()
            .map(|t| (t.title, t.done, t.due))
            .collect()
    }

    #[test]
    fn reads_checkbox_lines_with_due_dates() {
        assert_eq!(
            titles(NOTE),
            vec![
                ("Write intro".into(), false, Some("2026-12-18".into())),
                ("Pick a name".into(), true, None),
                ("Ship it".into(), false, None),
            ]
        );
        assert_eq!(tasks_of(NOTE)[2].index, 2);
    }

    #[test]
    fn ignores_code_fences_sublists_empty_boxes_and_bad_dates() {
        let body = "```\n- [ ] in code\n```\n  - [ ] nested\n- [ ] \n- [y] odd\n- [ ] Real @2026-13-40\n- [ ] Also real @tomorrow\n";
        assert_eq!(
            titles(body),
            vec![
                ("Real @2026-13-40".into(), false, None),
                ("Also real @tomorrow".into(), false, None)
            ]
        );
    }

    #[test]
    fn reads_tags_priority_and_a_date_in_any_order() {
        let task = &tasks_of("- [ ] Ship it #work !High @2026-12-18 #ui\n")[0];
        assert_eq!(task.title, "Ship it");
        assert_eq!(task.tags, vec!["work", "ui"]);
        assert_eq!(task.priority, Some(Priority::High));
        assert_eq!(task.due.as_deref(), Some("2026-12-18"));
        let task = &tasks_of("- [ ] Call back !low\n")[0];
        assert_eq!(
            (task.title.as_str(), task.priority),
            ("Call back", Some(Priority::Low))
        );
    }

    #[test]
    fn words_that_only_look_like_metadata_stay_in_the_title() {
        let title = |line: &str| tasks_of(line).remove(0).title;
        assert_eq!(title("- [ ] Fix bug #12\n"), "Fix bug #12");
        assert_eq!(title("- [ ] Fix #work thing\n"), "Fix #work thing");
        assert_eq!(title("- [ ] #work\n"), "#work");
        assert_eq!(title("- [ ] Ship !urgent\n"), "Ship !urgent");
        // A second priority or date is not metadata: the first one found wins.
        let task = &tasks_of("- [ ] A !low B !high\n")[0];
        assert_eq!(
            (task.title.as_str(), task.priority),
            ("A !low B", Some(Priority::High))
        );
    }

    #[test]
    fn editing_only_the_metadata_keeps_the_title_guard_working() {
        let out = edit(NOTE, 2, "Ship it", "Ship it #work !high").unwrap();
        assert!(out.contains("- [ ] Ship it #work !high\n"));
        assert_eq!(tasks_of(&out)[2].tags, vec!["work"]);
        assert!(toggle(&out, 2, "Ship it").is_ok());
    }

    #[test]
    fn a_date_alone_is_a_title_not_a_due_date() {
        assert_eq!(
            titles("- [ ] @2026-12-18\n"),
            vec![("@2026-12-18".into(), false, None)]
        );
    }

    #[test]
    fn add_goes_after_the_last_task() {
        let out = add(NOTE, "  Test it @2026-12-20 ").unwrap();
        assert_eq!(
            out,
            "Intro text\n\n- [ ] Write intro @2026-12-18\n- [x] Pick a name\n- [ ] Ship it\n- [ ] Test it @2026-12-20\n\nMore text\n"
        );
    }

    #[test]
    fn add_to_a_note_without_tasks_starts_a_list() {
        assert_eq!(add("", "First").unwrap(), "- [ ] First\n");
        assert_eq!(add("Notes", "First").unwrap(), "Notes\n\n- [ ] First\n");
        assert_eq!(add("Notes\n\n", "First").unwrap(), "Notes\n\n- [ ] First\n");
    }

    #[test]
    fn add_handles_a_last_task_without_a_final_newline() {
        assert_eq!(add("- [ ] One", "Two").unwrap(), "- [ ] One\n- [ ] Two\n");
    }

    #[test]
    fn add_rejects_empty_multiline_and_huge_text() {
        assert!(add("", "   ").is_err());
        assert!(add("", "a\nb").is_err());
        assert!(add("", &"x".repeat(MAX_TASK_CHARS + 1)).is_err());
        assert!(add("", &"x".repeat(MAX_TASK_CHARS)).is_ok());
    }

    #[test]
    fn toggle_flips_one_checkbox_and_keeps_everything_else() {
        let done = toggle(NOTE, 0, "Write intro").unwrap();
        assert_eq!(done, NOTE.replace("- [ ] Write intro", "- [x] Write intro"));
        let undone = toggle(&done, 1, "Pick a name").unwrap();
        assert!(undone.contains("- [ ] Pick a name\n"));
    }

    #[test]
    fn edits_check_the_title_so_a_stale_view_cannot_hit_the_wrong_line() {
        assert!(toggle(NOTE, 1, "Ship it").is_err());
        assert!(toggle(NOTE, 9, "Ship it").is_err());
        assert!(remove(NOTE, 0, "Something else").is_err());
        assert!(edit(NOTE, 2, "Wrong", "New").is_err());
    }

    #[test]
    fn edit_replaces_the_text_and_keeps_the_checkbox() {
        let out = edit(NOTE, 1, "Pick a name", "Pick a better name @2026-12-19").unwrap();
        assert!(out.contains("- [x] Pick a better name @2026-12-19\n"));
        let out = edit(NOTE, 0, "Write intro", "Write the intro").unwrap();
        assert!(out.contains("- [ ] Write the intro\n"));
        assert!(edit(NOTE, 0, "Write intro", "").is_err());
    }

    #[test]
    fn remove_deletes_only_that_line() {
        assert_eq!(
            remove(NOTE, 1, "Pick a name").unwrap(),
            "Intro text\n\n- [ ] Write intro @2026-12-18\n- [ ] Ship it\n\nMore text\n"
        );
    }

    #[test]
    fn windows_line_endings_survive() {
        let body = "- [ ] One\r\n- [ ] Two\r\n";
        assert_eq!(
            toggle(body, 1, "Two").unwrap(),
            "- [ ] One\r\n- [x] Two\r\n"
        );
        assert_eq!(remove(body, 0, "One").unwrap(), "- [ ] Two\r\n");
        assert_eq!(titles(body).len(), 2);
    }
}
