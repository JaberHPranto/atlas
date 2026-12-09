import { afterEach, describe, expect, it, vi } from "vitest";
import { activePlayer, setActivePlayer, YouTubePlayer } from "./player";

function setup() {
  const frame = document.createElement("iframe");
  document.body.append(frame);
  const target = frame.contentWindow as Window;
  const sent: Record<string, unknown>[] = [];
  vi.spyOn(target, "postMessage").mockImplementation((message: unknown) => {
    sent.push(JSON.parse(String(message)));
  });
  const player = new YouTubePlayer("dQw4w9WgXcQ");
  const detach = player.attach(frame);
  const deliver = (
    data: object,
    origin = "https://www.youtube-nocookie.com",
    source: Window = target
  ) =>
    window.dispatchEvent(
      new MessageEvent("message", {
        data: JSON.stringify(data),
        origin,
        source,
      })
    );
  return { player, sent, deliver, detach };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("YouTubePlayer", () => {
  it("says hello, then tracks time and state from the embed", () => {
    const { player, sent, deliver, detach } = setup();
    expect(sent[0]).toMatchObject({ event: "listening", id: "dQw4w9WgXcQ" });
    deliver({
      event: "infoDelivery",
      info: { currentTime: 42.5, playerState: 1, duration: 600 },
    });
    expect(player.snapshot()).toMatchObject({
      ready: true,
      playing: true,
      time: 42.5,
      duration: 600,
    });
    expect(player.currentTime()).toBeGreaterThanOrEqual(42.5);
    detach();
  });

  it("ignores messages from other origins or frames", () => {
    const { player, deliver, detach } = setup();
    deliver(
      { event: "infoDelivery", info: { currentTime: 9 } },
      "https://evil.example"
    );
    deliver(
      { event: "infoDelivery", info: { currentTime: 9 } },
      "https://www.youtube.com",
      window
    );
    expect(player.snapshot().time).toBe(0);
    detach();
  });

  it("seeks and plays with commands", () => {
    const { player, sent, detach } = setup();
    player.seek(65);
    expect(sent.slice(-2)).toMatchObject([
      { event: "command", func: "seekTo", args: [65, true] },
      { event: "command", func: "playVideo" },
    ]);
    expect(player.currentTime()).toBe(65);
    detach();
  });

  it("finds the active player by video", () => {
    const player = new YouTubePlayer("dQw4w9WgXcQ");
    setActivePlayer(player);
    expect(activePlayer("dQw4w9WgXcQ")).toBe(player);
    expect(activePlayer("xxxxxxxxxxx")).toBeNull();
    setActivePlayer(null);
  });
});
