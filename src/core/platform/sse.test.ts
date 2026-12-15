import { describe, expect, it } from "vitest";
import { sseReader } from "./sse";

describe("sseReader", () => {
  it("gives each event's data once it is complete, across chunk edges", () => {
    const got: string[] = [];
    const read = sseReader((d) => got.push(d));
    read('data: {"type":"st');
    expect(got).toEqual([]);
    read('art"}\n\n: keep-alive\n\ndata: a\r\ndata: b\r\n');
    expect(got).toEqual(['{"type":"start"}']);
    read("\r\n");
    expect(got).toEqual(['{"type":"start"}', "a\nb"]);
  });
});
