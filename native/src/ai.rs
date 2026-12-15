//! AI providers. Every AI feature builds a [`Prompt`] and calls [`complete`]
//! (a chat sends its turns to [`chat`]);
//! which model answers is a setting:
//!
//! - **Claude Code**: runs the user's own `claude` CLI once (`claude -p`), so
//!   it uses their Claude subscription and needs no key. It runs with no tools,
//!   no MCP servers and no saved session, from an empty temporary folder, so it
//!   can only read the prompt and answer.
//! - **OpenRouter**: one HTTPS call with the key from the keychain.
//!
//! Nothing here touches the vault; callers decide what text goes in and what
//! happens to the answer.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::error::{AppError, Result};

pub const OPENROUTER_URL: &str = "https://openrouter.ai/api/v1";
/// The keychain name of the OpenRouter key.
pub const OPENROUTER_SECRET: &str = "openrouter";
/// The longest prompt Atlas sends (characters), about a long book chapter.
const MAX_PROMPT: usize = 400_000;
/// How long one answer may take before Atlas gives up.
const TIMEOUT: Duration = Duration::from_secs(300);

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum AiProvider {
    #[default]
    ClaudeCode,
    OpenRouter,
}

/// The AI part of `settings.json`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", default)]
pub struct AiSettings {
    pub provider: AiProvider,
    /// A Claude Code model or alias (`sonnet`, `opus`, `haiku`); `None` is
    /// the CLI's own default.
    pub claude_model: Option<String>,
    /// An OpenRouter model id such as `anthropic/claude-sonnet-4.5`.
    pub openrouter_model: Option<String>,
}

impl AiSettings {
    /// Rejects model names that aren't plain ids, so one can never be read as
    /// a CLI flag or carry anything odd into a request.
    pub fn validated(mut self) -> Result<Self> {
        self.claude_model = checked_model(self.claude_model)?;
        self.openrouter_model = checked_model(self.openrouter_model)?;
        Ok(self)
    }
}

fn checked_model(model: Option<String>) -> Result<Option<String>> {
    let Some(model) = model
        .map(|m| m.trim().to_string())
        .filter(|m| !m.is_empty())
    else {
        return Ok(None);
    };
    let plain = model.len() <= 200
        && model.starts_with(|c: char| c.is_ascii_alphanumeric())
        && model
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-_.:/@".contains(c));
    if plain {
        Ok(Some(model))
    } else {
        Err(AppError::InvalidNote(format!(
            "{model} is not a model name"
        )))
    }
}

/// Checks an API key the user pasted: one line of printable ASCII.
pub fn checked_key(key: &str) -> Result<&str> {
    let key = key.trim();
    let plain = (10..=400).contains(&key.len()) && key.chars().all(|c| c.is_ascii_graphic());
    if plain {
        Ok(key)
    } else {
        Err(AppError::InvalidNote(
            "that doesn't look like an API key".into(),
        ))
    }
}

/// What the AI section of Settings shows.
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AiStatus {
    pub settings: AiSettings,
    /// Where the `claude` CLI was found, if anywhere.
    pub claude_path: Option<String>,
    /// Where the OpenRouter key is kept, if it is set.
    pub openrouter_key: Option<crate::secrets::SecretPlace>,
    /// Whether the chosen provider has what it needs to answer.
    pub ready: bool,
}

/// One model OpenRouter offers.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AiModel {
    pub id: String,
    pub name: String,
}

/// What to ask: instructions and the material they apply to.
pub struct Prompt {
    pub system: String,
    pub user: String,
}

impl Prompt {
    fn checked(&self) -> Result<()> {
        if self.user.trim().is_empty() {
            return Err(AppError::InvalidNote("nothing to send".into()));
        }
        if self.system.len() + self.user.len() > MAX_PROMPT {
            return Err(AppError::InvalidNote(
                "this is too long to send in one go".into(),
            ));
        }
        Ok(())
    }
}

/// Who said a turn of a chat.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum ChatRole {
    User,
    Assistant,
}

/// One message of a chat.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ChatTurn {
    pub role: ChatRole,
    pub text: String,
}

impl ChatTurn {
    pub fn user(text: impl Into<String>) -> Self {
        Self {
            role: ChatRole::User,
            text: text.into(),
        }
    }

    pub fn assistant(text: impl Into<String>) -> Self {
        Self {
            role: ChatRole::Assistant,
            text: text.into(),
        }
    }
}

