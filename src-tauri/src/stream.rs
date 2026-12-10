//! Playing a YouTube video without YouTube's player.
//!
//! On Linux, WebKitGTK won't play YouTube's embedded player. So there, Atlas
//! asks yt-dlp for the video's direct streams (H.264 video up to 1080p and
//! AAC audio, which WebKitGTK decodes) and plays them in its own player.
//!
//! The stream URLs need the request headers yt-dlp used, which a `<video>`
//! element can't send, so a tiny proxy on 127.0.0.1 forwards each request
//! (Range included) with those headers. It serves only streams registered
//! here, under random tokens, and nothing else.

use std::collections::HashMap;
use std::io::Read;
use std::path::Path;
use std::sync::{Arc, Mutex};

use serde::Serialize;
use serde_json::Value;

use crate::error::{AppError, Result};

/// yt-dlp's format choice: H.264 video (MP4) up to 1080p plus AAC audio,
/// else one file with both, else whatever plays.
const FORMAT: &str =
    "bv*[vcodec^=avc1][height<=1080][ext=mp4]+ba[ext=m4a]/b[ext=mp4][vcodec^=avc1][acodec!=none]/b";

/// Local URLs for a video's streams; `audio` is `None` when one file has both.
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct VideoStreams {
    pub video: String,
    pub audio: Option<String>,
    /// Height of the video stream in pixels, when known (e.g. 1080).
    pub height: Option<u32>,
}

/// One upstream stream: its URL and the headers to fetch it with.
#[derive(Debug, Clone, PartialEq)]
pub struct Upstream {
    pub url: String,
    pub headers: Vec<(String, String)>,
}

/// What yt-dlp's `-J` answer says to play.
#[derive(Debug, Clone, PartialEq)]
pub struct Picked {
    pub video: Upstream,
    pub audio: Option<Upstream>,
    pub height: Option<u32>,
}

fn upstream_of(format: &Value) -> Option<Upstream> {
    let url = format.get("url")?.as_str()?.to_owned();
    let headers = format
        .get("http_headers")
        .and_then(Value::as_object)
        .map(|map| {
            map.iter()
                .filter_map(|(k, v)| Some((k.clone(), v.as_str()?.to_owned())))
                .collect()
        })
        .unwrap_or_default();
    Some(Upstream { url, headers })
}

fn height_of(format: &Value) -> Option<u32> {
    format
        .get("height")?
        .as_u64()
        .and_then(|h| u32::try_from(h).ok())
}

/// Reads yt-dlp's `-J` JSON: two `requested_formats` (video and audio) or one
/// combined format at the top level.
pub fn pick(json: &str) -> Result<Picked> {
    let info: Value = serde_json::from_str(json)
        .map_err(|e| AppError::Io(format!("odd answer from yt-dlp: {e}")))?;
    if let Some(formats) = info.get("requested_formats").and_then(Value::as_array) {
        let has = |f: &Value, key: &str| {
            f.get(key)
                .and_then(Value::as_str)
                .is_some_and(|c| c != "none")
        };
        let video = formats.iter().find(|f| has(f, "vcodec"));
        let audio = formats
            .iter()
            .find(|f| has(f, "acodec") && !has(f, "vcodec"));
        if let Some(video) = video {
            return Ok(Picked {
                video: upstream_of(video)
                    .ok_or_else(|| AppError::NotFound("no video stream".into()))?,
                audio: audio.and_then(upstream_of),
                height: height_of(video),
            });
        }
    }
    let video = upstream_of(&info)
        .ok_or_else(|| AppError::NotFound("this video has no stream Atlas can play".into()))?;
    Ok(Picked {
        video,
        audio: None,
        height: height_of(&info),
    })
}

/// Asks yt-dlp which streams to play. Blocking.
pub fn find_streams(ytdlp: &Path, video_id: &str) -> Result<Picked> {
    let json = crate::transcript::run_ytdlp(
        ytdlp,
        [
            "-J",
            "--no-playlist",
            "--no-warnings",
            "-f",
            FORMAT,
            "--",
            &crate::youtube::watch_url(video_id),
        ],
    )?;
    pick(&json)
}

type Routes = Arc<Mutex<HashMap<String, Upstream>>>;

/// The local proxy. Started once; streams are registered per video.
pub struct StreamProxy {
    port: u16,
    routes: Routes,
}

impl StreamProxy {
    /// Listens on a free port on 127.0.0.1, answering on its own threads.
    pub fn start() -> Result<Self> {
        let server =
            tiny_http::Server::http("127.0.0.1:0").map_err(|e| AppError::Io(e.to_string()))?;
        let port = server
            .server_addr()
            .to_ip()
            .map(|a| a.port())
            .ok_or_else(|| AppError::Io("the stream proxy has no port".into()))?;
        let routes: Routes = Arc::default();
        let shared = Arc::clone(&routes);
        let client = reqwest::blocking::Client::builder()
            .connect_timeout(std::time::Duration::from_secs(15))
            .build()
            .map_err(|e| AppError::Io(e.to_string()))?;
        std::thread::spawn(move || {
            for request in server.incoming_requests() {
                let routes = Arc::clone(&shared);
                let client = client.clone();
                std::thread::spawn(move || serve(request, &routes, &client));
            }
        });
        Ok(Self { port, routes })
    }

