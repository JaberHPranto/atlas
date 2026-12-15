//! AI chats: plain conversations for asking and explaining things, with no
//! notes sent along. Each chat is one JSON file in Atlas's data folder
//! (`<data>/chats/<id>.json`), and its pictures sit next to it in
//! `<data>/chats/<id>/`. That is outside the vault, so chats don't show up as
//! notes, in search or in sync. "Save as note" copies one into the vault.

use std::fs;
use std::path::{Path, PathBuf};

use base64::Engine;
use serde::{Deserialize, Serialize};

use crate::ai::{AiProvider, ChatRole, Image, Message};
use crate::error::{AppError, Result};

/// How the model should behave in a chat.
pub const SYSTEM: &str = "You are a patient, knowledgeable tutor inside Atlas, a study notes app. \
Answer questions and explain ideas clearly: start with the short answer, then the details that \
matter, with small examples where they help. Use Markdown (headings only for long answers, lists, \
tables and fenced code blocks with a language). Say so when you are unsure instead of guessing.";

/// The longest message the user can send (characters).
const MAX_MESSAGE: usize = 20_000;
/// How much of a chat's text goes with each question (bytes); older turns
/// are left out once a chat grows past this.
const HISTORY_BUDGET: usize = 200_000;
/// How many bytes of pictures go with each question; older ones drop first.
const IMAGE_BUDGET: usize = 20 * 1024 * 1024;
/// Pictures per message, and the size of each (what providers accept).
const MAX_IMAGES: usize = 4;
const MAX_IMAGE_BYTES: usize = 5 * 1024 * 1024;
/// The longest title, in characters.
const TITLE_LEN: usize = 60;

/// One message of a chat, as stored.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ChatTurn {
    pub role: ChatRole,
    pub text: String,
    /// Pictures sent with the message: file names in the chat's folder.
    #[serde(default)]
    pub images: Vec<String>,
}

impl ChatTurn {
    pub fn user(text: impl Into<String>) -> Self {
        Self {
            role: ChatRole::User,
            text: text.into(),
            images: Vec::new(),
        }
    }

    pub fn assistant(text: impl Into<String>) -> Self {
        Self {
            role: ChatRole::Assistant,
            text: text.into(),
            images: Vec::new(),
        }
    }
}

/// The model a chat last used, with its provider (a Claude alias means
/// nothing to OpenRouter, so the pair is kept together).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ChatModel {
    pub provider: AiProvider,
    pub id: String,
}

/// The note a chat is about: it goes along as context with each question.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ChatNote {
    pub path: String,
    pub title: String,
}

/// A whole chat, as stored.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Chat {
    pub id: String,
    pub title: String,
    /// Seconds since the Unix epoch.
    #[specta(type = f64)]
    pub updated_at: i64,
    #[serde(default)]
    pub model: Option<ChatModel>,
    /// The note the last question was about, if any.
    #[serde(default)]
    pub note: Option<ChatNote>,
    pub turns: Vec<ChatTurn>,
}

/// What the UI sends to ask something.
#[derive(Debug, Clone, Default, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", default)]
pub struct ChatSend {
    /// The chat to continue; `None` starts one.
    pub id: Option<String>,
    pub text: String,
    /// Pictures as base64 or data URLs.
    pub images: Vec<String>,
    /// The model to answer; `None` is the one in settings.
    pub model: Option<String>,
    /// A note (vault path) to send along as context.
    pub note: Option<String>,
}

/// What a send reports while it runs, in order: `start`, any number of
/// `delta`, then one of `done`, `stopped` or `error`.
#[derive(Debug, Serialize, specta::Type)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ChatEvent {
    /// The question is on its way, in chat `id` (new or not).
    Start {
        id: String,
        title: String,
    },
    /// The next piece of the answer.
    Delta {
        text: String,
    },
    /// The answer is in and saved; the whole chat.
    Done {
        chat: Chat,
    },
    /// Stopped before any answer came; nothing was saved.
    Stopped,
    Error {
        error: AppError,
    },
}

/// The longest note sent along as context (characters); more is cut.
const NOTE_CONTEXT: usize = 100_000;