/// Where to send a prompt, with what it needs.
pub enum Route<'a> {
    ClaudeCode {
        bin: &'a Path,
        model: Option<&'a str>,
    },
    OpenRouter {
        base: &'a str,
        key: &'a str,
        model: &'a str,
    },
}

/// Sends the prompt and returns the answer's text.
pub async fn complete(route: Route<'_>, prompt: &Prompt) -> Result<String> {
    prompt.checked()?;
    ask(
        route,
        &prompt.system,
        &[ChatTurn::user(prompt.user.as_str())],
    )
    .await
}

/// Answers the last turn of a conversation. `turns` must end with the user's
/// message; the caller keeps it under the size limit (oldest turns dropped).
pub async fn chat(route: Route<'_>, system: &str, turns: &[ChatTurn]) -> Result<String> {
    let last_is_user = turns
        .last()
        .is_some_and(|t| t.role == ChatRole::User && !t.text.trim().is_empty());
    if !last_is_user {
        return Err(AppError::InvalidNote("nothing to send".into()));
    }
    let size: usize = system.len() + turns.iter().map(|t| t.text.len()).sum::<usize>();
    if size > MAX_PROMPT {
        return Err(AppError::InvalidNote(
            "this chat is too long to send in one go".into(),
        ));
    }
    ask(route, system, turns).await
}

async fn ask(route: Route<'_>, system: &str, turns: &[ChatTurn]) -> Result<String> {
    let answer = match route {
        Route::ClaudeCode { bin, model } => {
            claude_code(bin, model, system, &transcript(turns)).await?
        }
        Route::OpenRouter { base, key, model } => {
            openrouter(base, key, model, system, turns).await?
        }
    };
    if answer.trim().is_empty() {
        return Err(AppError::Ai("the model sent an empty answer".into()));
    }
    Ok(answer)
}

/// What Claude Code reads on stdin: the message alone, or, for a longer chat,
/// the whole conversation with the newest message last. (`claude -p` keeps no
/// session here, so the history has to travel with each question.)
fn transcript(turns: &[ChatTurn]) -> String {
    if let [only] = turns {
        return only.text.clone();
    }
    let mut out =
        String::from("Here is our conversation so far. Reply to the user's last message.\n");
    for turn in turns {
        let tag = match turn.role {
            ChatRole::User => "user",
            ChatRole::Assistant => "assistant",
        };
        out.push_str(&format!("\n<{tag}>\n{}\n</{tag}>\n", turn.text.trim()));
    }
    out
}

// ------------------------------------------------------------- note actions

/// What to do with a note (or the part of it the user selected).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum NoteAction {
    /// The same note with typos fixed, repeats merged and lists tidied.
    CleanUp,
    /// Two or three sentences for the top of the note.
    Summarize,
    /// One Mermaid diagram of what the note describes.
    Diagram,
}

const KEEP_AS_IS: &str = "Keep these exactly as written, character for character: links, \
[[wiki links]], timestamp links such as [12:34](https://www.youtube.com/watch?v=...), \
images such as ![alt](path), fenced code blocks (mermaid ones too), tables and math.";

/// The prompt for one note action. `title` gives the model context; the
/// Markdown is the material.
pub fn note_prompt(action: NoteAction, title: &str, markdown: &str) -> Prompt {
    let system = match action {
        NoteAction::CleanUp => format!(
            "You tidy a student's study notes, written in Markdown. Fix spelling, grammar and \
punctuation. Merge sentences that say the same thing twice. Turn a run-on list into a bullet \
list, and add a short heading only where a new section clearly starts. Keep the author's \
words, voice, meaning and order; add no facts, examples or opinions, and remove no ideas. \
{KEEP_AS_IS} If nothing needs fixing, return the text unchanged. Reply with only the revised \
Markdown: no preamble, no notes, no code fence around the whole reply."
        ),
        NoteAction::Summarize => "You summarize a student's study notes. Write two or three plain \
sentences, under 60 words, in the note's own terms, saying what it covers and its key point. \
Reply with the summary text only: no heading, no list, no quotes, no preamble."
            .to_string(),
        NoteAction::Diagram => "You turn a student's study notes into one Mermaid diagram of the \
system or process they describe. Use a flowchart (`flowchart LR` or `flowchart TD`) unless a \
sequence diagram clearly fits better. Use short labels taken from the note, at most about 12 \
nodes, and put any label with punctuation in double quotes. Reply with only the Mermaid \
source: no code fence, no explanation."
            .to_string(),
    };
    let title = title.trim();
    let user = if title.is_empty() {
        markdown.to_string()
    } else {
        format!("Note title: {title}\n\n---\n\n{markdown}")
    };
    Prompt { system, user }
}