    /// Makes `upstream` playable at a local URL and returns that URL.
    pub fn register(&self, upstream: Upstream) -> String {
        let token = ulid::Ulid::new().to_string().to_lowercase();
        if let Ok(mut routes) = self.routes.lock() {
            routes.insert(token.clone(), upstream);
        }
        format!("http://127.0.0.1:{}/s/{token}", self.port)
    }
}

fn header(name: &str, value: &str) -> Option<tiny_http::Header> {
    tiny_http::Header::from_bytes(name.as_bytes(), value.as_bytes()).ok()
}

fn reply_status(request: tiny_http::Request, code: u16) {
    let _ = request.respond(tiny_http::Response::empty(code));
}

/// Forwards one request to its upstream stream, Range included.
fn serve(request: tiny_http::Request, routes: &Routes, client: &reqwest::blocking::Client) {
    let head = matches!(request.method(), tiny_http::Method::Head);
    if !(head || matches!(request.method(), tiny_http::Method::Get)) {
        return reply_status(request, 405);
    }
    let token = request
        .url()
        .strip_prefix("/s/")
        .map(|t| t.split('?').next().unwrap_or(t).to_owned());
    let upstream = token.and_then(|t| routes.lock().ok()?.get(&t).cloned());
    let Some(upstream) = upstream else {
        return reply_status(request, 404);
    };
    let mut call = if head {
        client.head(&upstream.url)
    } else {
        client.get(&upstream.url)
    };
    for (name, value) in &upstream.headers {
        call = call.header(name, value);
    }
    if let Some(range) = request.headers().iter().find(|h| h.field.equiv("Range")) {
        call = call.header("Range", range.value.as_str());
    }
    let response = match call.send() {
        Ok(r) => r,
        Err(err) => {
            eprintln!("atlas: stream request failed: {err}");
            return reply_status(request, 502);
        }
    };
    let status = response.status().as_u16();
    let mut headers: Vec<tiny_http::Header> = [
        "Content-Type",
        "Content-Range",
        "Accept-Ranges",
        "Content-Length",
    ]
    .iter()
    .filter_map(|name| {
        let value = response.headers().get(*name)?.to_str().ok()?;
        header(name, value)
    })
    .collect();
    headers.extend(header("Access-Control-Allow-Origin", "*"));
    let length = response
        .content_length()
        .and_then(|l| usize::try_from(l).ok());
    let body: Box<dyn Read + Send> = if head {
        Box::new(std::io::empty())
    } else {
        Box::new(response)
    };
    let _ = request.respond(tiny_http::Response::new(
        tiny_http::StatusCode(status),
        headers,
        body,
        length,
        None,
    ));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_separate_video_and_audio() {
        let json = r#"{"requested_formats":[
            {"url":"https://v.example/v","vcodec":"avc1.640028","acodec":"none","height":1080,
             "http_headers":{"User-Agent":"UA","Accept":"*/*"}},
            {"url":"https://v.example/a","vcodec":"none","acodec":"mp4a.40.2","http_headers":{}}
        ]}"#;
        let picked = pick(json).unwrap();
        assert_eq!(picked.video.url, "https://v.example/v");
        assert!(picked
            .video
            .headers
            .contains(&("User-Agent".into(), "UA".into())));
        assert_eq!(picked.audio.unwrap().url, "https://v.example/a");
        assert_eq!(picked.height, Some(1080));
    }

    #[test]
    fn picks_a_combined_file() {
        let json =
            r#"{"url":"https://v.example/both","vcodec":"avc1","acodec":"mp4a","height":360}"#;
        let picked = pick(json).unwrap();
        assert_eq!(picked.video.url, "https://v.example/both");
        assert!(picked.audio.is_none());
        assert!(pick("{}").is_err());
        assert!(pick("not json").is_err());
    }

    /// A fake upstream on another local port, to check the proxy forwards
    /// headers and Range and passes partial content back.
    #[test]
    fn proxy_forwards_range_and_headers() {
        let upstream = tiny_http::Server::http("127.0.0.1:0").unwrap();
        let port = upstream.server_addr().to_ip().unwrap().port();
        std::thread::spawn(move || {
            for request in upstream.incoming_requests() {
                let get = |name: &'static str| {
                    request
                        .headers()
                        .iter()
                        .find(|h| h.field.equiv(name))
                        .map(|h| h.value.to_string())
                        .unwrap_or_default()
                };
                let body = format!("ua={} range={}", get("User-Agent"), get("Range"));
                let response = tiny_http::Response::from_string(body)
                    .with_status_code(206)
                    .with_header(header("Content-Range", "bytes 0-9/100").unwrap());
                let _ = request.respond(response);
            }
        });
        let proxy = StreamProxy::start().unwrap();
        let local = proxy.register(Upstream {
            url: format!("http://127.0.0.1:{port}/video"),
            headers: vec![("User-Agent".into(), "yt-dlp-client".into())],
        });
        let client = reqwest::blocking::Client::new();
        let response = client
            .get(&local)
            .header("Range", "bytes=0-9")
            .send()
            .unwrap();
        assert_eq!(response.status().as_u16(), 206);
        assert_eq!(response.headers()["content-range"], "bytes 0-9/100");
        assert_eq!(response.text().unwrap(), "ua=yt-dlp-client range=bytes=0-9");

        let missing = client.get(local.replace("/s/", "/s/x")).send().unwrap();
        assert_eq!(missing.status().as_u16(), 404);
        let elsewhere = client.get(local.replace("/s/", "/other/")).send().unwrap();
        assert_eq!(elsewhere.status().as_u16(), 404);
    }
}
