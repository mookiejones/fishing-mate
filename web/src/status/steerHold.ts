/**
 * Press-and-hold steer session.
 *
 * The pad starts a hold, heartbeats while the finger stays down, and always
 * releases (send release + stop the heartbeat) when the hold ends. Unmount,
 * route change, a hidden page, window blur, pointercancel, and lost capture
 * all count as the hold ending. The daemon watchdog stays in charge if a
 * release never arrives.
 */

export type SteerSide = "left" | "right";

export interface SteerHoldIo {
  steer: (direction: SteerSide) => Promise<unknown>;
  heartbeat: () => Promise<unknown>;
  release: () => Promise<unknown>;
}

export interface SteerHoldClock {
  setInterval: (fn: () => void, ms: number) => number;
  clearInterval: (id: number) => void;
}

const HEARTBEAT_MS = 180;

export class SteerHoldSession {
  held: SteerSide | null = null;
  private gen = 0;
  private timer: number | null = null;
  private readonly io: SteerHoldIo;
  private readonly clock: SteerHoldClock;
  private readonly onHeld: (side: SteerSide | null) => void;
  private readonly onError: (message: string) => void;

  constructor(
    io: SteerHoldIo,
    onHeld: (side: SteerSide | null) => void,
    onError: (message: string) => void,
    clock: SteerHoldClock = {
      setInterval: (fn, ms) => window.setInterval(fn, ms) as unknown as number,
      clearInterval: (id) => window.clearInterval(id),
    },
  ) {
    this.io = io;
    this.onHeld = onHeld;
    this.onError = onError;
    this.clock = clock;
  }

  start(direction: SteerSide): void {
    const gen = ++this.gen;
    this.held = direction;
    this.onHeld(direction);
    void this.io
      .steer(direction)
      .then(() => {
        if (this.gen !== gen) {
          void this.io.release().catch(() => undefined);
          return;
        }
        this.clearTimer();
        this.timer = this.clock.setInterval(() => {
          void this.io.heartbeat().catch(() => undefined);
        }, HEARTBEAT_MS);
      })
      .catch((err: unknown) => {
        if (this.gen === gen) this.release();
        this.onError(err instanceof Error ? err.message : String(err));
      });
  }

  /** Idempotent: pointerup, pointercancel, lost capture, unmount, hide, and blur all land here. */
  release(): void {
    const wasHeld = this.held !== null || this.timer !== null;
    this.gen += 1;
    this.held = null;
    this.clearTimer();
    this.onHeld(null);
    if (wasHeld) void this.io.release().catch(() => undefined);
  }

  dispose(): void {
    this.release();
  }

  bindWindow(target: {
    addEventListener: (type: string, listener: () => void) => void;
    removeEventListener: (type: string, listener: () => void) => void;
    document?: { visibilityState?: string; addEventListener: (type: string, listener: () => void) => void; removeEventListener: (type: string, listener: () => void) => void };
  }): () => void {
    const onHide = () => {
      if (!target.document || target.document.visibilityState === "hidden") this.release();
    };
    const onPageHide = () => this.release();
    const onBlur = () => this.release();
    target.document?.addEventListener("visibilitychange", onHide);
    target.addEventListener("pagehide", onPageHide);
    target.addEventListener("blur", onBlur);
    return () => {
      target.document?.removeEventListener("visibilitychange", onHide);
      target.removeEventListener("pagehide", onPageHide);
      target.removeEventListener("blur", onBlur);
      this.dispose();
    };
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      this.clock.clearInterval(this.timer);
      this.timer = null;
    }
  }
}
