//! AI chats: plain conversations for asking and explaining things, with no
//! notes sent along. Each chat is one JSON file in Atlas's data folder
//! (`<data>/chats/<id>.json`), outside the vault, so chats don't show up as
//! notes, in search or in sync. "Save as note" copies one into the vault.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::ai::{ChatRole, ChatTurn};
use crate::error::{AppError, Result};

/// How the model should behave in a chat.
pub const SYSTEM: &str = "You are a patient, knowledgeable tutor inside Atlas, a study notes app. \
Answer questions and explain ideas clearly: start with the short answer, then the details that \
matter, with small examples where they help. Use Markdown (headings only for long answers, lists, \
tables and fenced code blocks with a language). Say so when you are unsure instead of guessing.";

/// The longest message the user can send (characters).
const MAX_MESSAGE: usize = 20_000;
/// How much of a chat's history goes with each question (bytes); older turns
/// are left out once a chat grows past this.
const HISTORY_BUDGET: usize = 200_000;
/// The longest title, in characters.
const TITLE_LEN: usize = 60;

/// A whole chat, as stored.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Chat {
    pub id: String,
    pub title: String,
    /// Seconds since the Unix epoch.
    #[specta(type = f64)]
    pub updated_at: i64,
    pub turns: Vec<ChatTurn>,
}

/// One chat in the list.
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ChatSummary {
    pub id: String,
    pub title: String,
    #[specta(type = f64)]
    pub updated_at: i64,
}

/// The folder of chat files.
pub struct Store {
    dir: PathBuf,
}

impl Store {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir }
    }

    /// The file of chat `id`. Ids are made here, so anything else is refused;
    /// that also keeps a path from the UI inside the folder.
    fn path(&self, id: &str) -> Result<PathBuf> {
        let plain =
            (1..=40).contains(&id.len()) && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-');
        if plain {
            Ok(self.dir.join(format!("{id}.json")))
        } else {
            Err(AppError::InvalidNote(format!("{id} is not a chat")))
        }
    }

    /// Every chat, newest first. A file that can't be read is skipped.
    pub fn list(&self) -> Result<Vec<ChatSummary>> {
        let Ok(entries) = fs::read_dir(&self.dir) else {
            return Ok(Vec::new());
        };
        let mut chats: Vec<ChatSummary> = entries
            .flatten()
            .filter(|e| e.path().extension().is_some_and(|x| x == "json"))
            .filter_map(|e| read(&e.path()).ok())
            .map(|chat| ChatSummary {
                id: chat.id,
                title: chat.title,
                updated_at: chat.updated_at,
            })
            .collect();
        chats.sort_by(|a, b| b.updated_at.cmp(&a.updated_at).then(b.id.cmp(&a.id)));
        Ok(chats)
    }

    pub fn get(&self, id: &str) -> Result<Chat> {
        let path = self.path(id)?;
        if !path.is_file() {
            return Err(AppError::NotFound(format!("chat {id}")));
        }
        read(&path)
    }

    /// Writes the chat through a temporary file, so a crash never leaves half of one.
    pub fn save(&self, chat: &Chat) -> Result<()> {
        let path = self.path(&chat.id)?;
        fs::create_dir_all(&self.dir)?;
        let text = serde_json::to_string_pretty(chat).map_err(|e| AppError::Io(e.to_string()))?;
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, text)?;
        fs::rename(&tmp, &path)?;
        Ok(())
    }

    pub fn delete(&self, id: &str) -> Result<()> {
        let path = self.path(id)?;
        if path.is_file() {
            fs::remove_file(path)?;
        }
        Ok(())
    }
}

fn read(path: &Path) -> Result<Chat> {
    let text = fs::read_to_string(path)?;
    serde_json::from_str(&text).map_err(|e| AppError::Io(format!("unreadable chat: {e}")))
}

/// A new chat id: the time in milliseconds, then four random bytes, in hex.
/// Sorts by age and never repeats in practice.
pub fn new_id() -> String {
    let millis = time::OffsetDateTime::now_utc().unix_timestamp_nanos() / 1_000_000;
    let mut bytes = [0u8; 4];
    getrandom::fill(&mut bytes).expect("the OS random source failed");
    let random: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    format!("{millis:x}-{random}")
}

pub fn now() -> i64 {
    time::OffsetDateTime::now_utc().unix_timestamp()
}

/// A message the user typed: trimmed, not empty, not huge.
pub fn checked_message(text: &str) -> Result<String> {
    let text = text.trim();
    if text.is_empty() {
        return Err(AppError::InvalidNote("type a message first".into()));
    }
    if text.chars().count() > MAX_MESSAGE {
        return Err(AppError::InvalidNote(format!(
            "messages can be up to {MAX_MESSAGE} characters"
        )));
    }
    Ok(text.to_owned())
}

