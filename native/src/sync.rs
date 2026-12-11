//! Syncing the vault with a private GitHub repository, on demand.
//!
//! The vault's files are committed to a git repository whose data lives
//! outside the vault (`<data>/sync/<hash>.git`, with the vault as its work
//! tree), then fetched, merged with the remote and pushed. Atlas runs the
//! system `git`, so there is no OAuth app to register: the user gives a
//! repository and a token once. The token travels in an environment variable
//! of the git process, never on its command line or in a config file.
//!
//! Two machines that edited different lines of a note merge cleanly. When both
//! changed the same lines, this machine's version stays in place and the
//! other's is saved beside it as `Name (conflict).md`; nothing is lost.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use base64::Engine;
use serde::{Deserialize, Serialize};

use crate::archive::free_name;
use crate::error::{AppError, Result};

/// The keychain / private-file name of the GitHub token.
pub const TOKEN_SECRET: &str = "github-token";
const BRANCH: &str = "main";

/// Which repository the vault syncs with. The token is a secret, kept apart.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", default)]
pub struct SyncSettings {
    /// `owner/name` on GitHub.
    pub repo: Option<String>,
    /// When the last successful sync finished, as `YYYY-MM-DD HH:MM` (UTC).
    pub last_synced: Option<String>,
}

/// What the sync settings screen shows: never the token itself.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    pub repo: Option<String>,
    /// Where the token is kept, if one is set.
    pub token: Option<crate::secrets::SecretPlace>,
    /// The `git` version found, or `None` if Git isn't installed.
    pub git: Option<String>,
    pub last_synced: Option<String>,
    /// A repository, a token and Git: a sync can run.
    pub ready: bool,
}

/// Now, as `YYYY-MM-DD HH:MM` in UTC.
pub fn now_stamp() -> String {
    let format = time::macros::format_description!("[year]-[month]-[day] [hour]:[minute]");
    time::OffsetDateTime::now_utc()
        .format(&format)
        .unwrap_or_default()
}

/// What a sync did, in files.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SyncReport {
    /// Files this machine sent.
    pub uploaded: u32,
    /// Files that came from the other machine.
    pub downloaded: u32,
    /// Files edited in the same place on both machines; the other copy sits beside them.
    pub conflicts: u32,
}

/// `owner/name`, as GitHub spells them.
pub fn checked_repo(repo: &str) -> Result<String> {
    let repo = repo.trim().trim_end_matches(".git");
    let repo = repo.strip_prefix("https://github.com/").unwrap_or(repo);
    let ok = |part: &str| {
        !part.is_empty()
            && part.len() <= 100
            && part
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    };
    match repo.split_once('/') {
        Some((owner, name)) if ok(owner) && ok(name) => Ok(format!("{owner}/{name}")),
        _ => Err(AppError::InvalidNote(
            "the repository looks like owner/name, e.g. pranto/atlas-notes".into(),
        )),
    }
}

/// A GitHub token: one run of printable characters, no spaces.
pub fn checked_token(token: &str) -> Result<&str> {
    let token = token.trim();
    if token.len() < 20 || token.len() > 255 || !token.chars().all(|c| c.is_ascii_graphic()) {
        return Err(AppError::InvalidNote(
            "that doesn't look like a GitHub token".into(),
        ));
    }
    Ok(token)
}

/// The version of the `git` on `PATH`, if there is one.
pub fn git_version() -> Option<String> {
    let out = command("git").arg("--version").output().ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).trim().to_owned())
}

fn command(program: &str) -> Command {
    #[allow(unused_mut)]
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW: no console flashes up.
        command.creation_flags(0x0800_0000);
    }
    command
}

/// One git repository: its data folder, the vault as work tree, and how to sign in.
struct Git<'a> {
    git_dir: &'a Path,
    work_tree: &'a Path,
    token: Option<&'a str>,
}

