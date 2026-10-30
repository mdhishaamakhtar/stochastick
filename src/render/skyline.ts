/** Cheap repeatable noise, 0..1. */
const hash = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export interface TowerLayer {
  /** horizontal pitch and nominal tower width, px */
  spacing: number;
  width: number;
  /** shortest tower and the range above it, world units */
  base: number;
  amp: number;
  /** how the layer samples the price history, so layers don't repeat each other */
  stride: number;
  seed: number;
}

/**
 * Trace one layer of towers whose heights follow a price series (0..1).
 * Width, spacing and height jitter from a hash of the tower's index, so the
 * layer reads as a skyline and never as a fence. The caller fills.
 */
export function traceTowers(
  ctx: CanvasRenderingContext2D, heights: readonly number[], layer: TowerLayer,
  view: { width: number; ground: number; unit: number; shift: number },
): void {
  const { spacing, base, amp, stride, seed } = layer;
  const { ground, unit, shift } = view;
  const n = heights.length;
  const antenna = Math.max(1, 1.5 * unit);
  const first = Math.floor(shift / spacing) - 1;
  for (let j = first; j < first + view.width / spacing + 3; j++) {
    const r = hash(j + seed * 1000);
    const price = heights[((j * stride + seed) % n + n) % n]!;
    const x = j * spacing - shift + (r - 0.5) * spacing * 0.5;
    const width = layer.width * (0.7 + r * 0.7);
    const top = ground - (base + amp * (0.35 * price + 0.65 * hash(j * 3 + seed))) * unit;
    ctx.rect(x, top, width, ground - top + 2);
    if (r > 0.35) { // an antenna
      const height = (6 + 10 * r) * unit;
      ctx.rect(x + (width - antenna) / 2, top - height, antenna, height);
    }
  }
}