/// A chat's title: the first line of its first message, cut at a word.
pub fn title_from(message: &str) -> String {
    let line = message
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("New chat");
    let line = line.trim_start_matches(['#', '>', '-', '*', ' ']);
    if line.chars().count() <= TITLE_LEN {
        return line.to_owned();
    }
    let cut: String = line.chars().take(TITLE_LEN).collect();
    let cut = cut.rsplit_once(' ').map_or(cut.as_str(), |(head, _)| head);
    format!("{}…", cut.trim_end_matches([',', '.', ':', ';', ' ']))
}

/// The newest turns that fit the history budget, starting with a user turn.
pub fn recent(turns: &[ChatTurn]) -> &[ChatTurn] {
    let mut size = 0;
    let mut start = turns.len();
    for (i, turn) in turns.iter().enumerate().rev() {
        size += turn.text.len();
        if size > HISTORY_BUDGET && start < turns.len() {
            break;
        }
        start = i;
    }
    let mut recent = &turns[start..];
    while recent.len() > 1 && recent[0].role != ChatRole::User {
        recent = &recent[1..];
    }
    recent
}

/// The chat as a note body: each question as a quote, each answer as it came.
pub fn to_markdown(chat: &Chat) -> String {
    let blocks: Vec<String> = chat
        .turns
        .iter()
        .map(|turn| match turn.role {
            ChatRole::User => turn
                .text
                .trim()
                .lines()
                .map(|line| {
                    if line.trim().is_empty() {
                        ">".to_owned()
                    } else {
                        format!("> {line}")
                    }
                })
                .collect::<Vec<_>>()
                .join("\n"),
            ChatRole::Assistant => turn.text.trim().to_owned(),
        })
        .collect();
    blocks.join("\n\n") + "\n"
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chat(id: &str, updated_at: i64) -> Chat {
        Chat {
            id: id.into(),
            title: format!("chat {id}"),
            updated_at,
            turns: vec![ChatTurn::user("hi"), ChatTurn::assistant("hello")],
        }
    }

    #[test]
    fn chats_are_saved_listed_newest_first_and_deleted() {
        let tmp = tempfile::tempdir().unwrap();
        let store = Store::new(tmp.path().join("chats"));
        assert!(store.list().unwrap().is_empty());
        store.save(&chat("aa-01", 10)).unwrap();
        store.save(&chat("bb-02", 20)).unwrap();
        let ids: Vec<_> = store.list().unwrap().into_iter().map(|c| c.id).collect();
        assert_eq!(ids, ["bb-02", "aa-01"]);
        assert_eq!(store.get("aa-01").unwrap(), chat("aa-01", 10));
        store.delete("aa-01").unwrap();
        assert!(store.get("aa-01").is_err());
        assert_eq!(store.list().unwrap().len(), 1);
    }

    #[test]
    fn only_ids_atlas_makes_reach_the_disk() {
        let tmp = tempfile::tempdir().unwrap();
        let store = Store::new(tmp.path().to_path_buf());
        for bad in ["../settings", "a/b", "", "x.json", "ZZ"] {
            assert!(store.get(bad).is_err(), "{bad} was accepted");
        }
        let id = new_id();
        assert!(store.path(&id).is_ok(), "{id} was refused");
        assert_ne!(id, new_id());
    }

    #[test]
    fn titles_come_from_the_first_line_cut_at_a_word() {
        assert_eq!(title_from("\n## What is Raft?\nmore"), "What is Raft?");
        let long = "Explain how consistent hashing spreads keys across nodes when a node joins";
        let title = title_from(long);
        assert!(title.ends_with('…'));
        assert!(title.chars().count() <= TITLE_LEN + 1);
        assert!(long.starts_with(title.trim_end_matches('…')));
    }

    #[test]
    fn messages_are_trimmed_and_bounded() {
        assert_eq!(checked_message("  hi \n").unwrap(), "hi");
        assert!(checked_message("   ").is_err());
        assert!(checked_message(&"a".repeat(MAX_MESSAGE + 1)).is_err());
    }

    #[test]
    fn long_chats_send_only_their_newest_turns() {
        let big = "x".repeat(HISTORY_BUDGET / 2);
        let turns = vec![
            ChatTurn::user(big.clone()),
            ChatTurn::assistant(big.clone()),
            ChatTurn::user("q2"),
            ChatTurn::assistant(big),
            ChatTurn::user("q3"),
        ];
        let sent = recent(&turns);
        assert_eq!(sent[0], ChatTurn::user("q2"));
        assert_eq!(sent.last().unwrap(), &ChatTurn::user("q3"));
        // A single huge message still goes (the provider limit decides).
        let one = [ChatTurn::user("y".repeat(HISTORY_BUDGET * 2))];
        assert_eq!(recent(&one).len(), 1);
    }

    #[test]
    fn a_saved_chat_quotes_questions_and_keeps_answers() {
        let mut c = chat("aa", 1);
        c.turns = vec![
            ChatTurn::user("Why?\n\nReally?"),
            ChatTurn::assistant("Because.\n"),
        ];
        assert_eq!(to_markdown(&c), "> Why?\n>\n> Really?\n\nBecause.\n");
    }
}
