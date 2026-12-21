import { adjacency, tileCenter } from '../../engine/hex';
import type { GameState } from '../../engine/types';
import { railNetwork } from '../../engine/world';
import { BUILDING_IDS } from '../../engine/data';
import { capitalChimneys, factoryCount } from './sprites';
import { seeded } from './palette';

type Ctx = CanvasRenderingContext2D;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  kind: 'rauch' | 'dampf' | 'blitz' | 'pulver';
}

interface Route {
  pts: Array<[number, number]>;
  cum: number[];
  length: number;
}

interface Train {
  route: number;
  speed: number;
  phase: number;
  color: string;
  emit: number;
  x: number;
  y: number;
  angle: number;
}

interface BattleFx {
  x: number;
  y: number;
  until: number;
  emit: number;
}

const MAX_PARTICLES = 600;

/** Alle laufenden Animationen der Karte (in Weltkoordinaten). */
export class MapEffects {
  private particles: Particle[] = [];
  private routes: Route[] = [];
  private trains: Train[] = [];
  private sig = '';
  private chimneys: Array<{ x: number; y: number; rate: number; acc: number }> = [];
  private battles: BattleFx[] = [];
  private clouds: Array<{ x: number; y: number; r: number; seed: number }> = [];
  private worldW = 1;
  private worldH = 1;

  constructor(private readonly cell: number) {}

  /** Baut Züge, Schornsteine und Wolken neu auf, wenn sich das Spiel verändert hat. */
  sync(s: GameState, worldW: number, worldH: number): void {
    let rails = 0;
    for (const t of s.tiles) if (t.rail) rails++;
    const sig = `${s.turn}:${rails}:${s.nations.map((n) => `${n.alive ? 1 : 0}${n.trains}${n.capitalTile}`).join(',')}`;
    if (sig === this.sig && this.worldW === worldW) return;
    this.sig = sig;
    this.worldW = worldW;
    this.worldH = worldH;
    this.routes = [];
    this.trains = [];
    this.chimneys = [];
    const adj = adjacency(s.width, s.height);
    const center = (t: number) => tileCenter(t % s.width, Math.floor(t / s.width), this.cell);
    for (const n of s.nations) {
      if (!n.alive) continue;
      // Strecken von der Hauptstadt zu den Endpunkten des Netzes
      const net = railNetwork(s, n.id);
      const parent = new Map<number, number>([[n.capitalTile, -1]]);
      const queue = [n.capitalTile];
      const children = new Map<number, number>();
      while (queue.length) {
        const cur = queue.shift()!;
        for (const nb of adj[cur]) {
          if (!net[nb] || parent.has(nb)) continue;
          parent.set(nb, cur);
          children.set(cur, (children.get(cur) ?? 0) + 1);
          queue.push(nb);
        }
      }
      const leaves = [...parent.keys()].filter((t) => t !== n.capitalTile && !children.has(t));
      const nationRoutes: number[] = [];
      for (const leaf of leaves) {
        const path: number[] = [];
        let cur: number | undefined = leaf;
        while (cur !== undefined && cur !== -1) {
          path.push(cur);
          cur = parent.get(cur);
        }
        if (path.length < 2) continue;
        path.reverse();
        const pts = path.map(center);
        const cum = [0];
        for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
        this.routes.push({ pts, cum, length: cum[cum.length - 1] });
        nationRoutes.push(this.routes.length - 1);
      }
      nationRoutes.sort((a, b) => this.routes[b].length - this.routes[a].length);
      const count = Math.min(n.trains, nationRoutes.length * 2, 6);
      for (let k = 0; k < count; k++) {
        this.trains.push({
          route: nationRoutes[k % nationRoutes.length],
          speed: 22 + seeded(n.id * 31 + k, 1) * 14,
          phase: seeded(n.id * 17 + k, 2) * 1000,
          color: n.color,
          emit: 0,
          x: 0,
          y: 0,
          angle: 0,
        });
      }
      // Fabrikschornsteine
      const levels = BUILDING_IDS.reduce((a, b) => a + n.buildings[b], 0);
      const [cx, cy] = center(n.capitalTile);
      for (const [x, y] of capitalChimneys(cx, cy, factoryCount(levels))) {
        this.chimneys.push({ x, y, rate: 1.2 + levels * 0.08, acc: seeded(n.id, 9) });
      }
    }
    if (this.clouds.length === 0) {
      for (let k = 0; k < 8; k++) {
        this.clouds.push({
          x: seeded(k, 40) * worldW,
          y: seeded(k, 41) * worldH,
          r: 60 + seeded(k, 42) * 70,
          seed: k,
        });
      }
    }
  }