/// The chat instructions with a note to refer to.
pub fn system_with_note(title: &str, body: &str) -> String {
    let cut = body.chars().count() > NOTE_CONTEXT;
    let mut body: String = body.chars().take(NOTE_CONTEXT).collect();
    if cut {
        body.push_str("\n[…the rest of the note is cut]");
    }
    format!(
        "{SYSTEM}\n\nThe user is studying a note of theirs, titled \"{title}\". It is below. \
Use it when the question is about it, and say what comes from the note and what doesn't.\n\n\
<note>\n{body}\n</note>"
    )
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

/// A picture the user attached, checked: what it is and its bytes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Picture {
    pub mime: &'static str,
    pub ext: &'static str,
    pub bytes: Vec<u8>,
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
        Ok(self.dir.join(format!("{}.json", checked_id(id)?)))
    }

    /// The folder of chat `id`'s pictures.
    fn image_dir(&self, id: &str) -> Result<PathBuf> {
        Ok(self.dir.join(checked_id(id)?))
    }

    /// Where picture `name` of chat `id` is. Names are made here too.
    pub fn image_path(&self, id: &str, name: &str) -> Result<PathBuf> {
        let plain = (1..=40).contains(&name.len())
            && name.split_once('.').is_some_and(|(stem, ext)| {
                !stem.is_empty()
                    && stem.chars().all(|c| c.is_ascii_digit() || c == '-')
                    && ["png", "jpg", "gif", "webp"].contains(&ext)
            });
        if plain {
            Ok(self.image_dir(id)?.join(name))
        } else {
            Err(AppError::InvalidNote(format!(
                "{name} is not a chat picture"
            )))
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
        write_through_tmp(&path, text.as_bytes())
    }

    /// Stores the pictures of turn `turn` and returns their file names.
    pub fn save_images(&self, id: &str, turn: usize, pictures: &[Picture]) -> Result<Vec<String>> {
        if pictures.is_empty() {
            return Ok(Vec::new());
        }
        fs::create_dir_all(self.image_dir(id)?)?;
        pictures
            .iter()
            .enumerate()
            .map(|(i, picture)| {
                let name = format!("{turn}-{i}.{}", picture.ext);
                write_through_tmp(&self.image_path(id, &name)?, &picture.bytes)?;
                Ok(name)
            })
            .collect()
    }

    pub fn read_image(&self, id: &str, name: &str) -> Result<Vec<u8>> {
        let path = self.image_path(id, name)?;
        fs::read(&path).map_err(|_| AppError::NotFound(format!("picture {name}")))
    }

    /// Removes the chat and its pictures.
    pub fn delete(&self, id: &str) -> Result<()> {
        let path = self.path(id)?;
        if path.is_file() {
            fs::remove_file(path)?;
        }
        let images = self.image_dir(id)?;
        if images.is_dir() {
            fs::remove_dir_all(images)?;
        }
        Ok(())
    }

    /// The turns to send, as provider messages with their pictures read in.
    /// `fresh` are the pictures of the last turn, not stored yet.
    pub fn messages(
        &self,
        id: &str,
        turns: &[ChatTurn],
        fresh: &[Picture],
    ) -> Result<Vec<Message>> {
        let encode = |picture: &Picture| Image {
            mime: picture.mime,
            base64: base64::engine::general_purpose::STANDARD.encode(&picture.bytes),
        };
        let last = turns.len().saturating_sub(1);
        turns
            .iter()
            .enumerate()
            .map(|(i, turn)| {
                let images = if i == last && !fresh.is_empty() {
                    fresh.iter().map(encode).collect()
                } else {
                    turn.images
                        .iter()
                        .map(|name| Ok(encode(&sniff(self.read_image(id, name)?)?)))
                        .collect::<Result<Vec<_>>>()?
                };
                Ok(Message {
                    role: turn.role,
                    text: turn.text.clone(),
                    images,
                })
            })
            .collect()
    }

    /// Bytes of a turn's stored pictures (0 for one that's gone).
    pub fn image_bytes(&self, id: &str, turn: &ChatTurn) -> usize {
        turn.images
            .iter()
            .filter_map(|name| self.image_path(id, name).ok())
            .filter_map(|path| fs::metadata(path).ok())
            .map(|meta| usize::try_from(meta.len()).unwrap_or(usize::MAX))
            .sum()
    }
}

fn checked_id(id: &str) -> Result<&str> {
    let plain =
        (1..=40).contains(&id.len()) && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-');
    if plain {
        Ok(id)
    } else {
        Err(AppError::InvalidNote(format!("{id} is not a chat")))
    }
}

fn write_through_tmp(path: &Path, bytes: &[u8]) -> Result<()> {
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp");
    let tmp = PathBuf::from(tmp);
    fs::write(&tmp, bytes)?;
    fs::rename(&tmp, path)?;
    Ok(())
}

fn read(path: &Path) -> Result<Chat> {
    let text = fs::read_to_string(path)?;
    serde_json::from_str(&text).map_err(|e| AppError::Io(format!("unreadable chat: {e}")))
}

/// What a picture is, from its first bytes (never from a name or a claim).
fn sniff(bytes: Vec<u8>) -> Result<Picture> {
    let kind = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some(("image/png", "png"))
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        Some(("image/jpeg", "jpg"))
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some(("image/gif", "gif"))
    } else if bytes.len() > 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some(("image/webp", "webp"))
    } else {
        None
    };
    let (mime, ext) =
        kind.ok_or_else(|| AppError::InvalidNote("pictures can be PNG, JPEG, GIF or WebP".into()))?;
    Ok(Picture { mime, ext, bytes })
}

