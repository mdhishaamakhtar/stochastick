import type { GameState } from '../game/state.ts';
import type { Obstacle } from '../game/level.ts';
import {
  BIRD_X, OBSTACLE_HALF_W, OBSTACLE_SPACING, PHYS_DT, SCROLL_SPEED, FOG_NEAR, FOG_FAR, WORLD_H, GRAVITY,
} from '../game/constants.ts';
import { prefersReducedMotion } from '../lib/motion.ts';
import { renderFighter, type Fighter } from './fighters.ts';
import { Motes } from './motes.ts';
import { glowSprite, makeScenePaint, type ScenePaint } from './paint.ts';
import { CORAL, CORAL_RGB, CREAM, JADE, JADE_RGB, RIM } from './palette.ts';
import { traceTowers, type TowerLayer } from './skyline.ts';
import { Trail } from './trail.ts';
import type { View } from './view.ts';

const HEAD_W = 58; // fighter head width, world units
const SQUASH = 0.16; // seconds of squash and stretch after a flap
const FLASH = 0.32; // seconds of flash and shake after a crash
const PULSE = 0.45; // seconds a cleared candle stays lit

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const rgba = (r: number, g: number, b: number, a: number) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;

/** The Canvas 2D world: skyline, candle pillars, price line, fighter, ground. */
export class Scene {
  maxDpr = 2;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  // both set by resize(), which must run before the first draw
  private v!: View;
  private paint!: ScenePaint;

  private fighter: Fighter = 'bull';
  private sprite: HTMLCanvasElement | null = null;
  private heights: number[] = [];
  private glow = { jade: glowSprite(JADE_RGB, 0.75), coral: glowSprite(CORAL_RGB, 0.75), cream: glowSprite('255,236,220', 0.8) };
  private motes = new Motes();
  private trail = new Trail();
  private best = 0;
  private bestLabel: HTMLCanvasElement | null = null;

