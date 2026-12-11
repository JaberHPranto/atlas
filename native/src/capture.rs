//! Video frame captures. The window grabs the frame itself (Chrome's tab
//! capture, cropped to the player) and sends it as a base64 PNG; Rust checks
//! it really is a PNG of sane size and saves it in `_attachments/<note name>/`,
//! as a JPEG when that is much smaller.

use std::io::Cursor;
use std::path::{Path, PathBuf};

use base64::Engine;
use image::RgbaImage;

use crate::error::{AppError, Result};

/// About 30 MB of PNG; a 4K frame is well under that.
const MAX_BASE64: usize = 40_000_000;
/// Wider or taller than 8K is not a video frame.
const MAX_SIDE: u32 = 8192;

/// Decodes a frame sent by the window. Refuses anything that isn't a PNG,
/// is too big, or is too small to be a frame.
pub fn decode_png(base64: &str) -> Result<RgbaImage> {
    let bad = |why: &str| AppError::InvalidNote(format!("that capture {why}"));
    if base64.len() > MAX_BASE64 {
        return Err(bad("is too large"));
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(base64)
        .map_err(|_| bad("isn't valid base64"))?;
    let image = image::load_from_memory_with_format(&bytes, image::ImageFormat::Png)
        .map_err(|_| bad("isn't a PNG"))?;
    if image.width() < 16
        || image.height() < 16
        || image.width() > MAX_SIDE
        || image.height() > MAX_SIDE
    {
        return Err(bad("has an odd size"));
    }
    Ok(image.to_rgba8())
}

/// JPEG quality for frames: indistinguishable on video, a fraction of the size.
const JPEG_QUALITY: u8 = 85;
/// A JPEG is used only if it is at most this share (percent) of the PNG, so
/// drawings and slides, which JPEG smears and PNG stores small, stay PNG.
const JPEG_WORTH_IT: usize = 70;

/// The bytes to save for a frame and their file extension: the PNG, or a JPEG
/// when that is clearly smaller (photographic video frames, usually 3-5x).
pub fn encode(image: &RgbaImage) -> Result<(Vec<u8>, &'static str)> {
    let io = |e: image::ImageError| AppError::Io(e.to_string());
    let mut png = Cursor::new(Vec::new());
    image
        .write_to(&mut png, image::ImageFormat::Png)
        .map_err(io)?;
    let png = png.into_inner();
    let rgb = image::DynamicImage::ImageRgba8(image.clone()).to_rgb8();
    let mut jpeg = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, JPEG_QUALITY)
        .encode_image(&rgb)
        .map_err(io)?;
    if jpeg.len() * 100 <= png.len() * JPEG_WORTH_IT {
        Ok((jpeg, "jpg"))
    } else {
        Ok((png, "png"))
    }
}

/// Where a capture of `note_stem` at `seconds` goes: `dir/<stem> 12-34.<ext>`,
/// numbered if taken.
pub fn capture_path(dir: &Path, note_stem: &str, seconds: f64, ext: &str) -> PathBuf {
    let total = seconds.max(0.0).floor() as u64;
    let stamp = if total >= 3600 {
        format!("{}-{:02}-{:02}", total / 3600, total / 60 % 60, total % 60)
    } else {
        format!("{:02}-{:02}", total / 60, total % 60)
    };
    let first = dir.join(format!("{note_stem} {stamp}.{ext}"));
    if !first.exists() {
        return first;
    }
    (2..)
        .map(|n| dir.join(format!("{note_stem} {stamp} ({n}).{ext}")))
        .find(|p| !p.exists())
        .unwrap_or(first)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png(width: u32, height: u32) -> String {
        let mut bytes = std::io::Cursor::new(Vec::new());
        RgbaImage::new(width, height)
            .write_to(&mut bytes, image::ImageFormat::Png)
            .unwrap();
        base64::engine::general_purpose::STANDARD.encode(bytes.into_inner())
    }

    #[test]
    fn decodes_frames_and_refuses_anything_else() {
        let frame = decode_png(&png(640, 360)).unwrap();
        assert_eq!((frame.width(), frame.height()), (640, 360));
        assert!(decode_png("not base64!").is_err());
        assert!(decode_png(&base64::engine::general_purpose::STANDARD.encode(b"GIF89a")).is_err());
        assert!(decode_png(&png(4, 4)).is_err());
    }

    #[test]
    fn names_captures_by_time_and_numbers_repeats() {
        let dir = tempfile::tempdir().unwrap();
        let first = capture_path(dir.path(), "Chat app", 754.9, "png");
        assert!(first.ends_with("Chat app 12-34.png"));
        std::fs::write(&first, "x").unwrap();
        assert!(
            capture_path(dir.path(), "Chat app", 754.0, "png").ends_with("Chat app 12-34 (2).png")
        );
        assert!(
            capture_path(dir.path(), "Chat app", 3723.0, "png").ends_with("Chat app 1-02-03.png")
        );
    }
}
