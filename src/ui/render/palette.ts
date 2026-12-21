import type { TerrainId } from '../../engine/types';

export type Season = 'fruehjahr' | 'herbst';

export function seasonOf(turn: number): Season {
  return turn % 2 === 0 ? 'fruehjahr' : 'herbst';
}

/** Grundfarben der Landschaft je Jahreszeit. */
const TERRAIN_COLORS: Record<Season, Record<TerrainId, string>> = {
  fruehjahr: {
    wasser: '#4f86ad',
    acker: '#bfc56b',
    weide: '#94bd62',
    steppe: '#c7bb80',
    wald: '#4c7b3c',
    huegel: '#a49261',
    gebirge: '#8c857c',
    sumpf: '#6c8f74',
  },
  herbst: {
    wasser: '#4a7ea6',
    acker: '#d6b257',
    weide: '#aab362',
    steppe: '#cdb075',
    wald: '#6f7536',
    huegel: '#a48757',
    gebirge: '#878077',
    sumpf: '#77876a',
  },
};

export function terrainColor(t: TerrainId, season: Season): string {
  return TERRAIN_COLORS[season][t];
}

/** Grobe Höhe je Geländeart für die Reliefschattierung. */
export const TERRAIN_HEIGHT: Record<TerrainId, number> = {
  wasser: -0.15,
  sumpf: 0.04,
  acker: 0.14,
  steppe: 0.15,
  weide: 0.18,
  wald: 0.19,
  huegel: 0.52,
  gebirge: 1,
};

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgb(r: number, g: number, b: number): string {
  return `rgb(${Math.round(Math.max(0, Math.min(255, r)))},${Math.round(Math.max(0, Math.min(255, g)))},${Math.round(Math.max(0, Math.min(255, b)))})`;
}

/** Aufhellen (f > 0) oder abdunkeln (f < 0). */
export function shade(hex: string, f: number): string {
  const [r, g, b] = hexToRgb(hex);
  if (f >= 0) return rgb(r + (255 - r) * f, g + (255 - g) * f, b + (255 - b) * f);
  return rgb(r * (1 + f), g * (1 + f), b * (1 + f));
}

export function alpha(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

export function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgb(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

/** Deterministische Pseudozufallszahl je Feld und Kanal. */
export function seeded(i: number, k: number): number {
  let x = (i * 374761393 + k * 668265263) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}
