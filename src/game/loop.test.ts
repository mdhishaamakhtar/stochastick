import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startLoop } from './loop.ts';

let frame: (now: number) => void;
let clock = 0;

beforeEach(() => {
  clock = 0;
  vi.stubGlobal('performance', { now: () => clock });
  vi.stubGlobal('requestAnimationFrame', (fn: (now: number) => void) => { frame = fn; return 1; });
});
afterEach(() => vi.unstubAllGlobals());

describe('startLoop', () => {
  it('steps the physics at 120 Hz whatever the display does', () => {
    const update = vi.fn();
    startLoop(update, () => {}, () => {});
    for (let i = 1; i <= 60; i++) frame((i * 1000) / 60);
    expect(update.mock.calls.length).toBeGreaterThanOrEqual(119);
    expect(update.mock.calls.length).toBeLessThanOrEqual(120);
  });

  it('never runs time backwards when a frame is stamped before the resume', () => {
    const alphas: number[] = [];
    const deltas: number[] = [];
    const loop = startLoop(() => {}, (a) => alphas.push(a), (d) => { deltas.push(d); });
    loop.setPaused(true);
    clock = 1000;
    loop.setPaused(false);
    frame(992); // the browser stamps frames with their start, before `performance.now()`
    expect(Math.min(...deltas)).toBeGreaterThanOrEqual(0);
    expect(Math.min(...alphas)).toBeGreaterThanOrEqual(0);
  });

  it('neither updates nor draws a frame the watcher holds', () => {
    const update = vi.fn(), render = vi.fn();
    startLoop(update, render, () => false);
    frame(16); frame(33);
    expect(update).not.toHaveBeenCalled();
    expect(render).not.toHaveBeenCalled();
  });
});
