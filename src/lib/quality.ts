/** Rendering tiers, best first. The game only ever steps down within a session. */
export const QUALITY = [
  { scene: 2, sky: 1.25, frost: true },
  { scene: 1.5, sky: 1, frost: true },
  { scene: 1, sky: 0.75, frost: false },
] as const;

const WINDOW = 60; // frames
const LATE_MS = 24; // a missed vsync at 60 Hz
const MAX_LATE = 6; // 10% of the window
const HITCH_MS = 100; // a tab switch, not a slow GPU
/** A missed vsync on a display the browser holds at 30 fps. */
export const THROTTLED_LATE_MS = 50;

/**
 * iOS Low Power Mode holds every page at 30 fps. That looks exactly like a slow
 * GPU, but lowering quality would only make the game uglier, not faster. Given
 * frame times measured with nothing being drawn, tell the two apart.
 */
export function isThrottled(idleFrames: number[]): boolean {
  const sorted = idleFrames.toSorted((a, b) => a - b);
  return (sorted[Math.floor(sorted.length / 2)] ?? 0) > LATE_MS;
}

/** Counts missed frames; `sample` is true when a full window dropped too many. */
export class FrameBudget {
  private late = 0;
  private n = 0;
  private lateMs: number;

  constructor(lateMs = LATE_MS) {
    this.lateMs = lateMs;
  }

  sample(ms: number): boolean {
    if (ms > HITCH_MS) return false;
    if (ms > this.lateMs) this.late++;
    if (++this.n < WINDOW) return false;
    const over = this.late >= MAX_LATE;
    this.late = this.n = 0;
    return over;
  }
}

const PROBE_FRAMES = 8;

/**
 * Lowers the rendering tier on a GPU that can't keep up. Before the first step
 * it holds a few frames, where the caller allows it: if they are just as slow
 * with nothing drawn, the display is throttled and quality can stay.
 */
export class QualityGovernor {
  level = 0;
  private budget = new FrameBudget();
  private probe: number[] | null = null;
  private probed = false;
  private onDrop: (tier: (typeof QUALITY)[number]) => void;

  constructor(onDrop: (tier: (typeof QUALITY)[number]) => void) {
    this.onDrop = onDrop;
  }

  /** Feed one frame time. False means hold this frame: draw nothing. */
  sample(ms: number, mayHold: boolean): boolean {
    if (this.probe && mayHold) {
      this.probe.push(ms);
      if (this.probe.length < PROBE_FRAMES) return false;
      if (isThrottled(this.probe)) this.budget = new FrameBudget(THROTTLED_LATE_MS);
      else this.drop();
      this.probe = null;
      return true;
    }
    this.probe = null; // play started mid-probe: never hold frames under a thumb
    if (this.level >= QUALITY.length - 1 || !this.budget.sample(ms)) return true;
    if (mayHold && !this.probed) {
      this.probed = true;
      this.probe = [];
      return false;
    }
    this.drop();
    return true;
  }

  private drop(): void {
    this.onDrop(QUALITY[++this.level]!);
  }
}