  addBattles(s: GameState, now: number): void {
    for (const b of s.battles) {
      const p = s.provinces[b.province];
      const [x, y] = tileCenter(p.center % s.width, Math.floor(p.center / s.width), this.cell);
      this.battles.push({ x, y, until: now + 4.5, emit: 0 });
    }
  }

  private spawn(p: Particle): void {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    this.particles.push(p);
  }

  /** Fortschreiben um dt Sekunden. */
  step(now: number, dt: number): void {
    const clamped = Math.min(dt, 0.1);
    // Züge
    for (const tr of this.trains) {
      const r = this.routes[tr.route];
      if (!r || r.length <= 0) continue;
      const d = (now * tr.speed + tr.phase) % (2 * r.length);
      const pos = d < r.length ? d : 2 * r.length - d;
      let k = 1;
      while (k < r.cum.length - 1 && r.cum[k] < pos) k++;
      const a = r.pts[k - 1];
      const b = r.pts[k];
      const seg = r.cum[k] - r.cum[k - 1] || 1;
      const f = Math.max(0, Math.min(1, (pos - r.cum[k - 1]) / seg));
      tr.x = a[0] + (b[0] - a[0]) * f;
      tr.y = a[1] + (b[1] - a[1]) * f;
      tr.angle = Math.atan2(b[1] - a[1], b[0] - a[0]) + (d < r.length ? 0 : Math.PI);
      tr.emit += clamped;
      if (tr.emit > 0.16) {
        tr.emit = 0;
        this.spawn({
          x: tr.x + Math.cos(tr.angle) * 4,
          y: tr.y + Math.sin(tr.angle) * 4 - 4,
          vx: 3 + Math.random() * 3,
          vy: -9 - Math.random() * 4,
          age: 0,
          life: 1.6,
          size: 1.6,
          kind: 'dampf',
        });
      }
    }
    // Schornsteine
    for (const c of this.chimneys) {
      c.acc += clamped * c.rate;
      while (c.acc > 1) {
        c.acc -= 1;
        this.spawn({ x: c.x + Math.random() * 1.5, y: c.y, vx: 4 + Math.random() * 3, vy: -7 - Math.random() * 3, age: 0, life: 3.2, size: 1.8, kind: 'rauch' });
      }
    }
    // Schlachten
    this.battles = this.battles.filter((b) => b.until > now);
    for (const b of this.battles) {
      b.emit += clamped;
      while (b.emit > 0.07) {
        b.emit -= 0.07;
        const ox = (Math.random() - 0.5) * 40;
        const oy = (Math.random() - 0.5) * 24;
        if (Math.random() < 0.5) this.spawn({ x: b.x + ox, y: b.y + oy, vx: 0, vy: 0, age: 0, life: 0.4, size: 8, kind: 'blitz' });
        this.spawn({ x: b.x + ox, y: b.y + oy, vx: 3 + Math.random() * 5, vy: -4 - Math.random() * 5, age: 0, life: 3, size: 5, kind: 'pulver' });
      }
    }
    // Partikel
    for (const p of this.particles) {
      p.age += clamped;
      p.x += p.vx * clamped;
      p.y += p.vy * clamped;
      p.vy *= 0.985;
      p.size += clamped * (p.kind === 'blitz' ? 0 : p.kind === 'pulver' ? 5 : 3.2);
    }
    this.particles = this.particles.filter((p) => p.age < p.life);
    // Wolken
    for (const c of this.clouds) {
      c.x += clamped * 7;
      c.y += clamped * 1.5;
      if (c.x - c.r > this.worldW + 200) c.x = -c.r - 200;
      if (c.y - c.r > this.worldH + 120) c.y = -c.r - 120;
    }
  }

  get active(): boolean {
    return this.trains.length > 0 || this.chimneys.length > 0 || this.particles.length > 0 || this.battles.length > 0;
  }