impl Git<'_> {
    /// Runs git and returns its output; a failure carries git's own message.
    fn run(&self, args: &[&str]) -> Result<String> {
        let mut cmd = command("git");
        cmd.arg("--git-dir")
            .arg(self.git_dir)
            .arg("--work-tree")
            .arg(self.work_tree)
            // Same bytes on every machine: no line-ending or name rewriting.
            .args([
                "-c",
                "core.autocrlf=false",
                "-c",
                "core.safecrlf=false",
                "-c",
                "core.quotepath=false",
                "-c",
                "core.longpaths=true",
                "-c",
                "core.fsmonitor=false",
                "-c",
                "commit.gpgsign=false",
                "-c",
                "gc.auto=0",
                "-c",
                "user.name=Atlas",
                "-c",
                "user.email=atlas@localhost",
            ])
            .args(args)
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GIT_ASKPASS", "")
            .stdin(Stdio::null());
        if let Some(token) = self.token {
            let basic =
                base64::engine::general_purpose::STANDARD.encode(format!("x-access-token:{token}"));
            cmd.env("GIT_CONFIG_COUNT", "1")
                .env("GIT_CONFIG_KEY_0", "http.extraHeader")
                .env(
                    "GIT_CONFIG_VALUE_0",
                    format!("Authorization: Basic {basic}"),
                );
        }
        let out = cmd
            .output()
            .map_err(|e| AppError::Io(format!("couldn't run git: {e}. Is Git installed?")))?;
        if out.status.success() {
            return Ok(String::from_utf8_lossy(&out.stdout).into_owned());
        }
        let said = String::from_utf8_lossy(&out.stderr);
        let said = said.trim();
        let said = match self.token {
            Some(token) => said.replace(token, "***"),
            None => said.to_owned(),
        };
        Err(AppError::Io(friendly(&said)))
    }

    fn lines(&self, args: &[&str]) -> Result<Vec<String>> {
        Ok(self
            .run(args)?
            .lines()
            .filter(|l| !l.is_empty())
            .map(str::to_owned)
            .collect())
    }
}

/// Plain words for the failures people actually hit.
fn friendly(said: &str) -> String {
    let lower = said.to_lowercase();
    let refused = lower.contains("403")
        || lower.contains("401")
        || lower.contains("authentication failed")
        || lower.contains("could not read username");
    if refused {
        "GitHub refused the token, or the repository doesn't exist. Check the name, and that the token can read and write its contents."
            .into()
    } else if lower.contains("not found") || lower.contains("404") {
        "GitHub couldn't find that repository. Check the name, and that the token can see it."
            .into()
    } else if lower.contains("could not resolve host") || lower.contains("unable to access") {
        "Couldn't reach GitHub. Check the internet connection.".into()
    } else if lower.contains("larger than github's maximum") || lower.contains("gh001") {
        "A file is over GitHub's 100 MB limit. Move it out of the vault and sync again.".into()
    } else {
        format!("git said: {said}")
    }
}

/// Where the sync repository for the vault at `root` is kept.
pub fn git_dir(data: &Path, root: &Path) -> PathBuf {
    let hash = root
        .to_string_lossy()
        .bytes()
        .fold(0xcbf2_9ce4_8422_2325_u64, |h, b| {
            (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3)
        });
    data.join("sync").join(format!("{hash:016x}.git"))
}

/// Brings the vault and the remote together. Blocking: run it off the async threads.
pub fn run(
    root: &Path,
    git_dir: &Path,
    remote_url: &str,
    token: Option<&str>,
) -> Result<SyncReport> {
    let git = Git {
        git_dir,
        work_tree: root,
        token,
    };
    if !git_dir.join("HEAD").is_file() {
        fs::create_dir_all(git_dir)?;
        git.run(&["init", "--quiet", "--initial-branch", BRANCH])?;
        git.run(&["config", "core.bare", "false"])?;
    }
    // Atlas's own folder and every hidden file stay out of the repository.
    fs::create_dir_all(git_dir.join("info"))?;
    fs::write(git_dir.join("info").join("exclude"), ".*\n")?;
    if git
        .run(&["remote", "set-url", "origin", remote_url])
        .is_err()
    {
        git.run(&["remote", "add", "origin", remote_url])?;
    }

    let mut report = SyncReport::default();

    // 1. This machine's changes become a commit.
    git.run(&["add", "--all"])?;
    if git.run(&["diff", "--cached", "--quiet"]).is_err() {
        git.run(&["commit", "--quiet", "--no-verify", "-m", "Atlas sync"])?;
        report.uploaded = count(&git.lines(&[
            "diff-tree",
            "--root",
            "--no-commit-id",
            "--name-only",
            "-r",
            "HEAD",
        ])?);
    }

    // 2. The remote's changes are fetched and merged in.
    let remote_has_branch = !git
        .run(&["ls-remote", "--heads", "origin", BRANCH])?
        .trim()
        .is_empty();
    if remote_has_branch {
        git.run(&["fetch", "--quiet", "origin", BRANCH])?;
        let before = git
            .run(&["rev-parse", "HEAD"])
            .ok()
            .map(|s| s.trim().to_owned());
        let merged = git.run(&[
            "merge",
            "--no-edit",
            "--allow-unrelated-histories",
            "-m",
            "Atlas sync: merge",
            "FETCH_HEAD",
        ]);
        if merged.is_err() {
            report.conflicts = keep_both(&git, root)?;
            git.run(&["commit", "--quiet", "--no-verify", "--no-edit"])?;
        }
        if let Some(before) = before {
            report.downloaded = count(&git.lines(&["diff", "--name-only", &before, "HEAD"])?)
                .saturating_sub(report.conflicts);
        } else {
            report.downloaded = count(&git.lines(&["ls-files"])?);
        }
    }

    // 3. Both sides now agree; send the result.
    git.run(&["push", "--quiet", "origin", &format!("HEAD:{BRANCH}")])?;
    Ok(report)
}

