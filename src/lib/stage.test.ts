import { describe, expect, it } from 'vitest';
import { bleedFor } from './stage.ts';

describe('bleedFor', () => {
  it('reaches both screen edges, whatever the status bar height', () => {
    const screen = 956, page = 796; // iPhone Pro Max, toolbar showing
    const { top, bottom } = bleedFor(screen, page);
    for (const statusBar of [20, 47, 54, 59, 62]) {
      expect(top).toBeGreaterThanOrEqual(statusBar);
      expect(bottom).toBeGreaterThanOrEqual(screen - page - statusBar);
    }
  });
  it('adds nothing when the page already fills the screen', () => {
    expect(bleedFor(956, 956)).toEqual({ top: 0, bottom: 0 });
    expect(bleedFor(900, 956)).toEqual({ top: 0, bottom: 0 });
  });
});
