import { describe, expect, it } from "vitest";
import {
  formatTime,
  parseTime,
  timeParam,
  timestampHref,
  videoId,
} from "./youtube";

describe("videoId", () => {
  it("matches the Rust parser", () => {
    for (const url of [
      "dQw4w9WgXcQ",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
      "youtu.be/dQw4w9WgXcQ?t=10",
      "https://www.youtube.com/shorts/dQw4w9WgXcQ",
      "https://music.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    ]) {
      expect(videoId(url)).toBe("dQw4w9WgXcQ");
    }
    for (const url of [
      "https://vimeo.com/1",
      "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ",
      "nope",
    ]) {
      expect(videoId(url)).toBeNull();
    }
  });
});

describe("times", () => {
  it("formats and parses", () => {
    expect(formatTime(754)).toBe("12:34");
    expect(formatTime(3723.9)).toBe("1:02:03");
    expect(parseTime("1:02:03")).toBe(3723);
    expect(parseTime("12:34")).toBe(754);
    expect(parseTime("12:3")).toBeNull();
  });
  it("round-trips timestamp links", () => {
    const href = timestampHref("dQw4w9WgXcQ", 754.6);
    expect(href).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=754s");
    expect(timeParam(href)).toBe(754);
    expect(timeParam("https://youtu.be/dQw4w9WgXcQ?t=1h2m3s")).toBe(3723);
    expect(timeParam("https://youtu.be/dQw4w9WgXcQ")).toBeNull();
  });
});