fn count(lines: &[String]) -> u32 {
    u32::try_from(lines.len()).unwrap_or(u32::MAX)
}

/// Settles every file git couldn't merge: this machine's copy stays where it
/// is, the other machine's is written beside it. Returns how many files.
fn keep_both(git: &Git<'_>, root: &Path) -> Result<u32> {
    let mut conflicts = 0;
    for path in git.lines(&["diff", "--name-only", "--diff-filter=U"])? {
        let ours = git.run(&["cat-file", "-e", &format!(":2:{path}")]).is_ok();
        let theirs = git.run(&["cat-file", "-e", &format!(":3:{path}")]).is_ok();
        match (ours, theirs) {
            (true, true) => {
                git.run(&["checkout", "--ours", "--", &path])?;
                let other = git_bytes(git, &format!(":3:{path}"))?;
                let real = root.join(&path);
                let dir = real.parent().unwrap_or(root);
                let name = real
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default();
                let copy = free_name(dir, &name, "conflict");
                fs::write(&copy, other)?;
                git.run(&["add", "--all", "--", &path])?;
                if let Some(rel) = copy.strip_prefix(root).ok().and_then(Path::to_str) {
                    git.run(&["add", "--", &rel.replace('\\', "/")])?;
                }
                conflicts += 1;
            }
            // One side deleted what the other edited: keep the edited file.
            (true, false) => {
                git.run(&["add", "--", &path])?;
            }
            (false, true) => {
                git.run(&["checkout", "--theirs", "--", &path])?;
                git.run(&["add", "--", &path])?;
            }
            (false, false) => {
                git.run(&["rm", "--quiet", "--cached", "--", &path]).ok();
            }
        }
    }
    Ok(conflicts)
}