/// Pictures the UI sent (base64): at most four, each a real image under 5 MB.
pub fn checked_pictures(encoded: &[String]) -> Result<Vec<Picture>> {
    if encoded.len() > MAX_IMAGES {
        return Err(AppError::InvalidNote(format!(
            "up to {MAX_IMAGES} pictures per message"
        )));
    }
    encoded
        .iter()
        .map(|data| {
            // A data URL's prefix is fine to send; the bytes decide what it is.
            let data = data.split_once(',').map_or(data.as_str(), |(_, rest)| rest);
            let too_big = || AppError::InvalidNote("pictures can be up to 5 MB each".into());
            if data.len() > MAX_IMAGE_BYTES / 3 * 4 + 4 {
                return Err(too_big());
            }
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(data.trim())
                .map_err(|_| AppError::InvalidNote("that picture didn't come through".into()))?;
            if bytes.len() > MAX_IMAGE_BYTES {
                return Err(too_big());
            }
            sniff(bytes)
        })
        .collect()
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

/// A message the user typed: trimmed and not huge. It may be empty when
/// pictures go with it.
pub fn checked_message(text: &str, has_pictures: bool) -> Result<String> {
    let text = text.trim();
    if text.is_empty() && !has_pictures {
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
        .unwrap_or("Picture");
    let line = line.trim_start_matches(['#', '>', '-', '*', ' ']);
    if line.chars().count() <= TITLE_LEN {
        return line.to_owned();
    }
    let cut: String = line.chars().take(TITLE_LEN).collect();
    let cut = cut.rsplit_once(' ').map_or(cut.as_str(), |(head, _)| head);
    format!("{}…", cut.trim_end_matches([',', '.', ':', ';', ' ']))
}

/// The newest turns whose text and pictures fit their budgets, starting with
/// a user turn. The last turn always goes. `image_bytes` gives a turn's
/// picture size.
pub fn recent(turns: &[ChatTurn], image_bytes: impl Fn(&ChatTurn) -> usize) -> &[ChatTurn] {
    let (mut text, mut images) = (0, 0);
    let mut start = turns.len();
    for (i, turn) in turns.iter().enumerate().rev() {
        text += turn.text.len();
        images += image_bytes(turn);
        let over = text > HISTORY_BUDGET || images > IMAGE_BUDGET;
        if over && start < turns.len() {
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

/// The chat as a note body: each question as a quote, each answer as it
/// came. `picture` gives the Markdown link of a turn's picture in the vault.
pub fn to_markdown(chat: &Chat, picture: impl Fn(&str) -> Option<String>) -> String {
    let blocks: Vec<String> = chat
        .turns
        .iter()
        .map(|turn| match turn.role {
            ChatRole::User => {
                let mut lines: Vec<String> = turn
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
                    .collect();
                for src in turn.images.iter().filter_map(|name| picture(name)) {
                    if !lines.is_empty() {
                        lines.push(">".to_owned());
                    }
                    lines.push(format!("> ![]({src})"));
                }
                lines.join("\n")
            }
            ChatRole::Assistant => turn.text.trim().to_owned(),
        })
        .collect();
    blocks.join("\n\n") + "\n"
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\nrest";

    fn b64(bytes: &[u8]) -> String {
        base64::engine::general_purpose::STANDARD.encode(bytes)
    }

    fn chat(id: &str, updated_at: i64) -> Chat {
        Chat {
            id: id.into(),
            title: format!("chat {id}"),
            updated_at,
            model: None,
            note: None,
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
    fn older_chats_without_pictures_or_a_model_still_read() {
        let old = r#"{"id":"aa","title":"t","updatedAt":1,"turns":[{"role":"user","text":"hi"}]}"#;
        let chat: Chat = serde_json::from_str(old).unwrap();
        assert!(chat.model.is_none());
        assert!(chat.turns[0].images.is_empty());
    }

    #[test]
    fn only_ids_and_names_atlas_makes_reach_the_disk() {
        let tmp = tempfile::tempdir().unwrap();
        let store = Store::new(tmp.path().to_path_buf());
        for bad in ["../settings", "a/b", "", "x.json", "ZZ"] {
            assert!(store.get(bad).is_err(), "{bad} was accepted");
        }
        let id = new_id();
        assert!(store.path(&id).is_ok(), "{id} was refused");
        assert_ne!(id, new_id());
        for bad in ["../x.png", "0-0.svg", "a.png", "0-0.png/..", ".png", "0-0"] {
            assert!(store.image_path("aa", bad).is_err(), "{bad} was accepted");
        }
        assert!(store.image_path("aa", "2-1.webp").is_ok());
    }

    #[test]
    fn pictures_are_checked_by_their_bytes() {
        let png = checked_pictures(&[b64(PNG)]).unwrap();
        assert_eq!((png[0].mime, png[0].ext), ("image/png", "png"));
        let jpeg = checked_pictures(&[format!("data:image/jpeg;base64,{}", b64(b"\xff\xd8\xffx"))]);
        assert_eq!(jpeg.unwrap()[0].ext, "jpg");
        assert!(checked_pictures(&[b64(b"<svg onload=x>")]).is_err());
        assert!(checked_pictures(&["not base64!".into()]).is_err());
        assert!(checked_pictures(&vec![b64(PNG); MAX_IMAGES + 1]).is_err());
        let big = [PNG, &vec![0u8; MAX_IMAGE_BYTES]].concat();
        assert!(checked_pictures(&[b64(&big)]).is_err());
    }

    #[test]
    fn pictures_are_stored_read_back_and_removed_with_the_chat() {
        let tmp = tempfile::tempdir().unwrap();
        let store = Store::new(tmp.path().to_path_buf());
        let pictures = checked_pictures(&[b64(PNG)]).unwrap();
        let names = store.save_images("aa", 2, &pictures).unwrap();
        assert_eq!(names, ["2-0.png"]);
        let mut turn = ChatTurn::user("look");
        turn.images = names;
        assert_eq!(store.image_bytes("aa", &turn), PNG.len());
        let turns = [turn, ChatTurn::assistant("a cat"), ChatTurn::user("and?")];
        let messages = store.messages("aa", &turns, &pictures).unwrap();
        assert_eq!(messages[0].images[0].mime, "image/png");
        assert!(messages[1].images.is_empty());
        assert_eq!(
            messages[2].images.len(),
            1,
            "fresh pictures go on the last turn"
        );
        store.save(&chat("aa", 1)).unwrap();
        store.delete("aa").unwrap();
        assert!(store.read_image("aa", "2-0.png").is_err());
    }

    #[test]
    fn a_note_goes_along_in_the_instructions() {
        let system = system_with_note("Raft", "Leaders replicate the log.");
        assert!(system.starts_with(SYSTEM));
        assert!(system.contains("titled \"Raft\""));
        assert!(system.contains("<note>\nLeaders replicate the log.\n</note>"));
        let long = system_with_note("Big", &"x".repeat(NOTE_CONTEXT + 50));
        assert!(long.contains("the rest of the note is cut"));
    }

    #[test]
    fn titles_come_from_the_first_line_cut_at_a_word() {
        assert_eq!(title_from("\n## What is Raft?\nmore"), "What is Raft?");
        assert_eq!(title_from(""), "Picture");
        let long = "Explain how consistent hashing spreads keys across nodes when a node joins";
        let title = title_from(long);
        assert!(title.ends_with('…'));
        assert!(title.chars().count() <= TITLE_LEN + 1);
        assert!(long.starts_with(title.trim_end_matches('…')));
    }

    #[test]
    fn messages_are_trimmed_and_bounded() {
        assert_eq!(checked_message("  hi \n", false).unwrap(), "hi");
        assert!(checked_message("   ", false).is_err());
        assert_eq!(checked_message("  ", true).unwrap(), "");
        assert!(checked_message(&"a".repeat(MAX_MESSAGE + 1), false).is_err());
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
        let sent = recent(&turns, |_| 0);
        assert_eq!(sent[0], ChatTurn::user("q2"));
        assert_eq!(sent.last().unwrap(), &ChatTurn::user("q3"));
        // A single huge message still goes (the provider limit decides).
        let one = [ChatTurn::user("y".repeat(HISTORY_BUDGET * 2))];
        assert_eq!(recent(&one, |_| 0).len(), 1);
        // Pictures have their own budget: an early one stays while it fits.
        let small = [
            ChatTurn::user("see"),
            ChatTurn::assistant("ok"),
            ChatTurn::user("and?"),
        ];
        let sized = |bytes: usize| move |t: &ChatTurn| if t.text == "see" { bytes } else { 0 };
        assert_eq!(recent(&small, sized(1_000_000)).len(), 3);
        assert_eq!(recent(&small, sized(IMAGE_BUDGET + 1)).len(), 1);
    }

    #[test]
    fn a_saved_chat_quotes_questions_and_keeps_answers() {
        let mut c = chat("aa", 1);
        let mut ask = ChatTurn::user("Why?\n\nReally?");
        ask.images = vec!["0-0.png".into()];
        c.turns = vec![ask, ChatTurn::assistant("Because.\n")];
        let md = to_markdown(&c, |name| Some(format!("../_attachments/x/{name}")));
        assert_eq!(
            md,
            "> Why?\n>\n> Really?\n>\n> ![](../_attachments/x/0-0.png)\n\nBecause.\n"
        );
    }
}
