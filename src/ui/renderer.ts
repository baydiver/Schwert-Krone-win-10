import { BUILDING_IDS, NEUTRAL_COLOR, TERRAINS, UNIT_TYPES, unitCount } from '../engine/data';
import { adjacency, hexCorners, pixelToTile, sharedEdge, SQRT3, tileCenter } from '../engine/hex';
import { zonePath } from '../engine/naval';
import type { Fleet, GameState } from '../engine/types';
import { blockadedZones, connectedTiles, hasTech, homePortTiles, tileBlockaded, tileOwner, tileYield } from '../engine/world';
import { civImage, goodImage, miscImage } from './icons';
import { MapEffects } from './render/effects';
import { alpha, mix, seasonOf, seeded, shade, terrainColor, TERRAIN_HEIGHT, type Season } from './render/palette';
import {
  drawCapital,
  drawCompass,
  drawCottonField,
  drawFishGround,
  drawGems,
  drawOrchard,
  drawDepot,
  drawImprovement,
  drawOilSeep,
  drawPort,
  drawRichVein,
  drawShip,
  drawSoldier,
  drawTerrainDetail,
  drawTown,
  drawVignette,
  drawWell,
} from './render/sprites';

export type MapMode = 'gelaende' | 'politisch' | 'erschliessung';

export interface RendererCallbacks {
  onTileClick(tile: number, ev: PointerEvent): void;
  onTileHover(tile: number, ev: PointerEvent | null): void;
  onRightClick(): void;
}

const HEX = 26;
const DEEP_SEA = '#41709a';
/** Höchstzahl an Pixeln je zwischengespeicherter Kartenebene */
const MAX_LAYER_PIXELS = 18_000_000;

let noiseCanvas: HTMLCanvasElement | null = null;

