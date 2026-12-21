/**
 * Zeichnung des taktischen Schlachtfelds im Stil der Strategiekarte.
 */
import type { FieldTerrain, TacticalBattle } from '../../engine/tactical';
import type { TerrainId, UnitType } from '../../engine/types';
import { alpha, hexToRgb, seeded, shade, terrainColor, type Season } from './palette';
import { drawSoldier, drawTerrainDetail, drawTown } from './sprites';

type Ctx = CanvasRenderingContext2D;

export interface FieldGeometry {
  /** Grundmaß; ein Feld ist CELL_W × CELL_H Grundmaße groß (leichte Schrägsicht) */
  size: number;
  ox: number;
  oy: number;
}

export const CELL_W = 1.72;
export const CELL_H = 1.5;

export function fieldPixelSize(w: number, h: number, size: number): [number, number] {
  return [size * CELL_W * w, size * CELL_H * h];
}

/** Feldmitte in Grundmaßen (ohne Versatz) */
export function cellNorm(w: number, x: number): [number, number] {
  return [CELL_W * ((x % w) + 0.5), CELL_H * (Math.floor(x / w) + 0.5)];
}

export function cellCenter(g: FieldGeometry, w: number, x: number): [number, number] {
  const [nx, ny] = cellNorm(w, x);
  return [g.ox + g.size * nx, g.oy + g.size * ny];
}

export function cellAtPixel(g: FieldGeometry, b: TacticalBattle, px: number, py: number): number {
  const col = Math.floor((px - g.ox) / (g.size * CELL_W));
  const row = Math.floor((py - g.oy) / (g.size * CELL_H));
  if (col < 0 || row < 0 || col >= b.w || row >= b.h) return -1;
  return row * b.w + col;
}

/** Abgerundete Feldmarkierung um einen Mittelpunkt */
export function cellPath(ctx: Ctx, cx: number, cy: number, size: number, inset = 0): void {
  const w = size * CELL_W - inset * 2;
  const h = size * CELL_H - inset * 2;
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, cy - h / 2, w, h, size * 0.24);
}

const RIVER = '#5a8db3';

/** Mischt zwei Hex-Farben und liefert wieder eine Hex-Farbe (für shade()). */
function mixHex(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const c = (x: number, y: number) => Math.round(x + (y - x) * t).toString(16).padStart(2, '0');
  return `#${c(r1, r2)}${c(g1, g2)}${c(b1, b2)}`;
}

function groundColor(t: FieldTerrain, season: Season): string {
  const meadow = terrainColor('weide', season);
  switch (t) {
    case 'offen':
      return meadow;
    case 'acker':
      return terrainColor('acker', season);
    case 'wald':
      return terrainColor('wald', season);
    case 'huegel':
      return terrainColor('huegel', season);
    case 'fels':
      return terrainColor('gebirge', season);
    case 'sumpf':
      return terrainColor('sumpf', season);
    case 'fluss':
    case 'bruecke':
    case 'furt':
      // Feuchte Uferwiese; das Wasser selbst wird als Band darübergezeichnet
      return mixHex(meadow, RIVER, 0.07);
    case 'stadt':
      return mixHex(meadow, '#b9a98a', 0.45);
    case 'schanze':
      return mixHex(meadow, '#a08560', 0.45);
    case 'wasser':
      return terrainColor('wasser', season);
  }
}

const DETAIL: Partial<Record<FieldTerrain, TerrainId>> = {
  acker: 'acker',
  wald: 'wald',
  huegel: 'huegel',
  fels: 'gebirge',
  sumpf: 'sumpf',
};

function isWater(t: FieldTerrain): boolean {
  return t === 'fluss' || t === 'furt' || t === 'bruecke';
}

/** Bodenart eines Felds für den Untergrund: Flussfelder im Meer gelten als Mündung. */
function groundKind(b: TacticalBattle, x: number): FieldTerrain {
  const t = b.field[x];
  if (!isWater(t)) return t;
  const row = Math.floor(x / b.w);
  for (const d of [-1, 1]) {
    let c = (x % b.w) + d;
    while (c >= 0 && c < b.w && isWater(b.field[row * b.w + c])) c += d;
    if (c >= 0 && c < b.w && b.field[row * b.w + c] === 'wasser') return 'wasser';
  }
  return t;
}