/// Cleans up a model's reply: drops a code fence wrapped round the whole
/// answer (models add one despite being told not to) and outer blank lines.
pub fn tidy_answer(action: NoteAction, answer: &str) -> String {
    let trimmed = answer.trim();
    let unfenced = strip_outer_fence(trimmed).unwrap_or(trimmed).trim();
    match action {
        NoteAction::Summarize => unfenced
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .collect::<Vec<_>>()
            .join(" ")
            .trim_matches('"')
            .to_string(),
        NoteAction::CleanUp | NoteAction::Diagram => unfenced.to_string(),
    }
}

/// The inside of a reply that is one fenced block (```` ```lang ... ``` ````).
fn strip_outer_fence(text: &str) -> Option<&str> {
    let rest = text.strip_prefix("```")?;
    let body = rest.strip_suffix("```")?;
    let (_lang, inside) = body.split_once('\n')?;
    // A fence inside means the reply is several blocks, not one wrapped block.
    (!inside.contains("\n```")).then_some(inside)
}

// ---------------------------------------------------------------- Claude Code

/// Finds the `claude` CLI: `$ATLAS_CLAUDE`, then `PATH`, then the places its
/// installers use (a launcher started from the desktop may have a short PATH).
pub fn find_claude() -> Option<PathBuf> {
    if let Some(path) = std::env::var_os("ATLAS_CLAUDE").map(PathBuf::from) {
        return path.is_file().then_some(path);
    }
    let names: &[&str] = if cfg!(windows) {
        &["claude.exe", "claude.cmd"]
    } else {
        &["claude"]
    };
    let home = dirs::home_dir().unwrap_or_default();
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|path| std::env::split_paths(&path).collect())
        .unwrap_or_default();
    dirs.extend([
        home.join(".local/bin"),
        home.join(".claude/local"),
        home.join(".npm-global/bin"),
        home.join(".bun/bin"),
        PathBuf::from("/usr/local/bin"),
        PathBuf::from("/opt/homebrew/bin"),
    ]);
    if let Some(appdata) = std::env::var_os("APPDATA") {
        dirs.push(PathBuf::from(appdata).join("npm"));
    }
    dirs.iter()
        .flat_map(|dir| names.iter().map(move |name| dir.join(name)))
        .find(|path| path.is_file())
}

/// `claude -p --output-format json` prints one object like this.
#[derive(Deserialize)]
struct ClaudeResult {
    #[serde(default)]
    is_error: bool,
    #[serde(default)]
    result: Option<String>,
}

async fn claude_code(bin: &Path, model: Option<&str>, system: &str, input: &str) -> Result<String> {
    use tokio::io::AsyncWriteExt;
    use tokio::process::Command;

    // An empty folder, so no project instructions or files are picked up.
    let cwd = tempfile::tempdir()?;
    let mut command = Command::new(bin);
    command
        .current_dir(cwd.path())
        .args([
            "-p",
            "--output-format",
            "json",
            "--tools",
            "",
            "--strict-mcp-config",
            "--no-session-persistence",
            "--system-prompt",
            system,
        ])
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true);
    if let Some(model) = model {
        command.args(["--model", model]);
    }
    let mut child = command
        .spawn()
        .map_err(|err| AppError::Ai(format!("couldn't start Claude Code: {err}")))?;
    // The material goes in on stdin: no length limit, nothing in `ps`.
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(input.as_bytes()).await?;
    }
    let output = tokio::time::timeout(TIMEOUT, child.wait_with_output())
        .await
        .map_err(|_| AppError::Ai("Claude Code took too long to answer".into()))??;
    read_claude_output(&output.stdout, &output.stderr)
}

fn read_claude_output(stdout: &[u8], stderr: &[u8]) -> Result<String> {
    let parsed: Option<ClaudeResult> = serde_json::from_slice(stdout).ok();
    match parsed {
        Some(ClaudeResult {
            is_error: false,
            result: Some(text),
        }) => Ok(text),
        Some(ClaudeResult {
            result: Some(text), ..
        }) => Err(AppError::Ai(format!("Claude Code: {}", first_line(&text)))),
        _ => {
            let said = String::from_utf8_lossy(if stderr.is_empty() { stdout } else { stderr });
            Err(AppError::Ai(format!(
                "Claude Code didn't answer: {}",
                first_line(&said)
            )))
        }
    }
}

