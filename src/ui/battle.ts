/**
 * Bildschirm für taktische Schlachten: Schlachtfeld, Steuerung, Animationen und Ergebnis.
 */
import { SQRT3 } from '../engine/hex';
import {
  attackTargets,
  attackUnit,
  aiTakeTurn,
  autoResolve,
  battleOutcome,
  distance,
  endSideTurn,
  estimateAttack,
  FIELD,
  findUnit,
  MAX_HP,
  moveUnit,
  pathTo,
  reachable,
  ROUND_LIMIT,
  sideUnits,
  TACTICS,
  unitAt,
  unitRange,
  withdraw,
  type BattleEvent,
  type BattleOutcome,
  type BattleUnit,
  type Side,
  type TacticalBattle,
} from '../engine/tactical';
import type { UnitType, Units } from '../engine/types';
import { audio } from './audio';
import { clear, fmt1, h, raw } from './dom';
import { unitIcon } from './icons';
import { confirmDialog, showModal } from './modal';
import { drawRegiment, fieldPixelSize, hexAtPixel, hexCenter, hexPath, renderFieldLayer, type FieldGeometry } from './render/battlefield';
import type { Season } from './render/palette';

export interface BattleViewOptions {
  battle: TacticalBattle;
  season: Season;
  animations: boolean;
  onFinish: (outcome: BattleOutcome) => void;
}

interface Disp {
  id: number;
  side: Side;
  type: UnitType;
  /** Position in Feldkoordinaten (Sechseckradius 1) */
  x: number;
  y: number;
  hp: number;
  alpha: number;
  gone: boolean;
}

interface Anim {
  t0: number;
  dur: number;
  update: (p: number) => void;
  done?: () => void;
}

interface Fx {
  kind: 'smoke' | 'flash' | 'text' | 'ball' | 'burst' | 'dust';
  t0: number;
  dur: number;
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  text?: string;
  color?: string;
  r?: number;
}

const TYPE_LABEL: Record<UnitType, string> = { inf: 'Infanterie', kav: 'Kavallerie', art: 'Artillerie' };

function norm(w: number, x: number): [number, number] {
  const col = x % w;
  const row = Math.floor(x / w);
  return [SQRT3 * (col + 0.5 * (row & 1)) + SQRT3 / 2, 1.5 * row + 1];
}

export function openBattle(opts: BattleViewOptions): void {
  new BattleView(opts);
}

class BattleView {
  private b: TacticalBattle;
  private human: Side | null;
  private root: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private side: HTMLElement;
  private head: HTMLElement;
  private infoBox: HTMLElement;
  private hoverBox: HTMLElement;
  private logBox: HTMLElement;
  private forcesBox: HTMLElement;
  private actions: HTMLElement;
  private layer: { canvas: HTMLCanvasElement; g: FieldGeometry; key: string } | null = null;
  private screen: FieldGeometry = { size: 30, ox: 0, oy: 0 };
  private disp = new Map<number, Disp>();
  private queue: BattleEvent[] = [];
  private anim: Anim | null = null;
  private fx: Fx[] = [];
  private selected: number | null = null;
  private hover = -1;
  private banner: { text: string; until: number } | null = null;
  private raf = 0;
  private finished = false;
  private resultShown = false;
  private speed = 1;
  /** Seite und Runde, die gerade dargestellt werden (Animationen hinken der Logik nach) */
  private shownSide: Side = 0;
  private shownRound = 1;
  /** Anzahl der bereits sichtbaren Berichtszeilen */
  private logShown = 0;
  private readonly onKeyBound = (e: KeyboardEvent) => this.onKey(e);
  private readonly onResizeBound = () => this.resize();

