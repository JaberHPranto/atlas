import { describe, expect, it } from "vitest";
import { dataUrlBytes, fitWithin, isPictureType } from "./pictures";

describe("chat pictures", () => {
  it("keeps small pictures as they are and scales big ones by the longer side", () => {
    expect(fitWithin(800, 600, 2048)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(3840, 2160, 2048)).toEqual({ width: 2048, height: 1152 });
    expect(fitWithin(1000, 4000, 2048)).toEqual({ width: 512, height: 2048 });
    expect(fitWithin(10_000, 1, 2048).height).toBe(1);
  });

  it("counts the bytes in a data URL", () => {
    expect(dataUrlBytes("data:image/png;base64,AAAA")).toBe(3);
    expect(dataUrlBytes("data:image/png;base64,AAA=")).toBe(2);
    expect(dataUrlBytes("data:image/png;base64,AA==")).toBe(1);
  });

  it("takes only the kinds providers accept", () => {
    expect(isPictureType("image/webp")).toBe(true);
    expect(isPictureType("image/svg+xml")).toBe(false);
    expect(isPictureType("application/pdf")).toBe(false);
  });
});