  /** Wolkenschatten (unter den Truppen, über der Landschaft). */
  drawClouds(ctx: Ctx): void {
    for (const c of this.clouds) {
      for (let k = 0; k < 4; k++) {
        const ox = (seeded(c.seed, k) - 0.5) * c.r * 1.4;
        const oy = (seeded(c.seed, k + 5) - 0.5) * c.r * 0.5;
        const rr = c.r * (0.55 + seeded(c.seed, k + 9) * 0.45);
        const g = ctx.createRadialGradient(c.x + ox, c.y + oy, 0, c.x + ox, c.y + oy, rr);
        g.addColorStop(0, 'rgba(25,35,45,0.085)');
        g.addColorStop(1, 'rgba(25,35,45,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(c.x + ox, c.y + oy, rr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** Glitzern auf dem Wasser in den sichtbaren Feldern. */
  drawWater(ctx: Ctx, s: GameState, now: number, view: { x0: number; y0: number; x1: number; y1: number }): void {
    const cell = this.cell;
    const rowH = cell * 1.5;
    const colW = cell * Math.sqrt(3);
    const r0 = Math.max(0, Math.floor(view.y0 / rowH) - 1);
    const r1 = Math.min(s.height - 1, Math.ceil(view.y1 / rowH) + 1);
    const c0 = Math.max(0, Math.floor(view.x0 / colW) - 1);
    const c1 = Math.min(s.width - 1, Math.ceil(view.x1 / colW) + 1);
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.1;
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const i = row * s.width + col;
        if (s.tiles[i].terrain !== 'wasser') continue;
        const [cx, cy] = tileCenter(col, row, cell);
        for (let k = 0; k < 2; k++) {
          const ph = now * (0.6 + seeded(i, k) * 0.5) + seeded(i, k + 3) * 6.283;
          const a = 0.5 + 0.5 * Math.sin(ph);
          if (a < 0.25) continue;
          const x = cx + (seeded(i, k + 6) - 0.5) * cell * 1.3 + Math.sin(ph * 0.5) * 2;
          const y = cy + (seeded(i, k + 9) - 0.5) * cell * 1.1;
          ctx.strokeStyle = `rgba(235,245,250,${(a - 0.25) * 0.45})`;
          ctx.beginPath();
          ctx.moveTo(x - 3.5, y);
          ctx.quadraticCurveTo(x, y - 1.6, x + 3.5, y);
          ctx.stroke();
        }
      }
    }
  }

  /** Züge und Rauch. */
  drawTrainsAndSmoke(ctx: Ctx): void {
    for (const p of this.particles) {
      const t = p.age / p.life;
      if (p.kind === 'blitz') {
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 1.6);
        g.addColorStop(0, `rgba(255,240,180,${0.9 * (1 - t)})`);
        g.addColorStop(0.5, `rgba(255,150,40,${0.6 * (1 - t)})`);
        g.addColorStop(1, 'rgba(255,120,20,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 1.6, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      const base = p.kind === 'dampf' ? '235,235,230' : p.kind === 'pulver' ? '200,195,185' : '90,85,80';
      const a = (p.kind === 'rauch' ? 0.32 : p.kind === 'pulver' ? 0.5 : 0.55) * (1 - t);
      ctx.fillStyle = `rgba(${base},${a})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const tr of this.trains) {
      ctx.save();
      ctx.translate(tr.x, tr.y);
      ctx.rotate(tr.angle);
      // zwei Wagen hinter der Lok
      for (let k = 1; k <= 2; k++) {
        ctx.fillStyle = k === 1 ? '#7a5a3a' : '#6a4a2e';
        ctx.strokeStyle = '#1e160e';
        ctx.lineWidth = 0.6;
        ctx.fillRect(-k * 7 - 2.8, -2.2, 6, 4.4);
        ctx.strokeRect(-k * 7 - 2.8, -2.2, 6, 4.4);
      }
      ctx.fillStyle = '#2a3038';
      ctx.fillRect(-3, -2.6, 8, 5.2);
      ctx.strokeRect(-3, -2.6, 8, 5.2);
      ctx.fillStyle = tr.color;
      ctx.fillRect(-3, -2.6, 2.6, 5.2);
      ctx.fillStyle = '#b8342e';
      ctx.fillRect(4.6, -2, 1.2, 4);
      ctx.restore();
    }
  }
}
