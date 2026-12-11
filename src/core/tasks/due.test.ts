import { describe, expect, it } from "vitest";
import { dueLabel, dueState, expandDue, isoDate, projectTone } from "./due";

const NOW = new Date(2026, 11, 11, 12, 0, 0); // Fri 11 Dec 2026

describe("due dates", () => {
  it("writes a local date", () => {
    expect(isoDate(NOW)).toBe("2026-12-11");
    expect(isoDate(new Date(2027, 0, 5))).toBe("2027-01-05");
  });

  it("expands @today and @tomorrow only at the end", () => {
    expect(expandDue("Ship it @today", NOW)).toBe("Ship it @2026-12-11");
    expect(expandDue("Ship it @Tomorrow", NOW)).toBe("Ship it @2026-12-12");
    expect(expandDue("  Ship it  ", NOW)).toBe("Ship it");
    expect(expandDue("@today", NOW)).toBe("@today");
    expect(expandDue("Ship @today it", NOW)).toBe("Ship @today it");
    expect(expandDue("Ship it @today !high #work", NOW)).toBe(
      "Ship it @2026-12-11 !high #work"
    );
    expect(expandDue("Ship it #work @tomorrow", NOW)).toBe(
      "Ship it #work @2026-12-12"
    );
  });

  it("rolls past the end of a month and year", () => {
    expect(expandDue("x @tomorrow", new Date(2026, 11, 31))).toBe(
      "x @2027-01-01"
    );
  });

  it("says when a task is due", () => {
    expect(dueState("2026-12-10", NOW)).toBe("overdue");
    expect(dueState("2026-12-11", NOW)).toBe("today");
    expect(dueState("2026-12-12", NOW)).toBe("later");
  });

  it("labels dates for people", () => {
    expect(dueLabel("2026-12-11", NOW)).toBe("Today");
    expect(dueLabel("2026-12-12", NOW)).toBe("Tomorrow");
    expect(dueLabel("2026-12-18", NOW)).toBe("Dec 18");
    expect(dueLabel("2027-01-05", NOW)).toBe("Jan 5, 2027");
  });

  it("gives the first four projects four different colours", () => {
    const paths = ["A", "B", "C", "D", "E"].map((n) => `Projects/${n}.md`);
    const tones = paths.map((p) => projectTone(p, paths));
    expect(new Set(tones.slice(0, 4)).size).toBe(4);
    expect(tones[4]).toBe(tones[0]);
    expect(projectTone("Projects/New.md", paths)).toBe(tones[0]);
  });
});
