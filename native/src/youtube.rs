//! YouTube links: recognising them, and looking up a video's title.
//!
//! Atlas stores a video note's `source` as the canonical watch URL, and
//! timestamps in notes as ordinary Markdown links (`[12:34](…&t=754s)`), so
//! notes stay readable and clickable outside Atlas.

use serde::{Deserialize, Serialize};

use crate::error::{AppError, Result};

/// What the "Study a video" dialog shows before the note is created.
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct VideoInfo {
    pub id: String,
    /// Canonical `https://www.youtube.com/watch?v=…`.
    pub url: String,
    /// `None` when the lookup failed (offline, private video).
    pub title: Option<String>,
    pub channel: Option<String>,
}

/// The 11-character video id from any common YouTube URL form, or a bare id.
pub fn video_id(input: &str) -> Option<String> {
    let text = input.trim();
    if is_id(text) {
        return Some(text.to_owned());
    }
    let without_scheme = text
        .strip_prefix("https://")
        .or_else(|| text.strip_prefix("http://"))
        .unwrap_or(text);
    let (host, rest) = without_scheme.split_once('/')?;
    let host = host
        .trim_start_matches("www.")
        .trim_start_matches("m.")
        .trim_start_matches("music.");
    let candidate = match host {
        "youtu.be" => rest.split(['?', '#', '/']).next(),
        "youtube.com" | "youtube-nocookie.com" => {
            let (path, query) = rest.split_once('?').unwrap_or((rest, ""));
            if path == "watch" {
                query_param(query, "v")
            } else {
                ["shorts/", "embed/", "live/", "v/"]
                    .iter()
                    .find_map(|prefix| path.strip_prefix(prefix))
                    .and_then(|r| r.split(['/', '#']).next())
            }
        }
        _ => None,
    }?;
    is_id(candidate).then(|| candidate.to_owned())
}

/// Canonical watch URL for an id.
pub fn watch_url(id: &str) -> String {
    format!("https://www.youtube.com/watch?v={id}")
}

fn is_id(text: &str) -> bool {
    text.len() == 11
        && text
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn query_param<'a>(query: &'a str, key: &str) -> Option<&'a str> {
    query
        .split('&')
        .filter_map(|pair| pair.split_once('='))
        .find(|(k, _)| *k == key)
        .map(|(_, v)| v.split('#').next().unwrap_or(v))
}

#[derive(Deserialize)]
struct OEmbed {
    title: Option<String>,
    author_name: Option<String>,
}

/// Looks a video up with YouTube's public oEmbed endpoint (no API key). A
/// failed lookup still returns the id and URL, so the user can type a title.
pub async fn lookup(input: &str) -> Result<VideoInfo> {
    let id =
        video_id(input).ok_or_else(|| AppError::InvalidNote("that isn't a YouTube link".into()))?;
    let url = watch_url(&id);
    let endpoint = format!(
        "https://www.youtube.com/oembed?format=json&url={}",
        urlencode(&url)
    );
    let found = async {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(8))
            .build()
            .ok()?;
        let response = client
            .get(endpoint)
            .send()
            .await
            .ok()?
            .error_for_status()
            .ok()?;
        response.json::<OEmbed>().await.ok()
    }
    .await;
    Ok(VideoInfo {
        id,
        url,
        title: found.as_ref().and_then(|o| o.title.clone()),
        channel: found.and_then(|o| o.author_name),
    })
}

fn urlencode(text: &str) -> String {
    text.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_ids_in_every_url_form() {
        let id = "dQw4w9WgXcQ";
        for url in [
            "dQw4w9WgXcQ",
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "https://youtube.com/watch?feature=share&v=dQw4w9WgXcQ&t=42s",
            "http://m.youtube.com/watch?v=dQw4w9WgXcQ#comments",
            "https://youtu.be/dQw4w9WgXcQ?t=10",
            "youtu.be/dQw4w9WgXcQ",
            "https://www.youtube.com/shorts/dQw4w9WgXcQ",
            "https://www.youtube.com/embed/dQw4w9WgXcQ?start=3",
            "https://www.youtube.com/live/dQw4w9WgXcQ?si=x",
            "https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RD",
            "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
        ] {
            assert_eq!(video_id(url).as_deref(), Some(id), "{url}");
        }
    }

    #[test]
    fn rejects_other_links() {
        for url in [
            "",
            "https://vimeo.com/123456789",
            "https://www.youtube.com/watch?v=short",
            "https://www.youtube.com/@channel",
            "https://evil.com/watch?v=dQw4w9WgXcQ",
            "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ",
        ] {
            assert_eq!(video_id(url), None, "{url}");
        }
    }

    #[test]
    fn encodes_query_values() {
        assert_eq!(
            urlencode("https://a.b/c?v=1"),
            "https%3A%2F%2Fa.b%2Fc%3Fv%3D1"
        );
    }
}
