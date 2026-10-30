import { BIRD_X } from '../game/constants.ts';
import type { View } from './view.ts';

const SAMPLES = 40; // one every other physics step: two thirds of a second

// a wide faint pass under a narrow bright one: a glow without a blur
const PASSES = [
  { alpha: 0.22, width: 15 },
  { alpha: 0.3, width: 8 },
  { alpha: 0.8, width: 2.6 },
] as const;

/** The fighter's own path, as warm light fading out behind it. */
export class Trail {
  /** a ring of [scroll, y] pairs in world units */
  private ring = new Float32Array(SAMPLES * 2);
  private length = 0;
  private head = 0;
  private skip = true;
  private fade: CanvasGradient | null = null;

  clear(): void {
    this.length = 0;
    this.skip = true; // so the next run samples from its first step
  }

  resize(ctx: CanvasRenderingContext2D, v: View): void {
    this.fade = ctx.createLinearGradient(0, 0, BIRD_X * v.scale, 0);
    this.fade.addColorStop(0, 'rgba(255,178,140,0)');
    this.fade.addColorStop(1, 'rgba(255,214,186,0.62)');
  }

  /** Call once per physics step in flight. */
  track(scroll: number, birdY: number): void {
    this.skip = !this.skip;
    if (this.skip) return;
    this.head = (this.head + 1) % SAMPLES;
    this.ring[this.head * 2] = scroll;
    this.ring[this.head * 2 + 1] = birdY;
    this.length = Math.min(this.length + 1, SAMPLES);
  }

  draw(ctx: CanvasRenderingContext2D, v: View, scroll: number, birdY: number): void {
    if (this.length < 3) return;
    const { scale, offY } = v;
    ctx.beginPath();
    ctx.moveTo(BIRD_X * scale, offY + birdY * scale);
    for (let i = 0; i < this.length; i++) {
      const k = ((this.head - i + SAMPLES) % SAMPLES) * 2;
      ctx.lineTo((BIRD_X + this.ring[k]! - scroll) * scale, offY + this.ring[k + 1]! * scale);
    }
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.strokeStyle = this.fade!;
    for (const { alpha, width } of PASSES) {
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width * scale;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}
