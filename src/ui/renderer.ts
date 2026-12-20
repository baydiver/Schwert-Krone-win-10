import { NEUTRAL_COLOR, TERRAINS, unitCount } from '../engine/data';
import { adjacency, hexCorners, pixelToTile, sharedEdge, SQRT3, tileCenter } from '../engine/hex';
import type { GameState } from '../engine/types';
import { connectedTiles, tileOwner, tileYield } from '../engine/world';
import { goodImage, miscImage } from './icons';

export type MapMode = 'gelaende' | 'politisch' | 'erschliessung';

export interface RendererCallbacks {
  onTileClick(tile: number, ev: PointerEvent): void;
  onTileHover(tile: number, ev: PointerEvent | null): void;
  onRightClick(): void;
}

const HEX = 26;

function seeded(i: number, k: number): number {
  let x = (i * 374761393 + k * 668265263) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  if (f >= 0) {
    r += (255 - r) * f;
    g += (255 - g) * f;
    b += (255 - b) * f;
  } else {
    r *= 1 + f;
    g *= 1 + f;
    b *= 1 + f;
  }
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
}

function alpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export class MapRenderer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private getState: () => GameState | null;
  private cb: RendererCallbacks;
  camX = 0;
  camY = 0;
  zoom = 1;
  mode: MapMode = 'gelaende';
  hoverTile = -1;
  selectedTile = -1;
  railMode = false;
  railPreviewOk: ((tile: number) => boolean) | null = null;
  showLabels = true;
  private layer: HTMLCanvasElement | null = null;
  private layerScale = 0;
  private layerDirty = true;
  private frameRequested = false;
  private dpr = 1;
  private drag: { x: number; y: number; camX: number; camY: number; moved: boolean; id: number } | null = null;

  constructor(canvas: HTMLCanvasElement, getState: () => GameState | null, cb: RendererCallbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.getState = getState;
    this.cb = cb;
    this.bindEvents();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    this.resize();
    // Symbole laden asynchron: nach dem Laden neu zeichnen
    for (const img of [goodImage('gold'), miscImage('swords')]) img.addEventListener('load', () => this.invalidate(true));
  }

  get hexSize(): number {
    return HEX;
  }

  worldSize(): [number, number] {
    const s = this.getState();
    if (!s) return [1, 1];
    return [HEX * SQRT3 * (s.width + 0.5), HEX * 1.5 * (s.height - 1) + HEX * 2];
  }

  resize(): void {
    const parent = this.canvas.parentElement!;
    // Mittelpunkt der Ansicht beibehalten (z. B. beim Maximieren des Fensters)
    const [oldW, oldH] = this.viewSize();
    const centerX = this.camX + oldW / this.zoom / 2;
    const centerY = this.camY + oldH / this.zoom / 2;
    this.dpr = window.devicePixelRatio || 1;
    const w = parent.clientWidth;
    const hgt = parent.clientHeight;
    if (w === 0 || hgt === 0) return;
    this.canvas.width = Math.max(1, Math.round(w * this.dpr));
    this.canvas.height = Math.max(1, Math.round(hgt * this.dpr));
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${hgt}px`;
    if (oldW > 1 && oldH > 1) {
      this.camX = centerX - w / this.zoom / 2;
      this.camY = centerY - hgt / this.zoom / 2;
    }
    this.clampCamera();
    this.invalidate();
  }

  /** Neu zeichnen; mit `full` wird auch die zwischengespeicherte Kartenebene erneuert. */
  invalidate(full = false): void {
    if (full) this.layerDirty = true;
    if (this.frameRequested) return;
    this.frameRequested = true;
    requestAnimationFrame(() => {
      this.frameRequested = false;
      this.draw();
    });
  }

  private viewSize(): [number, number] {
    return [this.canvas.width / this.dpr, this.canvas.height / this.dpr];
  }

  clampCamera(): void {
    const [ww, wh] = this.worldSize();
    const [vw, vh] = this.viewSize();
    const viewW = vw / this.zoom;
    const viewH = vh / this.zoom;
    const marginX = Math.min(viewW * 0.15, 160);
    const marginY = Math.min(viewH * 0.15, 120);
    if (viewW >= ww) this.camX = (ww - viewW) / 2;
    else this.camX = Math.max(-marginX, Math.min(ww - viewW + marginX, this.camX));
    if (viewH >= wh) this.camY = (wh - viewH) / 2;
    else this.camY = Math.max(-marginY, Math.min(wh - viewH + marginY, this.camY));
  }

  centerOn(tile: number): void {
    const s = this.getState();
    if (!s) return;
    const [x, y] = tileCenter(tile % s.width, Math.floor(tile / s.width), HEX);
    const [vw, vh] = this.viewSize();
    this.camX = x - vw / this.zoom / 2;
    this.camY = y - vh / this.zoom / 2;
    this.clampCamera();
    this.invalidate();
  }

  zoomAt(factor: number, sx: number, sy: number): void {
    const newZoom = Math.max(0.35, Math.min(2.6, this.zoom * factor));
    const wx = sx / this.zoom + this.camX;
    const wy = sy / this.zoom + this.camY;
    this.zoom = newZoom;
    this.camX = wx - sx / this.zoom;
    this.camY = wy - sy / this.zoom;
    this.clampCamera();
    this.invalidate();
  }

  pan(dx: number, dy: number): void {
    this.camX += dx / this.zoom;
    this.camY += dy / this.zoom;
    this.clampCamera();
    this.invalidate();
  }

  screenToTile(sx: number, sy: number): number {
    const s = this.getState();
    if (!s) return -1;
    const wx = sx / this.zoom + this.camX;
    const wy = sy / this.zoom + this.camY;
    const [col, row] = pixelToTile(wx, wy, HEX);
    if (col < 0 || row < 0 || col >= s.width || row >= s.height) return -1;
    return row * s.width + col;
  }

  private bindEvents(): void {
    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      if (e.button === 2) {
        this.cb.onRightClick();
        return;
      }
      c.setPointerCapture(e.pointerId);
      this.drag = { x: e.clientX, y: e.clientY, camX: this.camX, camY: this.camY, moved: false, id: e.pointerId };
    });
    c.addEventListener('pointermove', (e) => {
      const rect = c.getBoundingClientRect();
      if (this.drag && this.drag.id === e.pointerId) {
        const dx = e.clientX - this.drag.x;
        const dy = e.clientY - this.drag.y;
        if (!this.drag.moved && Math.hypot(dx, dy) > 5) this.drag.moved = true;
        if (this.drag.moved) {
          this.camX = this.drag.camX - dx / this.zoom;
          this.camY = this.drag.camY - dy / this.zoom;
          this.clampCamera();
          this.invalidate();
          c.style.cursor = 'grabbing';
          return;
        }
      }
      const tile = this.screenToTile(e.clientX - rect.left, e.clientY - rect.top);
      if (tile !== this.hoverTile) {
        this.hoverTile = tile;
        this.invalidate();
      }
      this.cb.onTileHover(tile, e);
    });
    c.addEventListener('pointerup', (e) => {
      if (!this.drag || this.drag.id !== e.pointerId) return;
      const wasDrag = this.drag.moved;
      this.drag = null;
      c.style.cursor = '';
      if (!wasDrag && e.button === 0) {
        const rect = c.getBoundingClientRect();
        const tile = this.screenToTile(e.clientX - rect.left, e.clientY - rect.top);
        if (tile >= 0) this.cb.onTileClick(tile, e);
      }
    });
    c.addEventListener('pointerleave', () => {
      this.hoverTile = -1;
      this.cb.onTileHover(-1, null);
      this.invalidate();
    });
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const rect = c.getBoundingClientRect();
        const factor = Math.exp(-e.deltaY * 0.0015);
        this.zoomAt(factor, e.clientX - rect.left, e.clientY - rect.top);
      },
      { passive: false },
    );
  }

  // ------------------------------------------------------------------
  // Zeichnen
  // ------------------------------------------------------------------

  draw(): void {
    const s = this.getState();
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#4d7ea1';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (!s) return;
    const wantScale = Math.min(2, Math.max(0.75, this.zoom * this.dpr));
    if (!this.layer || this.layerDirty || wantScale / this.layerScale > 1.3 || wantScale / this.layerScale < 0.6) {
      this.renderLayer(s, wantScale);
    }
    const z = this.zoom * this.dpr;
    ctx.setTransform(z, 0, 0, z, -this.camX * z, -this.camY * z);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const [ww, wh] = this.worldSize();
    ctx.drawImage(this.layer!, 0, 0, ww, wh);

    this.drawSelection(s, ctx);
    this.drawOrders(s, ctx);
    // Bildschirmraum für Beschriftungen und Truppen
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawBattles(s, ctx);
    this.drawArmies(s, ctx);
    if (this.showLabels) this.drawLabels(s, ctx);
  }

  private toScreen(x: number, y: number): [number, number] {
    return [(x - this.camX) * this.zoom, (y - this.camY) * this.zoom];
  }

  private center(s: GameState, tile: number): [number, number] {
    return tileCenter(tile % s.width, Math.floor(tile / s.width), HEX);
  }

  private hexPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, size = HEX): void {
    const pts = hexCorners(cx, cy, size);
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < 6; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  }

  private renderLayer(s: GameState, scale: number): void {
    const [ww, wh] = this.worldSize();
    const layer = this.layer ?? document.createElement('canvas');
    layer.width = Math.ceil(ww * scale);
    layer.height = Math.ceil(wh * scale);
    const ctx = layer.getContext('2d')!;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const adj = adjacency(s.width, s.height);
    const player = s.player;

    // Meer
    const grad = ctx.createLinearGradient(0, 0, 0, wh);
    grad.addColorStop(0, '#5a8db0');
    grad.addColorStop(1, '#4b7c9f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, ww, wh);

    // Flachwasser an der Küste und Wellen
    for (let i = 0; i < s.tiles.length; i++) {
      if (s.tiles[i].terrain !== 'wasser') continue;
      const [cx, cy] = this.center(s, i);
      const coastal = adj[i].some((nb) => s.tiles[nb].terrain !== 'wasser');
      if (coastal) {
        this.hexPath(ctx, cx, cy, HEX + 0.6);
        ctx.fillStyle = '#6fa0bf';
        ctx.fill();
      }
      if (seeded(i, 1) < 0.35) {
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.lineWidth = 1;
        const ox = cx + (seeded(i, 2) - 0.5) * HEX;
        const oy = cy + (seeded(i, 3) - 0.5) * HEX;
        ctx.beginPath();
        ctx.arc(ox - 4, oy, 4, Math.PI * 1.15, Math.PI * 1.85);
        ctx.arc(ox + 4, oy, 4, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      }
    }

    // Gelände
    for (let i = 0; i < s.tiles.length; i++) {
      const t = s.tiles[i];
      if (t.terrain === 'wasser') continue;
      const [cx, cy] = this.center(s, i);
      const base = TERRAINS[t.terrain].color;
      this.hexPath(ctx, cx, cy, HEX + 0.6);
      ctx.fillStyle = shade(base, (seeded(i, 4) - 0.5) * 0.12);
      ctx.fill();
      this.decorate(ctx, s, i, cx, cy);
    }

    // Küstenlinie
    ctx.strokeStyle = '#3e5b47';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < s.tiles.length; i++) {
      if (s.tiles[i].terrain === 'wasser') continue;
      const [cx, cy] = this.center(s, i);
      const pts = hexCorners(cx, cy, HEX);
      for (const nb of adj[i]) {
        if (s.tiles[nb].terrain !== 'wasser') continue;
        const e = sharedEdge(s.width, i, nb);
        ctx.moveTo(pts[e][0], pts[e][1]);
        ctx.lineTo(pts[(e + 1) % 6][0], pts[(e + 1) % 6][1]);
      }
    }
    ctx.stroke();

    // Politische Färbung
    const tintAlpha = this.mode === 'politisch' ? 0.55 : 0.2;
    for (let i = 0; i < s.tiles.length; i++) {
      if (s.tiles[i].province < 0) continue;
      const owner = tileOwner(s, i);
      const [cx, cy] = this.center(s, i);
      this.hexPath(ctx, cx, cy, HEX + 0.5);
      if (owner >= 0) ctx.fillStyle = alpha(s.nations[owner].color, tintAlpha);
      else ctx.fillStyle = this.mode === 'politisch' ? alpha(NEUTRAL_COLOR, 0.45) : 'rgba(80,70,60,0.10)';
      ctx.fill();
    }

    // Erschließung (nur eigenes Reich)
    if (this.mode === 'erschliessung' && s.nations[player].alive) {
      const conn = connectedTiles(s, player);
      for (let i = 0; i < s.tiles.length; i++) {
        if (tileOwner(s, i) !== player) continue;
        const y = tileYield(s, i);
        if (!y) continue;
        const [cx, cy] = this.center(s, i);
        this.hexPath(ctx, cx, cy, HEX - 1);
        ctx.fillStyle = conn[i] ? 'rgba(60,160,70,0.35)' : 'rgba(20,10,10,0.45)';
        ctx.fill();
        if (!conn[i]) {
          ctx.strokeStyle = 'rgba(200,60,40,0.9)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(cx - 5, cy - 5);
          ctx.lineTo(cx + 5, cy + 5);
          ctx.moveTo(cx + 5, cy - 5);
          ctx.lineTo(cx - 5, cy + 5);
          ctx.stroke();
        }
      }
    }

    // Provinz- und Reichsgrenzen
    for (let i = 0; i < s.tiles.length; i++) {
      const t = s.tiles[i];
      if (t.province < 0) continue;
      const owner = tileOwner(s, i);
      const [cx, cy] = this.center(s, i);
      const pts = hexCorners(cx, cy, HEX);
      const inner = hexCorners(cx, cy, HEX - 2.2);
      for (const nb of adj[i]) {
        const o = s.tiles[nb];
        if (o.province < 0 || o.province === t.province) continue;
        const e = sharedEdge(s.width, i, nb);
        const e2 = (e + 1) % 6;
        const nOwner = tileOwner(s, nb);
        if (nOwner !== owner) {
          ctx.strokeStyle = owner >= 0 ? s.nations[owner].color : '#7d7466';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(inner[e][0], inner[e][1]);
          ctx.lineTo(inner[e2][0], inner[e2][1]);
          ctx.stroke();
          if (nb > i) {
            ctx.strokeStyle = 'rgba(30,20,10,0.85)';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.moveTo(pts[e][0], pts[e][1]);
            ctx.lineTo(pts[e2][0], pts[e2][1]);
            ctx.stroke();
          }
        } else if (nb > i) {
          ctx.strokeStyle = 'rgba(40,30,20,0.45)';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(pts[e][0], pts[e][1]);
          ctx.lineTo(pts[e2][0], pts[e2][1]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }

    // Eisenbahn
    const isNode = (i: number) => s.tiles[i].rail || s.nations.some((n) => n.alive && n.capitalTile === i);
    const railSegs: Array<[number, number, number, number]> = [];
    for (let i = 0; i < s.tiles.length; i++) {
      if (!isNode(i)) continue;
      const [ax, ay] = this.center(s, i);
      for (const nb of adj[i]) {
        if (nb < i || !isNode(nb)) continue;
        const [bx, by] = this.center(s, nb);
        railSegs.push([ax, ay, bx, by]);
      }
    }
    ctx.lineCap = 'round';
    for (const [ax, ay, bx, by] of railSegs) {
      // Schwellen
      const len = Math.hypot(bx - ax, by - ay);
      const nx = (by - ay) / len;
      const ny = -(bx - ax) / len;
      ctx.strokeStyle = '#6b4a2a';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let k = 0.12; k < 1; k += 0.16) {
        const px = ax + (bx - ax) * k;
        const py = ay + (by - ay) * k;
        ctx.moveTo(px - nx * 3.4, py - ny * 3.4);
        ctx.lineTo(px + nx * 3.4, py + ny * 3.4);
      }
      ctx.stroke();
      ctx.strokeStyle = '#2a2420';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(ax - nx * 1.8, ay - ny * 1.8);
      ctx.lineTo(bx - nx * 1.8, by - ny * 1.8);
      ctx.moveTo(ax + nx * 1.8, ay + ny * 1.8);
      ctx.lineTo(bx + nx * 1.8, by + ny * 1.8);
      ctx.stroke();
    }
    for (let i = 0; i < s.tiles.length; i++) {
      if (!s.tiles[i].rail) continue;
      const [cx, cy] = this.center(s, i);
      ctx.fillStyle = '#2a2420';
      ctx.beginPath();
      ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ausbaustufen und Gold
    const gold = goodImage('gold');
    for (let i = 0; i < s.tiles.length; i++) {
      const t = s.tiles[i];
      if (t.province < 0) continue;
      const [cx, cy] = this.center(s, i);
      if (t.gold && gold.complete) ctx.drawImage(gold, cx + 4, cy - 15, 11, 11);
      if (t.level > 0) {
        for (let k = 0; k < t.level; k++) {
          const px = cx - (t.level - 1) * 3.5 + k * 7;
          const py = cy + HEX * 0.62;
          ctx.beginPath();
          ctx.arc(px, py, 2.6, 0, Math.PI * 2);
          ctx.fillStyle = '#f6eed8';
          ctx.fill();
          ctx.strokeStyle = '#3a2f25';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    }

    // Hauptstädte
    for (const n of s.nations) {
      if (!n.alive) continue;
      const [cx, cy] = this.center(s, n.capitalTile);
      this.drawCity(ctx, cx, cy, n.color);
    }
    // Ehemalige Hauptstädte gefallener Nationen als kleine Städte
    for (const n of s.nations) {
      if (n.alive) continue;
      const [cx, cy] = this.center(s, n.capitalTile);
      const owner = tileOwner(s, n.capitalTile);
      this.drawCity(ctx, cx, cy, owner >= 0 ? s.nations[owner].color : NEUTRAL_COLOR, 0.75);
    }

    this.layer = layer;
    this.layerScale = scale;
    this.layerDirty = false;
  }

  private drawCity(ctx: CanvasRenderingContext2D, cx: number, cy: number, color: string, k = 1): void {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(k, k);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(0, 9, 15, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    const house = (x: number, y: number, w: number, hgt: number, roof: string) => {
      ctx.fillStyle = '#efe4cc';
      ctx.strokeStyle = '#2c2418';
      ctx.lineWidth = 0.9;
      ctx.fillRect(x, y, w, hgt);
      ctx.strokeRect(x, y, w, hgt);
      ctx.beginPath();
      ctx.moveTo(x - 1, y);
      ctx.lineTo(x + w / 2, y - w * 0.6);
      ctx.lineTo(x + w + 1, y);
      ctx.closePath();
      ctx.fillStyle = roof;
      ctx.fill();
      ctx.stroke();
    };
    house(-13, 0, 7, 7, '#9a3b2b');
    house(6, 1, 7, 6, '#9a3b2b');
    // Turm
    ctx.fillStyle = '#d8cbb0';
    ctx.strokeStyle = '#2c2418';
    ctx.fillRect(-4, -9, 8, 17);
    ctx.strokeRect(-4, -9, 8, 17);
    ctx.beginPath();
    ctx.moveTo(-5, -9);
    ctx.lineTo(0, -17);
    ctx.lineTo(5, -9);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#2c2418';
    ctx.fillRect(-1.5, 2, 3, 6);
    ctx.beginPath();
    ctx.moveTo(0, -17);
    ctx.lineTo(0, -23);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillRect(0, -23, 6, 3.5);
    ctx.restore();
  }

  private decorate(ctx: CanvasRenderingContext2D, s: GameState, i: number, cx: number, cy: number): void {
    const t = s.tiles[i].terrain;
    const r = (k: number) => seeded(i, k + 10);
    const isCapital = s.nations.some((n) => n.capitalTile === i);
    if (isCapital) return;
    switch (t) {
      case 'acker': {
        ctx.strokeStyle = 'rgba(140,110,40,0.55)';
        ctx.lineWidth = 1.2;
        const ang = r(1) < 0.5 ? 0.5 : -0.5;
        ctx.beginPath();
        for (let k = -2; k <= 2; k++) {
          const ox = cx + k * 6;
          ctx.moveTo(ox - 7, cy + 7 * ang + 2);
          ctx.lineTo(ox + 7, cy - 7 * ang + 2);
        }
        ctx.stroke();
        // Ähre
        ctx.strokeStyle = '#a07c22';
        ctx.lineWidth = 1;
        ctx.beginPath();
        const ex = cx + (r(2) - 0.5) * 10;
        const ey = cy - 6;
        ctx.moveTo(ex, ey + 8);
        ctx.lineTo(ex, ey - 4);
        for (let k = 0; k < 3; k++) {
          ctx.moveTo(ex, ey - 2 + k * 3);
          ctx.lineTo(ex - 2.5, ey - 4 + k * 3);
          ctx.moveTo(ex, ey - 2 + k * 3);
          ctx.lineTo(ex + 2.5, ey - 4 + k * 3);
        }
        ctx.stroke();
        break;
      }
      case 'weide': {
        ctx.strokeStyle = 'rgba(60,100,40,0.7)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const x = cx + (r(k) - 0.5) * 30;
          const y = cy + (r(k + 5) - 0.5) * 22;
          ctx.moveTo(x - 2.5, y - 3);
          ctx.lineTo(x, y);
          ctx.lineTo(x + 2.5, y - 3);
        }
        ctx.stroke();
        // Schafe
        for (let k = 0; k < 2; k++) {
          const x = cx + (r(k + 20) - 0.5) * 22;
          const y = cy + (r(k + 25) - 0.5) * 14;
          ctx.fillStyle = '#f4efe2';
          ctx.strokeStyle = '#5a5246';
          ctx.lineWidth = 0.7;
          ctx.beginPath();
          ctx.ellipse(x, y, 3.4, 2.4, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#3a342e';
          ctx.beginPath();
          ctx.arc(x + 3.2, y - 0.6, 1.1, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'steppe': {
        ctx.fillStyle = 'rgba(120,95,50,0.55)';
        for (let k = 0; k < 7; k++) {
          const x = cx + (r(k) - 0.5) * 32;
          const y = cy + (r(k + 7) - 0.5) * 24;
          ctx.fillRect(x, y, 1.6, 1.6);
        }
        // Rind
        const x = cx + (r(30) - 0.5) * 12;
        const y = cy + (r(31) - 0.5) * 8;
        ctx.fillStyle = '#7a4a2a';
        ctx.beginPath();
        ctx.ellipse(x, y, 4.5, 2.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(x - 3.5, y, 1.2, 3.5);
        ctx.fillRect(x + 2.5, y, 1.2, 3.5);
        ctx.beginPath();
        ctx.arc(x + 5, y - 1.5, 1.8, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'wald': {
        const trees = 4;
        for (let k = 0; k < trees; k++) {
          const x = cx + (r(k) - 0.5) * 26;
          const y = cy + (r(k + 4) - 0.5) * 18 + 3;
          ctx.fillStyle = '#5a3a1e';
          ctx.fillRect(x - 0.8, y, 1.6, 4);
          ctx.beginPath();
          ctx.moveTo(x - 5, y + 1);
          ctx.lineTo(x, y - 11);
          ctx.lineTo(x + 5, y + 1);
          ctx.closePath();
          ctx.fillStyle = k % 2 ? '#2f5a2a' : '#3a6a32';
          ctx.fill();
          ctx.strokeStyle = 'rgba(20,40,15,0.6)';
          ctx.lineWidth = 0.6;
          ctx.stroke();
        }
        break;
      }
      case 'huegel': {
        ctx.strokeStyle = '#6e5634';
        ctx.lineWidth = 1.6;
        ctx.fillStyle = '#c2a676';
        for (let k = 0; k < 2; k++) {
          const x = cx - 8 + k * 14 + (r(k) - 0.5) * 4;
          const y = cy + 4 - k * 4;
          ctx.beginPath();
          ctx.moveTo(x - 9, y);
          ctx.quadraticCurveTo(x, y - 13, x + 9, y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        // Kohlestück
        ctx.fillStyle = '#2b2b2b';
        ctx.beginPath();
        ctx.arc(cx + 1, cy + 9, 2, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'gebirge': {
        for (let k = 0; k < 2; k++) {
          const x = cx - 7 + k * 13;
          const y = cy + 7 - k * 2;
          const hgt = 18 - k * 4;
          ctx.beginPath();
          ctx.moveTo(x - 10, y);
          ctx.lineTo(x, y - hgt);
          ctx.lineTo(x + 10, y);
          ctx.closePath();
          ctx.fillStyle = '#7a726a';
          ctx.fill();
          ctx.strokeStyle = '#3f3a35';
          ctx.lineWidth = 1;
          ctx.stroke();
          // Schattenseite
          ctx.beginPath();
          ctx.moveTo(x, y - hgt);
          ctx.lineTo(x + 10, y);
          ctx.lineTo(x + 2, y);
          ctx.closePath();
          ctx.fillStyle = 'rgba(40,35,30,0.35)';
          ctx.fill();
          // Schnee
          ctx.beginPath();
          ctx.moveTo(x - 3.3, y - hgt + 6);
          ctx.lineTo(x, y - hgt);
          ctx.lineTo(x + 3.3, y - hgt + 6);
          ctx.lineTo(x, y - hgt + 4);
          ctx.closePath();
          ctx.fillStyle = '#f4f1ea';
          ctx.fill();
        }
        break;
      }
      case 'sumpf': {
        ctx.strokeStyle = 'rgba(40,80,90,0.7)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        for (let k = 0; k < 3; k++) {
          const y = cy - 6 + k * 6;
          const x = cx - 10 + (r(k) - 0.5) * 6;
          ctx.moveTo(x, y);
          ctx.quadraticCurveTo(x + 4, y - 2, x + 8, y);
          ctx.quadraticCurveTo(x + 12, y + 2, x + 16, y);
        }
        ctx.stroke();
        ctx.strokeStyle = '#4a6a3a';
        ctx.beginPath();
        for (let k = 0; k < 3; k++) {
          const x = cx + (r(k + 9) - 0.5) * 20;
          const y = cy + 8;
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

  private provinceOutline(s: GameState, ctx: CanvasRenderingContext2D, province: number): void {
    const adj = adjacency(s.width, s.height);
    const p = s.provinces[province];
    ctx.beginPath();
    for (const i of p.tiles) {
      const [cx, cy] = this.center(s, i);
      const pts = hexCorners(cx, cy, HEX);
      for (const nb of adj[i]) {
        if (s.tiles[nb].province === province) continue;
        const e = sharedEdge(s.width, i, nb);
        ctx.moveTo(pts[e][0], pts[e][1]);
        ctx.lineTo(pts[(e + 1) % 6][0], pts[(e + 1) % 6][1]);
      }
    }
  }

  private drawSelection(s: GameState, ctx: CanvasRenderingContext2D): void {
    if (this.selectedTile >= 0) {
      const prov = s.tiles[this.selectedTile].province;
      if (prov >= 0) {
        this.provinceOutline(s, ctx, prov);
        ctx.strokeStyle = 'rgba(255,250,230,0.95)';
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.strokeStyle = 'rgba(30,20,10,0.9)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      const [cx, cy] = this.center(s, this.selectedTile);
      this.hexPath(ctx, cx, cy, HEX - 2);
      ctx.strokeStyle = '#fff6d0';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    if (this.hoverTile >= 0 && s.tiles[this.hoverTile].terrain !== 'wasser') {
      const [cx, cy] = this.center(s, this.hoverTile);
      this.hexPath(ctx, cx, cy, HEX - 1.5);
      if (this.railMode && this.railPreviewOk) {
        const okRail = this.railPreviewOk(this.hoverTile);
        ctx.fillStyle = okRail ? 'rgba(80,200,90,0.4)' : 'rgba(220,60,50,0.35)';
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  private drawOrders(s: GameState, ctx: CanvasRenderingContext2D): void {
    for (const o of s.orders) {
      if (o.owner !== s.player) continue;
      const from = s.provinces[o.from];
      const to = s.provinces[o.to];
      const [ax, ay] = this.center(s, from.center);
      const [bx, by] = this.center(s, to.center);
      const attack = to.owner !== o.owner;
      const color = attack ? '#b3261e' : '#2f5fa8';
      const len = Math.hypot(bx - ax, by - ay);
      const ux = (bx - ax) / len;
      const uy = (by - ay) / len;
      const sx = ax + ux * 12;
      const sy = ay + uy * 12;
      const ex = bx - ux * 14;
      const ey = by - uy * 14;
      // gebogener Pfeil
      const mx = (sx + ex) / 2 - uy * 12;
      const my = (sy + ey) / 2 + ux * 12;
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(mx, my, ex, ey);
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 3.5;
      ctx.stroke();
      // Pfeilspitze
      const tx = ex - mx;
      const ty = ey - my;
      const tl = Math.hypot(tx, ty);
      const hx = tx / tl;
      const hy = ty / tl;
      ctx.beginPath();
      ctx.moveTo(ex + hx * 6, ey + hy * 6);
      ctx.lineTo(ex - hx * 6 - hy * 6, ey - hy * 6 + hx * 6);
      ctx.lineTo(ex - hx * 6 + hy * 6, ey - hy * 6 - hx * 6);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = 'white';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  private drawBattles(s: GameState, ctx: CanvasRenderingContext2D): void {
    const img = miscImage('swords');
    if (!img.complete) return;
    for (const b of s.battles) {
      const p = s.provinces[b.province];
      const [wx, wy] = this.center(s, p.center);
      const [x, y] = this.toScreen(wx, wy);
      const size = Math.max(16, 22 * this.zoom);
      ctx.globalAlpha = 0.95;
      ctx.drawImage(img, x - size / 2 + 16 * this.zoom, y - size - 6 * this.zoom, size, size);
      ctx.globalAlpha = 1;
    }
  }

  private drawArmies(s: GameState, ctx: CanvasRenderingContext2D): void {
    const [vw, vh] = this.viewSize();
    for (const p of s.provinces) {
      const count = unitCount(p.garrison);
      if (count === 0) continue;
      const [wx, wy] = this.center(s, p.center);
      let [x, y] = this.toScreen(wx, wy);
      const isCap = p.owner >= 0 && s.nations[p.owner].capital === p.id;
      y += (isCap ? 16 : 6) * this.zoom;
      if (x < -30 || y < -30 || x > vw + 30 || y > vh + 30) continue;
      const color = p.owner >= 0 ? s.nations[p.owner].color : NEUTRAL_COLOR;
      const label = String(count);
      ctx.font = `bold ${Math.round(Math.max(10, 11 * Math.min(1.3, this.zoom)))}px "Segoe UI", system-ui, sans-serif`;
      const w = Math.max(20, ctx.measureText(label).width + 16);
      const hgt = 16 * Math.min(1.3, Math.max(0.85, this.zoom));
      // Schild
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      roundRect(ctx, x - w / 2 + 1.5, y + 1.5, w, hgt, 4);
      ctx.fill();
      ctx.fillStyle = color;
      roundRect(ctx, x - w / 2, y, w, hgt, 4);
      ctx.fill();
      ctx.strokeStyle = '#1e160e';
      ctx.lineWidth = 1;
      ctx.stroke();
      // kleine Fahne
      ctx.fillStyle = '#f6eed8';
      ctx.beginPath();
      ctx.moveTo(x - w / 2 + 4, y + 3);
      ctx.lineTo(x - w / 2 + 9, y + hgt / 2);
      ctx.lineTo(x - w / 2 + 4, y + hgt - 3);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + 3, y + hgt / 2 + 0.5);
      if (p.fort > 0) {
        ctx.fillStyle = '#2c2418';
        for (let k = 0; k < p.fort; k++) ctx.fillRect(x + w / 2 - 4 - k * 4, y - 3, 3, 3);
      }
    }
  }

  private drawLabels(s: GameState, ctx: CanvasRenderingContext2D): void {
    const [vw, vh] = this.viewSize();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    if (this.zoom >= 0.7) {
      const size = Math.round(Math.max(10, Math.min(15, 11 * this.zoom)));
      ctx.font = `italic ${size}px Georgia, "Palatino Linotype", serif`;
      for (const p of s.provinces) {
        const isCap = p.owner >= 0 && s.nations[p.owner].capital === p.id;
        if (isCap) continue;
        const [wx, wy] = this.center(s, p.center);
        const [x, y] = this.toScreen(wx, wy - HEX * 0.55);
        if (x < -80 || y < -20 || x > vw + 80 || y > vh + 20) continue;
        ctx.strokeStyle = 'rgba(250,244,228,0.85)';
        ctx.lineWidth = 3;
        ctx.strokeText(p.name, x, y);
        ctx.fillStyle = '#2c2418';
        ctx.fillText(p.name, x, y);
      }
    }
    const capSize = Math.round(Math.max(11, Math.min(17, 13 * this.zoom)));
    ctx.font = `bold ${capSize}px Georgia, "Palatino Linotype", serif`;
    for (const n of s.nations) {
      if (!n.alive) continue;
      const [wx, wy] = this.center(s, n.capitalTile);
      const [x, y] = this.toScreen(wx, wy - HEX * 1.05);
      if (x < -80 || y < -20 || x > vw + 80 || y > vh + 20) continue;
      ctx.strokeStyle = 'rgba(250,244,228,0.95)';
      ctx.lineWidth = 4;
      ctx.strokeText(n.capitalName, x, y);
      ctx.fillStyle = shade(n.color, -0.35);
      ctx.fillText(n.capitalName, x, y);
    }
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
