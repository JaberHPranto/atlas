/**
 * Pictures for a chat message, prepared in the browser before they are sent:
 * only the kinds the providers take, at most four, and big ones scaled down
 * (models see about 1,500 pixels across anyway) so a 4K screenshot fits the
 * 5 MB limit. Rust checks everything again by the bytes.
 */

export const MAX_PICTURES = 4;
export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;
/** The longest side a picture is sent at. */
export const MAX_EDGE = 2048;
export const PICTURE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
] as const;

/** The size that keeps `width × height` within `max` on its longer side. */
export function fitWithin(
  width: number,
  height: number,
  max: number
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= max) {
    return { width, height };
  }
  const scale = max / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** How many bytes a base64 data URL holds. */
export function dataUrlBytes(dataUrl: string): number {
  const data = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const padding = data.endsWith("==") ? 2 : Number(data.endsWith("="));
  return Math.floor((data.length * 3) / 4) - padding;
}

export const isPictureType = (type: string) =>
  (PICTURE_TYPES as readonly string[]).includes(type);

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("couldn't read that picture"));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("that file isn't a picture"));
    image.src = src;
  });
}

/** Draws the picture at `size` and encodes it, PNG first for sharp screenshots. */
function redraw(
  image: HTMLImageElement,
  size: { width: number; height: number },
  keepPng: boolean
): string {
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("couldn't prepare that picture");
  }
  context.drawImage(image, 0, 0, size.width, size.height);
  if (keepPng) {
    const png = canvas.toDataURL("image/png");
    if (dataUrlBytes(png) <= MAX_PICTURE_BYTES) {
      return png;
    }
  }
  return canvas.toDataURL("image/jpeg", 0.88);
}

/**
 * A file the user picked, pasted or dropped, as a data URL ready to send.
 * GIFs go as they are (scaling would stop the animation).
 */
export async function preparePicture(file: File): Promise<string> {
  if (!isPictureType(file.type)) {
    throw new Error("pictures can be PNG, JPEG, GIF or WebP");
  }
  const original = await readAsDataUrl(file);
  if (file.type === "image/gif") {
    if (file.size > MAX_PICTURE_BYTES) {
      throw new Error("GIFs can be up to 5 MB");
    }
    return original;
  }
  const image = await loadImage(original);
  const size = fitWithin(image.naturalWidth, image.naturalHeight, MAX_EDGE);
  const fits =
    size.width === image.naturalWidth && file.size <= MAX_PICTURE_BYTES;
  return fits ? original : redraw(image, size, file.type === "image/png");
}
