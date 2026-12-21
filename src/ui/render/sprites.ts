import type { TerrainId, UnitType } from '../../engine/types';
import { seeded, shade, type Season } from './palette';

type Ctx = CanvasRenderingContext2D;

function shadowEllipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, a = 0.22): void {
  ctx.fillStyle = `rgba(20,15,5,${a})`;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

// ---------------------------------------------------------------------------
// Landschaft
// ---------------------------------------------------------------------------

function conifer(ctx: Ctx, x: number, y: number, h: number, dark: string, light: string): void {
  shadowEllipse(ctx, x + h * 0.15, y + 1, h * 0.32, h * 0.1);
  ctx.fillStyle = '#4a321a';
  ctx.fillRect(x - 0.8, y - h * 0.18, 1.6, h * 0.2);
  for (let k = 0; k < 3; k++) {
    const top = y - h + k * h * 0.22;
    const w = h * (0.22 + k * 0.1);
    const bottom = top + h * 0.45;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x + w, bottom);
    ctx.lineTo(x - w, bottom);
    ctx.closePath();
    ctx.fillStyle = dark;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x - w, bottom);
    ctx.lineTo(x - w * 0.15, bottom);
    ctx.closePath();
    ctx.fillStyle = light;
    ctx.fill();
  }
}

function broadleaf(ctx: Ctx, x: number, y: number, r: number, color: string): void {
  shadowEllipse(ctx, x + r * 0.4, y + 1, r * 0.9, r * 0.3);
  ctx.fillStyle = '#4a321a';
  ctx.fillRect(x - 0.9, y - r * 0.8, 1.8, r * 0.85);
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 1.65, r * 0.15, x, y - r * 1.3, r * 1.1);
  g.addColorStop(0, shade(color, 0.28));
  g.addColorStop(1, shade(color, -0.25));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x - r * 0.35, y - r * 1.25, r * 0.62, 0, Math.PI * 2);
  ctx.arc(x + r * 0.35, y - r * 1.3, r * 0.66, 0, Math.PI * 2);
  ctx.arc(x, y - r * 1.75, r * 0.6, 0, Math.PI * 2);
  ctx.fill();
}

const AUTUMN_LEAVES = ['#c7782c', '#b5452a', '#d4a43a', '#8f6a2c', '#5d7a34'];