  // effect timers, counting down in seconds
  private flapT = 0;
  private flashT = 0;
  private shakeT = 0;
  private pulseT = 0;
  private pulseAt = -1;
  /** the idle bob's strength, eased out so the first flap doesn't jump */
  private bob = 1;
  private fall: { y: number; vy: number; rot: number; vr: number } | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
  }

  resize(v: View): void {
    this.v = v;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    this.canvas.width = Math.round(v.w * this.dpr);
    this.canvas.height = Math.round(v.h * this.dpr);
    this.paint = makeScenePaint(this.ctx, v);
    this.trail.resize(this.ctx, v);
    this.sprite = null;
    this.bestLabel = null;
  }

  setFighter(f: Fighter): void {
    this.fighter = f;
    this.sprite = null;
  }

  /** The distant skyline is the level's own price history. */
  setLevel(obstacles: Obstacle[]): void {
    const closes = obstacles.map((o) => o.candle.c);
    const lo = Math.min(...closes), hi = Math.max(...closes);
    this.heights = closes.map((c) => (hi > lo ? (c - lo) / (hi - lo) : 0.5));
  }

  /** Mark where the chart's best run ended (0 hides it). */
  setBest(best: number): void {
    if (best !== this.best) this.bestLabel = null;
    this.best = best;
  }

  reset(): void {
    this.fall = null;
    this.flashT = this.shakeT = this.pulseT = 0;
    this.bob = 1;
    this.trail.clear();
    this.motes.clear();
  }

  tick(dt: number): void {
    this.flapT = Math.max(0, this.flapT - dt);
    this.flashT = Math.max(0, this.flashT - dt);
    this.shakeT = Math.max(0, this.shakeT - dt);
    this.pulseT = Math.max(0, this.pulseT - dt);
    this.motes.tick(dt);
    const f = this.fall;
    if (!f) return;
    f.vy = Math.min(f.vy + GRAVITY * 0.9 * dt, 1400);
    f.y += f.vy * dt;
    f.rot += f.vr * dt;
    const floor = WORLD_H - 22;
    if (f.y > floor) { // bounce, losing most of the energy
      f.y = floor;
      f.vy *= -0.28;
      f.vr *= 0.5;
      if (Math.abs(f.vy) < 60) f.vy = 0;
    }
  }

  /** Remember where the fighter is; called once per physics step in flight. */
  track(scroll: number, birdY: number): void {
    this.bob *= 1 - PHYS_DT * 14;
    this.trail.track(scroll, birdY);
  }

  /** A candle was cleared: its ends light up as it slides past. */
  onPass(index: number): void {
    this.pulseT = PULSE;
    this.pulseAt = index;
  }

  onFlap(birdY: number): void {
    this.flapT = SQUASH;
    const { scale: s, offY } = this.v;
    this.motes.spawn({
      count: 3, x: (BIRD_X - 22) * s, y: offY + (birdY + 10) * s,
      vx: -70 * s, vy: 30 * s, spreadX: 40 * s, spreadY: 50 * s, ttl: 0.5, r: 1.6 * s + 0.6, color: CREAM,
    });
  }

  onDeath(birdY: number, rot: number): void {
    const still = prefersReducedMotion();
    this.fall = { y: birdY, vy: -380, rot, vr: still ? 0 : 7 };
    if (still) return; // no shake, flash or burst: the drop and the card carry it
    this.flashT = this.shakeT = FLASH;
    const { scale: s, offY } = this.v;
    const burst = (count: number, spread: number, ttl: number, r: number, color: string) => this.motes.spawn({
      count, x: BIRD_X * s, y: offY + birdY * s,
      vx: 0, vy: -60 * s, spreadX: spread * s, spreadY: spread * s, ttl, r: r * s + 0.6, color,
    });
    burst(12, 220, 0.9, 2.4, CREAM);
    burst(8, 200, 0.8, 2.2, CORAL);
    burst(6, 180, 0.7, 2, JADE);
  }

  draw(g: GameState, alpha: number, time: number, sun: number): void {
    const { ctx, v } = this;
    const s = v.scale;
    // physics runs at 120 Hz: draw where things are now, between two steps
    const ahead = g.phase === 'playing' ? alpha * PHYS_DT : 0;
    const scroll = g.scrollX + SCROLL_SPEED * ahead;
    const birdY = g.bird.y + g.bird.vy * ahead;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, v.w, v.h);
    if (this.shakeT > 0) {
      // a decaying swing, not noise: it reads as a blow at any frame rate
      const k = this.shakeT / FLASH, a = k * k * 9 * Math.max(0.6, s);
      ctx.translate(Math.sin(this.shakeT * 92) * a, Math.cos(this.shakeT * 71) * a * 0.7);
    }

    this.drawSkyline(scroll, sun);
    this.drawBest(g.obstacles, scroll);
    this.drawObstacles(g, scroll, sun);
    this.drawPriceLine(g, scroll);
    if (!this.fall) this.trail.draw(ctx, v, scroll, birdY);
    this.motes.draw(ctx);
    this.drawFighter(g, birdY, time);
    this.drawGround(sun);

    if (this.flashT > 0) {
      ctx.fillStyle = `rgba(255,232,214,${(this.flashT / FLASH) * 0.35})`;
      ctx.fillRect(-20, -20, v.w + 40, v.h + 40);
    }
  }

  private drawSkyline(scroll: number, sun: number): void {
    const { ctx, v, heights, paint } = this;
    const { scale: s, ground, w } = v;
    if (!heights.length) return;
    const towers = (parallax: number, color: string, layer: TowerLayer) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      traceTowers(ctx, heights, layer, { width: w, ground, unit: s, shift: scroll * s * parallax });
      ctx.fill();
    };
    const fog = (fill: CanvasGradient, top: number, bottom: number, alpha: number) => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fill;
      ctx.fillRect(0, top, w, bottom - top);
      ctx.globalAlpha = 1;
    };
    const far = rgba(lerp(126, 172, sun), lerp(50, 72, sun), lerp(104, 122, sun), 0.6);
    const near = rgba(lerp(66, 94, sun), lerp(26, 35, sun), lerp(70, 87, sun), 1);
    towers(0.14, far, { spacing: 22 * s + 6, width: 11 * s + 2, base: 70, amp: 230, stride: 2, seed: 0 });
    fog(paint.farFog, ground - 300 * s, ground - 30 * s, 0.24 + 0.1 * sun);
    towers(0.34, near, { spacing: 46 * s + 10, width: 22 * s + 3, base: 30, amp: 150, stride: 3, seed: 7 });
    fog(paint.nearFog, ground - 150 * s, ground, 0.3 + 0.12 * sun);
  }

  private drawObstacles(g: GameState, scroll: number, sun: number): void {
    const { obstacles } = g;
    const { ctx, v, paint } = this;
    const s = v.scale;
    const w = OBSTACLE_HALF_W * 2 * s;
    const rimColor = `rgba(255,178,140,${0.5 + 0.35 * sun})`;
    const top = -v.offY / s - 40; // world y of the screen top (with shake margin)
    // only the last couple passed can still be on screen; a chart has thousands
    for (let i = Math.max(0, g.nextObstacle - 2); i < obstacles.length; i++) {
      const ob = obstacles[i]!;
      const wx = ob.x - scroll;
      if (wx < -OBSTACLE_HALF_W * 2) continue;
      if (wx > FOG_FAR + OBSTACLE_HALF_W) break;
      const fade = 1 - smooth(FOG_NEAR, FOG_FAR, wx);
      if (fade <= 0) continue;
      ctx.globalAlpha = fade;

      const x0 = (wx - OBSTACLE_HALF_W) * s;
      const topEnd = v.offY + (ob.gapCenter - ob.gapHalf) * s;
      const botStart = v.offY + (ob.gapCenter + ob.gapHalf) * s;
      const r = 5 * s;
      const yTop = v.offY + top * s;
      // Light comes from the sun's side. Crossfade across a band around the
      // sun so the bright edge glides from one side to the other as a pillar
      // passes, instead of flipping in a single frame.
      const toSun = (v.sunX - (x0 + w / 2)) / (v.sunR * 2.5); // >0: sun is to the right
      const right = clamp01(0.5 + toSun * 0.5);
      ctx.save();
      ctx.translate(x0, 0);
      ctx.beginPath();
      ctx.roundRect(0, yTop, w, topEnd - yTop, paint.topRadii);
      ctx.roundRect(0, botStart, w, v.ground - botStart + 2, paint.bottomRadii);
      // most pillars are fully lit from one side, so most need only one fill
      if (right < 1) { ctx.fillStyle = paint.pillarLitLeft; ctx.fill(); }
      if (right > 0) { ctx.globalAlpha = fade * right; ctx.fillStyle = paint.pillarLitRight; ctx.fill(); }
      ctx.restore();

      const rw = Math.max(1.25, 1.6 * s);
      ctx.fillStyle = rimColor;
      for (let side = 0; side < 2; side++) {
        const a = side ? 1 - right : right;
        if (a <= 0.01) continue;
        const edge = side ? x0 : x0 + w - rw;
        ctx.globalAlpha = fade * a;
        ctx.fillRect(edge, yTop, rw, topEnd - yTop - r);
        ctx.fillRect(edge, botStart + r, rw, v.ground - botStart - r);
      }
      ctx.globalAlpha = fade;

      this.drawCandle(ob, x0, w, topEnd, botStart);
      if (this.pulseT > 0 && ob.index === this.pulseAt) this.drawPulse(x0, w, topEnd, botStart);
      ctx.globalAlpha = 1;
    }
  }

  private drawPulse(x0: number, w: number, topEnd: number, botStart: number): void {
    const { ctx, v } = this;
    const t = this.pulseT / PULSE; // 1 → 0
    const gw = w * (2.6 - t * 0.6), gh = 58 * v.scale;
    const x = x0 + w / 2 - gw / 2;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = t * t * 0.9;
    ctx.drawImage(this.glow.cream, x, topEnd - gh / 2, gw, gh);
    ctx.drawImage(this.glow.cream, x, botStart - gh / 2, gw, gh);
    ctx.globalCompositeOperation = 'source-over';
  }

  /** A line of light across the sky where your best run on this chart ended. */
  private drawBest(obstacles: Obstacle[], scroll: number): void {
    const ob = this.best > 0 ? obstacles[this.best] : undefined;
    if (!ob) return;
    const { ctx, v } = this;
    const wx = ob.x - OBSTACLE_SPACING / 2 - scroll;
    if (wx < -80 || wx > FOG_FAR) return;
    if (!this.bestLabel) this.bestLabel = this.makeBestLabel();
    const label = this.bestLabel;
    const lw = label.width / this.dpr, lh = label.height / this.dpr;
    const x = wx * v.scale;
    // above the horizon, and clear of the chart strip on wide screens
    const y = Math.min(v.ground - 12, v.bottom - 116) - lh;
    ctx.globalAlpha = 1 - smooth(FOG_NEAR, FOG_FAR, wx);
    ctx.fillStyle = 'rgba(255,190,156,0.4)';
    ctx.fillRect(x - 0.75, 0, 1.5, y - 6);
    ctx.drawImage(label, x - lw / 2, y, lw, lh);
    ctx.globalAlpha = 1;
  }

  private makeBestLabel(): HTMLCanvasElement {
    const text = `BEST ${this.best}`, h = 24, font = '600 11.5px "Azeret Mono", monospace';
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d')!;
    ctx.font = font;
    const w = Math.ceil(ctx.measureText(text).width) + 20;
    c.width = Math.round(w * this.dpr);
    c.height = Math.round(h * this.dpr);
    ctx.scale(this.dpr, this.dpr);
    ctx.fillStyle = 'rgba(28,12,40,0.82)';
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, h / 2);
    ctx.fill();
    ctx.font = font; // resizing the canvas cleared it
    ctx.fillStyle = RIM;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + 1);
    return c;
  }

  /** The gap-facing ends carry the real candle: body length from |close − open|,
   *  wick from the true high and low, tinted by direction. */
  private drawCandle(ob: Obstacle, x0: number, w: number, topEnd: number, botStart: number): void {
    const { ctx, v } = this;
    const s = v.scale;
    const { o, h, l, c } = ob.candle;
    const range = Math.max(h - l, 1e-9);
    const body = Math.abs(c - o) / range;
    const upper = (h - Math.max(o, c)) / range;
    const lower = (Math.min(o, c) - l) / range;
    const bandGrad = ob.bull ? this.paint.bandUp : this.paint.bandDown;
    const solid = ob.bull ? JADE : CORAL;
    const band = (10 + 64 * body) * s;
    const cap = Math.max(3, 4.5 * s);
    const maxWick = ob.gapHalf * 0.5 * s;
    const cx = x0 + w / 2;
    const ww = Math.max(2, 3 * s);
    const glow = ob.bull ? this.glow.jade : this.glow.coral;
    const gs = 34 * s;

    // top pillar's end: body band rising away from the gap, lower wick hanging into it
    // the band gradient runs 0→1, so scale it to this candle's body length
    ctx.save();
    ctx.translate(x0, topEnd);
    ctx.scale(1, -band);
    ctx.fillStyle = bandGrad;
    ctx.fillRect(0, 0, w, 1);
    ctx.restore();
    ctx.fillStyle = solid;
    ctx.fillRect(x0, topEnd - cap, w, cap);
    const lw = lower * maxWick;
    if (lw > 1) {
      ctx.fillRect(cx - ww / 2, topEnd, ww, lw);
      ctx.drawImage(glow, cx - gs / 2, topEnd + lw - gs / 2, gs, gs);
    }

    // bottom pillar's end
    ctx.save();
    ctx.translate(x0, botStart);
    ctx.scale(1, band);
    ctx.fillStyle = bandGrad;
    ctx.fillRect(0, 0, w, 1);
    ctx.restore();
    ctx.fillStyle = solid;
    ctx.fillRect(x0, botStart, w, cap);
    const uw = upper * maxWick;
    if (uw > 1) {
      ctx.fillRect(cx - ww / 2, botStart - uw, ww, uw);
      ctx.drawImage(glow, cx - gs / 2, botStart - uw - gs / 2, gs, gs);
    }
  }

  /** The close-to-close line threading every gap: the chart you are flying. */
  private drawPriceLine(g: GameState, scroll: number): void {
    const { ctx, v } = this;
    const s = v.scale;
    const birdX = BIRD_X * s;
    const first = Math.max(0, g.nextObstacle - 8);
    let end = first;
    while (end < g.obstacles.length && g.obstacles[end]!.x - scroll <= FOG_FAR) end++;
    if (end - first < 2) return;
    const trace = () => {
      ctx.beginPath();
      for (let i = first; i < end; i++) {
        const ob = g.obstacles[i]!;
        const x = (ob.x - scroll) * s, y = v.offY + ob.gapCenter * s;
        if (i === first) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
    };

    ctx.save();
    ctx.lineWidth = Math.max(1, 1.4 * s);
    ctx.lineJoin = 'round';
    ctx.setLineDash([2 * s + 1, 6 * s + 2]);
    ctx.strokeStyle = 'rgba(255,243,230,0.32)';
    trace();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.rect(-10, 0, birdX + 10, v.h);
    ctx.clip();
    ctx.lineWidth = Math.max(1.25, 1.8 * s);
    ctx.strokeStyle = 'rgba(255,243,230,0.85)';
    trace();
    ctx.stroke();
    ctx.restore();

    const r = Math.max(1.6, 2.4 * s);
    for (let i = first; i < end; i++) {
      const ob = g.obstacles[i]!;
      const x = (ob.x - scroll) * s, y = v.offY + ob.gapCenter * s;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      if (x < birdX) { ctx.fillStyle = CREAM; ctx.fill(); }
      else { ctx.strokeStyle = 'rgba(255,243,230,0.45)'; ctx.lineWidth = 1; ctx.stroke(); }
    }
  }

  private drawFighter(g: GameState, birdY: number, time: number): void {
    const { ctx, v } = this;
    const s = v.scale;
    const headPx = HEAD_W * s;
    if (!this.sprite) this.sprite = renderFighter(this.fighter, headPx * this.dpr);
    const sp = this.sprite;
    const sw = (headPx * 136) / 128, sh = sw; // sprite carries a 4-unit rim pad per side

    const y = this.fall ? this.fall.y : birdY + Math.sin(time * 3) * 7 * this.bob;
    const rot = this.fall ? this.fall.rot : g.bird.rot * 0.55;
    const x = BIRD_X * s;
    const py = v.offY + y * s;

    if (!this.fall && g.phase === 'playing' && g.bird.vy < 0) {
      ctx.strokeStyle = 'rgba(255,243,230,0.45)';
      ctx.lineWidth = Math.max(1, 1.4 * s);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x - 30 * s, py - 4 * s); ctx.lineTo(x - 50 * s, py - 1 * s);
      ctx.moveTo(x - 32 * s, py + 9 * s); ctx.lineTo(x - 56 * s, py + 12 * s);
      ctx.stroke();
    }

    const sq = this.flapT / SQUASH;
    ctx.save();
    ctx.translate(x, py);
    ctx.rotate(rot);
    ctx.scale(1 - sq * 0.08, 1 + sq * 0.1);
    ctx.drawImage(sp, -sw / 2, -sh / 2, sw, sh);
    ctx.restore();
  }

  private drawGround(sun: number): void {
    const { ctx, v } = this;
    if (v.ground >= v.h - 0.5) return;
    ctx.fillStyle = this.paint.ground;
    ctx.fillRect(-20, v.ground, v.w + 40, v.h - v.ground + 20);
    ctx.globalAlpha = 0.16 + 0.12 * sun;
    ctx.fillStyle = this.paint.groundGlow;
    ctx.fillRect(-20, v.ground, v.w + 40, v.h - v.ground + 20);
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgba(255,178,140,${0.28 + 0.2 * sun})`;
    ctx.fillRect(0, v.ground, v.w, 1);
  }
}
