//! Picture links in notes (`![alt](src)`) and keeping them right when files
//! move. A note links to a capture, a pasted image or a board's picture by a
//! path relative to the note's own folder, URL-encoded, as Markdown apps
//! expect. When the picture moves, or the note moves to another folder, the
//! link is rewritten so it still finds the same file.

use std::ops::Range;

use super::encode_path;

/// Where each picture link's `src` sits in `body`.
fn src_ranges(body: &str) -> Vec<Range<usize>> {
    let bytes = body.as_bytes();
    let mut found = Vec::new();
    let mut at = 0;
    while let Some(offset) = body[at..].find("![") {
        let start = at + offset + 2;
        at = start;
        // The alt text ends at the first `](` on the same line.
        let Some(close) = body[start..].find("](") else {
            break;
        };
        if body[start..start + close].contains('\n') {
            continue;
        }
        let src_start = start + close + 2;
        let (from, to) = if bytes.get(src_start) == Some(&b'<') {
            // `![alt](<a path with spaces.png>)`
            match body[src_start..].find('>') {
                Some(end) => (src_start + 1, src_start + end),
                None => continue,
            }
        } else {
            let end = body[src_start..]
                .find(|c: char| c == ')' || c.is_whitespace())
                .map_or(body.len(), |end| src_start + end);
            (src_start, end)
        };
        if to > from {
            found.push(from..to);
        }
        at = to;
    }
    found
}

/// Undoes URL encoding (`%20` → space); anything malformed stays as it is.
fn percent_decode(src: &str) -> String {
    let bytes = src.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = bytes
            .get(i + 1..i + 3)
            .and_then(|h| std::str::from_utf8(h).ok())
            .and_then(|h| u8::from_str_radix(h, 16).ok());
        match (bytes[i], hex) {
            (b'%', Some(byte)) => {
                out.push(byte);
                i += 3;
            }
            (byte, _) => {
                out.push(byte);
                i += 1;
            }
        }
    }
    String::from_utf8(out).unwrap_or_else(|_| src.to_owned())
}

/// The vault path `src` points at from a note in folder `dir` ("" for the
/// root). `None` for web addresses, data URLs, absolute paths and paths that
/// climb out of the vault.
pub fn resolve(dir: &str, src: &str) -> Option<String> {
    if src.contains(':') || src.starts_with('/') || src.starts_with('#') {
        return None;
    }
    let mut parts: Vec<String> = dir
        .split('/')
        .filter(|p| !p.is_empty())
        .map(str::to_owned)
        .collect();
    for part in percent_decode(src).split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            name => parts.push(name.to_owned()),
        }
    }
    Some(parts.join("/"))
}

/// The `src` a note in folder `dir` uses for `target`: up to the vault root,
/// then down, the way Atlas writes picture links.
pub fn src_for(dir: &str, target: &str) -> String {
    let depth = dir.split('/').filter(|p| !p.is_empty()).count();
    format!("{}{}", "../".repeat(depth), encode_path(target))
}

/// The folder part of a vault path ("" for the root).
pub fn folder_of(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(dir, _)| dir)
}

/// Rewrites the picture links in `body`, a note that was in folder `old_dir`
/// and is now in `new_dir`: each link that `moved` maps to a new place, or
/// that no longer finds its file from the new folder, is pointed at the right
/// file again. `None` when nothing changes.
pub fn relink(
    body: &str,
    old_dir: &str,
    new_dir: &str,
    moved: impl Fn(&str) -> Option<String>,
) -> Option<String> {
    let mut out = String::with_capacity(body.len());
    let mut last = 0;
    let mut changed = false;
    for range in src_ranges(body) {
        let src = &body[range.clone()];
        let Some(target) = resolve(old_dir, src) else {
            continue;
        };
        let target = moved(&target).unwrap_or(target);
        if resolve(new_dir, src).as_deref() == Some(target.as_str()) {
            continue;
        }
        out.push_str(&body[last..range.start]);
        out.push_str(&src_for(new_dir, &target));
        last = range.end;
        changed = true;
    }
    changed.then(|| {
        out.push_str(&body[last..]);
        out
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_picture_links_but_not_other_links() {
        let body = "See [a link](x.md) and ![Flow](Flow.excalidraw.svg)\n\
                    ![3:00 · Feedback](../_attachments/Chat%20app/f.png \"small\")\n\
                    ![spaced](<a b.png>)";
        let srcs: Vec<&str> = src_ranges(body).into_iter().map(|r| &body[r]).collect();
        assert_eq!(
            srcs,
            [
                "Flow.excalidraw.svg",
                "../_attachments/Chat%20app/f.png",
                "a b.png"
            ]
        );
    }

    #[test]
    fn resolves_relative_encoded_paths_inside_the_vault_only() {
        assert_eq!(
            resolve("System Design", "../_attachments/Chat%20app/f.png").as_deref(),
            Some("_attachments/Chat app/f.png")
        );
        assert_eq!(resolve("", "./a.png").as_deref(), Some("a.png"));
        assert_eq!(resolve("", "../outside.png"), None);
        assert_eq!(resolve("", "https://example.com/a.png"), None);
        assert_eq!(resolve("", "data:image/png;base64,xx"), None);
        assert_eq!(resolve("", "/etc/passwd"), None);
    }

    #[test]
    fn follows_a_moved_picture() {
        let body = "Intro\n\n![Flow](Flow.excalidraw.svg)\n\nEnd ![x](https://e.com/x.png)\n";
        let moved = |p: &str| {
            (p == "Flow.excalidraw.svg").then(|| "Boards/Message flow.excalidraw.svg".to_owned())
        };
        assert_eq!(
            relink(body, "", "", moved).as_deref(),
            Some(
                "Intro\n\n![Flow](Boards/Message%20flow.excalidraw.svg)\n\n\
                 End ![x](https://e.com/x.png)\n"
            )
        );
    }

    #[test]
    fn keeps_links_working_when_the_note_moves_and_leaves_good_ones_alone() {
        let body = "![3:00](_attachments/Chat%20app/f.png)";
        assert_eq!(
            relink(body, "", "System Design", |_| None).as_deref(),
            Some("![3:00](../_attachments/Chat%20app/f.png)")
        );
        // Same folder, nothing moved: unchanged.
        assert_eq!(relink(body, "", "", |_| None), None);
        // A link that already works from the new folder isn't touched.
        let up = "![3:00](../_attachments/f.png)";
        assert_eq!(relink(up, "A", "B", |_| None), None);
    }
}
