import { loadCandles, preloadCandles } from '../data/load.ts';
import type { StockMeta, Timeframe } from '../data/manifest.ts';
import type { Candle } from '../data/types.ts';
import { PHYS_DT } from '../game/constants.ts';
import { buildLevel, type Obstacle } from '../game/level.ts';
import { createGame, stepGame, tapGame, type GameState } from '../game/state.ts';
import { startLoop } from '../game/loop.ts';
import { shouldFlap } from '../game/autopilot.ts';
import * as audio from '../game/audio.ts';
import { Sky, skyTop } from '../render/sky.ts';
import { Scene } from '../render/scene.ts';
import { computeView, sunY, type View } from '../render/view.ts';
import type { Fighter } from '../render/fighters.ts';
import { app } from './app.svelte.ts';
import { downsample, fmtDate } from './format.ts';
import { onReducedMotionChange, prefersReducedMotion } from './motion.ts';
import { FpsMeter } from './fps.ts';
import { QualityGovernor } from './quality.ts';
import { stageBleed } from './stage.ts';
import { getBest, setBest } from './storage.ts';

const DEMO_SYMBOL = 'NIFTY50';
const DEMO_TF: Timeframe = '1d';
const HIT_STOP = 0.07; // seconds the world freezes on impact

/**
 * Owns the canvases and the clock. In demo mode an autopilot flies a random
 * stretch of NIFTY 50 behind the landing page and picker; in play mode the
 * player flies the chosen chart. Writes what the UI needs into `app`.
 */
export class Engine {
  private stage: HTMLElement; // any full-stage layer, for measuring
  private sky: Sky;
  private scene: Scene;
  private view!: View;
  private game: GameState | null = null;
  private level: Obstacle[] = [];
  private candles: Candle[] = [];
  private mode: 'demo' | 'play' = 'demo';
  private demoCandles: Candle[] = [];
  private demoRestart = 0;
  private flapCooldown = 0;
  private deathTimer = 0;
  private time = 0;
  private sun = 0.55;
  private backdrop = '';
  private suspended = false;
  /** reduced motion: the demo is a still frame, so the clock stays stopped */
  private demoHeld = false;
  /** the picker sheet hides the demo, so nothing needs drawing behind it */
  private covered = false;
  private capped = false;
  /** seconds left of the freeze on impact */
  private hold = 0;
  private governor = new QualityGovernor((tier) => {
    this.scene.maxDpr = tier.scene;
    this.sky.maxDpr = tier.sky;
    document.documentElement.classList.toggle('low-gpu', !tier.frost);
    this.resize();
  });
  private meter = new URLSearchParams(location.search).has('fps') ? new FpsMeter() : null;
  private skyDue = false;
  private loop: ReturnType<typeof startLoop>;
  private shownCandle = -1;