fn first_line(text: &str) -> String {
    let line = text.trim().lines().next().unwrap_or("no output");
    line.chars().take(300).collect()
}

// ----------------------------------------------------------------- OpenRouter

fn client() -> Result<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(TIMEOUT)
        .user_agent("Atlas (local study app)")
        .build()
        .map_err(|err| AppError::Ai(err.to_string()))
}

async fn openrouter(
    base: &str,
    key: &str,
    model: &str,
    system: &str,
    turns: &[ChatTurn],
) -> Result<String> {
    let mut messages = vec![serde_json::json!({ "role": "system", "content": system })];
    messages.extend(turns.iter().map(|turn| {
        let role = match turn.role {
            ChatRole::User => "user",
            ChatRole::Assistant => "assistant",
        };
        serde_json::json!({ "role": role, "content": turn.text })
    }));
    let body = serde_json::json!({ "model": model, "messages": messages });
    let response = client()?
        .post(format!("{base}/chat/completions"))
        .bearer_auth(key)
        .header("X-Title", "Atlas")
        .json(&body)
        .send()
        .await
        .map_err(|err| unreachable("OpenRouter", &err))?;
    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|err| AppError::Ai(err.to_string()))?;
    read_openrouter_answer(status.as_u16(), &text)
}

fn read_openrouter_answer(status: u16, body: &str) -> Result<String> {
    let json: serde_json::Value = serde_json::from_str(body).unwrap_or_default();
    if let Some(message) = json["error"]["message"].as_str() {
        return Err(AppError::Ai(openrouter_problem(status, message)));
    }
    if !(200..300).contains(&status) {
        return Err(AppError::Ai(openrouter_problem(status, &first_line(body))));
    }
    json["choices"][0]["message"]["content"]
        .as_str()
        .map(str::to_string)
        .ok_or_else(|| AppError::Ai("OpenRouter sent no answer".into()))
}

/// A short message for a failed request, without the URL reqwest adds.
fn unreachable(what: &str, err: &reqwest::Error) -> AppError {
    if err.is_connect() || err.is_timeout() {
        AppError::Ai(format!(
            "couldn't reach {what}; check your internet connection"
        ))
    } else if let Some(status) = err.status() {
        AppError::Ai(format!("{what} answered {status}"))
    } else {
        AppError::Ai(format!("couldn't reach {what}"))
    }
}

fn openrouter_problem(status: u16, message: &str) -> String {
    let hint = match status {
        401 => "the key was refused",
        402 => "the account is out of credits",
        429 => "too many requests; try again shortly",
        _ => "OpenRouter refused the request",
    };
    format!("{hint} ({message})")
}

