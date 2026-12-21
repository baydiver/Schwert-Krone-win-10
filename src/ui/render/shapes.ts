/**
 * Umrisse der Felder, Provinzen und Reiche für die Strategiekarte, in zwei Darstellungen:
 *
 * - Raster: jedes Feld ist ein regelmäßiges Sechseck.
 * - Natürlich: Ecken verschoben, Provinz- und Küstenlinien geglättet, Kanten geschwungen,
 *   sodass Ländereien mit gewachsenen Grenzen entstehen.
 *
 * Benachbarte Felder teilen sich dieselbe Linie, es gibt also weder Lücken noch Überlappungen.
 */
import { SQRT3 } from '../../engine/hex';
import type { GameState } from '../../engine/types';
import { seeded } from './palette';

type Pt = readonly [number, number];

/** Ecken eines Felds in ganzzahligen Halbschritten relativ zur Feldmitte */
const CORNERS: ReadonlyArray<readonly [number, number]> = [
  [1, -1], [1, 1], [0, 2], [-1, 1], [-1, -1], [0, -2],
];
/** Nachbar jenseits der Kante k (Ecke k → k+1) für gerade und ungerade Zeilen */
const ACROSS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [[1, 0], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1]],
  [[1, 0], [1, 1], [0, 1], [-1, 0], [0, -1], [1, -1]],
];

const KEY = 4096;

export class MapShapes {
  private readonly w: number;
  private readonly h: number;
  private readonly size: number;
  private readonly points = new Map<number, Pt>();
  private readonly edges = new Map<string, Pt[]>();

  constructor(s: GameState, size: number, private readonly grid = false) {
    this.w = s.width;
    this.h = s.height;
    this.size = size;
    this.placeCorners(s);
  }

  /** Feld jenseits der Kante oder -1 am Kartenrand */
  private across(i: number, k: number): number {
    const row = Math.floor(i / this.w);
    const [dc, dr] = ACROSS[row & 1][k];
    const c = (i % this.w) + dc;
    const r = row + dr;
    return c >= 0 && r >= 0 && c < this.w && r < this.h ? r * this.w + c : -1;
  }

  private cornerKey(i: number, k: number): number {
    const row = Math.floor(i / this.w);
    const x = 2 * (i % this.w) + (row & 1) + 1 + CORNERS[k][0];
    const y = 3 * row + 2 + CORNERS[k][1];
    return y * KEY + x;
  }

  private placeCorners(s: GameState): void {
    const n = this.w * this.h;
    const area = (i: number): number => {
      if (i < 0) return -1;
      const t = s.tiles[i];
      if (t.province >= 0) return t.province;
      return 100000 + (t.sea ?? 99999);
    };
    const raw = new Map<number, [number, number]>();
    /** Ecken, die entlang einer Grenze oder Küste aufeinander folgen */
    const along = new Map<number, Set<number>>();
    const link = (a: number, b: number) => {
      const set = along.get(a);
      if (set) set.add(b);
      else along.set(a, new Set([b]));
    };
    for (let i = 0; i < n; i++) {
      const own = area(i);
      for (let k = 0; k < 6; k++) {
        const key = this.cornerKey(i, k);
        if (!raw.has(key)) {
          const x = ((key % KEY) * this.size * SQRT3) / 2;
          const y = (Math.floor(key / KEY) * this.size) / 2;
          raw.set(key, [x, y]);
        }
        if (area(this.across(i, k)) !== own) {
          const next = this.cornerKey(i, (k + 1) % 6);
          link(key, next);
          link(next, key);
        }
      }
    }
    if (this.grid) {
      for (const [key, p] of raw) this.points.set(key, p);
      return;
    }
    // Zickzack entlang der Grenzen glätten; Dreiländerecken bleiben stehen
    let pos = raw;
    for (const weight of [0.5, 0.4]) {
      const out = new Map<number, [number, number]>();
      for (const [key, p] of pos) {
        const nb = along.get(key);
        if (!nb || nb.size !== 2) {
          out.set(key, p);
          continue;
        }
        const [a, b] = [...nb].map((q) => pos.get(q)!);
        out.set(key, [p[0] + ((a[0] + b[0]) / 2 - p[0]) * weight, p[1] + ((a[1] + b[1]) / 2 - p[1]) * weight]);
      }
      pos = out;
    }
    for (const [key, [x, y]] of pos) {
      const r = this.size * (along.has(key) ? 0.15 : 0.24);
      const a = seeded(key, 201) * Math.PI * 2;
      const d = r * (0.35 + 0.65 * seeded(key, 202));
      this.points.set(key, [x + Math.cos(a) * d, y + Math.sin(a) * d]);
    }
  }