/** Malt den statischen Hintergrund des Schlachtfelds in eine eigene Leinwand. */
export function renderFieldLayer(b: TacticalBattle, season: Season, size: number, dpr: number, roof: string): { canvas: HTMLCanvasElement; g: FieldGeometry } {
  const [pw, ph] = fieldPixelSize(b.w, b.h, size);
  const margin = Math.round(size * 0.6);
  const W = Math.ceil(pw + margin * 2);
  const H = Math.ceil(ph + margin * 2);
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(W * dpr);
  canvas.height = Math.ceil(H * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  const g: FieldGeometry = { size, ox: margin, oy: margin };
  const N = b.w * b.h;

  // 1. Weicher Untergrund: Farbflächen je Feld, anschließend weichgezeichnet
  const soft = document.createElement('canvas');
  soft.width = W;
  soft.height = H;
  const sctx = soft.getContext('2d')!;
  sctx.fillStyle = groundColor('offen', season);
  sctx.fillRect(0, 0, W, H);
  for (let x = 0; x < N; x++) {
    const [cx, cy] = cellCenter(g, b.w, x);
    const t = groundKind(b, x);
    const col = x % b.w;
    const row = Math.floor(x / b.w);
    // Randfelder bis an die Kante ziehen
    const edge = col === 0 || row === 0 || col === b.w - 1 || row === b.h - 1 ? size * 0.8 : 0;
    const base = groundColor(t, season);
    sctx.fillStyle = shade(base, (seeded(x, 3) - 0.5) * 0.08);
    const cw = size * CELL_W + edge * 2;
    const ch = size * CELL_H + edge * 2;
    sctx.fillRect(cx - cw / 2, cy - ch / 2, cw, ch);
  }
  // Unregelmäßige Ränder: Gelände greift in Flecken auf die Nachbarfelder über
  for (let x = 0; x < N; x++) {
    const t = groundKind(b, x);
    // Wasser bleibt in seinem Bett; das Ufer greift ein wenig ins Wasser hinaus
    if (t === 'wasser') continue;
    const [cx, cy] = cellCenter(g, b.w, x);
    sctx.fillStyle = shade(groundColor(t, season), (seeded(x, 3) - 0.5) * 0.08);
    for (let k = 0; k < 6; k++) {
      const a = ((k + seeded(x, 80 + k)) / 6) * Math.PI * 2;
      const r = size * (0.24 + seeded(x, 90 + k) * 0.26);
      sctx.beginPath();
      sctx.ellipse(cx + Math.cos(a) * size * 0.74, cy + Math.sin(a) * size * 0.62, r * 1.2, r, a, 0, Math.PI * 2);
      sctx.fill();
    }
  }
  ctx.save();
  ctx.filter = `blur(${Math.max(2, size * 0.2)}px)`;
  ctx.drawImage(soft, 0, 0);
  ctx.restore();

  // 2. Grasbüschel und Bodenstruktur
  for (let x = 0; x < N; x++) {
    const t = b.field[x];
    if (t === 'wasser' || isWater(t)) continue;
    const [cx, cy] = cellCenter(g, b.w, x);
    ctx.lineWidth = 1;
    for (let k = 0; k < 9; k++) {
      const px = cx + (seeded(x, 20 + k) - 0.5) * size * 1.4;
      const py = cy + (seeded(x, 40 + k) - 0.5) * size * 1.1;
      ctx.strokeStyle = seeded(x, 60 + k) < 0.5 ? 'rgba(40,60,20,0.22)' : 'rgba(255,250,210,0.18)';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - 1.2, py - 4);
      ctx.moveTo(px + 1.5, py);
      ctx.lineTo(px + 2.2, py - 3.5);
      ctx.stroke();
    }
  }

  // 3. Fluss als durchgehendes Band
  const riverCells: number[] = [];
  for (let x = 0; x < N; x++) if (isWater(b.field[x])) riverCells.push(x);
  riverCells.sort((a, c) => a - c);
  if (riverCells.length) {
    // Je Reihe ein Punkt; wo der Lauf sich seitlich verschiebt, in der Mitte beider Felder
    const pts: Array<[number, number]> = [];
    for (let row = 0; row < b.h; row++) {
      const cells = riverCells.filter((x) => Math.floor(x / b.w) === row);
      // An der Küste endet das Band kurz hinter der Uferlinie
      if (!cells.length || cells.some((x) => groundKind(b, x) === 'wasser')) continue;
      const inRow = cells.map((x) => cellCenter(g, b.w, x));
      pts.push([inRow.reduce((a, c) => a + c[0], 0) / inRow.length, inRow[0][1]]);
    }
    const atEdge = (y: number) => y < g.oy + size * CELL_H || y > g.oy + size * CELL_H * (b.h - 1);
    const first = pts[0];
    pts.unshift([first[0], first[1] - size * (atEdge(first[1]) ? 1.6 : 0.95)]);
    const last = pts[pts.length - 1];
    const tail = size * (atEdge(last[1]) ? 1.6 : 0.95);
    pts.push([last[0], last[1] + tail]);
    const stroke = (width: number, color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length - 1; k++) {
        const mx = (pts[k][0] + pts[k + 1][0]) / 2;
        const my = (pts[k][1] + pts[k + 1][1]) / 2;
        ctx.quadraticCurveTo(pts[k][0], pts[k][1], mx, my);
      }
      ctx.lineTo(last[0], last[1] + tail);
      ctx.stroke();
    };
    stroke(size * 1.25, 'rgba(95,80,45,0.45)');
    stroke(size * 1.05, '#4d7fa6');
    stroke(size * 0.6, '#6c9dc2');
    stroke(size * 0.18, 'rgba(220,235,245,0.35)');
    // Mündung: Das Flussband läuft weich ins offene Wasser aus
    for (const [end, y] of [[first, first[1] - size * 0.95], [last, last[1] + size * 0.95]] as Array<[[number, number], number]>) {
      if (atEdge(end[1])) continue;
      const sea = groundColor('wasser', season);
      const mouth = ctx.createRadialGradient(end[0], y, 0, end[0], y, size * 0.95);
      mouth.addColorStop(0, sea);
      mouth.addColorStop(0.45, sea);
      mouth.addColorStop(1, alpha(sea, 0));
      ctx.fillStyle = mouth;
      ctx.fillRect(end[0] - size, y - size, size * 2, size * 2);
    }
    for (const x of riverCells) {
      const [cx, cy] = cellCenter(g, b.w, x);
      if (b.field[x] === 'furt') {
        ctx.fillStyle = 'rgba(214,205,165,0.75)';
        ctx.beginPath();
        ctx.ellipse(cx, cy, size * 0.55, size * 0.38, 0.3, 0, Math.PI * 2);
        ctx.fill();
        for (let k = 0; k < 7; k++) {
          ctx.fillStyle = k % 2 ? '#8d8a80' : '#a9a698';
          ctx.beginPath();
          ctx.ellipse(cx + (seeded(x, k) - 0.5) * size, cy + (seeded(x, k + 9) - 0.5) * size * 0.6, 2.6, 1.8, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (b.field[x] === 'bruecke') {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.fillStyle = 'rgba(30,20,10,0.25)';
        ctx.fillRect(-size * 0.8 + 2, -size * 0.28 + 3, size * 1.6, size * 0.56);
        ctx.fillStyle = '#8b6a43';
        ctx.fillRect(-size * 0.8, -size * 0.28, size * 1.6, size * 0.56);
        ctx.strokeStyle = '#5a4128';
        ctx.lineWidth = 1;
        for (let k = -6; k <= 6; k++) {
          ctx.beginPath();
          ctx.moveTo((k * size) / 8, -size * 0.28);
          ctx.lineTo((k * size) / 8, size * 0.28);
          ctx.stroke();
        }
        ctx.fillStyle = '#4a3420';
        ctx.fillRect(-size * 0.8, -size * 0.32, size * 1.6, 3);
        ctx.fillRect(-size * 0.8, size * 0.28, size * 1.6, 3);
        ctx.restore();
      }
    }
  }

  // 4. Küste: Wellen
  for (let x = 0; x < N; x++) {
    if (b.field[x] !== 'wasser') continue;
    const [cx, cy] = cellCenter(g, b.w, x);
    ctx.strokeStyle = 'rgba(230,240,248,0.35)';
    ctx.lineWidth = 1.2;
    for (let k = 0; k < 2; k++) {
      const px = cx + (seeded(x, k) - 0.5) * size;
      const py = cy + (seeded(x, k + 5) - 0.5) * size * 0.8;
      ctx.beginPath();
      ctx.moveTo(px - 6, py);
      ctx.quadraticCurveTo(px - 3, py - 3, px, py);
      ctx.quadraticCurveTo(px + 3, py + 3, px + 6, py);
      ctx.stroke();
    }
  }

  // 5. Dezente Marken an den Feldecken statt eines Gitters
  ctx.strokeStyle = 'rgba(50,35,15,0.24)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  const tick = size * 0.09;
  for (let row = 1; row < b.h; row++) {
    for (let col = 1; col < b.w; col++) {
      if (b.field[row * b.w + col] === 'wasser' && b.field[(row - 1) * b.w + col - 1] === 'wasser') continue;
      const px = g.ox + col * size * CELL_W;
      const py = g.oy + row * size * CELL_H;
      ctx.moveTo(px - tick, py);
      ctx.lineTo(px + tick, py);
      ctx.moveTo(px, py - tick);
      ctx.lineTo(px, py + tick);
    }
  }
  ctx.stroke();

  // 6. Landschaftsdetails von hinten nach vorn
  const k = size / 30;
  for (let x = 0; x < N; x++) {
    const t = b.field[x];
    const [cx, cy] = cellCenter(g, b.w, x);
    const detail = DETAIL[t];
    if (detail) {
      ctx.save();
      ctx.translate(cx, cy);
      const scale = t === 'fels' ? k * 0.95 : k;
      ctx.scale(scale, scale);
      drawTerrainDetail(ctx, x * 7 + 3, detail, 0, 0, season);
      if (t === 'wald') drawTerrainDetail(ctx, x * 7 + 5, 'wald', 6, -4, season);
      ctx.restore();
    } else if (t === 'stadt') {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(k * 1.25, k * 1.25);
      // Pflaster
      ctx.fillStyle = 'rgba(150,135,110,0.45)';
      ctx.beginPath();
      ctx.ellipse(0, 3, 17, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      drawTown(ctx, x, 0, 0, roof);
      ctx.restore();
    } else if (t === 'schanze') {
      drawEarthwork(ctx, cx, cy, size, x);
    }
  }
  return { canvas, g };
}

/** Feldschanze: Erdwall mit Schanzkörben, zur Angriffsseite (Westen) gewandt. */
function drawEarthwork(ctx: Ctx, cx: number, cy: number, size: number, i: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  // Graben
  ctx.strokeStyle = 'rgba(70,50,25,0.55)';
  ctx.lineWidth = size * 0.14;
  ctx.beginPath();
  ctx.arc(size * 0.3, 0, size * 0.72, Math.PI * 0.68, Math.PI * 1.32);
  ctx.stroke();
  // Wall
  ctx.strokeStyle = '#8a6a3e';
  ctx.lineWidth = size * 0.26;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(size * 0.3, 0, size * 0.52, Math.PI * 0.7, Math.PI * 1.3);
  ctx.stroke();
  ctx.strokeStyle = '#b08a55';
  ctx.lineWidth = size * 0.1;
  ctx.beginPath();
  ctx.arc(size * 0.3, -2, size * 0.52, Math.PI * 0.72, Math.PI * 1.28);
  ctx.stroke();
  // Schanzkörbe
  for (let k = 0; k < 5; k++) {
    const a = Math.PI * (0.76 + k * 0.12);
    const x = size * 0.3 + Math.cos(a) * size * 0.52;
    const y = Math.sin(a) * size * 0.52 - 3;
    ctx.fillStyle = seeded(i, k) < 0.5 ? '#7a5a32' : '#6a4c2a';
    ctx.strokeStyle = '#3f2c16';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.rect(x - 2.6, y - 4.5, 5.2, 5.5);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Einheiten
// ---------------------------------------------------------------------------

export interface UnitDrawOpts {
  dim?: boolean;
  selected?: boolean;
  alpha?: number;
  facing: 1 | -1;
}

/** Zeichnet ein Regiment (Gruppe von Figuren) auf seinem Feld. */
export function drawRegiment(ctx: Ctx, type: UnitType, cx: number, cy: number, size: number, color: string, hp: number, maxHp: number, o: UnitDrawOpts): void {
  ctx.save();
  ctx.globalAlpha = o.alpha ?? 1;
  // Standfläche
  ctx.fillStyle = alpha(color, o.dim ? 0.25 : 0.45);
  ctx.strokeStyle = o.selected ? '#ffe9a8' : shade(color, -0.45);
  ctx.lineWidth = o.selected ? 3 : 1.5;
  ctx.beginPath();
  ctx.ellipse(cx, cy + size * 0.34, size * 0.66, size * 0.26, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (o.dim) ctx.globalAlpha *= 0.62;
  ctx.translate(cx, 0);
  ctx.scale(o.facing, 1);
  ctx.translate(-cx, 0);
  const s = size / 36;
  const fig = (t: UnitType, dx: number, dy: number, scale = 1) => drawSoldier(ctx, t, cx + dx * size, cy + dy * size, s * scale, color);
  if (type === 'inf') {
    fig('inf', -0.36, 0.2);
    fig('inf', 0.3, 0.2);
    fig('inf', -0.03, 0.4);
  } else if (type === 'kav') {
    fig('kav', -0.22, 0.2);
    fig('kav', 0.22, 0.42);
  } else {
    fig('art', 0.08, 0.36, 1.25);
    fig('inf', -0.48, 0.3, 0.75);
  }
  ctx.restore();
  // Stärke
  const bw = size * 0.9;
  const bx = cx - bw / 2;
  const by = cy + size * 0.64;
  ctx.fillStyle = 'rgba(25,18,10,0.75)';
  ctx.fillRect(bx - 1, by - 1, bw + 2, 6);
  const f = Math.max(0, hp) / maxHp;
  ctx.fillStyle = f > 0.6 ? '#6fae4a' : f > 0.3 ? '#d9b23a' : '#c4472f';
  ctx.fillRect(bx, by, bw * f, 4);
  ctx.strokeStyle = 'rgba(25,18,10,0.6)';
  ctx.lineWidth = 1;
  for (let k = 1; k < maxHp; k++) {
    ctx.beginPath();
    ctx.moveTo(bx + (bw * k) / maxHp, by);
    ctx.lineTo(bx + (bw * k) / maxHp, by + 4);
    ctx.stroke();
  }
}
