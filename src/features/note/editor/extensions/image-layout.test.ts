import { describe, expect, it } from "vitest";
import {
  captureAlt,
  imageLayout,
  readCaptureAlt,
  titleForLayout,
} from "./image-layout";

describe("image layout", () => {
  it("defaults captures to small and other pictures to full", () => {
    expect(imageLayout("0:24", null)).toBe("small");
    expect(imageLayout("1:02:03", null)).toBe("small");
    expect(imageLayout("Architecture diagram", null)).toBe("full");
    expect(imageLayout(null, null)).toBe("full");
  });

  it("reads and writes a choice in the title only when it isn't the default", () => {
    expect(imageLayout("0:24", "full width")).toBe("full");
    expect(imageLayout("diagram", "small")).toBe("small");
    expect(titleForLayout("full", "0:24")).toBe("full width");
    expect(titleForLayout("small", "0:24")).toBeNull();
    expect(titleForLayout("small", "diagram")).toBe("small");
    expect(imageLayout("diagram", "A tooltip someone wrote")).toBe("full");
  });

  it("treats a captioned capture as a capture", () => {
    expect(imageLayout("3:00 · Feedback page", null)).toBe("small");
  });
});

describe("capture alt text", () => {
  it("reads the time and an optional caption", () => {
    expect(readCaptureAlt("3:00")).toEqual({
      time: "3:00",
      seconds: 180,
      caption: "",
    });
    expect(readCaptureAlt("1:02:03 · Feedback page, by audience")).toEqual({
      time: "1:02:03",
      seconds: 3723,
      caption: "Feedback page, by audience",
    });
    expect(readCaptureAlt("Architecture diagram")).toBeNull();
    expect(readCaptureAlt("3:00 and more")).toBeNull();
    expect(readCaptureAlt(null)).toBeNull();
  });

  it("writes the caption only when there is one", () => {
    expect(captureAlt("3:00", "  Feedback\n page ")).toBe(
      "3:00 · Feedback page"
    );
    expect(captureAlt("3:00", "   ")).toBe("3:00");
    expect(readCaptureAlt(captureAlt("4:12", "API tier"))?.caption).toBe(
      "API tier"
    );
  });
});
