//! `[[Wiki links]]` between notes, Obsidian-compatible.
//!
//! A link looks like `[[Target]]`, `[[Target|label]]` or `[[Target#Heading]]`.
//! `Target` is a note's file name without `.md` ("Rate limiter") or its
//! vault-relative path ("System Design/Rate limiter"). Matching ignores case.
//! Links inside code (fenced blocks and `inline code`) are not links.

/// One link found in a note body.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FoundLink {
    /// The target as written, without `#heading` or `|label`.
    pub target: String,
    /// The line around the link, trimmed, for the backlinks panel.
    pub context: String,
}

/// The lookup key for a link target: no heading, no `.md`, `/` separators, lowercase.
pub fn link_key(target: &str) -> String {
    let without_heading = target.split('#').next().unwrap_or_default();
    without_heading
        .trim()
        .trim_end_matches(".md")
        .replace('\\', "/")
        .trim_matches('/')
        .to_lowercase()
}

/// Every wiki link in `body`, in order. Links in code are skipped.
pub fn extract(body: &str) -> Vec<FoundLink> {
    let mut found = Vec::new();
    for_each_link(body, |link| {
        let target = link.target().trim().to_owned();
        if !link_key(&target).is_empty() {
            found.push(FoundLink {
                target,
                context: context_line(link.line),
            });
        }
        None
    });
    found
}

/// Rewrites link targets. `replace` gets each link's key and returns the new
/// target, or `None` to leave the link alone. Headings and labels are kept.
/// Returns `None` if nothing changed.
pub fn rewrite(body: &str, replace: impl Fn(&str) -> Option<String>) -> Option<String> {
    let rewritten = for_each_link(body, |link| {
        let new_target = replace(&link_key(link.target()))?;
        let mut out = format!("[[{new_target}");
        if let Some(heading) = link.heading() {
            out.push('#');
            out.push_str(heading);
        }
        if let Some(label) = link.label {
            out.push('|');
            out.push_str(label);
        }
        out.push_str("]]");
        Some(out)
    });
    (rewritten != body).then_some(rewritten)
}

/// A raw `[[...]]` occurrence.
struct RawLink<'a> {
    /// Everything before `|`: "Target#Heading".
    destination: &'a str,
    label: Option<&'a str>,
    line: &'a str,
}

impl RawLink<'_> {
    fn target(&self) -> &str {
        self.destination.split('#').next().unwrap_or_default()
    }

    fn heading(&self) -> Option<&str> {
        self.destination.split_once('#').map(|(_, h)| h)
    }
}

/// Walks `body` line by line, skipping code, and calls `visit` for each link.
/// Returns the body with every link `visit` answered `Some` for replaced.
fn for_each_link(body: &str, mut visit: impl FnMut(&RawLink<'_>) -> Option<String>) -> String {
    let mut out = String::with_capacity(body.len());
    let mut fence: Option<&str> = None;
    for line in body.split_inclusive('\n') {
        let trimmed = line.trim_start();
        if let Some(marker) = fence {
            if trimmed.starts_with(marker) {
                fence = None;
            }
            out.push_str(line);
            continue;
        }
        if trimmed.starts_with("```") {
            fence = Some("```");
            out.push_str(line);
            continue;
        }
        if trimmed.starts_with("~~~") {
            fence = Some("~~~");
            out.push_str(line);
            continue;
        }
        scan_line(line, &mut visit, &mut out);
    }
    out
}

fn scan_line(line: &str, visit: &mut impl FnMut(&RawLink<'_>) -> Option<String>, out: &mut String) {
    let mut rest = line;
    while !rest.is_empty() {
        let next_code = rest.find('`');
        let next_link = rest.find("[[");
        match (next_code, next_link) {
            // Inline code comes first: copy it untouched.
            (Some(code), link) if link.map_or(true, |l| code < l) => {
                out.push_str(&rest[..code]);
                let ticks = rest[code..].chars().take_while(|&c| c == '`').count();
                let fence = &rest[code..code + ticks];
                let after = &rest[code + ticks..];
                match after.find(fence) {
                    Some(end) => {
                        let stop = code + ticks + end + ticks;
                        out.push_str(&rest[code..stop]);
                        rest = &rest[stop..];
                    }
                    None => {
                        out.push_str(&rest[code..]);
                        rest = "";
                    }
                }
            }
            (_, Some(start)) => {
                out.push_str(&rest[..start]);
                let inner_start = start + 2;
                let Some(len) = rest[inner_start..].find("]]") else {
                    out.push_str(&rest[start..]);
                    break;
                };
                let inner = &rest[inner_start..inner_start + len];
                let whole_end = inner_start + len + 2;
                if inner.contains('[') || inner.contains('\n') || inner.trim().is_empty() {
                    out.push_str(&rest[start..inner_start]);
                    rest = &rest[inner_start..];
                    continue;
                }
                let (destination, label) = match inner.split_once('|') {
                    Some((d, l)) => (d, Some(l)),
                    None => (inner, None),
                };
                let link = RawLink {
                    destination,
                    label,
                    line,
                };
                match visit(&link) {
                    Some(replacement) => out.push_str(&replacement),
                    None => out.push_str(&rest[start..whole_end]),
                }
                rest = &rest[whole_end..];
            }
            _ => {
                out.push_str(rest);
                rest = "";
            }
        }
    }
}

fn context_line(line: &str) -> String {
    const MAX: usize = 180;
    let text = line.trim();
    if text.chars().count() <= MAX {
        return text.to_owned();
    }
    let cut: String = text.chars().take(MAX).collect();
    format!("{}…", cut.trim_end())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_ignore_case_heading_extension_and_slashes() {
        assert_eq!(link_key("Rate Limiter"), "rate limiter");
        assert_eq!(
            link_key("System Design\\Cache.md#TTL"),
            "system design/cache"
        );
        assert_eq!(link_key("  #only heading"), "");
    }

    #[test]
    fn extracts_links_with_labels_and_headings() {
        let body = "See [[Rate limiter|the limiter]] and [[Cache#TTL]].\nAlso [[ ]] and [[a[b]]].";
        let links = extract(body);
        let targets: Vec<_> = links.iter().map(|l| l.target.as_str()).collect();
        assert_eq!(targets, ["Rate limiter", "Cache"]);
        assert_eq!(
            links[0].context,
            "See [[Rate limiter|the limiter]] and [[Cache#TTL]]."
        );
    }

    #[test]
    fn skips_code() {
        let body = "`[[Not a link]]` ok [[Real]]\n```\n[[In fence]]\n```\n~~~md\n[[Tilde]]\n~~~\n[[After]]";
        let targets: Vec<_> = extract(body).into_iter().map(|l| l.target).collect();
        assert_eq!(targets, ["Real", "After"]);
    }

    #[test]
    fn rewrite_keeps_heading_label_and_untouched_text() {
        let body = "A [[old#H|label]] b [[OLD]] c [[Other]] `[[old]]`";
        let out = rewrite(body, |key| (key == "old").then(|| "New name".to_owned())).unwrap();
        assert_eq!(
            out,
            "A [[New name#H|label]] b [[New name]] c [[Other]] `[[old]]`"
        );
        assert!(rewrite(body, |_| None).is_none());
    }

    #[test]
    fn unclosed_brackets_are_left_alone() {
        let body = "a [[open and `code` [[x]]";
        assert_eq!(extract(body).len(), 1);
        assert_eq!(
            rewrite(body, |_| Some("y".into())).unwrap(),
            "a [[open and `code` [[y]]"
        );
    }
}
