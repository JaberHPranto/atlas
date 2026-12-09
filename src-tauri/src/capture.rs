//! Video frame capture. The YouTube player is a cross-origin iframe, so the
//! page can't read its pixels; Rust captures what's on screen under it.
//!
//! - Linux: a snapshot of the webview from WebKitGTK (no extra system
//!   libraries, no screen-share prompt on Wayland).
//! - Windows and macOS: the screen region under the player, with xcap. macOS
//!   asks once for Screen Recording permission.
//!
//! Captures are saved as PNG in `_attachments/<note name>/`.

use std::path::{Path, PathBuf};

use image::RgbaImage;
use serde::Deserialize;
use tauri::WebviewWindow;

use crate::error::{AppError, Result};

/// The player's box in CSS pixels, relative to the webview, plus the
/// webview's own CSS size (to map onto device pixels).
#[derive(Debug, Clone, Copy, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CaptureRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub viewport_width: f64,
    pub viewport_height: f64,
}

impl CaptureRect {
    pub fn validate(&self) -> Result<()> {
        let finite = [
            self.x,
            self.y,
            self.width,
            self.height,
            self.viewport_width,
            self.viewport_height,
        ]
        .iter()
        .all(|v| v.is_finite());
        if !finite
            || self.width < 16.0
            || self.height < 16.0
            || self.viewport_width < 1.0
            || self.viewport_height < 1.0
        {
            return Err(AppError::InvalidNote("the player isn't on screen".into()));
        }
        Ok(())
    }
}

/// Crops `image` (a capture of the whole viewport) to `rect`, scaling CSS
/// pixels to the image's pixels. Clamped to the image.
pub fn crop_to(image: &RgbaImage, rect: &CaptureRect) -> Result<RgbaImage> {
    let sx = f64::from(image.width()) / rect.viewport_width;
    let sy = f64::from(image.height()) / rect.viewport_height;
    let clamp = |v: f64, max: u32| v.round().clamp(0.0, f64::from(max)) as u32;
    let x = clamp(rect.x * sx, image.width());
    let y = clamp(rect.y * sy, image.height());
    let right = clamp((rect.x + rect.width) * sx, image.width());
    let bottom = clamp((rect.y + rect.height) * sy, image.height());
    if right <= x || bottom <= y {
        return Err(AppError::InvalidNote("the player isn't on screen".into()));
    }
    Ok(image::imageops::crop_imm(image, x, y, right - x, bottom - y).to_image())
}

/// Where a capture of `note_stem` at `seconds` goes: `dir/<stem> 12-34.png`,
/// numbered if taken.
pub fn capture_path(dir: &Path, note_stem: &str, seconds: f64) -> PathBuf {
    let total = seconds.max(0.0).floor() as u64;
    let stamp = if total >= 3600 {
        format!("{}-{:02}-{:02}", total / 3600, total / 60 % 60, total % 60)
    } else {
        format!("{:02}-{:02}", total / 60, total % 60)
    };
    let first = dir.join(format!("{note_stem} {stamp}.png"));
    if !first.exists() {
        return first;
    }
    (2..)
        .map(|n| dir.join(format!("{note_stem} {stamp} ({n}).png")))
        .find(|p| !p.exists())
        .unwrap_or(first)
}

/// Captures the player area of `window`.
pub async fn grab(window: &WebviewWindow, rect: &CaptureRect) -> Result<RgbaImage> {
    rect.validate()?;
    platform::grab(window, rect).await
}

#[cfg(target_os = "linux")]
mod platform {
    use webkit2gtk::{SnapshotOptions, SnapshotRegion, WebViewExt};

    use super::{crop_to, AppError, CaptureRect, Result, RgbaImage, WebviewWindow};

    pub async fn grab(window: &WebviewWindow, rect: &CaptureRect) -> Result<RgbaImage> {
        let (tx, rx) = tokio::sync::oneshot::channel::<std::result::Result<Vec<u8>, String>>();
        window
            .with_webview(move |webview| {
                // Runs on the GTK main thread; the surface never leaves it.
                webview.inner().snapshot(
                    SnapshotRegion::Visible,
                    SnapshotOptions::NONE,
                    None::<&webkit2gtk::gio::Cancellable>,
                    move |result| {
                        let png = result.map_err(|e| e.to_string()).and_then(|surface| {
                            let image = cairo::ImageSurface::try_from(surface)
                                .map_err(|_| "the snapshot isn't an image".to_owned())?;
                            let mut bytes = Vec::new();
                            image.write_to_png(&mut bytes).map_err(|e| e.to_string())?;
                            Ok(bytes)
                        });
                        let _ = tx.send(png);
                    },
                );
            })
            .map_err(|e| AppError::Io(e.to_string()))?;
        let png = rx
            .await
            .map_err(|_| AppError::Io("the snapshot was cancelled".into()))?
            .map_err(|e| AppError::Io(format!("couldn't capture the video: {e}")))?;
        let whole = image::load_from_memory_with_format(&png, image::ImageFormat::Png)
            .map_err(|e| AppError::Io(e.to_string()))?
            .to_rgba8();
        crop_to(&whole, rect)
    }
}

