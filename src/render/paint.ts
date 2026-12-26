import { OBSTACLE_HALF_W } from '../game/constants.ts';
import { CORAL_RGB, GROUND_BOTTOM, GROUND_TOP, JADE_RGB, PILLAR } from './palette.ts';
import type { View } from './view.ts';

type Stop = readonly [offset: number, color: string];

export function addStops(gradient: CanvasGradient, stops: readonly Stop[]): CanvasGradient {
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

/** A soft round light. It fades to the same colour at zero alpha: fading to
 *  transparent black would leave a dirty ring around it. */
export function glowSprite(rgb: string, alpha: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = addStops(ctx.createRadialGradient(32, 32, 0, 32, 32, 32), [
    [0, `rgba(${rgb},${alpha})`],
    [0.4, `rgba(${rgb},${alpha * 0.32})`],
    [1, `rgba(${rgb},0)`],
  ]);
  ctx.fillRect(0, 0, 64, 64);
  return c;
}

export type ScenePaint = ReturnType<typeof makeScenePaint>;

/**
 * Every gradient the scene uses, built once per screen size. Pillars and bands
 * are in local coordinates and placed with translate(), so drawing a candle
 * allocates nothing per frame.
 */
export function makeScenePaint(ctx: CanvasRenderingContext2D, v: View) {
  const { ground, scale: s } = v;
  const across = (stops: readonly Stop[]) => addStops(ctx.createLinearGradient(0, 0, OBSTACLE_HALF_W * 2 * s, 0), stops);
  const down = (top: number, bottom: number, stops: readonly Stop[]) => addStops(ctx.createLinearGradient(0, top, 0, bottom), stops);
  const band = (rgb: string) => down(0, 1, [[0, `rgba(${rgb},0.3)`], [1, `rgba(${rgb},0)`]]);
  const [lit, mid, dark] = PILLAR;
  const r = 5 * s;

  return {
    pillarLitLeft: across([[0, lit], [0.45, mid], [1, dark]]),
    pillarLitRight: across([[0, dark], [0.45, mid], [1, lit]]),
    /** corner radii: only the gap-facing ends are rounded */
    topRadii: [0, 0, r, r],
    bottomRadii: [r, r, 0, 0],
    bandUp: band(JADE_RGB),
    bandDown: band(CORAL_RGB),
    farFog: down(ground - 300 * s, ground - 30 * s, [[0, 'rgba(255,214,196,0)'], [0.55, 'rgba(255,214,196,1)'], [1, 'rgba(255,214,196,0)']]),
    /** haze pools at the foot of the near towers, thickest where they meet the ground */
    nearFog: down(ground - 150 * s, ground, [[0, 'rgba(255,206,184,0)'], [1, 'rgba(255,206,184,1)']]),
    ground: down(ground, v.h, [[0, GROUND_TOP], [1, GROUND_BOTTOM]]),
    groundGlow: addStops(ctx.createRadialGradient(v.sunX, ground, 0, v.sunX, ground, v.w * 0.5), [[0, 'rgba(255,186,150,1)'], [1, 'rgba(255,186,150,0)']]),
  };
}