function sheep(ctx: Ctx, x: number, y: number): void {
  shadowEllipse(ctx, x + 1, y + 2.2, 3.6, 1.2);
  ctx.fillStyle = '#f5f0e2';
  ctx.strokeStyle = '#6d6455';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.ellipse(x, y, 3.4, 2.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#2f2a24';
  ctx.beginPath();
  ctx.ellipse(x + 3.3, y - 0.6, 1.2, 1, 0, 0, Math.PI * 2);
  ctx.fill();
}

function cow(ctx: Ctx, x: number, y: number, flip: boolean): void {
  const d = flip ? -1 : 1;
  shadowEllipse(ctx, x, y + 3.6, 5, 1.3);
  ctx.fillStyle = '#7a4a2a';
  ctx.beginPath();
  ctx.ellipse(x, y, 4.6, 2.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f1e8d8';
  ctx.beginPath();
  ctx.ellipse(x - d * 1.2, y - 0.6, 1.6, 1.1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#6a3d22';
  ctx.fillRect(x - 3.6, y + 1, 1.1, 2.8);
  ctx.fillRect(x + 2.6, y + 1, 1.1, 2.8);
  ctx.beginPath();
  ctx.ellipse(x + d * 5, y - 1.4, 1.9, 1.5, 0, 0, Math.PI * 2);
  ctx.fill();
}

/** Zeichnet die Landschaftsdetails eines Feldes (Weltkoordinaten, Sechseck-Radius ~26). */
export function drawTerrainDetail(ctx: Ctx, i: number, t: TerrainId, cx: number, cy: number, season: Season): void {
  const r = (k: number) => seeded(i, k + 10);
  const autumn = season === 'herbst';
  switch (t) {
    case 'acker': {
      // Flickenteppich aus Feldern
      const ang = (r(1) - 0.5) * 0.9;
      ctx.save();
      ctx.translate(cx, cy + 2);
      ctx.rotate(ang);
      const crops = autumn ? ['#d9b44e', '#c99b3c', '#e3c56a'] : ['#a9c25a', '#c2c76a', '#93b24e'];
      ctx.globalAlpha = 0.78;
      for (let k = 0; k < 3; k++) {
        const x = -16 + k * 11;
        ctx.fillStyle = crops[(k + Math.floor(r(2) * 3)) % 3];
        ctx.fillRect(x, -9, 10, 17);
        ctx.strokeStyle = autumn ? 'rgba(120,85,25,0.55)' : 'rgba(70,95,30,0.5)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (let row = -7; row < 8; row += 3) {
          ctx.moveTo(x + 1, row);
          ctx.lineTo(x + 9, row);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.restore();
      if (autumn && r(4) < 0.7) {
        // Heuhaufen
        for (let k = 0; k < 2; k++) {
          const x = cx + (r(5 + k) - 0.5) * 22;
          const y = cy + (r(7 + k) - 0.5) * 12;
          shadowEllipse(ctx, x + 1.5, y + 1, 3.6, 1.2);
          ctx.fillStyle = '#c99a3a';
          ctx.beginPath();
          ctx.arc(x, y, 3.2, Math.PI, 0);
          ctx.fill();
          ctx.strokeStyle = '#8a6420';
          ctx.lineWidth = 0.6;
          ctx.stroke();
        }
      }
      break;
    }
    case 'weide': {
      ctx.strokeStyle = autumn ? 'rgba(110,110,40,0.75)' : 'rgba(55,105,35,0.75)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const x = cx + (r(k) - 0.5) * 32;
        const y = cy + (r(k + 6) - 0.5) * 24;
        ctx.moveTo(x - 2.5, y - 3);
        ctx.lineTo(x, y);
        ctx.lineTo(x + 2.5, y - 3);
        ctx.moveTo(x, y);
        ctx.lineTo(x, y - 4);
      }
      ctx.stroke();
      for (let k = 0; k < 3; k++) sheep(ctx, cx + (r(k + 20) - 0.5) * 24, cy + (r(k + 25) - 0.5) * 14);
      break;
    }
    case 'steppe': {
      ctx.strokeStyle = 'rgba(130,100,50,0.6)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (let k = 0; k < 9; k++) {
        const x = cx + (r(k) - 0.5) * 32;
        const y = cy + (r(k + 9) - 0.5) * 24;
        ctx.moveTo(x, y);
        ctx.lineTo(x + 2, y - 3);
        ctx.moveTo(x, y);
        ctx.lineTo(x - 1.5, y - 3);
      }
      ctx.stroke();
      cow(ctx, cx + (r(30) - 0.5) * 12, cy + (r(31) - 0.5) * 8, r(32) < 0.5);
      if (r(33) < 0.6) cow(ctx, cx + (r(34) - 0.5) * 18 + 8, cy + 7, r(35) < 0.5);
      break;
    }
    case 'wald': {
      const trees: Array<[number, number, number]> = [];
      for (let k = 0; k < 7; k++) trees.push([cx + (r(k) - 0.5) * 30, cy + (r(k + 7) - 0.5) * 22 + 5, r(k + 14)]);
      trees.sort((a, b) => a[1] - b[1]);
      for (const [x, y, v] of trees) {
        if (v < 0.5) {
          conifer(ctx, x, y, 13 + v * 6, '#2d5228', '#41703a');
        } else {
          const color = autumn ? AUTUMN_LEAVES[Math.floor(v * 97) % AUTUMN_LEAVES.length] : v > 0.8 ? '#4f8a3e' : '#3f7a34';
          broadleaf(ctx, x, y, 4.6 + (v - 0.5) * 3, color);
        }
      }
      break;
    }
    case 'huegel': {
      for (let k = 0; k < 3; k++) {
        const x = cx - 10 + k * 10 + (r(k) - 0.5) * 4;
        const y = cy + 6 - (k % 2) * 6;
        const w = 9 + r(k + 3) * 3;
        const g = ctx.createLinearGradient(x - w, y - 10, x + w, y);
        g.addColorStop(0, '#cdb487');
        g.addColorStop(1, '#8f7448');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x - w, y);
        ctx.quadraticCurveTo(x, y - 14, x + w, y);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(80,60,30,0.7)';
        ctx.lineWidth = 0.9;
        ctx.stroke();
        ctx.strokeStyle = autumn ? 'rgba(140,120,50,0.8)' : 'rgba(80,120,45,0.8)';
        ctx.beginPath();
        ctx.moveTo(x - 2, y - 4);
        ctx.lineTo(x - 1, y - 6.5);
        ctx.moveTo(x + 2, y - 3);
        ctx.lineTo(x + 2.5, y - 5.5);
        ctx.stroke();
      }
      break;
    }
    case 'gebirge': {
      const peaks: Array<[number, number, number]> = [
        [cx - 9, cy + 8, 19],
        [cx + 8, cy + 9, 16],
        [cx + 1, cy + 4, 24],
      ];
      for (const [x, y, h] of peaks) {
        const w = h * 0.62;
        shadowEllipse(ctx, x + 3, y + 1, w, 2.4, 0.18);
        // Sonnenseite und Schattenseite
        ctx.beginPath();
        ctx.moveTo(x - w, y);
        ctx.lineTo(x, y - h);
        ctx.lineTo(x + w, y);
        ctx.closePath();
        ctx.fillStyle = '#9a9086';
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(x, y - h);
        ctx.lineTo(x + w, y);
        ctx.lineTo(x + w * 0.1, y);
        ctx.closePath();
        ctx.fillStyle = '#6a625b';
        ctx.fill();
        ctx.strokeStyle = '#3d3732';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(x - w, y);
        ctx.lineTo(x, y - h);
        ctx.lineTo(x + w, y);
        ctx.stroke();
        // Schnee (im Herbst tiefer)
        const snow = h * (autumn ? 0.42 : 0.3);
        ctx.beginPath();
        ctx.moveTo(x - w * (snow / h), y - h + snow);
        ctx.lineTo(x, y - h);
        ctx.lineTo(x + w * (snow / h), y - h + snow);
        ctx.lineTo(x + w * (snow / h) * 0.3, y - h + snow * 0.75);
        ctx.lineTo(x - w * (snow / h) * 0.2, y - h + snow * 0.9);
        ctx.closePath();
        ctx.fillStyle = '#f7f4ee';
        ctx.fill();
      }
      break;
    }
    case 'sumpf': {
      for (let k = 0; k < 3; k++) {
        const x = cx + (r(k) - 0.5) * 24;
        const y = cy + (r(k + 3) - 0.5) * 16;
        ctx.fillStyle = 'rgba(70,110,125,0.65)';
        ctx.beginPath();
        ctx.ellipse(x, y, 6 + r(k + 6) * 3, 2.4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(220,235,240,0.5)';
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(x - 3, y - 0.6);
        ctx.lineTo(x + 1, y - 0.6);
        ctx.stroke();
      }
      ctx.strokeStyle = autumn ? '#8a7a3a' : '#4a6a3a';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = 0; k < 5; k++) {
        const x = cx + (r(k + 9) - 0.5) * 26;
        const y = cy + 6 + (r(k + 14) - 0.5) * 6;
        ctx.moveTo(x, y);
        ctx.lineTo(x - 1.5, y - 8);
        ctx.moveTo(x, y);
        ctx.lineTo(x + 1.5, y - 7);
      }
      ctx.stroke();
      break;
    }
    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// Ausbauten
// ---------------------------------------------------------------------------

function house(ctx: Ctx, x: number, y: number, w: number, h: number, wall = '#efe4cc', roof = '#9a3b2b'): void {
  ctx.fillStyle = wall;
  ctx.strokeStyle = '#2c2418';
  ctx.lineWidth = 0.8;
  ctx.fillRect(x, y - h, w, h);
  ctx.strokeRect(x, y - h, w, h);
  ctx.beginPath();
  ctx.moveTo(x - 1, y - h);
  ctx.lineTo(x + w / 2, y - h - w * 0.55);
  ctx.lineTo(x + w + 1, y - h);
  ctx.closePath();
  ctx.fillStyle = roof;
  ctx.fill();
  ctx.stroke();
}

export function drawImprovement(
  ctx: Ctx,
  i: number,
  category: 'agrar' | 'forst' | 'bergbau',
  level: number,
  cx: number,
  cy: number,
  gold: boolean,
): void {
  if (level <= 0) return;
  const r = (k: number) => seeded(i, k + 50);
  if (category === 'agrar') {
    // Zaun um eine Parzelle
    const x = cx - 15;
    const y = cy - 2;
    ctx.strokeStyle = '#6b4a2a';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(x, y, 14, 10);
    ctx.beginPath();
    for (let k = 0; k <= 14; k += 3.5) {
      ctx.moveTo(x + k, y - 1);
      ctx.lineTo(x + k, y + 1);
      ctx.moveTo(x + k, y + 9);
      ctx.lineTo(x + k, y + 11);
    }
    ctx.stroke();
    if (level >= 2) house(ctx, cx + 6, cy + 2, 7, 5);
    if (level >= 3) {
      // Windmühle
      const mx = cx + 13;
      const my = cy - 4;
      ctx.fillStyle = '#e8dcc4';
      ctx.strokeStyle = '#2c2418';
      ctx.beginPath();
      ctx.moveTo(mx - 3, my + 6);
      ctx.lineTo(mx - 2, my - 4);
      ctx.lineTo(mx + 2, my - 4);
      ctx.lineTo(mx + 3, my + 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      const a = r(1) * Math.PI;
      for (let k = 0; k < 4; k++) {
        const ang = a + (k * Math.PI) / 2;
        ctx.moveTo(mx, my - 4);
        ctx.lineTo(mx + Math.cos(ang) * 7, my - 4 + Math.sin(ang) * 7);
      }
      ctx.stroke();
    }
  } else if (category === 'forst') {
    // Holzstapel
    for (let k = 0; k < 3; k++) {
      const x = cx - 12 + k * 3.4;
      const y = cy + 9 - (k === 1 ? 3 : 0);
      ctx.fillStyle = '#b8873f';
      ctx.strokeStyle = '#5a3a1a';
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.arc(x, y, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    if (level >= 2) house(ctx, cx + 4, cy + 10, 8, 4.5, '#c9a473', '#6b4a2a');
    if (level >= 3) {
      ctx.fillStyle = '#9aa7b3';
      ctx.beginPath();
      ctx.arc(cx + 15, cy + 8, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Stollen
    const x = cx - 10;
    const y = cy + 10;
    ctx.fillStyle = '#7a6448';
    ctx.beginPath();
    ctx.ellipse(x, y, 6, 3.5, 0, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#1e1812';
    ctx.beginPath();
    ctx.arc(x, y, 2.4, Math.PI, 0);
    ctx.fill();
    const tower = (tx: number, ty: number) => {
      ctx.strokeStyle = '#3a2f25';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(tx - 3.5, ty);
      ctx.lineTo(tx, ty - 11);
      ctx.lineTo(tx + 3.5, ty);
      ctx.moveTo(tx - 2.3, ty - 4);
      ctx.lineTo(tx + 2.3, ty - 4);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(tx, ty - 11, 2.2, 0, Math.PI * 2);
      ctx.stroke();
    };
    if (level >= 2) tower(cx + 9, cy + 11);
    if (level >= 3) {
      tower(cx + 15, cy + 8);
      ctx.fillStyle = '#5e574f';
      ctx.beginPath();
      ctx.ellipse(cx - 1, cy + 12, 4, 2, 0, Math.PI, 0);
      ctx.fill();
    }
    if (gold) {
      ctx.fillStyle = '#e2b63c';
      ctx.strokeStyle = '#7a5a10';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(x + 6, y - 1, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}

// ---------------------------------------------------------------------------
// Siedlungen
// ---------------------------------------------------------------------------

export function drawTown(ctx: Ctx, i: number, cx: number, cy: number, roof: string): void {
  const r = (k: number) => seeded(i, k + 80);
  shadowEllipse(ctx, cx + 1, cy + 4, 13, 3.2, 0.2);
  house(ctx, cx - 11, cy + 3, 6, 5, '#efe4cc', roof);
  house(ctx, cx + 4, cy + 4, 7, 5, '#e6d8bc', shade(roof, -0.15));
  // Kirche
  ctx.fillStyle = '#e9dfca';
  ctx.strokeStyle = '#2c2418';
  ctx.lineWidth = 0.8;
  ctx.fillRect(cx - 3.5, cy - 6, 6, 10);
  ctx.strokeRect(cx - 3.5, cy - 6, 6, 10);
  ctx.beginPath();
  ctx.moveTo(cx - 4.2, cy - 6);
  ctx.lineTo(cx - 0.5, cy - 13 - r(1) * 2);
  ctx.lineTo(cx + 3.2, cy - 6);
  ctx.closePath();
  ctx.fillStyle = '#5c6b74';
  ctx.fill();
  ctx.stroke();
}

/** Positionen der Schornsteine einer Hauptstadt (für Rauch). */
export function capitalChimneys(cx: number, cy: number, factories: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let k = 0; k < factories; k++) {
    const fx = cx + (k % 2 === 0 ? 15 : -24) + Math.floor(k / 2) * (k % 2 === 0 ? 8 : -7);
    const fy = cy + 8 + Math.floor(k / 2) * 3;
    out.push([fx + 6, fy - 15]);
  }
  return out;
}

export function factoryCount(industryLevels: number): number {
  return Math.max(0, Math.min(4, Math.floor((industryLevels - 5) / 3) + 1));
}

export function drawCapital(ctx: Ctx, cx: number, cy: number, color: string, industryLevels: number, scale = 1): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  shadowEllipse(ctx, 2, 10, 24, 6, 0.28);
  // Stadtmauer
  ctx.fillStyle = '#b9ad98';
  ctx.strokeStyle = '#3a3026';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(0, 5, 19, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#d8ccb4';
  ctx.beginPath();
  ctx.ellipse(0, 4, 16, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  // Häuser
  const roofs = ['#9a3b2b', '#8a4a2b', '#a5522f', '#7f3a26'];
  const spots: Array<[number, number, number]> = [
    [-14, 6, 6], [-8, 9, 7], [3, 9, 6], [9, 6, 7], [-12, 1, 5], [8, 1, 5],
  ];
  spots.forEach(([x, y, w], k) => house(ctx, x, y, w, 5, k % 2 ? '#efe4cc' : '#e4d6ba', roofs[k % roofs.length]));
  // Fabriken
  const factories = factoryCount(industryLevels);
  for (let k = 0; k < factories; k++) {
    const fx = (k % 2 === 0 ? 15 : -24) + Math.floor(k / 2) * (k % 2 === 0 ? 8 : -7);
    const fy = 8 + Math.floor(k / 2) * 3;
    ctx.fillStyle = '#8a5a44';
    ctx.strokeStyle = '#2c2418';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx, fy - 6);
    ctx.lineTo(fx + 3, fy - 8);
    ctx.lineTo(fx + 3, fy - 6);
    ctx.lineTo(fx + 6, fy - 8);
    ctx.lineTo(fx + 6, fy - 6);
    ctx.lineTo(fx + 9, fy - 8);
    ctx.lineTo(fx + 9, fy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#6a4232';
    ctx.fillRect(fx + 5, fy - 15, 2.2, 8);
    ctx.strokeRect(fx + 5, fy - 15, 2.2, 8);
  }
  // Schloss mit Turm und Fahne
  ctx.fillStyle = '#e2d6bd';
  ctx.strokeStyle = '#2c2418';
  ctx.lineWidth = 1;
  ctx.fillRect(-7, -4, 14, 9);
  ctx.strokeRect(-7, -4, 14, 9);
  ctx.fillRect(-4, -14, 8, 11);
  ctx.strokeRect(-4, -14, 8, 11);
  for (let k = -7; k < 7; k += 3) ctx.fillRect(k, -6, 2, 2);
  ctx.beginPath();
  ctx.moveTo(-5, -14);
  ctx.lineTo(0, -22);
  ctx.lineTo(5, -14);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#2c2418';
  ctx.fillRect(-1.5, 0, 3, 5);
  ctx.beginPath();
  ctx.moveTo(0, -22);
  ctx.lineTo(0, -30);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -30);
  ctx.quadraticCurveTo(4, -31, 8, -29);
  ctx.lineTo(8, -25.5);
  ctx.quadraticCurveTo(4, -27.5, 0, -26.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Truppenfiguren (Bildschirmkoordinaten, s = Maßstab, y = Fußlinie)
// ---------------------------------------------------------------------------

export function drawSoldier(ctx: Ctx, type: UnitType, x: number, y: number, s: number, color: string): void {
  const dark = '#241c14';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (type === 'inf') {
    shadowEllipse(ctx, x + 1 * s, y, 6 * s, 1.8 * s, 0.3);
    ctx.strokeStyle = dark;
    ctx.lineWidth = 2.1 * s;
    ctx.beginPath();
    ctx.moveTo(x - 1.6 * s, y - 0.5 * s);
    ctx.lineTo(x - 1.2 * s, y - 7 * s);
    ctx.moveTo(x + 1.6 * s, y - 0.5 * s);
    ctx.lineTo(x + 1.2 * s, y - 7 * s);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.strokeStyle = dark;
    ctx.lineWidth = 0.9 * s;
    ctx.beginPath();
    ctx.rect(x - 3.3 * s, y - 15 * s, 6.6 * s, 8.6 * s);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#f3ead6';
    ctx.lineWidth = 0.9 * s;
    ctx.beginPath();
    ctx.moveTo(x - 3 * s, y - 14.5 * s);
    ctx.lineTo(x + 3 * s, y - 8 * s);
    ctx.moveTo(x + 3 * s, y - 14.5 * s);
    ctx.lineTo(x - 3 * s, y - 8 * s);
    ctx.stroke();
    ctx.fillStyle = '#e8c39e';
    ctx.beginPath();
    ctx.arc(x, y - 17.3 * s, 2.4 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = dark;
    ctx.fillRect(x - 2.5 * s, y - 23 * s, 5 * s, 4.2 * s);
    ctx.fillStyle = '#c9a84a';
    ctx.fillRect(x - 0.6 * s, y - 25.2 * s, 1.2 * s, 2.4 * s);
    ctx.strokeStyle = '#5a3a1e';
    ctx.lineWidth = 1.3 * s;
    ctx.beginPath();
    ctx.moveTo(x + 4.6 * s, y - 3 * s);
    ctx.lineTo(x + 4.6 * s, y - 25 * s);
    ctx.stroke();
    ctx.strokeStyle = '#c8cfd6';
    ctx.lineWidth = 0.8 * s;
    ctx.beginPath();
    ctx.moveTo(x + 4.6 * s, y - 25 * s);
    ctx.lineTo(x + 4.6 * s, y - 29 * s);
    ctx.stroke();
  } else if (type === 'kav') {
    shadowEllipse(ctx, x, y, 10 * s, 2 * s, 0.3);
    ctx.strokeStyle = '#3e2614';
    ctx.lineWidth = 1.6 * s;
    ctx.beginPath();
    for (const lx of [-6, -3.5, 3.5, 6]) {
      ctx.moveTo(x + lx * s, y - 6 * s);
      ctx.lineTo(x + (lx + (lx > 0 ? 0.8 : -0.6)) * s, y);
    }
    ctx.stroke();
    ctx.fillStyle = '#6b4423';
    ctx.strokeStyle = dark;
    ctx.lineWidth = 0.8 * s;
    ctx.beginPath();
    ctx.ellipse(x, y - 8 * s, 8 * s, 3.8 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + 5.5 * s, y - 10.5 * s);
    ctx.lineTo(x + 9 * s, y - 16.5 * s);
    ctx.lineTo(x + 12.5 * s, y - 15.5 * s);
    ctx.lineTo(x + 8.5 * s, y - 8.5 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#3e2614';
    ctx.lineWidth = 1.4 * s;
    ctx.beginPath();
    ctx.moveTo(x - 7.8 * s, y - 9 * s);
    ctx.quadraticCurveTo(x - 11 * s, y - 6 * s, x - 10 * s, y - 2 * s);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.strokeStyle = dark;
    ctx.lineWidth = 0.8 * s;
    ctx.beginPath();
    ctx.rect(x - 2.5 * s, y - 18.5 * s, 5 * s, 7 * s);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e8c39e';
    ctx.beginPath();
    ctx.arc(x, y - 20.8 * s, 2.2 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c9a84a';
    ctx.beginPath();
    ctx.arc(x, y - 22.3 * s, 2.3 * s, Math.PI, 0);
    ctx.fill();
    ctx.strokeStyle = '#d8dee4';
    ctx.lineWidth = 1 * s;
    ctx.beginPath();
    ctx.moveTo(x + 2.5 * s, y - 16 * s);
    ctx.lineTo(x + 7.5 * s, y - 25 * s);
    ctx.stroke();
  } else {
    shadowEllipse(ctx, x, y, 10 * s, 2 * s, 0.3);
    ctx.strokeStyle = '#5a3a1e';
    ctx.lineWidth = 2.4 * s;
    ctx.beginPath();
    ctx.moveTo(x - 9 * s, y - 0.8 * s);
    ctx.lineTo(x + 1 * s, y - 5 * s);
    ctx.stroke();
    ctx.save();
    ctx.translate(x - 1 * s, y - 7 * s);
    ctx.rotate(-0.32);
    ctx.fillStyle = '#3a3f44';
    ctx.strokeStyle = dark;
    ctx.lineWidth = 0.8 * s;
    ctx.beginPath();
    ctx.rect(-2.5 * s, -2 * s, 14 * s, 4 * s);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = '#6b4423';
    ctx.lineWidth = 1.6 * s;
    ctx.beginPath();
    ctx.arc(x, y - 4.8 * s, 4.6 * s, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 0.8 * s;
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 4;
      ctx.moveTo(x + Math.cos(a) * 4.6 * s, y - 4.8 * s + Math.sin(a) * 4.6 * s);
      ctx.lineTo(x - Math.cos(a) * 4.6 * s, y - 4.8 * s - Math.sin(a) * 4.6 * s);
    }
    ctx.stroke();
    // Fahne in Landesfarbe
    ctx.strokeStyle = dark;
    ctx.lineWidth = 0.9 * s;
    ctx.beginPath();
    ctx.moveTo(x - 7 * s, y - 1 * s);
    ctx.lineTo(x - 7 * s, y - 19 * s);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillRect(x - 7 * s, y - 19 * s, 6 * s, 4 * s);
  }
}

// ---------------------------------------------------------------------------
// Kompassrose (Bildschirmkoordinaten)
// ---------------------------------------------------------------------------

export function drawCompass(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = 'rgba(244,236,217,0.75)';
  ctx.strokeStyle = '#5a4630';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
  ctx.stroke();
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4 - Math.PI / 2;
    const long = k % 2 === 0;
    const len = long ? r * 0.92 : r * 0.55;
    const wdt = long ? r * 0.16 : r * 0.11;
    const tipX = Math.cos(a) * len;
    const tipY = Math.sin(a) * len;
    const lx = Math.cos(a - Math.PI / 2) * wdt;
    const ly = Math.sin(a - Math.PI / 2) * wdt;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(lx, ly);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fillStyle = k === 0 ? '#9a3226' : '#2c2418';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(-lx, -ly);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fillStyle = k === 0 ? '#d0705e' : '#efe4cc';
    ctx.fill();
    ctx.strokeStyle = '#2c2418';
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }
  ctx.fillStyle = '#2c2418';
  ctx.font = `bold ${Math.round(r * 0.32)}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', 0, -r - r * 0.25);
  ctx.restore();
}

export function drawVignette(ctx: Ctx, w: number, h: number): void {
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.45, w / 2, h / 2, Math.max(w, h) * 0.78);
  g.addColorStop(0, 'rgba(40,25,10,0)');
  g.addColorStop(1, 'rgba(40,25,10,0.32)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

// ---------------------------------------------------------------------------
// Verkehrsbauten und Bodenschätze
// ---------------------------------------------------------------------------

export function drawDepot(ctx: Ctx, cx: number, cy: number): void {
  const x = cx + 6;
  const y = cy - 1;
  shadowEllipse(ctx, x + 6, y + 1, 9, 2.2, 0.25);
  ctx.fillStyle = '#9a6a3a';
  ctx.strokeStyle = '#2c2418';
  ctx.lineWidth = 0.8;
  ctx.fillRect(x, y - 7, 12, 7);
  ctx.strokeRect(x, y - 7, 12, 7);
  ctx.beginPath();
  ctx.moveTo(x - 1.5, y - 7);
  ctx.lineTo(x + 6, y - 11);
  ctx.lineTo(x + 13.5, y - 7);
  ctx.closePath();
  ctx.fillStyle = '#5c4a3a';
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#3a2a1a';
  ctx.fillRect(x + 4, y - 5, 4, 5);
  // Rampe mit Kisten
  ctx.fillStyle = '#c9a473';
  ctx.fillRect(x - 4, y - 3, 3, 3);
  ctx.strokeRect(x - 4, y - 3, 3, 3);
}

export function drawPort(ctx: Ctx, cx: number, cy: number, dx: number, dy: number): void {
  // Steg in Richtung Wasser (dx, dy normiert)
  const len = 18;
  const nx = -dy;
  const ny = dx;
  ctx.strokeStyle = '#5a3a1e';
  ctx.lineWidth = 4;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(cx + dx * 6, cy + dy * 6);
  ctx.lineTo(cx + dx * len, cy + dy * len);
  ctx.stroke();
  ctx.strokeStyle = '#2c2418';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  for (let k = 8; k <= len; k += 3) {
    ctx.moveTo(cx + dx * k + nx * 2, cy + dy * k + ny * 2);
    ctx.lineTo(cx + dx * k - nx * 2, cy + dy * k - ny * 2);
  }
  ctx.stroke();
  // Lagerhaus
  ctx.fillStyle = '#d8ccb4';
  ctx.strokeStyle = '#2c2418';
  ctx.fillRect(cx - 7, cy - 6, 10, 7);
  ctx.strokeRect(cx - 7, cy - 6, 10, 7);
  ctx.fillStyle = '#4a5f73';
  ctx.beginPath();
  ctx.moveTo(cx - 8, cy - 6);
  ctx.lineTo(cx - 2, cy - 10);
  ctx.lineTo(cx + 4, cy - 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // kleines Segelschiff am Steg
  const sx = cx + dx * len + nx * 7;
  const sy = cy + dy * len + ny * 7;
  ctx.fillStyle = '#6b4a2a';
  ctx.beginPath();
  ctx.moveTo(sx - 5, sy);
  ctx.lineTo(sx + 5, sy);
  ctx.lineTo(sx + 3, sy + 2.5);
  ctx.lineTo(sx - 3, sy + 2.5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#2c2418';
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx, sy - 8);
  ctx.stroke();
  ctx.fillStyle = '#f4ecd9';
  ctx.beginPath();
  ctx.moveTo(sx + 0.5, sy - 7.5);
  ctx.lineTo(sx + 5, sy - 2);
  ctx.lineTo(sx + 0.5, sy - 1.5);
  ctx.closePath();
  ctx.fill();
}

export function drawWell(ctx: Ctx, cx: number, cy: number): void {
  const x = cx - 8;
  const y = cy + 9;
  shadowEllipse(ctx, x + 2, y, 6, 1.8, 0.25);
  ctx.strokeStyle = '#2a2420';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x - 5, y);
  ctx.lineTo(x, y - 18);
  ctx.lineTo(x + 5, y);
  for (let k = 1; k < 4; k++) {
    const yy = y - k * 4.5;
    const w = 5 - k * 1.2;
    ctx.moveTo(x - w, yy);
    ctx.lineTo(x + w, yy);
  }
  ctx.stroke();
  ctx.fillStyle = '#1e1a16';
  ctx.beginPath();
  ctx.ellipse(x + 6, y - 0.5, 3.5, 1.6, 0, 0, Math.PI * 2);
  ctx.fill();
}

export function drawOilSeep(ctx: Ctx, cx: number, cy: number): void {
  ctx.fillStyle = 'rgba(20,16,12,0.85)';
  ctx.beginPath();
  ctx.ellipse(cx - 9, cy + 8, 4.5, 2, 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(120,120,160,0.6)';
  ctx.beginPath();
  ctx.ellipse(cx - 10, cy + 7.4, 1.6, 0.6, 0.3, 0, Math.PI * 2);
  ctx.fill();
}

export function drawRichVein(ctx: Ctx, cx: number, cy: number): void {
  ctx.strokeStyle = 'rgba(255,240,190,0.95)';
  ctx.lineWidth = 1.1;
  const x = cx + 11;
  const y = cy + 4;
  ctx.beginPath();
  ctx.moveTo(x - 3, y);
  ctx.lineTo(x + 3, y);
  ctx.moveTo(x, y - 3);
  ctx.lineTo(x, y + 3);
  ctx.moveTo(x - 2, y - 2);
  ctx.lineTo(x + 2, y + 2);
  ctx.moveTo(x + 2, y - 2);
  ctx.lineTo(x - 2, y + 2);
  ctx.stroke();
}

// ---------------------------------------------------------------------------
// Schiffe (Bildschirmkoordinaten, Wasserlinie bei y)
// ---------------------------------------------------------------------------

export type ShipSprite = 'fregatte' | 'panzer' | 'schlacht' | 'segler' | 'dampfer';

function hull(ctx: Ctx, x: number, y: number, len: number, depth: number, color: string, facing: 1 | -1): void {
  const half = len / 2;
  ctx.fillStyle = 'rgba(10,25,40,0.28)';
  ctx.beginPath();
  ctx.ellipse(x, y + depth * 0.4, half * 1.05, depth * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.strokeStyle = '#1c140c';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(x - half * facing, y - depth);
  ctx.lineTo(x + (half + depth * 0.6) * facing, y - depth * 1.15);
  ctx.quadraticCurveTo(x + half * 0.8 * facing, y + depth * 0.35, x + half * 0.55 * facing, y + depth * 0.2);
  ctx.lineTo(x - half * 0.85 * facing, y + depth * 0.2);
  ctx.quadraticCurveTo(x - half * 1.02 * facing, y - depth * 0.2, x - half * facing, y - depth);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Bugwelle
  ctx.strokeStyle = 'rgba(240,248,255,0.75)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + half * 0.5 * facing, y + depth * 0.25);
  ctx.quadraticCurveTo(x + half * 0.85 * facing, y + depth * 0.5, x + (half + 3) * facing, y + depth * 0.1);
  ctx.stroke();
}

function sail(ctx: Ctx, x: number, top: number, h: number, w: number): void {
  ctx.fillStyle = '#f6f1e2';
  ctx.strokeStyle = '#8a7c62';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(x - w / 2, top);
  ctx.quadraticCurveTo(x + w * 0.15, top + h / 2, x - w / 2, top + h);
  ctx.lineTo(x + w / 2, top + h);
  ctx.quadraticCurveTo(x + w * 0.75, top + h / 2, x + w / 2, top);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function pennant(ctx: Ctx, x: number, y: number, s: number, color: string, facing: 1 | -1): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = '#1c140c';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - 8 * s * facing, y + 2 * s);
  ctx.lineTo(x, y + 4.2 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

/** Zeichnet ein Schiff. s = Maßstab (1 ≈ 30 px lang), facing = Fahrtrichtung. */
export function drawShip(ctx: Ctx, kind: ShipSprite, x: number, y: number, s: number, color: string, facing: 1 | -1 = 1): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const len = (kind === 'schlacht' ? 34 : kind === 'segler' || kind === 'dampfer' ? 26 : 30) * s;
  const depth = 4.2 * s;
  const iron = kind === 'panzer' || kind === 'schlacht' || kind === 'dampfer';
  hull(ctx, x, y, len, depth, iron ? '#4a5058' : '#6b4524', facing);
  const deck = y - depth * 1.05;
  if (!iron) {
    // Weißer Streifen mit Stückpforten
    ctx.fillStyle = '#e8dcc0';
    ctx.fillRect(x - len * 0.4, deck + depth * 0.25, len * 0.8, depth * 0.3);
    if (kind === 'fregatte') {
      ctx.fillStyle = '#1c140c';
      for (let k = 0; k < 5; k++) ctx.fillRect(x - len * 0.32 + k * len * 0.15, deck + depth * 0.3, 1.4 * s, 1.1 * s);
    }
  }
  ctx.strokeStyle = '#3a2a18';
  ctx.lineWidth = 1.1 * s;
  if (kind === 'fregatte') {
    const masts = [-0.25, 0.05, 0.3];
    masts.forEach((m, k) => {
      const mx = x + m * len * facing;
      const mh = (k === 1 ? 24 : 20) * s;
      ctx.beginPath();
      ctx.moveTo(mx, deck);
      ctx.lineTo(mx, deck - mh);
      ctx.stroke();
      sail(ctx, mx, deck - mh + 2 * s, 7 * s, 8 * s);
      sail(ctx, mx, deck - mh + 10 * s, 8 * s, 10 * s);
      if (k === 1) pennant(ctx, mx, deck - mh - 1 * s, s, color, facing);
    });
  } else if (kind === 'segler') {
    const mx = x;
    ctx.beginPath();
    ctx.moveTo(mx, deck);
    ctx.lineTo(mx, deck - 18 * s);
    ctx.stroke();
    sail(ctx, mx, deck - 16 * s, 12 * s, 11 * s);
    pennant(ctx, mx, deck - 19 * s, s, color, facing);
    // Ladung
    ctx.fillStyle = '#a07a44';
    ctx.strokeStyle = '#4a3420';
    ctx.lineWidth = 0.6;
    for (let k = 0; k < 2; k++) {
      ctx.fillRect(x + (k ? 5 : -10) * s * facing - 2.5 * s, deck - 4 * s, 5 * s, 4 * s);
      ctx.strokeRect(x + (k ? 5 : -10) * s * facing - 2.5 * s, deck - 4 * s, 5 * s, 4 * s);
    }
  } else {
    // Dampfer: Aufbauten und Schornsteine
    const sup = kind === 'schlacht' ? 0.45 : 0.32;
    ctx.fillStyle = kind === 'dampfer' ? '#d9cfb8' : '#7d858e';
    ctx.strokeStyle = '#1c140c';
    ctx.lineWidth = 0.7;
    ctx.fillRect(x - len * sup * 0.5, deck - 5 * s, len * sup, 5 * s);
    ctx.strokeRect(x - len * sup * 0.5, deck - 5 * s, len * sup, 5 * s);
    const funnels = kind === 'schlacht' ? [-0.08, 0.08] : [0];
    for (const f of funnels) {
      const fx = x + f * len * facing;
      ctx.fillStyle = '#2b2b2b';
      ctx.fillRect(fx - 1.8 * s, deck - 12 * s, 3.6 * s, 7 * s);
      ctx.fillStyle = color;
      ctx.fillRect(fx - 1.8 * s, deck - 12 * s, 3.6 * s, 1.8 * s);
    }
    // Mast mit Flagge
    const mx = x - len * 0.22 * facing;
    ctx.strokeStyle = '#2a2a2a';
    ctx.lineWidth = 0.9 * s;
    ctx.beginPath();
    ctx.moveTo(mx, deck - 5 * s);
    ctx.lineTo(mx, deck - 17 * s);
    ctx.stroke();
    pennant(ctx, mx, deck - 17 * s, s, color, facing);
    if (kind === 'panzer') sail(ctx, mx, deck - 15 * s, 8 * s, 8 * s);
    if (kind === 'schlacht' || kind === 'panzer') {
      // Geschütztürme
      for (const t of kind === 'schlacht' ? [0.32, -0.32] : [0.3]) {
        const tx = x + t * len * facing;
        ctx.fillStyle = '#5c646d';
        ctx.beginPath();
        ctx.ellipse(tx, deck - 1.5 * s, 3.2 * s, 2 * s, 0, Math.PI, 0);
        ctx.fill();
        ctx.strokeStyle = '#2a2a2a';
        ctx.lineWidth = 1.2 * s;
        ctx.beginPath();
        ctx.moveTo(tx, deck - 2.5 * s);
        ctx.lineTo(tx + 6 * s * Math.sign(t) * facing, deck - 3 * s);
        ctx.stroke();
      }
    }
    if (kind === 'dampfer') {
      ctx.fillStyle = '#a07a44';
      ctx.fillRect(x + len * 0.25 * facing - 3 * s, deck - 3.5 * s, 6 * s, 3.5 * s);
    }
  }
  ctx.restore();
}

/** Schornsteinpositionen eines Dampfschiffs für den Rauch (relativ zur Wasserlinie). */
export function shipFunnels(kind: ShipSprite, x: number, y: number, s: number, facing: 1 | -1 = 1): Array<[number, number]> {
  const len = (kind === 'schlacht' ? 34 : kind === 'dampfer' ? 26 : 30) * s;
  const deck = y - 4.2 * s * 1.05;
  if (kind === 'schlacht') return [-0.08, 0.08].map((f) => [x + f * len * facing, deck - 12 * s]);
  if (kind === 'panzer' || kind === 'dampfer') return [[x, deck - 12 * s]];
  return [];
}

// ---------------------------------------------------------------------------
// Sonderkulturen, Fischgründe, Edelsteine
// ---------------------------------------------------------------------------

/** Obstgarten: Reihen kleiner Bäume, im Frühjahr blühend, im Herbst mit Früchten. */
export function drawOrchard(ctx: Ctx, i: number, cx: number, cy: number, season: Season): void {
  const r = (k: number) => seeded(i, k + 300);
  const autumn = season === 'herbst';
  ctx.save();
  ctx.translate(cx, cy + 2);
  ctx.rotate((r(1) - 0.5) * 0.5);
  // Grasstreifen zwischen den Reihen
  ctx.fillStyle = autumn ? 'rgba(150,150,60,0.35)' : 'rgba(110,160,60,0.35)';
  ctx.fillRect(-17, -11, 34, 22);
  const trees: Array<[number, number]> = [];
  for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) trees.push([-13 + col * 8.5 + (row % 2) * 3, -8 + row * 8]);
  for (const [x, y] of trees) {
    shadowEllipse(ctx, x + 1.2, y + 2.4, 3.2, 1.1);
    ctx.fillStyle = '#5a3a1e';
    ctx.fillRect(x - 0.6, y - 1, 1.2, 3.2);
    ctx.fillStyle = autumn ? '#6f8a34' : '#5f9a44';
    ctx.beginPath();
    ctx.arc(x, y - 2.2, 3.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = autumn ? '#c8483a' : '#f6e6ee';
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      ctx.arc(x + (r(k + x) - 0.5) * 4, y - 2.5 + (r(k + y + 7) - 0.5) * 3.6, autumn ? 0.9 : 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Baumwollfeld: grüne Stauden, im Herbst mit weißen Kapseln. */
export function drawCottonField(ctx: Ctx, i: number, cx: number, cy: number, season: Season): void {
  const r = (k: number) => seeded(i, k + 340);
  const autumn = season === 'herbst';
  ctx.save();
  ctx.translate(cx, cy + 2);
  ctx.rotate((r(1) - 0.5) * 0.6);
  ctx.fillStyle = autumn ? 'rgba(170,150,90,0.5)' : 'rgba(140,150,80,0.45)';
  ctx.fillRect(-17, -10, 34, 20);
  ctx.strokeStyle = autumn ? 'rgba(110,90,40,0.6)' : 'rgba(80,100,40,0.6)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  for (let row = -8; row <= 8; row += 4) {
    ctx.moveTo(-16, row);
    ctx.lineTo(16, row);
  }
  ctx.stroke();
  for (let row = -8; row <= 8; row += 4) {
    for (let x = -14; x <= 14; x += 4) {
      const jx = x + (r(x * 3 + row) - 0.5) * 1.5;
      ctx.fillStyle = autumn ? '#6a7a3a' : '#5f8a3a';
      ctx.beginPath();
      ctx.arc(jx, row - 0.6, 1.3, 0, Math.PI * 2);
      ctx.fill();
      if (autumn || r(x + row * 5) < 0.25) {
        ctx.fillStyle = '#fbfaf2';
        ctx.beginPath();
        ctx.arc(jx + 0.4, row - 1.4, autumn ? 1.1 : 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

/** Fischgrund: Fischschwarm und Wellenringe auf dem Wasser. */
export function drawFishGround(ctx: Ctx, i: number, cx: number, cy: number): void {
  const r = (k: number) => seeded(i, k + 380);
  ctx.strokeStyle = 'rgba(235,245,250,0.55)';
  ctx.lineWidth = 0.9;
  for (let k = 0; k < 2; k++) {
    const x = cx + (r(k) - 0.5) * 18;
    const y = cy + (r(k + 3) - 0.5) * 12;
    ctx.beginPath();
    ctx.ellipse(x, y, 4 + k * 2.5, 1.6 + k, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let k = 0; k < 3; k++) {
    const x = cx + (r(k + 6) - 0.5) * 20;
    const y = cy + (r(k + 9) - 0.5) * 14;
    const d = r(k + 12) < 0.5 ? 1 : -1;
    ctx.fillStyle = 'rgba(30,60,85,0.55)';
    ctx.beginPath();
    ctx.ellipse(x, y, 3.2, 1.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - 3 * d, y);
    ctx.lineTo(x - 5 * d, y - 1.4);
    ctx.lineTo(x - 5 * d, y + 1.4);
    ctx.closePath();
    ctx.fill();
  }
}

/** Erkundete Edelsteine: funkelnder Kristall. */
export function drawGems(ctx: Ctx, cx: number, cy: number): void {
  const x = cx + 10;
  const y = cy + 6;
  ctx.fillStyle = '#3aa0a0';
  ctx.strokeStyle = '#0f4a4a';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(x - 3.5, y - 2);
  ctx.lineTo(x - 1.5, y - 4.5);
  ctx.lineTo(x + 1.5, y - 4.5);
  ctx.lineTo(x + 3.5, y - 2);
  ctx.lineTo(x, y + 3.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = 'rgba(220,255,250,0.9)';
  ctx.beginPath();
  ctx.moveTo(x - 3.5, y - 2);
  ctx.lineTo(x + 3.5, y - 2);
  ctx.moveTo(x - 1.2, y - 3.8);
  ctx.lineTo(x - 2, y - 2.4);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  ctx.arc(x + 4.5, y - 5, 0.9, 0, Math.PI * 2);
  ctx.fill();
}
