import { describe, expect, it } from 'vitest';
import { computeView, sunY } from './view.ts';

describe('computeView', () => {
  it('plays the same with or without a bleed, just shifted down', () => {
    const plain = computeView(440, 796);
    const bled = computeView(440, 796, { top: 80, bottom: 140 });
    expect(bled.scale).toBe(plain.scale);
    expect(bled.offY).toBeCloseTo(plain.offY + 80);
    expect(bled.ground).toBeCloseTo(plain.ground + 80);
    expect(bled.sunR).toBe(plain.sunR);
    expect(sunY(bled, 0.6)).toBeCloseTo(sunY(plain, 0.6) + 80);
  });
  it('makes the canvas cover the bleed and knows where the visible part ends', () => {
    const v = computeView(440, 796, { top: 80, bottom: 140 });
    expect(v.h).toBe(80 + 796 + 140);
    expect(v.bottom).toBe(80 + 796);
  });
});