/// The raw bytes of a git object (a file at a stage), which may not be text.
fn git_bytes(git: &Git<'_>, spec: &str) -> Result<Vec<u8>> {
    let out = command("git")
        .arg("--git-dir")
        .arg(git.git_dir)
        .arg("--work-tree")
        .arg(git.work_tree)
        .args(["cat-file", "blob", spec])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| AppError::Io(format!("couldn't run git: {e}")))?;
    if out.status.success() {
        Ok(out.stdout)
    } else {
        Err(AppError::Io(friendly(
            String::from_utf8_lossy(&out.stderr).trim(),
        )))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Machines {
        _tmp: tempfile::TempDir,
        remote: String,
        a: PathBuf,
        b: PathBuf,
        data: PathBuf,
    }

    /// Two vaults and a bare repository standing in for GitHub.
    fn machines() -> Machines {
        let tmp = tempfile::tempdir().unwrap();
        let remote = tmp.path().join("remote.git");
        command("git")
            .args(["init", "--quiet", "--bare", "--initial-branch", BRANCH])
            .arg(&remote)
            .status()
            .unwrap();
        let (a, b) = (tmp.path().join("a"), tmp.path().join("b"));
        fs::create_dir_all(&a).unwrap();
        fs::create_dir_all(&b).unwrap();
        Machines {
            remote: remote.to_string_lossy().into_owned(),
            data: tmp.path().join("data"),
            _tmp: tmp,
            a,
            b,
        }
    }

    impl Machines {
        fn sync(&self, vault: &Path) -> SyncReport {
            run(vault, &git_dir(&self.data, vault), &self.remote, None).unwrap()
        }
    }

    #[test]
    fn notes_travel_both_ways_and_edits_to_different_lines_merge() {
        let m = machines();
        fs::write(m.a.join("Plan.md"), "one\n\ntwo\n\nthree\n").unwrap();
        fs::create_dir_all(m.a.join("_attachments")).unwrap();
        fs::write(m.a.join("_attachments/p.png"), [1u8, 2, 3]).unwrap();
        fs::create_dir_all(m.a.join(".atlas")).unwrap();
        fs::write(m.a.join(".atlas/trash"), "x").unwrap();
        let first = m.sync(&m.a);
        assert_eq!(first.uploaded, 2, "{first:?}");

        let pulled = m.sync(&m.b);
        assert_eq!(pulled.downloaded, 2, "{pulled:?}");
        assert_eq!(fs::read(m.b.join("_attachments/p.png")).unwrap(), [1, 2, 3]);
        assert!(
            !m.b.join(".atlas").exists(),
            "Atlas's own folder is never synced"
        );

        // Each machine edits a different end of the same note.
        fs::write(m.a.join("Plan.md"), "ONE\n\ntwo\n\nthree\n").unwrap();
        fs::write(m.b.join("Plan.md"), "one\n\ntwo\n\nTHREE\n").unwrap();
        m.sync(&m.a);
        let merged = m.sync(&m.b);
        assert_eq!(merged.conflicts, 0);
        assert_eq!(
            fs::read_to_string(m.b.join("Plan.md")).unwrap(),
            "ONE\n\ntwo\n\nTHREE\n"
        );
        m.sync(&m.a);
        assert_eq!(
            fs::read_to_string(m.a.join("Plan.md")).unwrap(),
            "ONE\n\ntwo\n\nTHREE\n"
        );
    }

    #[test]
    fn the_same_lines_edited_on_both_keep_both_versions() {
        let m = machines();
        fs::write(m.a.join("Idea.md"), "start\n").unwrap();
        m.sync(&m.a);
        m.sync(&m.b);
        fs::write(m.a.join("Idea.md"), "from home\n").unwrap();
        fs::write(m.b.join("Idea.md"), "from office\n").unwrap();
        m.sync(&m.a);
        let report = m.sync(&m.b);
        assert_eq!(report.conflicts, 1, "{report:?}");
        assert_eq!(
            fs::read_to_string(m.b.join("Idea.md")).unwrap(),
            "from office\n"
        );
        assert_eq!(
            fs::read_to_string(m.b.join("Idea (conflict).md")).unwrap(),
            "from home\n"
        );
        m.sync(&m.a);
        assert_eq!(
            fs::read_to_string(m.a.join("Idea.md")).unwrap(),
            "from office\n"
        );
        assert!(m.a.join("Idea (conflict).md").is_file());
    }

    #[test]
    fn a_second_machine_with_its_own_starter_note_joins_without_losing_either() {
        let m = machines();
        fs::write(m.a.join("Welcome.md"), "welcome from A\n").unwrap();
        fs::write(m.a.join("Notes.md"), "notes\n").unwrap();
        m.sync(&m.a);
        // B has never synced and already holds a different file of the same name.
        fs::write(m.b.join("Welcome.md"), "welcome from B\n").unwrap();
        let joined = m.sync(&m.b);
        assert_eq!(joined.conflicts, 1, "{joined:?}");
        assert_eq!(fs::read_to_string(m.b.join("Notes.md")).unwrap(), "notes\n");
        assert_eq!(
            fs::read_to_string(m.b.join("Welcome.md")).unwrap(),
            "welcome from B\n"
        );
        assert_eq!(
            fs::read_to_string(m.b.join("Welcome (conflict).md")).unwrap(),
            "welcome from A\n"
        );
    }

    #[test]
    fn deleting_on_one_machine_deletes_on_the_other_and_nothing_to_do_is_quiet() {
        let m = machines();
        fs::write(m.a.join("Gone.md"), "x\n").unwrap();
        m.sync(&m.a);
        m.sync(&m.b);
        fs::remove_file(m.a.join("Gone.md")).unwrap();
        m.sync(&m.a);
        m.sync(&m.b);
        assert!(!m.b.join("Gone.md").exists());
        assert_eq!(m.sync(&m.b), SyncReport::default());
    }

    #[test]
    fn repositories_and_tokens_are_checked() {
        assert_eq!(checked_repo(" me/notes ").unwrap(), "me/notes");
        assert_eq!(
            checked_repo("https://github.com/me/notes.git").unwrap(),
            "me/notes"
        );
        assert!(checked_repo("notes").is_err());
        assert!(checked_repo("a/b/c").is_err());
        assert!(checked_repo("me/no tes").is_err());
        assert!(checked_token("github_pat_0123456789abcdef").is_ok());
        assert!(checked_token("short").is_err());
        assert!(checked_token("has a space in the token!!").is_err());
    }

    #[test]
    fn git_messages_become_plain_words() {
        assert!(
            friendly("remote: Invalid username or password. fatal: Authentication failed")
                .contains("token")
        );
        assert!(friendly("fatal: repository 'x' not found").contains("find that repository"));
        assert!(friendly(
            "fatal: could not read Username for 'https://github.com': terminal prompts disabled"
        )
        .contains("refused the token"));
        assert!(friendly("something odd").starts_with("git said:"));
    }
}