/// The models OpenRouter offers, sorted by name.
pub async fn openrouter_models(base: &str) -> Result<Vec<AiModel>> {
    #[derive(Deserialize)]
    struct List {
        data: Vec<AiModel>,
    }
    let list: List = client()?
        .get(format!("{base}/models"))
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|err| unreachable("OpenRouter's model list", &err))?
        .json()
        .await
        .map_err(|err| AppError::Ai(err.to_string()))?;
    let mut models = list.data;
    models.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(models)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn note_prompts_carry_the_title_and_material() {
        let prompt = note_prompt(
            NoteAction::CleanUp,
            "Chat app",
            "Each phone keeps a socket.",
        );
        assert!(prompt.system.contains("wiki links"));
        assert!(prompt.user.starts_with("Note title: Chat app"));
        assert!(prompt.user.ends_with("Each phone keeps a socket."));
        assert_eq!(note_prompt(NoteAction::Diagram, " ", "x").user, "x");
    }

    #[test]
    fn answers_lose_a_wrapping_fence_but_keep_inner_ones() {
        let wrapped = "```mermaid\nflowchart LR\n  A --> B\n```";
        assert_eq!(
            tidy_answer(NoteAction::Diagram, wrapped),
            "flowchart LR\n  A --> B"
        );
        let markdown = "```markdown\n# Notes\n\nText.\n```\n";
        assert_eq!(
            tidy_answer(NoteAction::CleanUp, markdown),
            "# Notes\n\nText."
        );
        let two_blocks = "```js\na()\n```\n\nText\n\n```js\nb()\n```";
        assert_eq!(tidy_answer(NoteAction::CleanUp, two_blocks), two_blocks);
        let summary = "\n\"Phones keep a socket.\nMessages fan out.\"\n";
        assert_eq!(
            tidy_answer(NoteAction::Summarize, summary),
            "Phones keep a socket. Messages fan out."
        );
    }

    #[test]
    fn model_names_must_be_plain_ids() {
        assert_eq!(
            checked_model(Some(" anthropic/claude-sonnet-4.5 ".into())).unwrap(),
            Some("anthropic/claude-sonnet-4.5".into())
        );
        assert_eq!(checked_model(Some(String::new())).unwrap(), None);
        assert!(checked_model(Some("--dangerously-skip-permissions".into())).is_err());
        assert!(checked_model(Some("a b".into())).is_err());
    }

    #[test]
    fn keys_are_one_printable_line() {
        assert_eq!(
            checked_key("  sk-or-v1-abcdef123  ").unwrap(),
            "sk-or-v1-abcdef123"
        );
        assert!(checked_key("short").is_err());
        assert!(checked_key("sk-or-v1 with spaces").is_err());
    }

    #[test]
    fn claude_output_gives_the_answer_or_its_error() {
        let ok = br#"{"type":"result","is_error":false,"result":"pong"}"#;
        assert_eq!(read_claude_output(ok, b"").unwrap(), "pong");
        let failed = br#"{"is_error":true,"result":"Not logged in - Please run /login"}"#;
        let err = read_claude_output(failed, b"").unwrap_err().to_string();
        assert!(err.contains("Not logged in"), "{err}");
        let crashed = read_claude_output(b"", b"error: unknown option\nmore")
            .unwrap_err()
            .to_string();
        assert!(crashed.ends_with("error: unknown option"), "{crashed}");
    }

    #[test]
    fn openrouter_answers_and_errors_read_well() {
        let ok = r#"{"choices":[{"message":{"role":"assistant","content":"hi"}}]}"#;
        assert_eq!(read_openrouter_answer(200, ok).unwrap(), "hi");
        let refused = r#"{"error":{"message":"No auth credentials found","code":401}}"#;
        let err = read_openrouter_answer(401, refused)
            .unwrap_err()
            .to_string();
        assert!(err.contains("key was refused"), "{err}");
        assert!(read_openrouter_answer(502, "<html>bad gateway").is_err());
    }

    #[test]
    fn prompts_need_material_and_a_sane_size() {
        let empty = Prompt {
            system: "s".into(),
            user: "  ".into(),
        };
        assert!(empty.checked().is_err());
        let huge = Prompt {
            system: String::new(),
            user: "x".repeat(MAX_PROMPT + 1),
        };
        assert!(huge.checked().is_err());
    }

    #[test]
    fn a_chat_travels_as_one_transcript_for_the_cli() {
        assert_eq!(transcript(&[ChatTurn::user("hi")]), "hi");
        let text = transcript(&[
            ChatTurn::user("What is a B-tree?"),
            ChatTurn::assistant("A balanced search tree."),
            ChatTurn::user("Why balanced?"),
        ]);
        assert!(text.starts_with("Here is our conversation so far."));
        assert!(text.contains("<user>\nWhat is a B-tree?\n</user>"));
        assert!(text.contains("<assistant>\nA balanced search tree.\n</assistant>"));
        assert!(text.trim_end().ends_with("<user>\nWhy balanced?\n</user>"));
    }

    /// Runs a stand-in `claude` that checks Atlas's flags and echoes stdin back.
    #[cfg(unix)]
    #[tokio::test]
    async fn runs_the_cli_without_tools_and_feeds_stdin() {
        use std::os::unix::fs::PermissionsExt;
        let tmp = tempfile::tempdir().unwrap();
        let bin = tmp.path().join("claude");
        std::fs::write(
            &bin,
            r#"#!/bin/sh
case "$*" in *"--tools  --strict-mcp-config --no-session-persistence --system-prompt Be brief. --model haiku"*) ;; *) echo "bad args: $*" >&2; exit 1;; esac
input=$(cat)
printf '{"is_error":false,"result":"got %s"}' "$input"
"#,
        )
        .unwrap();
        std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)).unwrap();
        let prompt = Prompt {
            system: "Be brief.".into(),
            user: "notes".into(),
        };
        let route = Route::ClaudeCode {
            bin: &bin,
            model: Some("haiku"),
        };
        assert_eq!(complete(route, &prompt).await.unwrap(), "got notes");
    }
}
