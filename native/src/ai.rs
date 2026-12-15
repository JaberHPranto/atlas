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

pub fn checked_model(model: Option<String>) -> Result<Option<String>> {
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
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AiModel {
    pub id: String,
    pub name: String,
    /// Whether it takes pictures as well as text.
    pub vision: bool,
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

/// A picture sent with a message, ready for a provider.
pub struct Image {
    /// `image/png`, `image/jpeg`, `image/gif` or `image/webp`.
    pub mime: &'static str,
    pub base64: String,
}

/// One message of a conversation as it is sent: its text and any pictures.
pub struct Message {
    pub role: ChatRole,
    pub text: String,
    pub images: Vec<Image>,
}

impl Message {
    pub fn user(text: impl Into<String>) -> Self {
        Self {
            role: ChatRole::User,
            text: text.into(),
            images: Vec::new(),
        }
    }

    #[cfg(test)]
    pub fn assistant(text: impl Into<String>) -> Self {
        Self {
            role: ChatRole::Assistant,
            text: text.into(),
            images: Vec::new(),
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
        &[Message::user(prompt.user.as_str())],
    )
    .await
}

/// A streamed answer: everything that came, and whether it was cut short.
#[derive(Debug, PartialEq, Eq)]
pub struct Streamed {
    pub text: String,
    pub stopped: bool,
}

/// Answers the last message of a conversation, handing each new piece of
/// the answer to `on_text` as it arrives; `on_text` returns `false` to stop.
/// `messages` must end with the user's; the caller keeps it under the size
/// limit (oldest turns dropped).
pub async fn chat_stream(
    route: Route<'_>,
    system: &str,
    messages: &[Message],
    on_text: &mut (dyn FnMut(&str) -> bool + Send),
) -> Result<Streamed> {
    let last_is_user = messages.last().is_some_and(|m| {
        m.role == ChatRole::User && !(m.text.trim().is_empty() && m.images.is_empty())
    });
    if !last_is_user {
        return Err(AppError::InvalidNote("nothing to send".into()));
    }
    let size: usize = system.len() + messages.iter().map(|m| m.text.len()).sum::<usize>();
    if size > MAX_PROMPT {
        return Err(AppError::InvalidNote(
            "this chat is too long to send in one go".into(),
        ));
    }
    let streamed = match route {
        Route::ClaudeCode { bin, model } => {
            let input = if messages.iter().any(|m| !m.images.is_empty()) {
                ClaudeInput::Stream(stream_input(messages))
            } else {
                ClaudeInput::Text(transcript(messages))
            };
            claude_code_stream(bin, model, system, &input, on_text).await?
        }
        Route::OpenRouter { base, key, model } => {
            openrouter_stream(base, key, model, system, messages, on_text).await?
        }
    };
    if streamed.text.trim().is_empty() && !streamed.stopped {
        return Err(AppError::Ai("the model sent an empty answer".into()));
    }
    Ok(streamed)
}

async fn ask(route: Route<'_>, system: &str, messages: &[Message]) -> Result<String> {
    let answer = match route {
        Route::ClaudeCode { bin, model } => {
            claude_code(bin, model, system, &transcript(messages)).await?
        }
        Route::OpenRouter { base, key, model } => {
            openrouter(base, key, model, system, messages).await?
        }
    };
    if answer.trim().is_empty() {
        return Err(AppError::Ai("the model sent an empty answer".into()));
    }
    Ok(answer)
}

const TRANSCRIPT_INTRO: &str =
    "Here is our conversation so far. Reply to the user's last message.\n";

fn tag(role: ChatRole) -> &'static str {
    match role {
        ChatRole::User => "user",
        ChatRole::Assistant => "assistant",
    }
}

/// What Claude Code reads on stdin: the message alone, or, for a longer chat,
/// the whole conversation with the newest message last. (`claude -p` keeps no
/// session here, so the history has to travel with each question.)
fn transcript(messages: &[Message]) -> String {
    if let [only] = messages {
        return only.text.clone();
    }
    let mut out = String::from(TRANSCRIPT_INTRO);
    for m in messages {
        let tag = tag(m.role);
        out.push_str(&format!("\n<{tag}>\n{}\n</{tag}>\n", m.text.trim()));
    }
    out
}

/// The same conversation as one `stream-json` user message, for when it
/// holds pictures: text blocks with each picture placed where it was sent.
fn stream_input(messages: &[Message]) -> String {
    let mut blocks = Vec::new();
    let single = messages.len() == 1;
    if !single {
        blocks.push(serde_json::json!({ "type": "text", "text": TRANSCRIPT_INTRO }));
    }
    for m in messages {
        let tag = tag(m.role);
        let text = if single {
            m.text.trim().to_owned()
        } else {
            format!("<{tag}>\n{}", m.text.trim())
        };
        if !text.is_empty() {
            blocks.push(serde_json::json!({ "type": "text", "text": text }));
        }
        for image in &m.images {
            blocks.push(serde_json::json!({
                "type": "image",
                "source": { "type": "base64", "media_type": image.mime, "data": image.base64 },
            }));
        }
        if !single {
            blocks.push(serde_json::json!({ "type": "text", "text": format!("</{tag}>") }));
        }
    }
    let line = serde_json::json!({
        "type": "user",
        "message": { "role": "user", "content": blocks },
    });
    format!("{line}\n")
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

/// What goes to `claude -p` on stdin: plain text, or `stream-json` lines
/// (the only way to hand it pictures).
enum ClaudeInput {
    Text(String),
    Stream(String),
}

/// `claude -p` with no tools, no MCP servers and no saved session, from an
/// empty folder (returned too, so it lives as long as the run).
fn claude_command(
    bin: &Path,
    model: Option<&str>,
    system: &str,
    format: &[&str],
) -> Result<(tokio::process::Command, tempfile::TempDir)> {
    let cwd = tempfile::tempdir()?;
    let mut command = tokio::process::Command::new(bin);
    command
        .current_dir(cwd.path())
        .arg("-p")
        .args(format)
        .args([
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
    Ok((command, cwd))
}

/// Starts the command and writes `input` to its stdin, then closes it. The
/// material goes in on stdin: no length limit, nothing in `ps`.
async fn spawn_with_input(
    command: &mut tokio::process::Command,
    input: &str,
) -> Result<tokio::process::Child> {
    use tokio::io::AsyncWriteExt;
    let mut child = command
        .spawn()
        .map_err(|err| AppError::Ai(format!("couldn't start Claude Code: {err}")))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(input.as_bytes()).await?;
    }
    Ok(child)
}

async fn claude_code(bin: &Path, model: Option<&str>, system: &str, input: &str) -> Result<String> {
    let (mut command, _cwd) = claude_command(bin, model, system, &["--output-format", "json"])?;
    let child = spawn_with_input(&mut command, input).await?;
    let output = tokio::time::timeout(TIMEOUT, child.wait_with_output())
        .await
        .map_err(|_| AppError::Ai("Claude Code took too long to answer".into()))??;
    read_claude_output(&output.stdout, &output.stderr)
}

/// One line of `claude -p --output-format stream-json` that matters here.
#[derive(Debug, PartialEq)]
enum ClaudeLine {
    /// A piece of the answer (with `--include-partial-messages`).
    Text(String),
    /// The final result: the whole answer, or an error.
    Done(std::result::Result<String, String>),
    Other,
}

fn claude_line(line: &str) -> ClaudeLine {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(line) else {
        return ClaudeLine::Other;
    };
    if v["type"] == "stream_event"
        && v["event"]["type"] == "content_block_delta"
        && v["event"]["delta"]["type"] == "text_delta"
    {
        return v["event"]["delta"]["text"]
            .as_str()
            .map_or(ClaudeLine::Other, |t| ClaudeLine::Text(t.to_owned()));
    }
    if v["type"] == "result" {
        let text = v["result"].as_str().unwrap_or_default().to_owned();
        return ClaudeLine::Done(if v["is_error"] == true {
            Err(text)
        } else {
            Ok(text)
        });
    }
    ClaudeLine::Other
}

/// Runs `claude -p` with `stream-json` output and partial messages, passing
/// each piece of text on as it comes. Stopping kills the CLI.
async fn claude_code_stream(
    bin: &Path,
    model: Option<&str>,
    system: &str,
    input: &ClaudeInput,
    on_text: &mut (dyn FnMut(&str) -> bool + Send),
) -> Result<Streamed> {
    use tokio::io::{AsyncBufReadExt, AsyncReadExt};
    let mut format = vec![
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-partial-messages",
    ];
    let text = match input {
        ClaudeInput::Text(text) => text,
        ClaudeInput::Stream(lines) => {
            format.extend(["--input-format", "stream-json"]);
            lines
        }
    };
    let (mut command, _cwd) = claude_command(bin, model, system, &format)?;
    let mut child = spawn_with_input(&mut command, text).await?;
    // Read stderr alongside, so a chatty CLI can never block on a full pipe.
    let mut stderr = child.stderr.take();
    let errors = tokio::spawn(async move {
        let mut said = String::new();
        if let Some(stderr) = stderr.as_mut() {
            let _ = stderr.read_to_string(&mut said).await;
        }
        said
    });
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| AppError::Ai("Claude Code gave no output".into()))?;
    let mut lines = tokio::io::BufReader::new(stdout).lines();
    let deadline = tokio::time::Instant::now() + TIMEOUT;
    let mut answer = String::new();
    let mut done = None;
    loop {
        let line = tokio::time::timeout_at(deadline, lines.next_line())
            .await
            .map_err(|_| AppError::Ai("Claude Code took too long to answer".into()))??;
        let Some(line) = line else { break };
        match claude_line(&line) {
            ClaudeLine::Text(piece) => {
                answer.push_str(&piece);
                if !on_text(&piece) {
                    let _ = child.kill().await;
                    return Ok(Streamed {
                        text: answer,
                        stopped: true,
                    });
                }
            }
            ClaudeLine::Done(result) => done = Some(result),
            ClaudeLine::Other => {}
        }
    }
    let _ = child.wait().await;
    match done {
        // The result is the whole answer; it also covers a CLI that sent no pieces.
        Some(Ok(text)) => {
            if answer.is_empty() && !text.is_empty() {
                on_text(&text);
            }
            Ok(Streamed {
                text: if text.is_empty() { answer } else { text },
                stopped: false,
            })
        }
        Some(Err(text)) => Err(AppError::Ai(format!("Claude Code: {}", first_line(&text)))),
        None => {
            let said = errors.await.unwrap_or_default();
            Err(AppError::Ai(format!(
                "Claude Code didn't answer: {}",
                first_line(&said)
            )))
        }
    }
}

/// The result object: all of stdout with `json` output, or the last
/// `"type":"result"` line with `stream-json`.
fn result_of(stdout: &[u8]) -> Option<ClaudeResult> {
    if let Ok(result) = serde_json::from_slice(stdout) {
        return Some(result);
    }
    String::from_utf8_lossy(stdout)
        .lines()
        .rev()
        .filter_map(|line| serde_json::from_str::<serde_json::Value>(line).ok())
        .find(|v| v["type"] == "result")
        .and_then(|v| serde_json::from_value(v).ok())
}

fn read_claude_output(stdout: &[u8], stderr: &[u8]) -> Result<String> {
    let parsed = result_of(stdout);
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

fn openrouter_body(
    model: &str,
    system: &str,
    turns: &[Message],
    stream: bool,
) -> serde_json::Value {
    let mut messages = vec![serde_json::json!({ "role": "system", "content": system })];
    messages.extend(turns.iter().map(|m| {
        let content = if m.images.is_empty() {
            serde_json::json!(m.text)
        } else {
            let mut parts = vec![serde_json::json!({ "type": "text", "text": m.text })];
            parts.extend(m.images.iter().map(|image| {
                serde_json::json!({
                    "type": "image_url",
                    "image_url": { "url": format!("data:{};base64,{}", image.mime, image.base64) },
                })
            }));
            serde_json::Value::Array(parts)
        };
        serde_json::json!({ "role": tag(m.role), "content": content })
    }));
    serde_json::json!({ "model": model, "messages": messages, "stream": stream })
}

async fn openrouter_send(
    base: &str,
    key: &str,
    body: &serde_json::Value,
) -> Result<reqwest::Response> {
    client()?
        .post(format!("{base}/chat/completions"))
        .bearer_auth(key)
        .header("X-Title", "Atlas")
        .json(body)
        .send()
        .await
        .map_err(|err| unreachable("OpenRouter", &err))
}

async fn openrouter(
    base: &str,
    key: &str,
    model: &str,
    system: &str,
    turns: &[Message],
) -> Result<String> {
    let response =
        openrouter_send(base, key, &openrouter_body(model, system, turns, false)).await?;
    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|err| AppError::Ai(err.to_string()))?;
    read_openrouter_answer(status.as_u16(), &text)
}

/// One line of OpenRouter's event stream that matters here.
#[derive(Debug, PartialEq)]
enum SseLine {
    Text(String),
    Done,
    Error(String),
    Other,
}

fn sse_line(line: &str) -> SseLine {
    let Some(data) = line.strip_prefix("data:").map(str::trim) else {
        return SseLine::Other; // blank lines, `: OPENROUTER PROCESSING` comments
    };
    if data == "[DONE]" {
        return SseLine::Done;
    }
    let Ok(v) = serde_json::from_str::<serde_json::Value>(data) else {
        return SseLine::Other;
    };
    if let Some(message) = v["error"]["message"].as_str() {
        return SseLine::Error(message.to_owned());
    }
    v["choices"][0]["delta"]["content"]
        .as_str()
        .filter(|t| !t.is_empty())
        .map_or(SseLine::Other, |t| SseLine::Text(t.to_owned()))
}

/// Asks OpenRouter with `"stream": true` and passes each piece on as it comes.
async fn openrouter_stream(
    base: &str,
    key: &str,
    model: &str,
    system: &str,
    turns: &[Message],
    on_text: &mut (dyn FnMut(&str) -> bool + Send),
) -> Result<Streamed> {
    let mut response =
        openrouter_send(base, key, &openrouter_body(model, system, turns, true)).await?;
    let status = response.status().as_u16();
    if !(200..300).contains(&status) {
        let body = response.text().await.unwrap_or_default();
        return Err(read_openrouter_answer(status, &body)
            .err()
            .unwrap_or_else(|| AppError::Ai(openrouter_problem(status, "no answer"))));
    }
    let deadline = tokio::time::Instant::now() + TIMEOUT;
    let mut pending: Vec<u8> = Vec::new();
    let mut answer = String::new();
    loop {
        let chunk = tokio::time::timeout_at(deadline, response.chunk())
            .await
            .map_err(|_| AppError::Ai("OpenRouter took too long to answer".into()))?
            .map_err(|err| unreachable("OpenRouter", &err))?;
        let Some(chunk) = chunk else { break };
        pending.extend_from_slice(&chunk);
        // Whole lines only: a chunk can end in the middle of a character.
        while let Some(end) = pending.iter().position(|b| *b == b'\n') {
            let line: Vec<u8> = pending.drain(..=end).collect();
            match sse_line(String::from_utf8_lossy(&line).trim_end()) {
                SseLine::Text(piece) => {
                    answer.push_str(&piece);
                    if !on_text(&piece) {
                        return Ok(Streamed {
                            text: answer,
                            stopped: true,
                        });
                    }
                }
                SseLine::Done => {
                    return Ok(Streamed {
                        text: answer,
                        stopped: false,
                    });
                }
                SseLine::Error(message) => {
                    return Err(AppError::Ai(openrouter_problem(status, &message)));
                }
                SseLine::Other => {}
            }
        }
    }
    Ok(Streamed {
        text: answer,
        stopped: false,
    })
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
    struct Architecture {
        #[serde(default)]
        input_modalities: Vec<String>,
    }
    #[derive(Deserialize)]
    struct Listed {
        id: String,
        name: String,
        architecture: Option<Architecture>,
    }
    #[derive(Deserialize)]
    struct List {
        data: Vec<Listed>,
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
    let mut models: Vec<AiModel> = list
        .data
        .into_iter()
        .map(|m| AiModel {
            vision: m
                .architecture
                .is_some_and(|a| a.input_modalities.iter().any(|x| x == "image")),
            id: m.id,
            name: m.name,
        })
        .collect();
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
        assert_eq!(transcript(&[Message::user("hi")]), "hi");
        let text = transcript(&[
            Message::user("What is a B-tree?"),
            Message::assistant("A balanced search tree."),
            Message::user("Why balanced?"),
        ]);
        assert!(text.starts_with("Here is our conversation so far."));
        assert!(text.contains("<user>\nWhat is a B-tree?\n</user>"));
        assert!(text.contains("<assistant>\nA balanced search tree.\n</assistant>"));
        assert!(text.trim_end().ends_with("<user>\nWhy balanced?\n</user>"));
    }

    #[test]
    fn pictures_go_to_the_cli_as_stream_json_blocks() {
        let mut ask = Message::user("What is this?");
        ask.images.push(Image {
            mime: "image/png",
            base64: "AAAA".into(),
        });
        let line = stream_input(&[ask]);
        let v: serde_json::Value = serde_json::from_str(line.trim()).unwrap();
        assert_eq!(v["type"], "user");
        let blocks = v["message"]["content"].as_array().unwrap();
        assert_eq!(blocks[0]["text"], "What is this?");
        assert_eq!(blocks[1]["source"]["media_type"], "image/png");
        assert_eq!(blocks[1]["source"]["data"], "AAAA");
    }

    /// A stand-in OpenRouter on localhost that streams an answer in two
    /// chunks, one of which ends inside a two-byte character.
    #[tokio::test]
    async fn openrouter_streams_pieces_across_chunk_edges() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut request = vec![0u8; 65536];
            let _ = socket.read(&mut request).await.unwrap();
            let body = ": OPENROUTER PROCESSING\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"caf\u{e9} \"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"ok\"}}]}\n\ndata: [DONE]\n\n";
            let bytes = body.as_bytes();
            let cut = body.find('\u{e9}').unwrap() + 1; // inside the é
            let head = format!(
                "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\ncontent-length: {}\r\n\r\n",
                bytes.len()
            );
            socket.write_all(head.as_bytes()).await.unwrap();
            socket.write_all(&bytes[..cut]).await.unwrap();
            socket.flush().await.unwrap();
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
            socket.write_all(&bytes[cut..]).await.unwrap();
        });
        let route = Route::OpenRouter {
            base: &base,
            key: "test-key-123456",
            model: "x/y",
        };
        let mut pieces = Vec::new();
        let streamed = chat_stream(route, "Be brief.", &[Message::user("hi")], &mut |t| {
            pieces.push(t.to_owned());
            true
        })
        .await
        .unwrap();
        assert_eq!(pieces, ["caf\u{e9} ", "ok"]);
        assert_eq!(
            streamed,
            Streamed {
                text: "caf\u{e9} ok".into(),
                stopped: false
            }
        );
    }

    #[test]
    fn stream_lines_give_pieces_and_the_result() {
        let piece = r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi"}}}"#;
        assert_eq!(claude_line(piece), ClaudeLine::Text("Hi".into()));
        let thinking = r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"hm"}}}"#;
        assert_eq!(claude_line(thinking), ClaudeLine::Other);
        assert_eq!(
            claude_line(r#"{"type":"result","is_error":true,"result":"Not logged in"}"#),
            ClaudeLine::Done(Err("Not logged in".into()))
        );
        assert_eq!(claude_line("not json"), ClaudeLine::Other);

        assert_eq!(
            sse_line(r#"data: {"choices":[{"delta":{"content":"Hel"}}]}"#),
            SseLine::Text("Hel".into())
        );
        assert_eq!(sse_line(": OPENROUTER PROCESSING"), SseLine::Other);
        assert_eq!(sse_line("data: [DONE]"), SseLine::Done);
        assert_eq!(
            sse_line(r#"data: {"error":{"message":"overloaded"}}"#),
            SseLine::Error("overloaded".into())
        );
    }

    #[test]
    fn stream_output_gives_its_result_line() {
        let out = b"{\"type\":\"system\"}\n{\"type\":\"assistant\"}\n{\"type\":\"result\",\"is_error\":false,\"result\":\"a cat\"}\n";
        assert_eq!(read_claude_output(out, b"").unwrap(), "a cat");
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

    /// With a picture, the stand-in must see the stream-json flags and a
    /// user line holding the image block.
    #[cfg(unix)]
    #[tokio::test]
    async fn pictures_switch_the_cli_to_stream_json() {
        use std::os::unix::fs::PermissionsExt;
        let tmp = tempfile::tempdir().unwrap();
        let bin = tmp.path().join("claude");
        std::fs::write(
            &bin,
            r#"#!/bin/sh
case "$*" in *"-p --output-format stream-json --verbose --include-partial-messages --input-format stream-json --tools "*) ;; *) echo "bad args: $*" >&2; exit 1;; esac
input=$(cat)
case "$input" in *'"media_type":"image/png"'*) ;; *) echo "no image" >&2; exit 1;; esac
echo '{"type":"system","subtype":"init"}'
echo '{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"a "}}}'
echo '{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"picture"}}}'
echo '{"type":"result","is_error":false,"result":"a picture"}'
"#,
        )
        .unwrap();
        std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)).unwrap();
        let mut ask = Message::user("what is it?");
        ask.images.push(Image {
            mime: "image/png",
            base64: "AAAA".into(),
        });
        let route = Route::ClaudeCode {
            bin: &bin,
            model: None,
        };
        let mut pieces = Vec::new();
        let streamed = chat_stream(route, "Be brief.", &[ask], &mut |t| {
            pieces.push(t.to_owned());
            true
        })
        .await
        .unwrap();
        assert_eq!(streamed.text, "a picture");
        assert_eq!(pieces, ["a ", "picture"]);
    }
}
