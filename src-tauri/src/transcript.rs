//! Video transcripts: fetched with yt-dlp, parsed, merged into readable lines.
//!
//! yt-dlp is found next to Atlas's data (`<app data>/bin/yt-dlp`, where the
//! in-app installer puts the official release) or on `PATH`. Captions are
//! fetched once per video and cached in the index database by the caller.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::error::{AppError, Result};

/// One line of a transcript.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Segment {
    /// Seconds from the start of the video.
    pub start: f64,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Transcript {
    pub video_id: String,
    /// Caption language code from YouTube, e.g. `en` or `en-orig`.
    pub language: String,
    pub segments: Vec<Segment>,
}

/// Whether yt-dlp is available, and where.
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct YtDlpStatus {
    pub path: Option<String>,
}

const EXE: &str = if cfg!(windows) {
    "yt-dlp.exe"
} else {
    "yt-dlp"
};
const FETCH_TIMEOUT: Duration = Duration::from_secs(120);

/// yt-dlp from Atlas's own bin folder, else from `PATH`.
pub fn find_ytdlp(bin_dir: &Path) -> Option<PathBuf> {
    let own = bin_dir.join(EXE);
    if own.is_file() {
        return Some(own);
    }
    std::env::var_os("PATH").and_then(|paths| {
        std::env::split_paths(&paths)
            .map(|dir| dir.join(EXE))
            .find(|candidate| candidate.is_file())
    })
}

/// The release asset for this OS, from yt-dlp's official GitHub releases.
fn release_asset() -> Option<&'static str> {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("windows", _) => Some("yt-dlp.exe"),
        ("macos", _) => Some("yt-dlp_macos"),
        ("linux", "x86_64") => Some("yt-dlp_linux"),
        ("linux", "aarch64") => Some("yt-dlp_linux_aarch64"),
        _ => None,
    }
}

/// Downloads the latest official yt-dlp release into `bin_dir`. Writes to a
/// temp file first, so a failed download never leaves a broken binary.
pub async fn install_ytdlp(bin_dir: &Path) -> Result<PathBuf> {
    let asset = release_asset().ok_or_else(|| {
        AppError::Io("no yt-dlp build for this system; install it yourself".into())
    })?;
    let url = format!("https://github.com/yt-dlp/yt-dlp/releases/latest/download/{asset}");
    let bytes = reqwest::Client::builder()
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|e| AppError::Io(e.to_string()))?
        .get(url)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|e| AppError::Io(format!("couldn't download yt-dlp: {e}")))?
        .bytes()
        .await
        .map_err(|e| AppError::Io(format!("couldn't download yt-dlp: {e}")))?;
    std::fs::create_dir_all(bin_dir)?;
    let target = bin_dir.join(EXE);
    let tmp = bin_dir.join(format!("{EXE}.download"));
    std::fs::write(&tmp, &bytes)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o755))?;
    }
    std::fs::rename(&tmp, &target)?;
    Ok(target)
}

/// Runs yt-dlp with `args` and returns what it printed. Blocking: call it
/// from a blocking task. Output is read on its own threads while waiting, so a
/// large answer (`-J` prints hundreds of KB) can't fill the pipe and hang it.
pub(crate) fn run_ytdlp<I, S>(ytdlp: &Path, args: I) -> Result<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<std::ffi::OsStr>,
{
    let mut command = Command::new(ytdlp);
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW: no console flashes up.
        command.creation_flags(0x0800_0000);
    }
    let mut child = command
        .spawn()
        .map_err(|e| AppError::Io(format!("couldn't run yt-dlp: {e}")))?;
    let read_all = |pipe: Option<Box<dyn std::io::Read + Send>>| {
        std::thread::spawn(move || {
            let mut text = String::new();
            if let Some(mut pipe) = pipe {
                let _ = pipe.read_to_string(&mut text);
            }
            text
        })
    };
    let stdout = read_all(
        child
            .stdout
            .take()
            .map(|p| Box::new(p) as Box<dyn std::io::Read + Send>),
    );
    let stderr = read_all(
        child
            .stderr
            .take()
            .map(|p| Box::new(p) as Box<dyn std::io::Read + Send>),
    );
    let started = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if started.elapsed() > FETCH_TIMEOUT {
            let _ = child.kill();
            return Err(AppError::Io("yt-dlp took too long; try again".into()));
        }
        std::thread::sleep(Duration::from_millis(150));
    };
    let stdout = stdout.join().unwrap_or_default();
    let stderr = stderr.join().unwrap_or_default();
    if !status.success() {
        return Err(explain_failure(&stderr));
    }
    Ok(stdout)
}

