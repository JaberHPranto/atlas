import { describe, expect, it } from "vitest";
import { imageLayout, titleForLayout } from "./image-layout";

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
});
