import { describe, expect, it, vi } from 'vitest';
import { FrameBudget, isThrottled, QualityGovernor, THROTTLED_LATE_MS } from './quality.ts';

const run = (b: FrameBudget, frame: (i: number) => number, frames: number) => {
  let over = false;
  for (let i = 0; i < frames; i++) over = b.sample(frame(i)) || over;
  return over;
};

describe('FrameBudget', () => {
  it('stays quiet at a steady 60 fps', () => expect(run(new FrameBudget(), () => 16.7, 600)).toBe(false));
  it('tolerates a few missed frames', () => expect(run(new FrameBudget(), (i) => (i % 20 ? 16.7 : 33), 600)).toBe(false));
  it('trips when 1 frame in 10 is late', () => expect(run(new FrameBudget(), (i) => (i % 10 ? 16.7 : 33), 60)).toBe(true));
  it('needs a full window', () => expect(run(new FrameBudget(), () => 33, 59)).toBe(false));
  it('ignores hitches', () => expect(run(new FrameBudget(), () => 400, 600)).toBe(false));
});

describe('a display held at 30 fps (iOS Low Power Mode)', () => {
  it('is recognised by frames that stay slow with nothing drawn', () => {
    expect(isThrottled([80, 33, 34, 33, 33, 33, 34, 33])).toBe(true);
  });
  it('is not confused with a slow GPU, which speeds up once idle', () => {
    expect(isThrottled([48, 33, 17, 16, 17, 17, 16, 17])).toBe(false);
  });
  it('keeps full quality while it holds its own pace, and still catches real drops', () => {
    expect(run(new FrameBudget(THROTTLED_LATE_MS), () => 33.4, 600)).toBe(false);
    expect(run(new FrameBudget(THROTTLED_LATE_MS), (i) => (i % 5 ? 33.4 : 67), 60)).toBe(true);
  });
});

describe('QualityGovernor', () => {
  /** Plays `n` frames; `idle` is how long a frame takes when nothing is drawn. */
  const play = (g: QualityGovernor, n: number, busy: number, idle: number, mayHold: boolean) => {
    let drawn = true, held = 0;
    for (let i = 0; i < n; i++) {
      drawn = g.sample(drawn ? busy : idle, mayHold);
      if (!drawn) held++;
    }
    return held;
  };

  it('keeps full quality on a display held at 30 fps', () => {
    const drop = vi.fn();
    play(new QualityGovernor(drop), 600, 33.4, 33.4, true);
    expect(drop).not.toHaveBeenCalled();
  });
  it('steps down on a slow GPU, after one short probe', () => {
    const g = new QualityGovernor(vi.fn());
    expect(play(g, 75, 33.4, 16.7, true)).toBeLessThanOrEqual(8);
    expect(g.level).toBe(1);
  });
  it('never holds a frame during play, and stops at the lowest tier', () => {
    const g = new QualityGovernor(vi.fn());
    expect(play(g, 600, 33.4, 16.7, false)).toBe(0);
    expect(g.level).toBe(2);
  });
});