/// Runs yt-dlp for `video_id` and parses the best caption track it wrote.
/// Blocking: call it from a blocking task.
pub fn fetch(ytdlp: &Path, video_id: &str) -> Result<Transcript> {
    let work = tempfile::tempdir()?;
    let output_template = work.path().join("%(id)s.%(ext)s");
    let mut args: Vec<std::ffi::OsString> = [
        "--skip-download",
        "--write-subs",
        "--write-auto-subs",
        // English first, else captions in the video's own language.
        "--sub-langs",
        "en.*,en,.*-orig",
        "--sub-format",
        "json3/vtt/best",
        "--no-playlist",
        "--no-warnings",
        "--no-progress",
        "-o",
    ]
    .iter()
    .map(Into::into)
    .collect();
    args.push(output_template.into_os_string());
    args.push("--".into());
    args.push(crate::youtube::watch_url(video_id).into());
    run_ytdlp(ytdlp, &args)?;
    let (language, file) = pick_track(work.path(), video_id).ok_or_else(|| {
        AppError::NotFound("this video has no captions to use as a transcript".into())
    })?;
    let text = std::fs::read_to_string(&file)?;
    let raw = if file.extension().is_some_and(|e| e == "json3") {
        parse_json3(&text)?
    } else {
        parse_vtt(&text)
    };
    let segments = merge(raw);
    if segments.is_empty() {
        return Err(AppError::NotFound(
            "the captions for this video are empty".into(),
        ));
    }
    Ok(Transcript {
        video_id: video_id.to_owned(),
        language,
        segments,
    })
}

pub(crate) fn explain_failure(stderr: &str) -> AppError {
    let lower = stderr.to_lowercase();
    let message = if lower.contains("private video") || lower.contains("video unavailable") {
        "this video is private or unavailable".to_owned()
    } else if lower.contains("sign in to confirm") {
        "YouTube asked yt-dlp to sign in; updating yt-dlp usually fixes this".to_owned()
    } else if lower.contains("unable to download") || lower.contains("urlopen error") {
        "couldn't reach YouTube; check your connection".to_owned()
    } else {
        let last = stderr
            .lines()
            .rev()
            .find(|l| !l.trim().is_empty())
            .unwrap_or("unknown error");
        format!("yt-dlp failed: {}", last.trim())
    };
    AppError::Io(message)
}

/// Chooses the caption file yt-dlp wrote: `en`, then any `en-*`, then the
/// rest; `json3` before `vtt`. Returns its language code and path.
fn pick_track(dir: &Path, video_id: &str) -> Option<(String, PathBuf)> {
    let prefix = format!("{video_id}.");
    let mut tracks: Vec<(u8, String, PathBuf)> = std::fs::read_dir(dir)
        .ok()?
        .filter_map(std::result::Result::ok)
        .map(|entry| entry.path())
        .filter_map(|path| {
            let name = path.file_name()?.to_str()?.to_owned();
            let rest = name.strip_prefix(&prefix)?;
            let (language, ext) = rest.rsplit_once('.')?;
            let format_rank = match ext {
                "json3" => 0,
                "vtt" => 1,
                _ => return None,
            };
            let language_rank = if language == "en" {
                0
            } else if language.starts_with("en") {
                2
            } else {
                4
            };
            Some((language_rank + format_rank, language.to_owned(), path))
        })
        .collect();
    tracks.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
    tracks
        .into_iter()
        .next()
        .map(|(_, language, path)| (language, path))
}