  constructor(private opts: BattleViewOptions) {
    this.b = opts.battle;
    this.human = this.b.sides[0].human ? 0 : this.b.sides[1].human ? 1 : null;
    this.b.events = [];
    this.shownSide = this.b.active;
    this.shownRound = this.b.round;
    this.logShown = this.b.log.length;
    for (const u of this.b.units) this.addDisp(u.id, u.side, u.type, u.hex, u.hp, 1);

    this.canvas = h('canvas', { class: 'battle-canvas' });
    this.ctx = this.canvas.getContext('2d')!;
    this.head = h('div', { class: 'battle-head' });
    this.forcesBox = h('div', { class: 'battle-forces' });
    this.infoBox = h('div', { class: 'battle-info' });
    this.hoverBox = h('div', { class: 'battle-hover' });
    this.actions = h('div', { class: 'battle-actions' });
    this.logBox = h('div', { class: 'battle-log' });
    this.side = h(
      'aside',
      { class: 'battle-side' },
      this.forcesBox,
      this.actions,
      this.infoBox,
      this.hoverBox,
      h('h4', null, 'Gefechtsbericht'),
      this.logBox,
      h('p', { class: 'battle-help' }, 'Linksklick: Einheit wählen, ziehen oder angreifen · Rechtsklick/Esc: abwählen · Tab: nächste Einheit · Enter: Zug beenden'),
    );
    this.root = h(
      'div',
      { class: 'battle-screen', role: 'dialog', 'aria-label': `Schlacht um ${this.b.provinceName}` },
      this.head,
      h('div', { class: 'battle-main' }, this.canvas),
      this.side,
    );
    document.body.appendChild(this.root);
    document.body.classList.add('in-battle');
    audio.setMood('battle');
    // Für automatisierte Oberflächentests
    (window as unknown as { __battle?: BattleView }).__battle = this;

    this.canvas.addEventListener('mousemove', (e) => this.onMove(e));
    this.canvas.addEventListener('mouseleave', () => {
      this.hover = -1;
      this.renderHover();
    });
    this.canvas.addEventListener('click', (e) => this.onClick(e));
    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.select(null);
    });
    window.addEventListener('keydown', this.onKeyBound, true);
    window.addEventListener('resize', this.onResizeBound);

    this.buildActions();
    this.resize();
    this.renderPanel();
    this.raf = requestAnimationFrame((t) => this.tick(t));
    this.showBanner(this.turnText());
    // Verteidigt der Spieler, beginnt der Gegner
    if (this.b.active !== this.human) this.runAi();
  }

  // -------------------------------------------------------------------------
  // Darstellungsmodell
  // -------------------------------------------------------------------------

  private addDisp(id: number, side: Side, type: UnitType, hex: number, hp: number, a: number): Disp {
    const [x, y] = norm(this.b.w, hex);
    const d: Disp = { id, side, type, x, y, hp, alpha: a, gone: false };
    this.disp.set(id, d);
    return d;
  }

  private syncDisp(): void {
    const alive = new Set<number>();
    for (const u of this.b.units) {
      alive.add(u.id);
      const d = this.disp.get(u.id) ?? this.addDisp(u.id, u.side, u.type, u.hex, u.hp, 1);
      const [x, y] = norm(this.b.w, u.hex);
      d.x = x;
      d.y = y;
      d.hp = u.hp;
      d.alpha = 1;
      d.gone = false;
    }
    // Aufgeriebene Einheiten, die gerade ausgeblendet werden, entfernt die Animation selbst
    for (const [id, d] of [...this.disp]) if (!alive.has(id) && !d.gone) this.disp.delete(id);
    this.logShown = this.b.log.length;
  }

  private get busy(): boolean {
    return !!this.anim || this.queue.length > 0 || this.b.active !== this.human || !!this.b.result;
  }

  // -------------------------------------------------------------------------
  // Ereignisse abspielen
  // -------------------------------------------------------------------------

  private pump(): void {
    this.queue.push(...this.b.events);
    this.b.events = [];
    if (!this.opts.animations) {
      for (const e of this.queue) this.applyInstant(e);
      this.queue = [];
      this.syncDisp();
    }
    this.renderPanel();
  }

  private applyInstant(e: BattleEvent): void {
    if (e.kind === 'turn') this.showTurn(e.side, e.round);
  }

  private showTurn(side: Side, round: number): void {
    this.shownSide = side;
    this.shownRound = round;
    this.showBanner(this.turnText(side, round));
    this.renderPanel();
  }

  private startNext(now: number): void {
    const e = this.queue.shift();
    if (!e) return;
    const sp = this.speed;
    switch (e.kind) {
      case 'turn':
        this.showTurn(e.side, e.round);
        this.anim = { t0: now, dur: 380 / sp, update: () => {} };
        break;
      case 'enter': {
        const d = this.disp.get(e.unit) ?? this.addDisp(e.unit, e.side, e.type, e.hex, MAX_HP, 0);
        const [x, y] = norm(this.b.w, e.hex);
        d.x = x;
        d.y = y;
        this.anim = { t0: now, dur: 160 / sp, update: (p) => (d.alpha = p) };
        break;
      }
      case 'move': {
        const d = this.disp.get(e.unit);
        if (!d || e.path.length < 2) break;
        const pts = e.path.map((x) => norm(this.b.w, x));
        const steps = pts.length - 1;
        this.anim = {
          t0: now,
          dur: (120 * steps) / sp,
          update: (p) => {
            const f = p * steps;
            const k = Math.min(steps - 1, Math.floor(f));
            const t = f - k;
            d.x = pts[k][0] + (pts[k + 1][0] - pts[k][0]) * t;
            d.y = pts[k][1] + (pts[k + 1][1] - pts[k][1]) * t;
            if (d.type !== 'art' && Math.floor(f * 3) % 2 === 0 && this.fx.length < 300) {
              this.fx.push({ kind: 'dust', t0: performance.now(), dur: 500, x: d.x, y: d.y + 0.35, r: 0.12 });
            }
          },
        };
        break;
      }
      case 'attack':
        this.animateAttack(e, now);
        break;
      case 'withdraw': {
        const leaving = [...this.disp.values()].filter((d) => d.side === e.side);
        const dir = e.side === 0 ? -1 : 1;
        const start = leaving.map((d) => d.x);
        this.anim = {
          t0: now,
          dur: 900 / sp,
          update: (p) => {
            leaving.forEach((d, k) => {
              d.x = start[k] + dir * p * 2.5;
              d.alpha = e.captured.includes(d.id) ? 1 - Math.min(1, p * 2) : 1 - p;
            });
          },
        };
        break;
      }
    }
  }

  private animateAttack(e: Extract<BattleEvent, { kind: 'attack' }>, now: number): void {
    const a = this.disp.get(e.unit);
    const t = this.disp.get(e.target);
    if (!a || !t) return;
    const sp = this.speed;
    const ax = a.x;
    const ay = a.y;
    const tx = t.x;
    const ty = t.y;
    const fxNow = () => performance.now();
    let impactDone = false;
    let counterDone = false;
    const impact = () => {
      if (impactDone) return;
      impactDone = true;
      t.hp = e.targetHp;
      this.fx.push({ kind: 'text', t0: fxNow(), dur: 1100, x: tx, y: ty - 0.3, text: e.damage > 0 ? `−${e.damage}` : 'verfehlt', color: e.damage > 0 ? '#ffdf8a' : '#e8e2d0' });
      if (e.melee) {
        for (let k = 0; k < 5; k++) this.fx.push({ kind: 'dust', t0: fxNow(), dur: 700, x: tx + (Math.random() - 0.5) * 0.6, y: ty + 0.2 + (Math.random() - 0.5) * 0.3, r: 0.2 });
      } else if (a.type === 'art') {
        this.fx.push({ kind: 'burst', t0: fxNow(), dur: 450, x: tx, y: ty + 0.15, r: 0.55 });
        for (let k = 0; k < 4; k++) this.fx.push({ kind: 'smoke', t0: fxNow(), dur: 1400, x: tx + (Math.random() - 0.5) * 0.5, y: ty + (Math.random() - 0.5) * 0.3, r: 0.3 });
      } else {
        for (let k = 0; k < 3; k++) this.fx.push({ kind: 'dust', t0: fxNow(), dur: 600, x: tx + (Math.random() - 0.5) * 0.7, y: ty + 0.2, r: 0.14 });
      }
    };
    const counter = () => {
      if (counterDone) return;
      counterDone = true;
      a.hp = e.unitHp;
      if (e.counter > 0) {
        this.fx.push({ kind: 'text', t0: fxNow(), dur: 1100, x: ax, y: ay - 0.3, text: `−${e.counter}`, color: '#ffb0a0' });
        if (!e.melee) this.fx.push({ kind: 'flash', t0: fxNow(), dur: 120, x: tx + (ax > tx ? 0.35 : -0.35), y: ty - 0.25, r: 0.2 });
      }
    };
    if (e.melee) audio.play('clash');
    else audio.play(a.type === 'art' ? 'cannon' : 'volley');
    if (e.melee) {
      const dur = 620 / sp;
      this.anim = {
        t0: now,
        dur,
        update: (p) => {
          const lunge = p < 0.5 ? p / 0.5 : 1 - (p - 0.5) / 0.5;
          a.x = ax + (tx - ax) * 0.42 * lunge;
          a.y = ay + (ty - ay) * 0.42 * lunge;
          if (p > 0.42) impact();
          if (p > 0.7) counter();
        },
        done: () => {
          a.x = ax;
          a.y = ay;
          impact();
          counter();
          this.afterAttack(e, a, t);
        },
      };
      return;
    }
    // Feuer: Mündungsfeuer und Rauch am Schützen
    const dirx = tx > ax ? 1 : -1;
    for (let k = 0; k < (a.type === 'art' ? 1 : 3); k++) {
      const ox = a.type === 'art' ? 0.45 : (k - 1) * 0.3 + 0.2;
      this.fx.push({ kind: 'flash', t0: fxNow() + k * 40, dur: 110, x: ax + dirx * ox, y: ay - (a.type === 'art' ? 0.1 : 0.3), r: a.type === 'art' ? 0.35 : 0.16 });
      this.fx.push({ kind: 'smoke', t0: fxNow() + k * 40, dur: 1500, x: ax + dirx * (ox + 0.15), y: ay - 0.2, r: a.type === 'art' ? 0.4 : 0.22 });
    }
    if (a.type === 'art') {
      const dur = 700 / sp;
      this.fx.push({ kind: 'ball', t0: fxNow(), dur: dur * 0.65, x: ax + dirx * 0.45, y: ay - 0.15, x2: tx, y2: ty, r: 0.07 });
      this.anim = {
        t0: now,
        dur,
        update: (p) => {
          a.x = ax - dirx * 0.08 * Math.max(0, 1 - p * 4);
          if (p > 0.65) impact();
          if (p > 0.85) counter();
        },
        done: () => {
          a.x = ax;
          impact();
          counter();
          this.afterAttack(e, a, t);
        },
      };
    } else {
      const dur = 560 / sp;
      this.anim = {
        t0: now,
        dur,
        update: (p) => {
          if (p > 0.35) impact();
          if (p > 0.7) counter();
        },
        done: () => {
          impact();
          counter();
          this.afterAttack(e, a, t);
        },
      };
    }
  }

  private afterAttack(e: Extract<BattleEvent, { kind: 'attack' }>, a: Disp, t: Disp): void {
    this.logShown = Math.min(this.b.log.length, this.logShown + 1);
    this.renderLog();
    const fade = (d: Disp) => {
      d.gone = true;
      const t0 = performance.now();
      const step = () => {
        const p = (performance.now() - t0) / 500;
        d.alpha = Math.max(0, 1 - p);
        if (p < 1) requestAnimationFrame(step);
        else this.disp.delete(d.id);
      };
      step();
    };
    if (e.targetHp <= 0) fade(t);
    if (e.unitHp <= 0) fade(a);
  }

  // -------------------------------------------------------------------------
  // Hauptschleife
  // -------------------------------------------------------------------------

  private tick(now: number): void {
    if (this.finished) return;
    if (this.anim) {
      const p = Math.min(1, (now - this.anim.t0) / Math.max(1, this.anim.dur));
      this.anim.update(p);
      if (p >= 1) {
        const done = this.anim.done;
        this.anim = null;
        done?.();
        if (!this.queue.length) {
          this.syncDisp();
          this.renderPanel();
        }
      }
    }
    if (!this.anim && this.queue.length) this.startNext(now);
    if (!this.anim && !this.queue.length && this.b.result && !this.resultShown && !this.fx.some((f) => f.kind !== 'smoke')) {
      this.resultShown = true;
      setTimeout(() => this.showResult(), 350);
    }
    this.draw(now);
    this.raf = requestAnimationFrame((t) => this.tick(t));
  }

  private resize(): void {
    const main = this.canvas.parentElement!;
    const rect = main.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    this.canvas.style.width = `${rect.width}px`;
    this.canvas.style.height = `${rect.height}px`;
    const [uw, uh] = fieldPixelSize(this.b.w, this.b.h, 1);
    const size = Math.max(14, Math.floor(Math.min((rect.width - 24) / (uw + 1.2), (rect.height - 24) / (uh + 1.2))));
    const key = `${size}|${dpr}`;
    if (!this.layer || this.layer.key !== key) {
      const roof = this.b.sides[1].nation >= 0 ? '#9a3b2b' : '#7a4a32';
      const l = renderFieldLayer(this.b, this.opts.season, size, dpr, roof);
      this.layer = { ...l, key };
    }
    const lw = this.layer.canvas.width / dpr;
    const lh = this.layer.canvas.height / dpr;
    const dx = Math.round((rect.width - lw) / 2);
    const dy = Math.round((rect.height - lh) / 2);
    this.screen = { size, ox: this.layer.g.ox + dx, oy: this.layer.g.oy + dy };
  }

  private toScreen(nx: number, ny: number): [number, number] {
    return [this.screen.ox + nx * this.screen.size, this.screen.oy + ny * this.screen.size];
  }

  private draw(now: number): void {
    const ctx = this.ctx;
    const dpr = this.canvas.width / Math.max(1, this.canvas.clientWidth);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cw = this.canvas.clientWidth;
    const ch = this.canvas.clientHeight;
    const bg = ctx.createRadialGradient(cw / 2, ch / 2, 50, cw / 2, ch / 2, Math.max(cw, ch) * 0.75);
    bg.addColorStop(0, '#3a2e22');
    bg.addColorStop(1, '#16110c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);
    if (!this.layer) return;
    const lw = this.layer.canvas.width / dpr;
    const lh = this.layer.canvas.height / dpr;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 24;
    ctx.drawImage(this.layer.canvas, this.screen.ox - this.layer.g.ox, this.screen.oy - this.layer.g.oy, lw, lh);
    ctx.restore();
    const size = this.screen.size;
    const g = this.screen;
    const W = this.b.w;

    // Hervorhebungen
    const sel = this.selected !== null ? findUnit(this.b, this.selected) : undefined;
    const canAct = !this.busy && sel && sel.side === this.human;
    let reach: Map<number, { cost: number; prev: number }> | null = null;
    if (canAct && sel) {
      reach = reachable(this.b, sel);
      for (const x of reach.keys()) {
        const [cx, cy] = hexCenter(g, W, x);
        hexPath(ctx, cx, cy, size - 2);
        ctx.fillStyle = 'rgba(255,248,215,0.2)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,240,190,0.45)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      const pulse = 0.55 + 0.45 * Math.sin(now / 220);
      for (const t of attackTargets(this.b, sel)) {
        const [cx, cy] = hexCenter(g, W, t.hex);
        hexPath(ctx, cx, cy, size - 2);
        ctx.strokeStyle = `rgba(220,60,40,${0.55 + 0.4 * pulse})`;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      // Reichweite andeuten
      if (sel.type !== 'kav' && !sel.acted) {
        const r = unitRange(this.b, sel);
        for (let x = 0; x < W * this.b.h; x++) {
          if (x === sel.hex || reach.has(x)) continue;
          const d = distance(this.b, x, sel.hex);
          if (d > r) continue;
          const [cx, cy] = hexCenter(g, W, x);
          ctx.fillStyle = 'rgba(200,70,40,0.07)';
          hexPath(ctx, cx, cy, size - 2);
          ctx.fill();
        }
      }
    }
    if (this.hover >= 0) {
      const [cx, cy] = hexCenter(g, W, this.hover);
      hexPath(ctx, cx, cy, size - 1);
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 2;
      ctx.stroke();
      if (reach && sel && reach.has(this.hover)) {
        const path = pathTo(this.b, sel, this.hover, reach);
        ctx.strokeStyle = 'rgba(255,240,180,0.9)';
        ctx.setLineDash([4, 5]);
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        path.forEach((x, k) => {
          const [px, py] = hexCenter(g, W, x);
          if (k === 0) ctx.moveTo(px, py + size * 0.3);
          else ctx.lineTo(px, py + size * 0.3);
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Einheiten (von hinten nach vorn)
    const units = [...this.disp.values()].sort((a, c) => a.y - c.y || a.x - c.x);
    for (const d of units) {
      const [cx, cy] = this.toScreen(d.x, d.y);
      const u = findUnit(this.b, d.id);
      const dim = !!u && u.side === this.human && this.b.active === this.human && u.acted && !this.b.result;
      const color = this.b.sides[d.side].color;
      drawRegiment(ctx, d.type, cx, cy - size * 0.12, size, color, d.hp, MAX_HP, {
        facing: d.side === 0 ? 1 : -1,
        dim,
        selected: d.id === this.selected,
        alpha: d.alpha,
      });
      // Bereitschaftsmarke für eigene Einheiten
      if (u && u.side === this.human && !this.busy && !u.acted) {
        ctx.fillStyle = u.mp > 0 ? '#ffe28a' : '#e9a14a';
        ctx.strokeStyle = 'rgba(40,25,10,0.8)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx + size * 0.5, cy - size * 0.62, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    this.drawFx(now);

    // Ankündigung
    if (this.banner && now < this.banner.until) {
      const left = this.banner.until - now;
      const a = Math.min(1, left / 300);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = `600 ${Math.round(18 + size * 0.2)}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(this.banner.text).width;
      const bx = cw / 2;
      const by = 34;
      ctx.fillStyle = 'rgba(25,18,12,0.82)';
      ctx.fillRect(bx - tw / 2 - 22, by - 20, tw + 44, 40);
      ctx.strokeStyle = '#b08d57';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx - tw / 2 - 22, by - 20, tw + 44, 40);
      ctx.fillStyle = '#f1e3c0';
      ctx.fillText(this.banner.text, bx, by + 1);
      ctx.restore();
    }
  }

  private drawFx(now: number): void {
    const ctx = this.ctx;
    const size = this.screen.size;
    this.fx = this.fx.filter((f) => now - f.t0 < f.dur);
    for (const f of this.fx) {
      const p = (now - f.t0) / f.dur;
      if (p < 0) continue;
      const [x, y] = this.toScreen(f.x, f.y);
      const r = (f.r ?? 0.2) * size;
      switch (f.kind) {
        case 'smoke': {
          ctx.fillStyle = `rgba(232,228,218,${0.55 * (1 - p)})`;
          ctx.beginPath();
          ctx.arc(x + p * size * 0.25, y - p * size * 0.5, r * (0.6 + p * 1.4), 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'dust': {
          ctx.fillStyle = `rgba(150,120,80,${0.45 * (1 - p)})`;
          ctx.beginPath();
          ctx.arc(x, y - p * size * 0.2, r * (0.5 + p), 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'flash': {
          const g = ctx.createRadialGradient(x, y, 0, x, y, r * 1.6);
          g.addColorStop(0, `rgba(255,250,220,${1 - p})`);
          g.addColorStop(0.4, `rgba(255,190,70,${0.85 * (1 - p)})`);
          g.addColorStop(1, 'rgba(255,120,20,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x, y, r * 1.6, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'burst': {
          const g = ctx.createRadialGradient(x, y, 0, x, y, r * (0.6 + p));
          g.addColorStop(0, `rgba(255,240,180,${1 - p})`);
          g.addColorStop(0.5, `rgba(230,120,40,${0.8 * (1 - p)})`);
          g.addColorStop(1, 'rgba(90,60,30,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x, y, r * (0.6 + p), 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'ball': {
          const [x2, y2] = this.toScreen(f.x2 ?? f.x, f.y2 ?? f.y);
          const bx = x + (x2 - x) * p;
          const base = y + (y2 - y) * p;
          const arc = Math.sin(p * Math.PI) * Math.max(30, Math.hypot(x2 - x, y2 - y) * 0.35);
          ctx.fillStyle = 'rgba(0,0,0,0.25)';
          ctx.beginPath();
          ctx.ellipse(bx, base + size * 0.2, 4, 1.6, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#1d1c1a';
          ctx.beginPath();
          ctx.arc(bx, base - arc, Math.max(2.5, r), 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'text': {
          ctx.save();
          ctx.globalAlpha = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3;
          ctx.font = `700 ${Math.round(13 + size * 0.22)}px Georgia, serif`;
          ctx.textAlign = 'center';
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = 'rgba(30,18,8,0.9)';
          const ty = y - p * size * 0.7;
          ctx.strokeText(f.text ?? '', x, ty);
          ctx.fillStyle = f.color ?? '#fff';
          ctx.fillText(f.text ?? '', x, ty);
          ctx.restore();
          break;
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // Eingabe
  // -------------------------------------------------------------------------

  private hexFromEvent(e: MouseEvent): number {
    const rect = this.canvas.getBoundingClientRect();
    return hexAtPixel(this.screen, this.b, e.clientX - rect.left, e.clientY - rect.top);
  }

  private onMove(e: MouseEvent): void {
    const x = this.hexFromEvent(e);
    if (x !== this.hover) {
      this.hover = x;
      this.renderHover();
    }
  }

  private onClick(e: MouseEvent): void {
    if (this.busy || this.human === null) return;
    const x = this.hexFromEvent(e);
    if (x < 0) return;
    const u = unitAt(this.b, x);
    const sel = this.selected !== null ? findUnit(this.b, this.selected) : undefined;
    if (u && u.side === this.human) {
      this.select(sel && sel.id === u.id ? null : u.id);
      return;
    }
    if (!sel) return;
    if (u && attackTargets(this.b, sel).some((t) => t.id === u.id)) {
      attackUnit(this.b, sel.id, u.id);
      this.pump();
      this.afterAction(sel.id);
      return;
    }
    if (reachable(this.b, sel).has(x)) {
      moveUnit(this.b, sel.id, x);
      this.pump();
      this.afterAction(sel.id);
      return;
    }
    this.select(null);
  }

  private afterAction(id: number): void {
    const u = findUnit(this.b, id);
    if (!u || (u.acted && u.mp <= 0) || (u.mp <= 0 && attackTargets(this.b, u).length === 0)) this.select(null);
    else this.renderPanel();
  }

  private onKey(e: KeyboardEvent): void {
    if (this.finished) return;
    if (document.querySelector('.modal-overlay')) return;
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      this.select(null);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      this.endTurn();
    } else if (e.key === 'Tab' || e.key === 'n' || e.key === 'N') {
      e.preventDefault();
      this.selectNext();
    }
  }

  /** Erreichbare Felder der gewählten Einheit (für Oberflächentests). */
  debugReach(): number[] {
    const sel = this.selected !== null ? findUnit(this.b, this.selected) : undefined;
    return sel ? [...reachable(this.b, sel).keys()] : [];
  }

  private select(id: number | null): void {
    this.selected = id;
    this.renderPanel();
  }

  private ready(u: BattleUnit): boolean {
    return !u.acted && (u.mp > 0 || attackTargets(this.b, u).length > 0);
  }

  private selectNext(): void {
    if (this.busy || this.human === null) return;
    const mine = sideUnits(this.b, this.human).filter((u) => this.ready(u));
    if (!mine.length) {
      this.select(null);
      return;
    }
    const k = mine.findIndex((u) => u.id === this.selected);
    this.select(mine[(k + 1) % mine.length].id);
  }

  private endTurn(): void {
    if (this.busy) return;
    this.select(null);
    endSideTurn(this.b);
    this.pump();
    this.runAi();
  }

  private runAi(): void {
    let guard = 0;
    while (!this.b.result && this.b.active !== this.human && guard++ < 4) aiTakeTurn(this.b);
    this.pump();
  }

  private autoFinish(): void {
    if (this.b.result) return;
    autoResolve(this.b);
    this.b.events = [];
    this.queue = [];
    this.anim = null;
    this.syncDisp();
    this.renderPanel();
  }

  // -------------------------------------------------------------------------
  // Seitenleiste
  // -------------------------------------------------------------------------

  private turnText(side: Side = this.shownSide, round = this.shownRound): string {
    const who = side === this.human ? 'Euer Zug' : `Zug: ${this.b.sides[side].name}`;
    return `Runde ${round} von ${ROUND_LIMIT} · ${who}`;
  }

  private showBanner(text: string): void {
    this.banner = { text, until: performance.now() + 1500 };
  }

  private buildActions(): void {
    clear(this.actions);
    const end = h('button', { class: 'btn primary', onclick: () => this.endTurn() }, 'Zug beenden ▸');
    const auto = h(
      'button',
      {
        class: 'btn',
        title: 'Die Schlacht wird von nun an automatisch zu Ende geführt.',
        onclick: () =>
          confirmDialog('Automatisch weiterkämpfen', 'Die Offiziere führen die Schlacht ohne weitere Befehle zu Ende. Fortfahren?', 'Weiterkämpfen', () =>
            this.autoFinish(),
          ),
      },
      'Automatisch zu Ende',
    );
    const retreat = h(
      'button',
      {
        class: 'btn danger',
        onclick: () => {
          if (this.human === null || this.b.result) return;
          const text =
            this.human === 0
              ? 'Den Angriff abbrechen? Einheiten im Nahkampf können dabei abgeschnitten werden.'
              : 'Die Provinz räumen? Die Truppen ziehen sich in eine Nachbarprovinz zurück; Einheiten im Nahkampf können abgeschnitten werden.';
          confirmDialog('Rückzug', text, 'Rückzug', () => {
            withdraw(this.b, this.human as Side);
            this.pump();
          }, true);
        },
      },
      this.human === 0 ? 'Angriff abbrechen' : 'Rückzug',
    );
    this.actions.append(end, auto, retreat);
  }

  private renderPanel(): void {
    const b = this.b;
    clear(this.head);
    this.head.append(
      h('div', { class: 'battle-title' }, `${b.landing ? 'Landung bei' : 'Schlacht um'} ${b.provinceName}`),
      h('div', { class: 'battle-sub' }, `${b.terrainName}${b.fort ? ` · Festung ${b.fort}` : ''}`),
      h('div', { class: 'battle-round' }, b.result ? 'Schlacht beendet' : this.turnText()),
    );
    for (const btn of this.actions.querySelectorAll<HTMLButtonElement>('button')) btn.disabled = this.busy;

    clear(this.forcesBox);
    for (const side of [0, 1] as Side[]) {
      const S = b.sides[side];
      const onField: Units = { inf: 0, kav: 0, art: 0 };
      for (const u of sideUnits(b, side)) onField[u.type]++;
      const row = (label: string, u: Units) =>
        h(
          'div',
          { class: 'bf-row' },
          h('span', { class: 'bf-label' }, label),
          ...(['inf', 'kav', 'art'] as UnitType[]).map((t) => h('span', { class: `bf-cell ${u[t] ? '' : 'zero'}` }, raw(unitIcon(t, 15), 'ico'), String(u[t]))),
        );
      this.forcesBox.append(
        h(
          'div',
          { class: `bf-side ${this.shownSide === side && !b.result ? 'active' : ''}` },
          h(
            'div',
            { class: 'bf-name' },
            h('span', { class: 'flag', style: `background:${S.color}` }),
            S.name,
            h('small', null, side === 0 ? ' · Angreifer' : ' · Verteidiger', side === this.human ? ' (Ihr)' : ''),
          ),
          row('Im Feld', onField),
          row('Reserve', S.reserve),
          row('Verloren', S.lost),
        ),
      );
    }

    clear(this.infoBox);
    const sel = this.selected !== null ? findUnit(b, this.selected) : undefined;
    if (sel) {
      const S = b.sides[sel.side];
      const status = sel.acted ? 'hat gehandelt' : sel.mp > 0 ? `${sel.mp} Bewegungspunkte` : 'kann noch angreifen';
      this.infoBox.append(
        h('div', { class: 'bi-title' }, raw(unitIcon(sel.type, 22), 'ico'), ` ${S.names[sel.type]}`, h('small', null, ` · ${TYPE_LABEL[sel.type]}`)),
        h('div', { class: 'bi-hp' }, h('span', { style: `width:${(sel.hp / MAX_HP) * 100}%` })),
        h(
          'div',
          { class: 'bi-stats' },
          `Stärke ${sel.hp}/${MAX_HP} · Angriff ${fmt1(S.attack[sel.type])} · Verteidigung ${fmt1(S.defense[sel.type])} · Reichweite ${unitRange(b, sel)} · Bewegung ${TACTICS[sel.type].mp}`,
        ),
        h('div', { class: 'bi-status' }, status),
        h('p', { class: 'bi-hint' }, unitHint(sel.type)),
      );
    } else if (!this.busy && this.human !== null) {
      const left = sideUnits(b, this.human).filter((u) => this.ready(u)).length;
      this.infoBox.append(h('p', { class: 'bi-hint' }, left ? `${left} Einheiten können noch handeln. Wähle eine Einheit auf dem Schlachtfeld.` : 'Alle Einheiten haben gehandelt – beende den Zug.'));
    } else if (!b.result) {
      this.infoBox.append(h('p', { class: 'bi-hint' }, 'Der Gegner ist am Zug …'));
    }
    this.renderHover();
    this.renderLog();
  }

  private renderHover(): void {
    clear(this.hoverBox);
    const x = this.hover;
    if (x < 0) return;
    const b = this.b;
    const t = b.field[x];
    const def = FIELD[t];
    const parts: Array<HTMLElement | string> = [
      h('b', null, def.name),
      def.cost === Infinity ? ' · unpassierbar' : ` · Bewegung ${def.cost}${def.cover !== 1 ? ` · Deckung ${def.cover > 1 ? '+' : ''}${Math.round((def.cover - 1) * 100)} %` : ''}`,
    ];
    const u = unitAt(b, x);
    if (u) {
      const S = b.sides[u.side];
      parts.push(h('div', null, `${S.names[u.type]} (${S.name}) · Stärke ${u.hp}/${MAX_HP}`));
      const sel = this.selected !== null ? findUnit(b, this.selected) : undefined;
      if (sel && u.side !== sel.side && attackTargets(b, sel).some((o) => o.id === u.id)) {
        const est = estimateAttack(b, sel, u);
        parts.push(
          h(
            'div',
            { class: 'bh-est' },
            `${est.melee ? (sel.type === 'kav' ? 'Attacke' : 'Sturmangriff') : 'Beschuss'}: etwa ${fmt1(Math.min(u.hp, est.damage))} Schaden`,
            est.counter > 0 ? `, Gegenschlag etwa ${fmt1(est.counter)}` : ', kein Gegenschlag',
          ),
        );
      }
    }
    this.hoverBox.append(...parts);
  }

  private renderLog(): void {
    clear(this.logBox);
    for (const line of this.b.log.slice(0, this.logShown).slice(-9).reverse()) this.logBox.append(h('div', null, line));
  }

  private showResult(): void {
    const b = this.b;
    const o = battleOutcome(b);
    const humanWon = this.human !== null && b.result?.winner === this.human;
    if (this.human !== null) audio.play(humanWon ? 'victory' : 'defeat');
    const lostRow = (side: Side) => {
      const S = b.sides[side];
      return h(
        'tr',
        null,
        h('td', null, h('span', { class: 'flag', style: `background:${S.color}` }), S.name),
        ...(['inf', 'kav', 'art'] as UnitType[]).map((t) => h('td', { class: 'num' }, `${S.start[t] - (side === 0 ? o.attacker[t] : o.defender[t])} / ${S.start[t]}`)),
      );
    };
    const body = h(
      'div',
      { class: 'battle-result' },
      h('p', { class: 'lead' }, b.result?.reason ?? ''),
      h(
        'table',
        { class: 'table compact' },
        h('thead', null, h('tr', null, h('th', null, 'Verluste'), h('th', { class: 'num' }, 'Infanterie'), h('th', { class: 'num' }, 'Kavallerie'), h('th', { class: 'num' }, 'Artillerie'))),
        h('tbody', null, lostRow(0), lostRow(1)),
      ),
      h('p', { class: 'muted' }, `Dauer: ${o.rounds} ${o.rounds === 1 ? 'Runde' : 'Runden'}.`),
    );
    showModal(humanWon ? `Sieg bei ${b.provinceName}` : this.human === null ? `Schlacht um ${b.provinceName}` : `Niederlage bei ${b.provinceName}`, body, [
      { label: 'Weiter', primary: true, onClick: () => this.close() },
    ], { dismissable: false });
  }

  private close(): void {
    if (this.finished) return;
    this.finished = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKeyBound, true);
    window.removeEventListener('resize', this.onResizeBound);
    this.root.remove();
    document.body.classList.remove('in-battle');
    audio.setMood('map');
    this.opts.onFinish(battleOutcome(this.b));
  }
}

function unitHint(t: UnitType): string {
  if (t === 'inf') return 'Infanterie feuert zwei Felder weit und stürmt im Nahkampf. Deckung in Wald, Ortschaft und Schanzen schützt sie.';
  if (t === 'kav') return 'Kavallerie ist schnell und greift im Nahkampf an – nach einem Anritt mit Wucht. In Wald, Sumpf und Schanzen ist sie im Nachteil.';
  return 'Artillerie schießt weit (von Anhöhen noch weiter) und mindert die Deckung des Ziels, kann aber nicht in derselben Runde ziehen und feuern.';
}