#[cfg(any(target_os = "windows", target_os = "macos"))]
mod platform {
    use super::{AppError, CaptureRect, Result, RgbaImage, WebviewWindow};

    fn err(e: impl std::fmt::Display) -> AppError {
        AppError::Io(format!("couldn't capture the video: {e}"))
    }

    pub async fn grab(window: &WebviewWindow, rect: &CaptureRect) -> Result<RgbaImage> {
        let scale = window.scale_factor().map_err(err)?;
        let inner = window.inner_position().map_err(err)?;
        // Windows works in physical pixels; macOS screen coordinates are points.
        let (origin_x, origin_y, unit) = if cfg!(target_os = "macos") {
            let logical = inner.to_logical::<f64>(scale);
            (logical.x, logical.y, 1.0)
        } else {
            (f64::from(inner.x), f64::from(inner.y), scale)
        };
        let x = origin_x + rect.x * unit;
        let y = origin_y + rect.y * unit;
        let width = rect.width * unit;
        let height = rect.height * unit;
        let center = ((x + width / 2.0) as i32, (y + height / 2.0) as i32);
        tauri::async_runtime::spawn_blocking(move || {
            let monitor = xcap::Monitor::from_point(center.0, center.1).map_err(err)?;
            let (mx, my) = (monitor.x().map_err(err)?, monitor.y().map_err(err)?);
            let (mw, mh) = (
                monitor.width().map_err(err)?,
                monitor.height().map_err(err)?,
            );
            let left = (x - f64::from(mx)).round().max(0.0) as u32;
            let top = (y - f64::from(my)).round().max(0.0) as u32;
            let w = (width.round() as u32).min(mw.saturating_sub(left));
            let h = (height.round() as u32).min(mh.saturating_sub(top));
            if w == 0 || h == 0 {
                return Err(AppError::InvalidNote("the player isn't on screen".into()));
            }
            monitor.capture_region(left, top, w, h).map_err(err)
        })
        .await
        .map_err(err)?
    }
}

#[cfg(not(any(target_os = "linux", target_os = "windows", target_os = "macos")))]
mod platform {
    use super::{AppError, CaptureRect, Result, RgbaImage, WebviewWindow};

    pub async fn grab(_window: &WebviewWindow, _rect: &CaptureRect) -> Result<RgbaImage> {
        Err(AppError::Io(
            "frame capture isn't supported on this system".into(),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: f64, y: f64, width: f64, height: f64) -> CaptureRect {
        CaptureRect {
            x,
            y,
            width,
            height,
            viewport_width: 1000.0,
            viewport_height: 500.0,
        }
    }

    #[test]
    fn crops_css_pixels_onto_a_hidpi_capture() {
        let mut image = RgbaImage::new(2000, 1000);
        image.put_pixel(200, 100, image::Rgba([255, 0, 0, 255]));
        let cropped = crop_to(&image, &rect(100.0, 50.0, 400.0, 225.0)).unwrap();
        assert_eq!((cropped.width(), cropped.height()), (800, 450));
        assert_eq!(cropped.get_pixel(0, 0), &image::Rgba([255, 0, 0, 255]));
    }

    #[test]
    fn clamps_and_rejects_offscreen_boxes() {
        let image = RgbaImage::new(1000, 500);
        let cropped = crop_to(&image, &rect(900.0, 400.0, 400.0, 225.0)).unwrap();
        assert_eq!((cropped.width(), cropped.height()), (100, 100));
        assert!(crop_to(&image, &rect(1200.0, 0.0, 400.0, 225.0)).is_err());
        assert!(rect(0.0, 0.0, 4.0, 4.0).validate().is_err());
        assert!(rect(f64::NAN, 0.0, 400.0, 225.0).validate().is_err());
    }

    #[test]
    fn names_captures_by_time_and_numbers_repeats() {
        let dir = tempfile::tempdir().unwrap();
        let first = capture_path(dir.path(), "Chat app", 754.9);
        assert!(first.ends_with("Chat app 12-34.png"));
        std::fs::write(&first, "x").unwrap();
        assert!(capture_path(dir.path(), "Chat app", 754.0).ends_with("Chat app 12-34 (2).png"));
        assert!(capture_path(dir.path(), "Chat app", 3723.0).ends_with("Chat app 1-02-03.png"));
    }
}