  /** Geschwungene Linie zwischen zwei Ecken; für beide angrenzenden Felder dieselbe */
  private line(a: number, b: number): Pt[] {
    const [lo, hi] = a < b ? [a, b] : [b, a];
    const id = `${lo}:${hi}`;
    let pts = this.edges.get(id);
    if (!pts) {
      let cur: Pt[] = [this.points.get(lo)!, this.points.get(hi)!];
      let amp = 0.2;
      for (let level = 0; level < (this.grid ? 0 : 3); level++) {
        const next: Pt[] = [cur[0]];
        for (let k = 0; k < cur.length - 1; k++) {
          const [x0, y0] = cur[k];
          const [x1, y1] = cur[k + 1];
          const off = (seeded(lo ^ (hi * 31), 210 + level * 8 + k) - 0.5) * 2 * amp;
          next.push([(x0 + x1) / 2 - (y1 - y0) * off, (y0 + y1) / 2 + (x1 - x0) * off], cur[k + 1]);
        }
        cur = next;
        amp *= 0.7;
      }
      pts = cur;
      this.edges.set(id, pts);
    }
    return a === lo ? pts : [...pts].reverse();
  }

  /** Umriss eines einzelnen Felds */
  outline(i: number): Pt[] {
    const out: Pt[] = [];
    for (let k = 0; k < 6; k++) out.push(...this.line(this.cornerKey(i, k), this.cornerKey(i, (k + 1) % 6)).slice(0, -1));
    return out;
  }

  addTile(path: Path2D, i: number): void {
    const pts = this.outline(i);
    path.moveTo(pts[0][0], pts[0][1]);
    for (let k = 1; k < pts.length; k++) path.lineTo(pts[k][0], pts[k][1]);
    path.closePath();
  }

  tile(i: number): Path2D {
    const p = new Path2D();
    this.addTile(p, i);
    return p;
  }

  /**
   * Alle Kanten (Feld → Nachbar), für die test zutrifft, zu möglichst langen Linienzügen
   * verkettet. Nachbar -1 steht für den Kartenrand.
   */
  lines(tiles: Iterable<number>, test: (a: number, b: number) => boolean): Path2D {
    const from = new Map<number, number[]>();
    const incoming = new Set<number>();
    for (const i of tiles) {
      for (let k = 0; k < 6; k++) {
        if (!test(i, this.across(i, k))) continue;
        const a = this.cornerKey(i, k);
        const b = this.cornerKey(i, (k + 1) % 6);
        const list = from.get(a);
        if (list) list.push(b);
        else from.set(a, [b]);
        incoming.add(b);
      }
    }
    const path = new Path2D();
    const walk = (start: number) => {
      const p = this.points.get(start)!;
      path.moveTo(p[0], p[1]);
      let cur = start;
      for (;;) {
        const next = from.get(cur)?.pop();
        if (next === undefined) return;
        const pts = this.line(cur, next);
        for (let k = 1; k < pts.length; k++) path.lineTo(pts[k][0], pts[k][1]);
        cur = next;
        if (cur === start) {
          path.closePath();
          return;
        }
      }
    };
    // Zuerst offene Züge von ihrem Anfang her, danach die geschlossenen
    for (const key of [...from.keys()]) if (!incoming.has(key)) while (from.get(key)!.length) walk(key);
    for (const key of from.keys()) while (from.get(key)!.length) walk(key);
    return path;
  }

  /** Geschlossener Umriss eines Gebiets (mit Aussparungen), zum Füllen und Ausschneiden */
  region(tiles: Iterable<number>, inside: (i: number) => boolean): Path2D {
    return this.lines(tiles, (_, b) => b < 0 || !inside(b));
  }

  /** Liegt der Punkt im Umriss des Felds? */
  contains(i: number, x: number, y: number): boolean {
    const pts = this.outline(i);
    let hit = false;
    for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) {
      const [ax, ay] = pts[a];
      const [bx, by] = pts[b];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
    }
    return hit;
  }
}

const cache = new WeakMap<object, { grid?: MapShapes; natural?: MapShapes }>();

/** Umrisse zur Karte eines Spielstands (einmal berechnet; Provinzen ändern ihre Felder nicht) */
export function mapShapes(s: GameState, size: number, grid: boolean): MapShapes {
  let entry = cache.get(s.tiles);
  if (!entry) cache.set(s.tiles, (entry = {}));
  return grid ? (entry.grid ??= new MapShapes(s, size, true)) : (entry.natural ??= new MapShapes(s, size));
}
