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
 * True when the canvas is covered edge to edge. A frame is always opaque, so a
 * see-through corner means the box reached past the captured frame (a stream
 * started before the window changed size can be stale), and the picture would
 * be a corner of video on black.
 */
function isFilled(
  context: CanvasRenderingContext2D,
  width: number,
  height: number
) {
  const corners = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
  ] as const;
  return corners.every(
    ([x, y]) => context.getImageData(x, y, 1, 1).data[3] === 255
  );
}

async function grabOnce(measure: () => Box | null): Promise<string | null> {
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
  if (!isFilled(context, canvas.width, canvas.height)) {
    return null;
  }
  return canvas.toDataURL("image/png").split(",")[1] ?? "";
}

/**
 * The part of the tab under the box `measure` returns, as a PNG in base64
 * (no `data:` prefix). Measured after capture starts, since starting it can
 * move the page. A frame that doesn't cover the box is never returned: the
 * capture is restarted once (Chrome asks again), then it gives up with a message.
 */
export async function grabTabRegion(
  measure: () => Box | null
): Promise<string> {
  const first = await grabOnce(measure);
  if (first) {
    return first;
  }
  stopTabCapture();
  const second = await grabOnce(measure);
  if (second) {
    return second;
  }
  throw new Error(
    "The captured frame didn't cover the player, so nothing was saved. Try again."
  );
}
