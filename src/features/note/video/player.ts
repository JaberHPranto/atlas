/**
 * Controls a YouTube embed through its postMessage API (`enablejsapi=1`), so
 * no YouTube script runs in Atlas's own page. The embed reports the current
 * time while it plays; between reports the time is interpolated.
 */

const ORIGINS = new Set([
  "https://www.youtube-nocookie.com",
  "https://www.youtube.com",
]);

export interface PlayerState {
  duration: number;
  playing: boolean;
  ready: boolean;
  /** Seconds, as last reported (see `currentTime()` for a live value). */
  time: number;
}

/** YouTube's player states (`-1` unstarted, `1` playing, `2` paused, …). */
const PLAYING = 1;

/**
 * What the study view needs from a video player, whichever one plays: YouTube's
 * embed (this file) or Atlas's own (direct-player.ts, used on Linux).
 */
export interface StudyPlayer {
  /** Best guess of the playback position right now. */
  currentTime: () => number;
  /**
   * The current frame as a PNG (base64, no `data:` prefix), when the player
   * can read its own pixels. YouTube's embed can't; captures then come from
   * the screen instead.
   */
  grabFrame?: () => string | null;
  pause: () => void;
  play: () => void;
  seek: (seconds: number, play?: boolean) => void;
  snapshot: () => PlayerState;
  subscribe: (listener: () => void) => () => void;
  toggle: () => void;
  readonly videoId: string;
}

export class YouTubePlayer implements StudyPlayer {
  readonly videoId: string;
  private frame: HTMLIFrameElement | null = null;
  private state: PlayerState = {
    ready: false,
    playing: false,
    time: 0,
    duration: 0,
  };
  private reportedAt = 0;
  private readonly listeners = new Set<() => void>();
  private readonly onMessage = (event: MessageEvent) => this.receive(event);
  private handshake: number | undefined;

  constructor(videoId: string) {
    this.videoId = videoId;
  }

  /** Starts talking to `frame`; returns a function that stops. */
  attach(frame: HTMLIFrameElement): () => void {
    this.frame = frame;
    window.addEventListener("message", this.onMessage);
    // The embed only starts reporting after it hears "listening"; repeat until it answers.
    const hello = () =>
      this.post({ event: "listening", id: this.videoId, channel: "widget" });
    frame.addEventListener("load", hello);
    hello();
    this.handshake = window.setInterval(() => {
      if (this.state.ready) {
        window.clearInterval(this.handshake);
      } else {
        hello();
      }
    }, 500);
    return () => {
      window.clearInterval(this.handshake);
      frame.removeEventListener("load", hello);
      window.removeEventListener("message", this.onMessage);
      this.frame = null;
    };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  snapshot = () => this.state;

  /** Best guess of the playback position right now. */
  currentTime(): number {
    if (!this.state.playing) {
      return this.state.time;
    }
    const elapsed = (performance.now() - this.reportedAt) / 1000;
    const now = this.state.time + elapsed;
    return this.state.duration > 0 ? Math.min(now, this.state.duration) : now;
  }

  seek(seconds: number, play = true) {
    this.command("seekTo", [Math.max(0, seconds), true]);
    if (play) {
      this.command("playVideo");
    }
    this.update({ time: Math.max(0, seconds) });
  }

  play() {
    this.command("playVideo");
  }

  pause() {
    this.command("pauseVideo");
  }

  toggle() {
    if (this.state.playing) {
      this.pause();
    } else {
      this.play();
    }
  }

  private command(func: string, args: unknown[] = []) {
    this.post({
      event: "command",
      func,
      args,
      id: this.videoId,
      channel: "widget",
    });
  }

  private post(message: object) {
    this.frame?.contentWindow?.postMessage(JSON.stringify(message), "*");
  }

  private receive(event: MessageEvent) {
    if (
      !ORIGINS.has(event.origin) ||
      event.source !== this.frame?.contentWindow
    ) {
      return;
    }
    let data: { event?: string; info?: Record<string, unknown> };
    try {
      data =
        typeof event.data === "string" ? JSON.parse(event.data) : event.data;
    } catch {
      return;
    }
    if (data.event === "onReady") {
      this.update({ ready: true });
      return;
    }
    if (data.event !== "infoDelivery" || !data.info) {
      return;
    }
    const { currentTime, playerState, duration } = data.info;
    const next: Partial<PlayerState> = { ready: true };
    if (typeof currentTime === "number") {
      next.time = currentTime;
    }
    if (typeof playerState === "number") {
      next.playing = playerState === PLAYING;
    }
    if (typeof duration === "number" && duration > 0) {
      next.duration = duration;
    }
    this.update(next);
  }

  private update(next: Partial<PlayerState>) {
    if (next.time !== undefined) {
      this.reportedAt = performance.now();
    }
    this.state = { ...this.state, ...next };
    for (const listener of this.listeners) {
      listener();
    }
  }
}

/** The player on screen (one at a time), so timestamp chips can reach it. */
let active: StudyPlayer | null = null;

export function setActivePlayer(player: StudyPlayer | null) {
  active = player;
}

/** The player showing `videoId`, if that video is open. */
export function activePlayer(videoId?: string): StudyPlayer | null {
  if (!active || (videoId && active.videoId !== videoId)) {
    return null;
  }
  return active;
}
