// No console window on Windows in release builds: Atlas opens its own window.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::process::ExitCode;

const USAGE: &str = "\
Atlas, a local-first study desk.

Usage:
  atlas          Open Atlas (starts it if it isn't running)
  atlas serve    Run the server without opening a window (for development)
";

fn main() -> ExitCode {
    let result = match std::env::args().nth(1).as_deref() {
        None => atlas_lib::launch(),
        Some("serve") => atlas_lib::serve_in_foreground(),
        Some("help" | "-h" | "--help") => {
            print!("{USAGE}");
            Ok(())
        }
        Some(other) => Err(format!("unknown command `{other}`\n\n{USAGE}")),
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("atlas: {message}");
            ExitCode::FAILURE
        }
    }
}