#[derive(Deserialize)]
struct Json3 {
    #[serde(default)]
    events: Vec<Json3Event>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Json3Event {
    #[serde(default)]
    t_start_ms: f64,
    #[serde(default)]
    segs: Vec<Json3Seg>,
}

#[derive(Deserialize)]
struct Json3Seg {
    #[serde(default)]
    utf8: String,
}

/// YouTube's `json3` captions: one event per caption, text split into `segs`.
pub fn parse_json3(text: &str) -> Result<Vec<Segment>> {
    let parsed: Json3 =
        serde_json::from_str(text).map_err(|e| AppError::InvalidNote(e.to_string()))?;
    Ok(parsed
        .events
        .into_iter()
        .filter_map(|event| {
            let joined: String = event.segs.into_iter().map(|s| s.utf8).collect();
            let text = clean(&joined);
            (!text.is_empty()).then(|| Segment {
                start: event.t_start_ms / 1000.0,
                text,
            })
        })
        .collect())
}

/// WebVTT captions. YouTube's auto-captions repeat the previous line at the
/// top of each cue ("rolling" captions); repeats are dropped.
pub fn parse_vtt(text: &str) -> Vec<Segment> {
    let mut segments: Vec<Segment> = Vec::new();
    let mut previous_lines: Vec<String> = Vec::new();
    let mut lines = text.lines().peekable();
    while let Some(line) = lines.next() {
        let Some((start, _)) = line.split_once("-->") else {
            continue;
        };
        let Some(start) = vtt_time(start.trim()) else {
            continue;
        };
        let mut cue_lines = Vec::new();
        while let Some(next) = lines.peek() {
            if next.trim().is_empty() {
                break;
            }
            cue_lines.push(clean(&strip_tags(next)));
            lines.next();
        }
        let fresh: Vec<String> = cue_lines
            .into_iter()
            .filter(|l| !l.is_empty() && !previous_lines.contains(l))
            .collect();
        if !fresh.is_empty() {
            segments.push(Segment {
                start,
                text: fresh.join(" "),
            });
            previous_lines = fresh;
        }
    }
    segments
}

/// "00:01:02.500" or "01:02.500" → seconds.
fn vtt_time(text: &str) -> Option<f64> {
    let stamp = text.split_whitespace().next()?;
    let mut parts: Vec<f64> = stamp
        .split(':')
        .map(|p| p.replace(',', ".").parse::<f64>().ok())
        .collect::<Option<_>>()?;
    parts.reverse();
    let seconds = parts.first().copied()?
        + parts.get(1).copied().unwrap_or(0.0) * 60.0
        + parts.get(2).copied().unwrap_or(0.0) * 3600.0;
    Some(seconds)
}

/// Removes `<c>`, `<00:00:01.000>` and other inline cue tags.
fn strip_tags(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut in_tag = false;
    for c in line.chars() {
        match c {
            '<' => in_tag = true,
            '>' if in_tag => in_tag = false,
            _ if !in_tag => out.push(c),
            _ => {}
        }
    }
    out
}

fn clean(text: &str) -> String {
    let decoded = text
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&#39;", "'")
        .replace("&quot;", "\"")
        .replace("&nbsp;", " ");
    decoded.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Joins caption fragments into lines worth reading: a line ends at a
/// sentence end, a pause of over two seconds, or about 200 characters.
pub fn merge(raw: Vec<Segment>) -> Vec<Segment> {
    const MAX_CHARS: usize = 200;
    const MIN_CHARS: usize = 60;
    const PAUSE: f64 = 2.0;
    let mut out: Vec<Segment> = Vec::new();
    let mut last_start = f64::MIN;
    for segment in raw {
        let gap = segment.start - last_start;
        last_start = segment.start;
        let joinable = out.last().is_some_and(|current| {
            let ended = current.text.ends_with(['.', '?', '!']) && current.text.len() >= MIN_CHARS;
            !ended && gap <= PAUSE && current.text.len() + segment.text.len() < MAX_CHARS
        });
        match out.last_mut() {
            Some(current) if joinable => {
                current.text.push(' ');
                current.text.push_str(&segment.text);
            }
            _ => out.push(segment),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seg(start: f64, text: &str) -> Segment {
        Segment {
            start,
            text: text.into(),
        }
    }

    #[test]
    fn parses_json3_and_skips_empty_events() {
        let json = r#"{"events":[
            {"tStartMs":0,"dDurationMs":1000},
            {"tStartMs":1200,"segs":[{"utf8":"Welcome "},{"utf8":"back &amp; hi"}]},
            {"tStartMs":2000,"segs":[{"utf8":"\n"}]},
            {"tStartMs":3500,"segs":[{"utf8":"Today: caching"}]}
        ]}"#;
        assert_eq!(
            parse_json3(json).unwrap(),
            [seg(1.2, "Welcome back & hi"), seg(3.5, "Today: caching")]
        );
        assert!(parse_json3("not json").is_err());
    }

    #[test]
    fn parses_vtt_and_drops_rolling_repeats() {
        let vtt = "WEBVTT\nKind: captions\n\n\
            00:00:01.000 --> 00:00:03.000 align:start position:0%\n\
            so<00:00:01.500><c> today</c>\n\n\
            00:00:03.000 --> 00:00:05.000\n\
            so today\nwe talk about queues\n\n\
            01:02.500 --> 01:04.000\n\
            and back&nbsp;pressure\n";
        assert_eq!(
            parse_vtt(vtt),
            [
                seg(1.0, "so today"),
                seg(3.0, "we talk about queues"),
                seg(62.5, "and back pressure")
            ]
        );
    }

    #[test]
    fn merges_fragments_into_readable_lines() {
        let merged = merge(vec![
            seg(0.0, "so the first thing"),
            seg(1.0, "we need is a queue"),
            seg(
                2.0,
                "between the services because otherwise it all falls over under load.",
            ),
            seg(3.0, "Next,"),
            seg(9.0, "after a pause, partitions."),
        ]);
        assert_eq!(merged.len(), 3, "{merged:?}");
        assert!(merged[0].text.ends_with("falls over under load."));
        assert_eq!(merged[1], seg(3.0, "Next,"));
        assert_eq!(merged[2].start, 9.0);
    }

    #[test]
    fn picks_english_json3_first() {
        let dir = tempfile::tempdir().unwrap();
        for name in [
            "abc.de.json3",
            "abc.en-US.vtt",
            "abc.en.vtt",
            "abc.en.json3",
            "other.en.json3",
        ] {
            std::fs::write(dir.path().join(name), "").unwrap();
        }
        let (language, path) = pick_track(dir.path(), "abc").unwrap();
        assert_eq!(language, "en");
        assert!(path.ends_with("abc.en.json3"));
        std::fs::remove_file(path).unwrap();
        std::fs::remove_file(dir.path().join("abc.en.vtt")).unwrap();
        assert_eq!(pick_track(dir.path(), "abc").unwrap().0, "en-US");
    }

    /// A stand-in yt-dlp: checks the arguments Atlas passes and writes a
    /// json3 caption file where the real one would.
    #[cfg(unix)]
    fn fake_ytdlp(dir: &Path, script_body: &str) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let path = dir.join("yt-dlp");
        std::fs::write(&path, format!("#!/bin/sh\n{script_body}\n")).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    }

    #[cfg(unix)]
    #[test]
    fn fetch_runs_ytdlp_and_parses_its_captions() {
        let dir = tempfile::tempdir().unwrap();
        let ytdlp = fake_ytdlp(
            dir.path(),
            r#"out=""; prev=""; url=""
for a in "$@"; do [ "$prev" = "-o" ] && out="$a"; prev="$a"; url="$a"; done
case "$*" in *--skip-download*--write-auto-subs*) ;; *) echo "ERROR: bad args" >&2; exit 2;; esac
[ "$url" = "https://www.youtube.com/watch?v=dQw4w9WgXcQ" ] || { echo "ERROR: bad url $url" >&2; exit 2; }
file=$(echo "$out" | sed 's/%(id)s/dQw4w9WgXcQ/; s/%(ext)s/en.json3/')
printf '{"events":[{"tStartMs":1000,"segs":[{"utf8":"Hello and welcome."}]}]}' > "$file""#,
        );
        let transcript = fetch(&ytdlp, "dQw4w9WgXcQ").unwrap();
        assert_eq!(transcript.language, "en");
        assert_eq!(transcript.segments, [seg(1.0, "Hello and welcome.")]);
    }

    #[cfg(unix)]
    #[test]
    fn fetch_reports_ytdlp_errors_and_missing_captions() {
        let dir = tempfile::tempdir().unwrap();
        let failing = fake_ytdlp(
            dir.path(),
            "echo 'ERROR: [youtube] x: Video unavailable' >&2; exit 1",
        );
        let err = fetch(&failing, "dQw4w9WgXcQ").unwrap_err();
        assert!(err.to_string().contains("unavailable"), "{err}");

        let other = tempfile::tempdir().unwrap();
        let silent = fake_ytdlp(other.path(), "exit 0");
        let err = fetch(&silent, "dQw4w9WgXcQ").unwrap_err();
        assert!(err.to_string().contains("no captions"), "{err}");
    }

    #[test]
    fn explains_common_failures() {
        let err = explain_failure(
            "ERROR: [youtube] x: Private video. Sign in if you've been granted access",
        );
        assert!(err.to_string().contains("private"));
        let err = explain_failure(
            "ERROR: [youtube] x: Unable to download API page: Tunnel connection failed",
        );
        assert!(err.to_string().contains("couldn't reach YouTube"));
        let err = explain_failure("WARNING: a\nERROR: something odd\n");
        assert!(err.to_string().contains("something odd"));
    }
}