  constructor(skyCanvas: HTMLCanvasElement, sceneCanvas: HTMLCanvasElement) {
    this.stage = skyCanvas;
    this.sky = new Sky(skyCanvas);
    this.scene = new Scene(sceneCanvas);
    this.scene.setFighter(app.fighter);
    preloadCandles(DEMO_SYMBOL, DEMO_TF); // alongside the manifest, not after it
    this.resize();
    // Watch the canvas, not the window: iOS settles the real height a moment
    // after launch. This also runs at most once per frame, before it is painted.
    new ResizeObserver(() => this.resize()).observe(skyCanvas);
    this.loop = startLoop(
      (dt) => this.update(dt),
      (alpha) => this.render(alpha, (this.skyDue = !this.skyDue)),
      (delta) => this.watchFrames(delta),
    );
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.pause();
        this.loop.setPaused(true);
      } else if (!this.suspended) {
        this.loop.setPaused(this.demoHeld || this.covered);
      } else {
        this.render(0);
      }
    });
    window.addEventListener('blur', () => this.pause());
    onReducedMotionChange(() => {
      if (this.mode === 'demo' && this.demoCandles.length) void this.startDemo();
    });
  }

  resize(): void {
    const { clientWidth, clientHeight } = this.stage;
    const bleed = stageBleed();
    this.view = computeView(clientWidth, clientHeight - bleed.top - bleed.bottom, bleed);
    this.sky.resize(this.view.w, this.view.h);
    this.scene.resize(this.view);
    this.render(0);
  }

  /** Freeze a live run; the next tap resumes it. */
  pause(): void {
    if (this.mode !== 'play' || this.game?.phase !== 'playing' || this.suspended) return;
    this.suspended = true;
    this.loop.setPaused(true);
    app.paused = true; // shows the "tap to fly" prompt; the run is still live
  }

  /** Stop drawing behind the sheet where it fills the screen (it floats on wide ones). */
  setCovered(on: boolean): void {
    const covered = on && window.innerWidth < 720;
    if (this.mode !== 'demo' || covered === this.covered) return;
    this.covered = covered;
    if (covered) this.render(0);
    this.loop.setPaused(covered || this.demoHeld);
  }

  private capFrames(on: boolean): void {
    this.capped = on;
    this.loop.setMaxFps(on ? 30 : 0);
  }

  /** False holds the frame: nothing updates and nothing is drawn. */
  private watchFrames(delta: number): boolean {
    const ms = delta * 1000;
    this.meter?.sample(ms, this.governor.level);
    return this.capped || this.governor.sample(ms, this.mode === 'demo');
  }

  setFighter(f: Fighter): void {
    this.scene.setFighter(f);
    if (this.demoHeld) this.render(0);
  }

  // ---- demo ---------------------------------------------------------------

  async startDemo(): Promise<void> {
    this.mode = 'demo';
    if (!this.demoCandles.length) {
      const candles = await loadCandles(DEMO_SYMBOL, DEMO_TF);
      if (this.mode !== 'demo') return; // a real game started while this loaded
      this.demoCandles = candles;
    }
    this.suspended = false;
    app.paused = false;
    this.hold = 0;
    this.scene.setBest(0);
    this.demoHeld = prefersReducedMotion();
    this.capFrames(false);
    this.loop.setPaused(this.demoHeld || this.covered);
    const n = this.demoCandles.length;
    const start = Math.floor(Math.random() * Math.max(1, n - 260));
    this.useLevel(this.demoCandles.slice(start));
    this.game = createGame(this.level);
    tapGame(this.game);
    app.demo.name = app.manifest?.stocks.find((s) => s.symbol === DEMO_SYMBOL)?.name ?? 'NIFTY 50';
    this.shownCandle = -1;
    if (this.demoHeld) this.holdDemo();
    else if (this.covered) this.render(0);
  }

  /** Fly a few seconds unseen so candles fill the frame, then show that one frame. */
  private holdDemo(): void {
    for (let i = 0; i < 480 && this.game?.phase === 'playing'; i++) this.update(PHYS_DT);
    this.render(0);
  }

  // ---- play ---------------------------------------------------------------

  play(stock: StockMeta, tf: Timeframe, candles: Candle[]): void {
    this.candles = candles;
    app.stock = stock;
    app.tf = tf;
    app.chart = downsample(candles.map((c) => c.c), 180);
    this.resumePlay();
  }

  /** Re-enter the last loaded chart (also used by the browser's Forward button). */
  resumePlay(): boolean {
    if (!this.candles.length) return false;
    this.mode = 'play';
    this.useLevel(this.candles);
    this.restart();
    return true;
  }

  restart(): void {
    if (this.mode !== 'play') return;
    this.game = createGame(this.level);
    this.scene.reset();
    this.hold = 0;
    this.suspended = false;
    this.demoHeld = false;
    this.covered = false;
    this.capFrames(false);
    app.paused = false;
    this.loop.setPaused(false);
    this.deathTimer = 0;
    this.shownCandle = -1;
    app.death = null;
    app.phase = 'ready';
    app.score = 0;
    app.best = app.stock ? getBest(app.stock.symbol, app.tf) : 0;
    app.record = false;
    this.scene.setBest(app.best);
    this.syncCandle(0);
    audio.sfxStart();
  }

  tap(): void {
    const g = this.game;
    if (this.mode !== 'play' || !g || g.phase === 'dead') return;
    audio.unlock();
    if (this.suspended) {
      this.suspended = false;
      app.paused = false;
      this.loop.setPaused(false);
    }
    tapGame(g);
    app.phase = g.phase;
    this.scene.onFlap(g.bird.y);
    audio.sfxFlap();
  }

  private useLevel(candles: Candle[]): void {
    this.level = buildLevel(candles);
    this.scene.setLevel(this.level);
    this.scene.reset();
  }

  // ---- loop ---------------------------------------------------------------

  private update(dt: number): void {
    if (this.hold > 0) { this.hold -= dt; return; }
    this.time += dt;
    this.scene.tick(dt);
    const g = this.game;
    if (!g) return;
    if (this.mode === 'demo') this.flyDemo(g, dt);

    const wasPlaying = g.phase === 'playing';
    stepGame(g, dt);
    if (g.phase === 'playing') this.scene.track(g.scrollX, g.bird.y);
    const ob = g.obstacles[Math.min(g.nextObstacle, g.obstacles.length - 1)];
    if (ob) this.sun += (0.12 + 0.82 * ob.norm - this.sun) * Math.min(1, dt * 0.9);

    const died = wasPlaying && g.phase === 'dead';
    if (died && g.deadAt) this.scene.onDeath(g.bird.y, g.bird.rot);
    if (this.mode === 'demo') this.updateDemo(g, dt, died);
    else this.updatePlay(g, dt, died);
  }

  private flyDemo(g: GameState, dt: number): void {
    this.flapCooldown -= dt;
    if (g.phase !== 'playing' || this.flapCooldown > 0 || !shouldFlap(g)) return;
    tapGame(g);
    this.scene.onFlap(g.bird.y);
    this.flapCooldown = 0.16;
  }

  private updateDemo(g: GameState, dt: number, died: boolean): void {
    if (g.nextObstacle !== this.shownCandle) {
      if (this.shownCandle >= 0) this.scene.onPass(g.nextObstacle - 1);
      this.shownCandle = g.nextObstacle;
      const c = g.obstacles[g.nextObstacle]?.candle;
      if (c) Object.assign(app.demo, { date: fmtDate(c.t, DEMO_TF), price: c.c, up: c.c >= c.o });
    }
    if (died) this.demoRestart = 1.4;
    if (g.phase !== 'dead') return;
    this.demoRestart -= dt;
    if (this.demoRestart <= 0) void this.startDemo();
  }

  private updatePlay(g: GameState, dt: number, died: boolean): void {
    if (died) {
      app.phase = 'dead';
      this.deathTimer = 0.75;
      // no obstacle means the whole chart was flown: that is a win, not a crash
      if (g.deadAt) {
        audio.sfxDeath();
        if (!prefersReducedMotion()) this.hold = HIT_STOP;
      }
    }
    if (g.score !== app.score) this.onScore(g);
    if (g.nextObstacle !== this.shownCandle) this.syncCandle(g.nextObstacle);
    if (this.deathTimer > 0) {
      this.deathTimer -= dt;
      if (this.deathTimer <= 0) this.finish(g);
    }
  }

  private onScore(g: GameState): void {
    app.score = g.score;
    if (g.phase !== 'playing') return;
    this.scene.onPass(g.nextObstacle - 1);
    if (app.best > 0 && g.score === app.best + 1) {
      app.record = true;
      audio.sfxBest();
    } else audio.sfxScore(g.score);
  }

  private syncCandle(i: number): void {
    const g = this.game;
    if (!g) return;
    this.shownCandle = i;
    const ob = g.obstacles[Math.min(i, g.obstacles.length - 1)];
    if (!ob) return;
    app.date = fmtDate(ob.candle.t, app.tf);
    app.price = ob.candle.c;
    app.up = ob.bull;
    app.progress = Math.min(1, i / Math.max(1, g.obstacles.length - 1));
  }

  private finish(g: GameState): void {
    const stock = app.stock;
    if (!stock) return;
    const prevBest = getBest(stock.symbol, app.tf);
    setBest(stock.symbol, app.tf, g.score);
    const survivedAll = g.deadAt === null;
    const end = g.deadAt ?? g.obstacles.at(-1)!;
    const first = g.obstacles[0]!;
    const isNewBest = g.score > prevBest && g.score > 0;
    if ((isNewBest && !app.record) || survivedAll) audio.sfxBest(); // a beaten best already rang mid-run
    app.best = Math.max(prevBest, g.score);
    app.date = fmtDate(end.candle.t, app.tf);
    app.price = end.candle.c;
    app.up = end.bull;
    // Frame the run, not the whole history: what you flew, plus a glimpse of
    // what came next, so even a short run reads as a line on the card.
    const shown = Math.min(this.candles.length, end.index + Math.max(12, Math.round(end.index * 0.5)) + 1);
    const chart = downsample(this.candles.slice(0, shown).map((c) => c.c), 140);
    const noRun = g.score === 0 && !survivedAll;
    app.death = {
      title: survivedAll ? 'You flew the whole chart' : noRun ? 'Rekt at the opening bell' : `Rekt on ${fmtDate(end.candle.t, app.tf)}`,
      noRun,
      score: g.score,
      best: app.best,
      isNewBest,
      survivedAll,
      date: fmtDate(end.candle.t, app.tf),
      price: end.candle.c,
      startDate: fmtDate(first.candle.t, app.tf),
      startPrice: first.candle.c,
      changePct: (end.candle.c / first.candle.c - 1) * 100,
      chart,
      at: end.index / Math.max(1, shown - 1),
      up: end.candle.c >= first.candle.c,
      shownAt: performance.now(),
    };
    this.capFrames(true); // only the sky moves behind the card
  }

  /** The sky drifts too slowly to show the difference, so it renders every other frame. */
  private render(alpha: number, drawSky = true): void {
    const g = this.game;
    const v = this.view;
    const drift = g ? g.scrollX * 0.00012 : 0;
    // ambient motion only: stars, clouds and the idle bob hold still
    const time = prefersReducedMotion() ? 0 : this.time;
    if (drawSky) this.sky.render(time, this.sun, v.ground, drift, v.sunX, sunY(v, this.sun), v.sunR);
    if (g) this.scene.draw(g, alpha, time, this.sun);
    this.matchBackdrop();
  }

  /** iOS tints its status bar strip with the page's background, so keep that
   *  the colour of the sky behind it and the strip disappears. */
  private matchBackdrop(): void {
    const color = skyTop(this.sun);
    if (color === this.backdrop) return;
    this.backdrop = color;
    document.body.style.backgroundColor = color;
  }
}
