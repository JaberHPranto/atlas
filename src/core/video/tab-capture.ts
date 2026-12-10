/**
 * Grabs video frames from Atlas's own tab with Chrome's tab capture.
 *
 * The YouTube player is a cross-origin frame, so the page can't read its
 * pixels directly. Tab capture can: Chrome asks once ("share this tab"),
 * and while the stream stays open every later capture is instant. Call
 * `stopTabCapture` when the study view closes, which also hides Chrome's
 * "sharing this tab" bar.
 */

/** A box in CSS pixels, relative to the window (from `getBoundingClientRect`). */
export interface Box {
  height: number;
  width: number;
  x: number;
  y: number;
}

let stream: MediaStream | null = null;
let video: HTMLVideoElement | null = null;

/** Waits for the page to lay out again (Chrome's sharing bar moves it down). */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 250));

async function startTabCapture(): Promise<HTMLVideoElement> {
  const live = stream?.getVideoTracks()[0]?.readyState === "live";
  if (live && video) {
    return video;
  }
  stream = await navigator.mediaDevices
    .getDisplayMedia({
      video: { displaySurface: "browser" },
      audio: false,
      // Chrome-only hints: offer this tab first, and only tabs.
      preferCurrentTab: true,
      selfBrowserSurface: "include",
      surfaceSwitching: "exclude",
      monitorTypeSurfaces: "exclude",
    } as DisplayMediaStreamOptions)
    .catch((error: unknown) => {
      throw error instanceof DOMException && error.name === "NotAllowedError"
        ? new Error(
            "Capturing needs Atlas to share its own tab; choose it when Chrome asks."
          )
        : error;
    });
  const element = document.createElement("video");
  element.muted = true;
  element.srcObject = stream;
  await element.play();
  video = element;
  await settle();
  return element;
}

export function stopTabCapture() {
  for (const track of stream?.getTracks() ?? []) {
    track.stop();
  }
  stream = null;
  video = null;
}

/**
 * The part of the tab under the box `measure` returns, as a PNG in base64
 * (no `data:` prefix). Measured after capture starts, since starting it can
 * move the page.
 */
export async function grabTabRegion(
  measure: () => Box | null
): Promise<string> {
  const source = await startTabCapture();
  const box = measure();
  if (!box) {
    throw new Error("the player isn't on screen");
  }
  // The captured frame is the viewport, possibly at another scale (HiDPI).
  const scaleX = source.videoWidth / window.innerWidth;
  const scaleY = source.videoHeight / window.innerHeight;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(box.width * scaleX);
  canvas.height = Math.round(box.height * scaleY);
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("canvas unavailable");
  }
  context.drawImage(
    source,
    box.x * scaleX,
    box.y * scaleY,
    canvas.width,
    canvas.height,
    0,
    0,
    canvas.width,
    canvas.height
  );
  return canvas.toDataURL("image/png").split(",")[1] ?? "";
}