/** Feine Körnung wie auf altem Kartenpapier. */
function noise(): HTMLCanvasElement {
  if (noiseCanvas) return noiseCanvas;
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(c.width, c.height);
  let seed = 1234567;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const v = 128 + ((seed >> 16) % 70) - 35;
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  noiseCanvas = c;
  return c;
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
  /** Flotte, für die gerade ein Kurs gewählt wird */
  fleetMode: number | null = null;
  showLabels = true;
  private animationsOn = true;
  private terrainLayer: HTMLCanvasElement | null = null;
  private overlayLayer: HTMLCanvasElement | null = null;
  private layerScale = 0;
  private terrainSig = '';
  private overlayDirty = true;
  private frameRequested = false;
  private loopRunning = false;
  private lastTick = 0;
  private readonly t0 = performance.now();
  private dpr = 1;
  private drag: { x: number; y: number; camX: number; camY: number; moved: boolean; id: number } | null = null;
  private readonly effects = new MapEffects(HEX);
  private minimap: HTMLCanvasElement | null = null;
  private minimapBase: HTMLCanvasElement | null = null;
  private minimapDirty = true;

  constructor(canvas: HTMLCanvasElement, getState: () => GameState | null, cb: RendererCallbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.getState = getState;
    this.cb = cb;
    this.bindEvents();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    this.resize();
    for (const img of [goodImage('gold'), miscImage('swords')]) img.addEventListener('load', () => this.invalidate(true));
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.ensureLoop();
    });
  }

  get hexSize(): number {
    return HEX;
  }

  get animations(): boolean {
    return this.animationsOn;
  }

  set animations(on: boolean) {
    this.animationsOn = on;
    if (on) this.ensureLoop();
    else this.invalidate();
  }

  private now(): number {
    return (performance.now() - this.t0) / 1000;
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

  /** Neu zeichnen; mit `full` werden Grenzen, Bahnen und Bauten neu aufgebaut. */
  invalidate(full = false): void {
    if (full) {
      this.overlayDirty = true;
      this.minimapDirty = true;
    }
    if (this.loopRunning) return;
    if (this.frameRequested) return;
    this.frameRequested = true;
    requestAnimationFrame(() => {
      this.frameRequested = false;
      this.draw();
    });
  }

  /** Startet Rauch- und Explosionseffekte für die Schlachten der letzten Runde. */
  playBattleEffects(): void {
    const s = this.getState();
    if (!s || !this.animationsOn) return;
    this.effects.addBattles(s, this.now());
    this.ensureLoop();
  }

  private ensureLoop(): void {
    if (this.loopRunning || !this.animationsOn || document.hidden) return;
    this.loopRunning = true;
    this.lastTick = performance.now();
    const tick = (ts: number) => {
      if (!this.animationsOn || document.hidden || !this.getState()) {
        this.loopRunning = false;
        return;
      }
      const dt = (ts - this.lastTick) / 1000;
      if (dt >= 1 / 32) {
        this.lastTick = ts;
        this.effects.step(this.now(), dt);
        this.draw();
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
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
    this.centerOnWorld(x, y);
  }

  private centerOnWorld(x: number, y: number): void {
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
  // Minikarte
  // ------------------------------------------------------------------

  attachMinimap(canvas: HTMLCanvasElement): void {
    this.minimap = canvas;
    const move = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const [ww, wh] = this.worldSize();
      const x = ((e.clientX - rect.left) / rect.width) * ww;
      const y = ((e.clientY - rect.top) / rect.height) * wh;
      this.centerOnWorld(x, y);
    };
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      move(e);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.buttons & 1) move(e);
    });
    this.minimapDirty = true;
  }

  private drawMinimap(s: GameState): void {
    const mm = this.minimap;
    if (!mm || mm.clientWidth === 0) return;
    const w = Math.round(mm.clientWidth * this.dpr);
    const h = Math.round(mm.clientHeight * this.dpr);
    if (mm.width !== w || mm.height !== h) {
      mm.width = w;
      mm.height = h;
      this.minimapDirty = true;
    }
    if (this.minimapDirty || !this.minimapBase) {
      const base = this.minimapBase ?? document.createElement('canvas');
      base.width = w;
      base.height = h;
      const b = base.getContext('2d')!;
      const season = seasonOf(s.turn);
      b.fillStyle = '#4a7ea6';
      b.fillRect(0, 0, w, h);
      const cellW = w / (s.width + 0.5);
      const cellH = h / s.height;
      for (let i = 0; i < s.tiles.length; i++) {
        const t = s.tiles[i];
        if (t.terrain === 'wasser') continue;
        const col = i % s.width;
        const row = Math.floor(i / s.width);
        const x = (col + (row & 1 ? 0.5 : 0)) * cellW;
        const y = row * cellH;
        const owner = tileOwner(s, i);
        const terr = terrainColor(t.terrain, season);
        b.fillStyle = owner >= 0 ? mix(terr, s.nations[owner].color, 0.55) : mix(terr, '#9a9284', 0.3);
        b.fillRect(x, y, cellW + 0.7, cellH + 0.7);
      }
      for (const n of s.nations) {
        if (!n.alive) continue;
        const col = n.capitalTile % s.width;
        const row = Math.floor(n.capitalTile / s.width);
        b.fillStyle = '#f6eed8';
        b.strokeStyle = '#1e160e';
        b.lineWidth = Math.max(1, this.dpr);
        b.beginPath();
        b.arc((col + (row & 1 ? 0.5 : 0) + 0.5) * cellW, (row + 0.5) * cellH, Math.max(2, 2.2 * this.dpr), 0, Math.PI * 2);
        b.fill();
        b.stroke();
      }
      this.minimapBase = base;
      this.minimapDirty = false;
    }
    const m = mm.getContext('2d')!;
    m.drawImage(this.minimapBase, 0, 0);
    const [ww, wh] = this.worldSize();
    const [vw, vh] = this.viewSize();
    const rx = (this.camX / ww) * w;
    const ry = (this.camY / wh) * h;
    const rw = (vw / this.zoom / ww) * w;
    const rh = (vh / this.zoom / wh) * h;
    m.strokeStyle = '#fff8e0';
    m.lineWidth = 1.5 * this.dpr;
    m.strokeRect(rx, ry, rw, rh);
    m.strokeStyle = 'rgba(30,20,10,0.7)';
    m.lineWidth = 0.8 * this.dpr;
    m.strokeRect(rx - this.dpr, ry - this.dpr, rw + 2 * this.dpr, rh + 2 * this.dpr);
  }

  // ------------------------------------------------------------------
  // Zeichnen
  // ------------------------------------------------------------------

  draw(): void {
    const s = this.getState();
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = DEEP_SEA;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (!s) return;
    const [ww, wh] = this.worldSize();
    const maxScale = Math.sqrt(MAX_LAYER_PIXELS / (ww * wh));
    const wantScale = Math.min(2, maxScale, Math.max(0.75, this.zoom * this.dpr));
    const scaleChanged = !this.terrainLayer || wantScale / this.layerScale > 1.3 || wantScale / this.layerScale < 0.6;
    const sig = this.terrainSignature(s);
    if (scaleChanged || sig !== this.terrainSig) {
      this.layerScale = scaleChanged ? wantScale : this.layerScale;
      this.renderTerrainLayer(s, this.layerScale);
      this.terrainSig = sig;
      this.overlayDirty = true;
    }
    if (this.overlayDirty || !this.overlayLayer) {
      this.renderOverlayLayer(s, this.layerScale);
      this.overlayDirty = false;
    }
    this.effects.sync(s, ww, wh);
    const now = this.now();
    const anim = this.animationsOn;
    if (anim && !this.loopRunning) this.ensureLoop();

    const z = this.zoom * this.dpr;
    ctx.setTransform(z, 0, 0, z, -this.camX * z, -this.camY * z);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.terrainLayer!, 0, 0, ww, wh);
    const [vw, vh] = this.viewSize();
    const view = { x0: this.camX, y0: this.camY, x1: this.camX + vw / this.zoom, y1: this.camY + vh / this.zoom };
    if (anim && this.zoom >= 0.5) this.effects.drawWater(ctx, s, now, view);
    ctx.drawImage(this.overlayLayer!, 0, 0, ww, wh);
    if (anim) this.effects.drawClouds(ctx);
    this.drawSelection(s, ctx, now);
    this.drawOrders(s, ctx, now);
    this.drawFleetCourses(s, ctx, now);
    if (anim) this.effects.drawTrainsAndSmoke(ctx);

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawBattles(s, ctx);
    this.drawArmies(s, ctx);
    this.drawFleets(s, ctx, now);
    this.drawCivilians(s, ctx, now);
    if (this.showLabels) this.drawLabels(s, ctx);
    drawVignette(ctx, vw, vh);
    drawCompass(ctx, vw - 52, vh - 58, 30);
    this.drawMinimap(s);
  }

  private terrainSignature(s: GameState): string {
    let h = 0;
    for (let i = 0; i < s.tiles.length; i++) {
      const t = s.tiles[i];
      h = (Math.imul(h, 31) + t.terrain.charCodeAt(0) * 3 + t.terrain.charCodeAt(1) + (t.gold ? 7 : 0)) | 0;
    }
    return `${seasonOf(s.turn)}:${h}:${s.width}x${s.height}`;
  }

  private toScreen(x: number, y: number): [number, number] {
    return [(x - this.camX) * this.zoom, (y - this.camY) * this.zoom];
  }

  private center(s: GameState, tile: number): [number, number] {
    return tileCenter(tile % s.width, Math.floor(tile / s.width), HEX);
  }

  private hexPath(ctx: CanvasRenderingContext2D | Path2D, cx: number, cy: number, size = HEX): void {
    const pts = hexCorners(cx, cy, size);
    if (ctx instanceof Path2D) {
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < 6; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < 6; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  }

  private newLayer(existing: HTMLCanvasElement | null, scale: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const [ww, wh] = this.worldSize();
    const layer = existing ?? document.createElement('canvas');
    layer.width = Math.ceil(ww * scale);
    layer.height = Math.ceil(wh * scale);
    const ctx = layer.getContext('2d')!;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    return [layer, ctx];
  }

  /**
   * Weiches Farbfeld: je Feld zwei Pixel (wegen des Zeilenversatzes), verkleinert weichgezeichnet
   * und anschließend bilinear auf Kartengröße gestreckt – so verlaufen die Farben ineinander.
   */
  private softField(s: GameState, colorOf: (i: number) => string | null): HTMLCanvasElement {
    const fw = s.width * 2 + 1;
    const field = document.createElement('canvas');
    field.width = fw;
    field.height = s.height;
    const f = field.getContext('2d')!;
    for (let i = 0; i < s.tiles.length; i++) {
      const c = colorOf(i);
      if (!c) continue;
      const col = i % s.width;
      const row = Math.floor(i / s.width);
      f.fillStyle = c;
      f.fillRect(col * 2 + (row & 1), row, 2, 1);
    }
    const [ww, wh] = this.worldSize();
    const small = document.createElement('canvas');
    small.width = Math.ceil(ww / 4);
    small.height = Math.ceil(wh / 4);
    const sm = small.getContext('2d')!;
    sm.imageSmoothingEnabled = true;
    sm.filter = 'blur(2.2px)';
    const pw = (HEX * SQRT3) / 2;
    const ph = HEX * 1.5;
    sm.drawImage(field, 0, 0, fw, s.height, 0, (0.25 * HEX) / 4, (fw * pw) / 4, (s.height * ph) / 4);
    return small;
  }

  private renderTerrainLayer(s: GameState, scale: number): void {
    const [layer, ctx] = this.newLayer(this.terrainLayer, scale);
    const [ww, wh] = this.worldSize();
    const adj = adjacency(s.width, s.height);
    const season: Season = seasonOf(s.turn);
    const isWater = (i: number) => s.tiles[i].terrain === 'wasser';

    // --- Meer mit Tiefenverlauf ---
    const dist = new Int16Array(s.tiles.length).fill(-1);
    const queue: number[] = [];
    for (let i = 0; i < s.tiles.length; i++) {
      if (isWater(i) && adj[i].some((nb) => !isWater(nb))) {
        dist[i] = 1;
        queue.push(i);
      }
    }
    for (let q = 0; q < queue.length; q++) {
      const cur = queue[q];
      for (const nb of adj[cur]) {
        if (isWater(nb) && dist[nb] < 0) {
          dist[nb] = dist[cur] + 1;
          queue.push(nb);
        }
      }
    }
    const depthColors = ['#80b4c9', '#6399b9', '#5187ad', '#4a7ca3', DEEP_SEA];
    const waterField = this.softField(s, (i) => {
      if (!isWater(i)) return '#86b9cc';
      const col = i % s.width;
      const row = Math.floor(i / s.width);
      // Zum Kartenrand hin wird das Meer tief, damit kein sichtbarer Rand entsteht
      const edge = Math.min(col, row, s.width - 1 - col, s.height - 1 - row);
      const idx = edge <= 1 ? depthColors.length - 1 : Math.max(0, dist[i] - 1);
      return depthColors[Math.min(depthColors.length - 1, idx)];
    });
    ctx.fillStyle = DEEP_SEA;
    ctx.fillRect(-20, -20, ww + 40, wh + 40);
    ctx.drawImage(waterField, 0, 0, ww, wh);

    // Brandung vor der Küste
    const landPath = new Path2D();
    for (let i = 0; i < s.tiles.length; i++) {
      if (isWater(i)) continue;
      const [cx, cy] = this.center(s, i);
      this.hexPath(landPath, cx, cy, HEX + 0.6);
    }
    for (const [k, a] of [
      [1.26, 0.16],
      [1.12, 0.38],
    ] as Array<[number, number]>) {
      ctx.strokeStyle = `rgba(245,250,250,${a})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i < s.tiles.length; i++) {
        if (isWater(i)) continue;
        const [cx, cy] = this.center(s, i);
        const pts = hexCorners(cx, cy, HEX * k);
        for (const nb of adj[i]) {
          if (!isWater(nb)) continue;
          const e = sharedEdge(s.width, i, nb);
          ctx.moveTo(pts[e][0], pts[e][1]);
          ctx.lineTo(pts[(e + 1) % 6][0], pts[(e + 1) % 6][1]);
        }
      }
      ctx.stroke();
    }

    // --- Land: weiche Farbverläufe, Relief, Körnung ---
    const height = (i: number) => {
      const t = s.tiles[i];
      return TERRAIN_HEIGHT[t.terrain] + (t.height ?? 0.5) * 0.25;
    };
    const landField = this.softField(s, (i) => {
      const t = s.tiles[i];
      if (t.terrain === 'wasser') {
        // Küstenwasser bekommt die Farbe des Nachbarlands, damit der Rand nicht ausblutet
        const land = adj[i].find((nb) => !isWater(nb));
        return land !== undefined ? terrainColor(s.tiles[land].terrain, season) : null;
      }
      return shade(terrainColor(t.terrain, season), (seeded(i, 4) - 0.5) * 0.14);
    });
    const width = s.width;
    const hAt = (col: number, row: number, fallback: number) => {
      if (col < 0 || row < 0 || col >= width || row >= s.height) return fallback;
      return height(row * width + col);
    };
    const shadeField = this.softField(s, (i) => {
      if (isWater(i)) return 'rgba(0,0,0,0)';
      const col = i % width;
      const row = Math.floor(i / width);
      const h0 = height(i);
      const odd = row & 1;
      const nCols = odd ? [col, col + 1] : [col - 1, col];
      const hN = (hAt(nCols[0], row - 1, h0) + hAt(nCols[1], row - 1, h0)) / 2;
      const hS = (hAt(nCols[0], row + 1, h0) + hAt(nCols[1], row + 1, h0)) / 2;
      const hE = hAt(col + 1, row, h0);
      const hW = hAt(col - 1, row, h0);
      const v = Math.max(-0.5, Math.min(0.5, ((hE - hW) + (hS - hN)) * 0.42));
      return v >= 0 ? `rgba(255,248,225,${v * 0.8})` : `rgba(35,22,8,${-v * 0.8})`;
    });
    ctx.save();
    ctx.clip(landPath);
    ctx.drawImage(landField, 0, 0, ww, wh);
    ctx.drawImage(shadeField, 0, 0, ww, wh);
    ctx.restore();

    // Strand
    ctx.strokeStyle = 'rgba(222,205,155,0.9)';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < s.tiles.length; i++) {
      if (isWater(i)) continue;
      const [cx, cy] = this.center(s, i);
      const pts = hexCorners(cx, cy, HEX - 1.6);
      for (const nb of adj[i]) {
        if (!isWater(nb)) continue;
        const e = sharedEdge(s.width, i, nb);
        ctx.moveTo(pts[e][0], pts[e][1]);
        ctx.lineTo(pts[(e + 1) % 6][0], pts[(e + 1) % 6][1]);
      }
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(60,75,60,0.8)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let i = 0; i < s.tiles.length; i++) {
      if (isWater(i)) continue;
      const [cx, cy] = this.center(s, i);
      const pts = hexCorners(cx, cy, HEX);
      for (const nb of adj[i]) {
        if (!isWater(nb)) continue;
        const e = sharedEdge(s.width, i, nb);
        ctx.moveTo(pts[e][0], pts[e][1]);
        ctx.lineTo(pts[(e + 1) % 6][0], pts[(e + 1) % 6][1]);
      }
    }
    ctx.stroke();

    // Papierkörnung
    const pat = ctx.createPattern(noise(), 'repeat');
    if (pat) {
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, ww, wh);
      ctx.restore();
    }

    // Flüsse
    this.drawRivers(s, ctx, adj);

    // Landschaftsdetails (Städte werden in der zweiten Ebene gezeichnet)
    const towns = new Set<number>(s.provinces.map((p) => p.center));
    for (const n of s.nations) towns.add(n.capitalTile);
    for (let i = 0; i < s.tiles.length; i++) {
      const t = s.tiles[i];
      if (t.terrain === 'wasser' || towns.has(i)) continue;
      const [cx, cy] = this.center(s, i);
      if (t.crop === 'obst') drawOrchard(ctx, i, cx, cy, season);
      else if (t.crop === 'baumwolle') drawCottonField(ctx, i, cx, cy, season);
      else drawTerrainDetail(ctx, i, t.terrain, cx, cy, season);
    }

    // Feines Sechseckraster zur Orientierung
    ctx.strokeStyle = 'rgba(40,30,15,0.08)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let i = 0; i < s.tiles.length; i++) {
      if (isWater(i)) continue;
      const [cx, cy] = this.center(s, i);
      const pts = hexCorners(cx, cy, HEX);
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < 6; k++) ctx.lineTo(pts[k][0], pts[k][1]);
      ctx.closePath();
    }
    ctx.stroke();

    this.terrainLayer = layer;
  }

  private drawRivers(s: GameState, ctx: CanvasRenderingContext2D, adj: number[][]): void {
    for (const river of s.rivers ?? []) {
      const pts: Array<[number, number]> = river.map((t, k) => {
        const [x, y] = this.center(s, t);
        if (k === 0) return [x, y];
        return [x + (seeded(t, 60) - 0.5) * 8, y + (seeded(t, 61) - 0.5) * 8];
      });
      const last = river[river.length - 1];
      const sea = adj[last].find((nb) => s.tiles[nb].terrain === 'wasser');
      if (sea !== undefined) {
        const [ax, ay] = this.center(s, last);
        const [bx, by] = this.center(s, sea);
        pts.push([(ax + bx) / 2, (ay + by) / 2]);
      }
      const n = pts.length;
      for (const pass of [0, 1]) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let k = 0; k < n - 1; k++) {
          const w = 1.4 + (k / Math.max(1, n - 2)) * 3.4;
          const [x0, y0] = k === 0 ? pts[0] : [(pts[k - 1][0] + pts[k][0]) / 2, (pts[k - 1][1] + pts[k][1]) / 2];
          const [x1, y1] = k === n - 2 ? pts[n - 1] : [(pts[k][0] + pts[k + 1][0]) / 2, (pts[k][1] + pts[k + 1][1]) / 2];
          ctx.strokeStyle = pass === 0 ? 'rgba(40,75,95,0.8)' : '#7fb3cf';
          ctx.lineWidth = pass === 0 ? w + 1.8 : w;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.quadraticCurveTo(pts[k][0], pts[k][1], x1, y1);
          ctx.stroke();
        }
      }
    }
  }

  private renderOverlayLayer(s: GameState, scale: number): void {
    const [layer, ctx] = this.newLayer(this.overlayLayer, scale);
    const adj = adjacency(s.width, s.height);
    const player = s.player;

    // Politische Färbung
    const tintAlpha = this.mode === 'politisch' ? 0.5 : 0.13;
    for (let i = 0; i < s.tiles.length; i++) {
      if (s.tiles[i].province < 0) continue;
      const owner = tileOwner(s, i);
      const [cx, cy] = this.center(s, i);
      this.hexPath(ctx, cx, cy, HEX + 0.5);
      if (owner >= 0) ctx.fillStyle = alpha(s.nations[owner].color, tintAlpha);
      else ctx.fillStyle = this.mode === 'politisch' ? alpha(NEUTRAL_COLOR, 0.42) : 'rgba(90,80,70,0.07)';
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
        ctx.fillStyle = conn[i] ? 'rgba(60,160,70,0.38)' : 'rgba(20,10,10,0.45)';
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

    // Ausbauten
    for (let i = 0; i < s.tiles.length; i++) {
      const t = s.tiles[i];
      if (t.province < 0 || t.level <= 0) continue;
      const cat = t.gold || t.gems ? 'bergbau' : TERRAINS[t.terrain].category;
      if (!cat) continue;
      const [cx, cy] = this.center(s, i);
      drawImprovement(ctx, i, cat, t.level, cx, cy, t.gold || !!t.gems);
    }

    // Bodenschätze, Fischgründe, Bohrtürme, Depots und Häfen
    for (let i = 0; i < s.tiles.length; i++) {
      const t = s.tiles[i];
      if (t.fish) {
        const [fx, fy] = this.center(s, i);
        drawFishGround(ctx, i, fx, fy);
      }
      if (t.province < 0) continue;
      const [cx, cy] = this.center(s, i);
      if (t.gems) drawGems(ctx, cx, cy);
      if (t.concession !== undefined && s.nations[t.concession]) {
        // Konzession: Fähnchen der Großmacht
        const fx = cx - 12;
        const fy = cy - 4;
        ctx.strokeStyle = '#2c2418';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(fx, fy + 9);
        ctx.lineTo(fx, fy - 6);
        ctx.stroke();
        ctx.fillStyle = s.nations[t.concession].color;
        ctx.beginPath();
        ctx.moveTo(fx, fy - 6);
        ctx.lineTo(fx + 8, fy - 3.5);
        ctx.lineTo(fx, fy - 1);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 0.6;
        ctx.stroke();
      }
      if (t.well) drawWell(ctx, cx, cy);
      else if (t.oil) drawOilSeep(ctx, cx, cy);
      if (t.rich) drawRichVein(ctx, cx, cy);
      if (t.structure === 'depot') drawDepot(ctx, cx, cy);
      else if (t.structure === 'hafen') {
        const sea = adj[i].find((nb) => s.tiles[nb].terrain === 'wasser');
        let dx = 1;
        let dy = 0;
        if (sea !== undefined) {
          const [sx, sy] = this.center(s, sea);
          const l = Math.hypot(sx - cx, sy - cy) || 1;
          dx = (sx - cx) / l;
          dy = (sy - cy) / l;
        }
        drawPort(ctx, cx, cy, dx, dy);
      }
    }

    // Grenzen: Reichsgrenzen mit weichem Schein, Provinzgrenzen gestrichelt
    const nationEdges = new Map<number, Path2D>();
    const neutralEdges = new Path2D();
    const outerEdges = new Path2D();
    const provinceEdges = new Path2D();
    for (let i = 0; i < s.tiles.length; i++) {
      const t = s.tiles[i];
      if (t.province < 0) continue;
      const owner = tileOwner(s, i);
      const [cx, cy] = this.center(s, i);
      const pts = hexCorners(cx, cy, HEX);
      const inner = hexCorners(cx, cy, HEX - 3.2);
      for (const nb of adj[i]) {
        const o = s.tiles[nb];
        if (o.province < 0 || o.province === t.province) continue;
        const e = sharedEdge(s.width, i, nb);
        const e2 = (e + 1) % 6;
        if (tileOwner(s, nb) !== owner) {
          let path = owner >= 0 ? nationEdges.get(owner) : neutralEdges;
          if (!path) {
            path = new Path2D();
            nationEdges.set(owner, path);
          }
          path.moveTo(inner[e][0], inner[e][1]);
          path.lineTo(inner[e2][0], inner[e2][1]);
          if (nb > i) {
            outerEdges.moveTo(pts[e][0], pts[e][1]);
            outerEdges.lineTo(pts[e2][0], pts[e2][1]);
          }
        } else if (nb > i) {
          provinceEdges.moveTo(pts[e][0], pts[e][1]);
          provinceEdges.lineTo(pts[e2][0], pts[e2][1]);
        }
      }
    }
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(40,30,20,0.42)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.stroke(provinceEdges);
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(110,100,90,0.8)';
    ctx.lineWidth = 2;
    ctx.stroke(neutralEdges);
    for (const [owner, path] of nationEdges) {
      const color = s.nations[owner].color;
      for (const [w, a] of [
        [9, 0.12],
        [6, 0.22],
      ] as Array<[number, number]>) {
        ctx.strokeStyle = alpha(color, a);
        ctx.lineWidth = w;
        ctx.stroke(path);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.6;
      ctx.stroke(path);
    }
    ctx.strokeStyle = 'rgba(30,20,10,0.85)';
    ctx.lineWidth = 1.1;
    ctx.stroke(outerEdges);

    // Eisenbahn: Schotterbett, Schwellen, Schienen
    const capitals = new Set(s.nations.filter((n) => n.alive).map((n) => n.capitalTile));
    const isNode = (i: number) => s.tiles[i].rail || capitals.has(i);
    const segs: Array<[number, number, number, number]> = [];
    for (let i = 0; i < s.tiles.length; i++) {
      if (!isNode(i)) continue;
      const [ax, ay] = this.center(s, i);
      for (const nb of adj[i]) {
        if (nb < i || !isNode(nb)) continue;
        const [bx, by] = this.center(s, nb);
        segs.push([ax, ay, bx, by]);
      }
    }
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(150,130,100,0.75)';
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    for (const [ax, ay, bx, by] of segs) {
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
    }
    ctx.stroke();
    for (const [ax, ay, bx, by] of segs) {
      const len = Math.hypot(bx - ax, by - ay);
      const nx = (by - ay) / len;
      const ny = -(bx - ax) / len;
      ctx.strokeStyle = '#5a3d22';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let k = 0.08; k < 1; k += 0.12) {
        const px = ax + (bx - ax) * k;
        const py = ay + (by - ay) * k;
        ctx.moveTo(px - nx * 3.6, py - ny * 3.6);
        ctx.lineTo(px + nx * 3.6, py + ny * 3.6);
      }
      ctx.stroke();
      ctx.strokeStyle = '#2b2a2a';
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(ax - nx * 1.9, ay - ny * 1.9);
      ctx.lineTo(bx - nx * 1.9, by - ny * 1.9);
      ctx.moveTo(ax + nx * 1.9, ay + ny * 1.9);
      ctx.lineTo(bx + nx * 1.9, by + ny * 1.9);
      ctx.stroke();
    }

    // Ausbaustufen (dezente Punkte) und Gold
    const gold = goodImage('gold');
    for (let i = 0; i < s.tiles.length; i++) {
      const t = s.tiles[i];
      if (t.province < 0) continue;
      const [cx, cy] = this.center(s, i);
      if (t.gold && gold.complete) ctx.drawImage(gold, cx + 6, cy - 17, 11, 11);
      for (let k = 0; k < t.level; k++) {
        const px = cx - (t.level - 1) * 2.6 + k * 5.2;
        const py = cy + HEX * 0.74;
        ctx.beginPath();
        ctx.arc(px, py, 1.6, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(246,238,216,0.9)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(58,47,37,0.8)';
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }
    }

    // Grenzen der Seegebiete
    if (s.seaZones?.length) {
      ctx.save();
      ctx.strokeStyle = 'rgba(225,238,250,0.42)';
      ctx.lineWidth = 1.3;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      for (let i = 0; i < s.tiles.length; i++) {
        const z = s.tiles[i].sea;
        if (z === undefined) continue;
        const [cx, cy] = this.center(s, i);
        const pts = hexCorners(cx, cy, HEX);
        for (const nb of adj[i]) {
          if (nb < i) continue;
          const z2 = s.tiles[nb].sea;
          if (z2 === undefined || z2 === z) continue;
          const e = sharedEdge(s.width, i, nb);
          ctx.moveTo(pts[e][0], pts[e][1]);
          ctx.lineTo(pts[(e + 1) % 6][0], pts[(e + 1) % 6][1]);
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    // Provinzstädte
    for (const p of s.provinces) {
      if (p.owner >= 0 && s.nations[p.owner].capitalTile === p.center) continue;
      if (s.nations.some((n) => n.capitalTile === p.center)) continue;
      const [cx, cy] = this.center(s, p.center);
      const roof = p.owner >= 0 ? mix('#9a3b2b', s.nations[p.owner].color, 0.45) : '#8a7a6a';
      drawTown(ctx, p.center, cx, cy - 3, roof);
    }

    // Hauptstädte (gefallene Hauptstädte etwas kleiner in der Farbe des Eroberers)
    for (const n of s.nations) {
      const [cx, cy] = this.center(s, n.capitalTile);
      if (n.alive) {
        const levels = BUILDING_IDS.reduce((a, b) => a + n.buildings[b], 0);
        drawCapital(ctx, cx, cy, n.color, levels);
      } else {
        const owner = tileOwner(s, n.capitalTile);
        drawCapital(ctx, cx, cy, owner >= 0 ? s.nations[owner].color : NEUTRAL_COLOR, 0, 0.78);
      }
    }

    this.overlayLayer = layer;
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

  private zoneOutline(s: GameState, ctx: CanvasRenderingContext2D, zone: number): void {
    const adj = adjacency(s.width, s.height);
    ctx.beginPath();
    for (const i of s.seaZones[zone].tiles) {
      const [cx, cy] = this.center(s, i);
      const pts = hexCorners(cx, cy, HEX);
      for (const nb of adj[i]) {
        if (s.tiles[nb].sea === zone) continue;
        const e = sharedEdge(s.width, i, nb);
        ctx.moveTo(pts[e][0], pts[e][1]);
        ctx.lineTo(pts[(e + 1) % 6][0], pts[(e + 1) % 6][1]);
      }
    }
  }

  /** Bildschirmposition einer Flotte (mehrere Nationen im selben Gebiet nebeneinander). */
  fleetAnchor(s: GameState, f: Fleet): [number, number] {
    const owners = [...new Set(s.fleets.filter((o) => o.zone === f.zone).map((o) => o.owner))].sort((a, b) => a - b);
    const k = owners.indexOf(f.owner);
    const [wx, wy] = this.center(s, s.seaZones[f.zone].center);
    const off = (k - (owners.length - 1) / 2) * 34;
    return [wx + off, wy];
  }

  private drawFleetCourses(s: GameState, ctx: CanvasRenderingContext2D, now: number): void {
    for (const f of s.fleets) {
      if (f.owner !== s.player) continue;
      const pts: Array<[number, number]> = [this.fleetAnchor(s, f)];
      if (f.dest !== null) for (const z of zonePath(s, f.zone, f.dest)) pts.push(this.center(s, s.seaZones[z].center));
      if (pts.length > 1) {
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 5;
        ctx.beginPath();
        pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
        ctx.strokeStyle = '#1f4f8f';
        ctx.lineWidth = 2.6;
        ctx.setLineDash([8, 6]);
        if (this.animationsOn) ctx.lineDashOffset = -now * 20;
        ctx.stroke();
        ctx.setLineDash([]);
        const [ex, ey] = pts[pts.length - 1];
        ctx.fillStyle = '#1f4f8f';
        ctx.strokeStyle = 'white';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(ex, ey, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      if (f.landing !== null) {
        const [ax, ay] = pts[pts.length - 1];
        const [bx, by] = this.center(s, s.provinces[f.landing].center);
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.strokeStyle = '#b3261e';
        ctx.lineWidth = 3.2;
        ctx.setLineDash([7, 5]);
        if (this.animationsOn) ctx.lineDashOffset = -now * 24;
        ctx.stroke();
        ctx.setLineDash([]);
        const ang = Math.atan2(by - ay, bx - ax);
        ctx.fillStyle = '#b3261e';
        ctx.beginPath();
        ctx.moveTo(bx + Math.cos(ang) * 4, by + Math.sin(ang) * 4);
        ctx.lineTo(bx - Math.cos(ang - 0.6) * 11, by - Math.sin(ang - 0.6) * 11);
        ctx.lineTo(bx - Math.cos(ang + 0.6) * 11, by - Math.sin(ang + 0.6) * 11);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  private drawFleets(s: GameState, ctx: CanvasRenderingContext2D, now: number): void {
    if (!s.fleets?.length) return;
    const [vw, vh] = this.viewSize();
    // Je Gebiet und Nation zusammenfassen
    const groups = new Map<string, { owner: number; zone: number; war: number; trans: number; cargo: number; anchor: [number, number] }>();
    for (const f of s.fleets) {
      const key = `${f.zone}:${f.owner}`;
      const g = groups.get(key) ?? { owner: f.owner, zone: f.zone, war: 0, trans: 0, cargo: 0, anchor: this.fleetAnchor(s, f) };
      g.war += f.ships.kriegsschiff;
      g.trans += f.ships.transporter;
      g.cargo += unitCount(f.cargo);
      groups.set(key, g);
    }
    for (const g of groups.values()) {
      const [x, y] = this.toScreen(g.anchor[0], g.anchor[1]);
      if (x < -60 || y < -60 || x > vw + 60 || y > vh + 60) continue;
      const n = s.nations[g.owner];
      const sc = Math.max(0.55, Math.min(1.3, this.zoom * 0.95));
      const bob = this.animationsOn ? Math.sin(now * 1.6 + g.zone) * 1.2 : 0;
      const warKind = hasTech(n, 'schlachtschiff') ? 'schlacht' : hasTech(n, 'panzerschiff') ? 'panzer' : 'fregatte';
      const transKind = hasTech(n, 'dampfschiff') ? 'dampfer' : 'segler';
      if (g.trans > 0) drawShip(ctx, transKind, x + (g.war > 0 ? 10 : 0) * sc, y + 6 * sc + bob * 0.7, sc * 0.85, n.color, -1);
      if (g.war > 0) drawShip(ctx, warKind, x - (g.trans > 0 ? 6 : 0) * sc, y + bob, sc, n.color, 1);
      const label = g.war > 0 && g.trans > 0 ? `${g.war}+${g.trans}` : String(g.war || g.trans);
      this.drawCountPill(ctx, x, y + 14 * sc, label + (g.cargo ? ` · ${g.cargo}⚑` : ''), n.color, 0);
    }
    // Blockierte eigene Häfen
    const me = s.player;
    if (!s.nations[me].alive) return;
    const blocked = blockadedZones(s, me);
    if (!blocked.size) return;
    const img = miscImage('anchor');
    for (const t of homePortTiles(s, me)) {
      if (!tileBlockaded(s, t, blocked)) continue;
      const [wx, wy] = this.center(s, t);
      const [px, py] = this.toScreen(wx, wy);
      ctx.fillStyle = '#b3261e';
      ctx.strokeStyle = 'white';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px - 14, py - 14, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (img.complete) ctx.drawImage(img, px - 21, py - 21, 14, 14);
    }
  }

  private drawSelection(s: GameState, ctx: CanvasRenderingContext2D, now: number): void {
    const pulse = this.animationsOn ? 0.75 + 0.25 * Math.sin(now * 3.2) : 1;
    const selZone = this.selectedTile >= 0 ? s.tiles[this.selectedTile].sea : undefined;
    if (selZone !== undefined) {
      this.zoneOutline(s, ctx, selZone);
      ctx.strokeStyle = `rgba(255,250,230,${0.9 * pulse})`;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    if (this.fleetMode !== null && this.hoverTile >= 0 && s.tiles[this.hoverTile].sea !== undefined) {
      const hz = s.tiles[this.hoverTile].sea!;
      for (const i of s.seaZones[hz].tiles) {
        const [cx, cy] = this.center(s, i);
        this.hexPath(ctx, cx, cy, HEX + 0.5);
        ctx.fillStyle = 'rgba(255,248,215,0.16)';
        ctx.fill();
      }
      this.zoneOutline(s, ctx, hz);
      ctx.strokeStyle = 'rgba(255,240,190,0.9)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (this.selectedTile >= 0) {
      const prov = s.tiles[this.selectedTile].province;
      if (prov >= 0) {
        this.provinceOutline(s, ctx, prov);
        ctx.strokeStyle = `rgba(255,250,230,${0.95 * pulse})`;
        ctx.lineWidth = 3.4;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.strokeStyle = 'rgba(30,20,10,0.9)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      const [cx, cy] = this.center(s, this.selectedTile);
      this.hexPath(ctx, cx, cy, HEX - 2);
      ctx.strokeStyle = `rgba(255,246,208,${pulse})`;
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }
    if (this.hoverTile >= 0 && s.tiles[this.hoverTile].terrain !== 'wasser') {
      const [cx, cy] = this.center(s, this.hoverTile);
      this.hexPath(ctx, cx, cy, HEX - 1.5);
      if (this.railMode && this.railPreviewOk) {
        ctx.fillStyle = this.railPreviewOk(this.hoverTile) ? 'rgba(80,200,90,0.4)' : 'rgba(220,60,50,0.35)';
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(255,250,235,0.12)';
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  private drawOrders(s: GameState, ctx: CanvasRenderingContext2D, now: number): void {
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
      const mx = (sx + ex) / 2 - uy * 12;
      const my = (sy + ey) / 2 + ux * 12;
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(mx, my, ex, ey);
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 3.5;
      if (this.animationsOn) {
        ctx.setLineDash([9, 5]);
        ctx.lineDashOffset = -now * 24;
      }
      ctx.stroke();
      ctx.setLineDash([]);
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
      ctx.drawImage(img, x - size / 2 + 18 * this.zoom, y - size - 10 * this.zoom, size, size);
    }
    for (const b of s.navalBattles ?? []) {
      const z = s.seaZones[b.zone];
      if (!z) continue;
      const [wx, wy] = this.center(s, z.center);
      const [x, y] = this.toScreen(wx, wy);
      const size = Math.max(16, 22 * this.zoom);
      ctx.drawImage(img, x - size / 2, y - size - 24 * this.zoom, size, size);
    }
  }

  private drawArmies(s: GameState, ctx: CanvasRenderingContext2D): void {
    const [vw, vh] = this.viewSize();
    for (const p of s.provinces) {
      const count = unitCount(p.garrison);
      if (count === 0) continue;
      const [wx, wy] = this.center(s, p.center);
      let [x, y] = this.toScreen(wx, wy);
      const isCap = s.nations.some((n) => n.capitalTile === p.center);
      if (x < -60 || y < -60 || x > vw + 60 || y > vh + 60) continue;
      const color = p.owner >= 0 ? s.nations[p.owner].color : NEUTRAL_COLOR;
      if (this.zoom >= 0.62) {
        // Truppen stehen rechts unterhalb der Stadt
        const sc = Math.max(0.6, Math.min(1.35, this.zoom * 0.92));
        const types = UNIT_TYPES.filter((t) => p.garrison[t] > 0);
        const step = 14 * sc;
        const baseX = x + (isCap ? 26 : 17) * this.zoom;
        const footY = y + (isCap ? 16 : 13) * this.zoom;
        let fx = baseX + 4 * sc;
        for (const t of types) {
          drawSoldier(ctx, t, fx, footY, sc, color);
          fx += step;
        }
        this.drawCountPill(ctx, baseX + 4 * sc + ((types.length - 1) * step) / 2, footY + 3 * sc, String(count), color, p.fort);
      } else {
        this.drawCountPill(ctx, x, y + (isCap ? 22 : 12) * this.zoom, String(count), color, p.fort);
      }
    }
  }

  private drawCivilians(s: GameState, ctx: CanvasRenderingContext2D, now: number): void {
    if (this.zoom < 0.5) return;
    const [vw, vh] = this.viewSize();
    const perTile = new Map<number, number>();
    const r = Math.max(7, Math.min(13, 10 * this.zoom));
    for (const c of s.civilians) {
      const k = perTile.get(c.tile) ?? 0;
      perTile.set(c.tile, k + 1);
      const [wx, wy] = this.center(s, c.tile);
      let [x, y] = this.toScreen(wx, wy);
      x -= (16 + k * 11) * this.zoom;
      y += 2 * this.zoom - k * 4 * this.zoom;
      if (x < -20 || y < -20 || x > vw + 20 || y > vh + 20) continue;
      const color = s.nations[c.owner]?.color ?? NEUTRAL_COLOR;
      const idleOwn = c.owner === s.player && !c.job;
      ctx.beginPath();
      ctx.arc(x + 1, y + 1.5, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = '#f4ecd9';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = color;
      ctx.stroke();
      if (idleOwn && this.animationsOn) {
        ctx.beginPath();
        ctx.arc(x, y, r + 2.5 + Math.sin(now * 4) * 1.2, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,240,180,0.9)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      const img = civImage(c.type);
      if (img.complete) ctx.drawImage(img, x - r * 0.75, y - r * 0.75, r * 1.5, r * 1.5);
      if (c.job) {
        ctx.beginPath();
        ctx.arc(x + r * 0.75, y - r * 0.75, 3, 0, Math.PI * 2);
        ctx.fillStyle = c.job.paid ? '#4f8a3e' : '#c9922e';
        ctx.fill();
        ctx.strokeStyle = '#1e160e';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }
  }

  private drawCountPill(ctx: CanvasRenderingContext2D, x: number, y: number, label: string, color: string, fort: number): void {
    ctx.font = `bold ${Math.round(Math.max(10, 11 * Math.min(1.25, this.zoom)))}px "Segoe UI", system-ui, sans-serif`;
    const w = Math.max(20, ctx.measureText(label).width + 14);
    const h = 15 * Math.min(1.25, Math.max(0.85, this.zoom));
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    roundRect(ctx, x - w / 2 + 1.5, y + 1.5, w, h, 4);
    ctx.fill();
    ctx.fillStyle = color;
    roundRect(ctx, x - w / 2, y, w, h, 4);
    ctx.fill();
    ctx.strokeStyle = '#1e160e';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y + h / 2 + 0.5);
    if (fort > 0) {
      ctx.fillStyle = '#2c2418';
      for (let k = 0; k < fort; k++) ctx.fillRect(x + w / 2 - 4 - k * 4, y - 3.5, 3, 3);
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
        if (s.nations.some((n) => n.alive && n.capitalTile === p.center)) continue;
        const [wx, wy] = this.center(s, p.center);
        const [x, y] = this.toScreen(wx, wy - HEX * 0.78);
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
      const [x, y] = this.toScreen(wx, wy - HEX * 1.38);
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
