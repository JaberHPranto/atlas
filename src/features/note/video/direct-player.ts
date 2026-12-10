import type { PlayerState, StudyPlayer } from "./player";

/** Audio more than this far from the video (seconds) is pulled back in step. */
const MAX_DRIFT = 0.25;

/**
 * Atlas's own player: a `<video>` (and, when the video and audio come as two
 * streams, an `<audio>` kept in step with it). Used where YouTube's embed
 * won't play (WebKitGTK on Linux). The streams come from the local proxy, which
 * allows reading the pixels, so captures are taken straight from the frame.
 */
export class DirectPlayer implements StudyPlayer {
  readonly videoId: string;
  private video: HTMLVideoElement | null = null;
  private state: PlayerState = {
    ready: false,
    playing: false,
    time: 0,
    duration: 0,
  };
  private readonly listeners = new Set<() => void>();

  constructor(videoId: string) {
    this.videoId = videoId;
  }

  /** Starts driving `video` (and `audio`, if separate); returns a function that stops. */
  attach(video: HTMLVideoElement, audio: HTMLAudioElement | null): () => void {
    this.video = video;
    const sync = () => {
      if (
        audio &&
        Math.abs(audio.currentTime - video.currentTime) > MAX_DRIFT
      ) {
        audio.currentTime = video.currentTime;
      }
    };
    const handlers: [string, () => void][] = [
      [
        "loadedmetadata",
        () => this.update({ ready: true, duration: video.duration || 0 }),
      ],
      ["durationchange", () => this.update({ duration: video.duration || 0 })],
      [
        "timeupdate",
        () => {
          sync();
          this.update({ time: video.currentTime });
        },
      ],
      [
        "play",
        () => {
          audio?.play().catch(() => undefined);
          this.update({ playing: true });
        },
      ],
      [
        "pause",
        () => {
          audio?.pause();
          this.update({ playing: false });
        },
      ],
      ["waiting", () => audio?.pause()],
      [
        "playing",
        () => {
          sync();
          audio?.play().catch(() => undefined);
        },
      ],
      [
        "seeked",
        () => {
          if (audio) {
            audio.currentTime = video.currentTime;
          }
          this.update({ time: video.currentTime });
        },
      ],
      [
        "ratechange",
        () => {
          if (audio) {
            audio.playbackRate = video.playbackRate;
          }
        },
      ],
      [
        "volumechange",
        () => {
          // The video's own controls set the volume; the sound is in `audio`.
          if (audio) {
            audio.volume = video.volume;
            audio.muted = video.muted;
          }
        },
      ],
    ];
    for (const [event, handler] of handlers) {
      video.addEventListener(event, handler);
    }
    return () => {
      for (const [event, handler] of handlers) {
        video.removeEventListener(event, handler);
      }
      audio?.pause();
      this.video = null;
    };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  snapshot = () => this.state;

  currentTime(): number {
    return this.video?.currentTime ?? this.state.time;
  }

  seek(seconds: number, play = true) {
    const { video } = this;
    if (!video) {
      return;
    }
    video.currentTime = Math.max(0, seconds);
    if (play) {
      this.play();
    }
  }

  play() {
    this.video?.play().catch(() => undefined);
  }

  pause() {
    this.video?.pause();
  }

  toggle() {
    if (this.video?.paused === false) {
      this.pause();
    } else {
      this.play();
    }
  }

  grabFrame = (): string | null => {
    const { video } = this;
    if (!video?.videoWidth) {
      return null;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      return null;
    }
    context.drawImage(video, 0, 0);
    try {
      return canvas.toDataURL("image/png").split(",")[1] ?? null;
    } catch {
      // A frame that can't be read (no CORS) falls back to a screen capture.
      return null;
    }
  };

  private update(next: Partial<PlayerState>) {
    this.state = { ...this.state, ...next };
    for (const listener of this.listeners) {
      listener();
    }
  }
}
