interface Mote { x: number; y: number; vx: number; vy: number; life: number; ttl: number; r: number; color: string }

/** One puff: where it starts, how it drifts, and how far each mote strays. */
export interface Puff {
  count: number;
  x: number; y: number;
  vx: number; vy: number;
  spreadX: number; spreadY: number;
  ttl: number;
  r: number;
  color: string;
}

const POOL = 96;
const FALL = 260; // px/s²

/** Drifting specks of light. A fixed pool, so a burst never allocates mid-flight. */
export class Motes {
  private pool: Mote[] = Array.from({ length: POOL }, () => ({ x: 0, y: 0, vx: 0, vy: 0, life: 0, ttl: 1, r: 2, color: '' }));

  clear(): void {
    for (const m of this.pool) m.life = 0;
  }

  spawn({ count, x, y, vx, vy, spreadX, spreadY, ttl, r, color }: Puff): void {
    let left = count;
    for (const m of this.pool) {
      if (left === 0) break;
      if (m.life > 0) continue;
      m.x = x;
      m.y = y;
      m.vx = vx + (Math.random() - 0.5) * 2 * spreadX;
      m.vy = vy + (Math.random() - 0.5) * 2 * spreadY;
      m.ttl = m.life = ttl * (0.6 + Math.random() * 0.4);
      m.r = r * (0.6 + Math.random() * 0.8);
      m.color = color;
      left--;
    }
  }

  tick(dt: number): void {
    for (const m of this.pool) {
      if (m.life <= 0) continue;
      m.life -= dt;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.vy += FALL * dt;
      m.vx *= 1 - dt * 1.5;
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    for (const m of this.pool) {
      if (m.life <= 0) continue;
      ctx.globalAlpha = m.life / m.ttl;
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}
