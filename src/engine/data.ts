import type { BuildingId, GoodId, Stock, TerrainId, UnitType, Units } from './types';

export const START_YEAR = 1850;

export interface GoodDef {
  id: GoodId;
  name: string;
  basePrice: number;
  color: string;
  food?: boolean;
  raw: boolean;
}

export const GOODS: Record<GoodId, GoodDef> = {
  getreide: { id: 'getreide', name: 'Getreide', basePrice: 10, color: '#d8b444', food: true, raw: true },
  vieh: { id: 'vieh', name: 'Vieh', basePrice: 14, color: '#a0603a', food: true, raw: true },
  holz: { id: 'holz', name: 'Holz', basePrice: 8, color: '#6b8f3a', raw: true },
  kohle: { id: 'kohle', name: 'Kohle', basePrice: 10, color: '#3a3a3a', raw: true },
  erz: { id: 'erz', name: 'Eisenerz', basePrice: 12, color: '#9a5b4a', raw: true },
  wolle: { id: 'wolle', name: 'Wolle', basePrice: 10, color: '#e8e2cf', raw: true },
  bauholz: { id: 'bauholz', name: 'Bauholz', basePrice: 20, color: '#b8873f', raw: false },
  stahl: { id: 'stahl', name: 'Stahl', basePrice: 42, color: '#7d8b99', raw: false },
  tuch: { id: 'tuch', name: 'Tuch', basePrice: 24, color: '#8c5aa8', raw: false },
  maschinen: { id: 'maschinen', name: 'Maschinen', basePrice: 95, color: '#4a5f73', raw: false },
  waren: { id: 'waren', name: 'Waren', basePrice: 32, color: '#c9603a', raw: false },
};

export const GOOD_IDS = Object.keys(GOODS) as GoodId[];
export const RAW_GOODS = GOOD_IDS.filter((g) => GOODS[g].raw);
export const FOOD_GOODS: GoodId[] = ['getreide', 'vieh'];

export type TechCategory = 'agrar' | 'forst' | 'bergbau';

export interface TerrainDef {
  id: TerrainId;
  name: string;
  color: string;
  resource: GoodId | null;
  category: TechCategory | null;
  /** Verteidigungsbonus der Provinz (Anteil) */
  defense: number;
  /** Kostenfaktor für Bahnbau */
  railFactor: number;
}

export const TERRAINS: Record<TerrainId, TerrainDef> = {
  wasser: { id: 'wasser', name: 'Meer', color: '#5f8fb0', resource: null, category: null, defense: 0, railFactor: 0 },
  acker: { id: 'acker', name: 'Ackerland', color: '#d9c77c', resource: 'getreide', category: 'agrar', defense: 0, railFactor: 1 },
  weide: { id: 'weide', name: 'Weideland', color: '#a9c271', resource: 'wolle', category: 'agrar', defense: 0, railFactor: 1 },
  steppe: { id: 'steppe', name: 'Steppe', color: '#c8b88c', resource: 'vieh', category: 'agrar', defense: 0, railFactor: 1 },
  wald: { id: 'wald', name: 'Wald', color: '#5b8546', resource: 'holz', category: 'forst', defense: 0.2, railFactor: 1.5 },
  huegel: { id: 'huegel', name: 'Hügelland', color: '#b09466', resource: 'kohle', category: 'bergbau', defense: 0.25, railFactor: 1.5 },
  gebirge: { id: 'gebirge', name: 'Gebirge', color: '#8d857c', resource: 'erz', category: 'bergbau', defense: 0.5, railFactor: 2.5 },
  sumpf: { id: 'sumpf', name: 'Sumpf', color: '#71917a', resource: null, category: null, defense: 0.2, railFactor: 2 },
};

export interface BuildingDef {
  id: BuildingId;
  name: string;
  inputs: Partial<Stock>;
  outputs: Partial<Stock>;
  labor: number;
  capPerLevel: number;
  description: string;
}

export const BUILDINGS: Record<BuildingId, BuildingDef> = {
  saegewerk: {
    id: 'saegewerk',
    name: 'Sägewerk',
    inputs: { holz: 1 },
    outputs: { bauholz: 1 },
    labor: 1,
    capPerLevel: 3,
    description: 'Verarbeitet Holz zu Bauholz für Bahnen, Ausbauten und Waren.',
  },
  stahlwerk: {
    id: 'stahlwerk',
    name: 'Stahlwerk',
    inputs: { kohle: 1, erz: 1 },
    outputs: { stahl: 1 },
    labor: 2,
    capPerLevel: 3,
    description: 'Schmilzt Kohle und Eisenerz zu Stahl – Grundlage für Bahn, Maschinen und Armee.',
  },
  weberei: {
    id: 'weberei',
    name: 'Weberei',
    inputs: { wolle: 1 },
    outputs: { tuch: 1 },
    labor: 1,
    capPerLevel: 3,
    description: 'Webt Wolle zu Tuch für Uniformen und Waren.',
  },
  maschinenfabrik: {
    id: 'maschinenfabrik',
    name: 'Maschinenfabrik',
    inputs: { stahl: 1, bauholz: 1 },
    outputs: { maschinen: 1 },
    labor: 2,
    capPerLevel: 2,
    description: 'Baut Maschinen für Ausbauten, Lokomotiven und Artillerie.',
  },
  manufaktur: {
    id: 'manufaktur',
    name: 'Warenmanufaktur',
    inputs: { tuch: 1, bauholz: 1 },
    outputs: { waren: 2 },
    labor: 1,
    capPerLevel: 3,
    description: 'Fertigt Konsumgüter. Waren locken neue Arbeiter an und sind ein begehrtes Exportgut.',
  },
};

export const BUILDING_IDS = Object.keys(BUILDINGS) as BuildingId[];
export const MAX_BUILDING_LEVEL = 6;

export interface UnitDef {
  id: UnitType;
  name: string;
  plural: string;
  attack: number;
  defense: number;
  cost: Partial<Stock>;
  money: number;
  upkeep: number;
}

export const UNITS: Record<UnitType, UnitDef> = {
  inf: { id: 'inf', name: 'Infanterie', plural: 'Infanterie', attack: 2, defense: 3, cost: { stahl: 1, tuch: 1 }, money: 40, upkeep: 2 },
  kav: { id: 'kav', name: 'Kavallerie', plural: 'Kavallerie', attack: 3, defense: 2, cost: { stahl: 1, tuch: 1, vieh: 2 }, money: 60, upkeep: 3 },
  art: { id: 'art', name: 'Artillerie', plural: 'Artillerie', attack: 4, defense: 2, cost: { stahl: 2, maschinen: 1, bauholz: 1 }, money: 90, upkeep: 4 },
};

export const UNIT_TYPES: UnitType[] = ['inf', 'kav', 'art'];

export interface TechDef {
  id: string;
  name: string;
  year: number;
  cost: number;
  description: string;
}

export const TECHS: TechDef[] = [
  { id: 'fruchtwechsel', name: 'Fruchtwechselwirtschaft', year: 1850, cost: 300, description: 'Acker-, Weide- und Steppenfelder bis Stufe 2 ausbaubar.' },
  { id: 'dampfpumpe', name: 'Dampfpumpen', year: 1850, cost: 350, description: 'Kohle- und Erzminen bis Stufe 2 ausbaubar.' },
  { id: 'forstwirtschaft', name: 'Forstwirtschaft', year: 1852, cost: 300, description: 'Wälder bis Stufe 2 ausbaubar.' },
  { id: 'webstuhl', name: 'Mechanischer Webstuhl', year: 1853, cost: 500, description: 'Weberei liefert doppelt so viel Tuch je Wolle.' },
  { id: 'dampfsaege', name: 'Dampfsäge', year: 1854, cost: 500, description: 'Sägewerk liefert doppelt so viel Bauholz; Wälder bis Stufe 3.' },
  { id: 'melioration', name: 'Melioration', year: 1855, cost: 400, description: 'Sümpfe können zu Ackerland trockengelegt werden.' },
  { id: 'telegraf', name: 'Telegraf', year: 1857, cost: 500, description: 'Bessere Diplomatie: Verträge werden leichter angenommen. +1 Baupunkt.' },
  { id: 'bessemer', name: 'Bessemer-Verfahren', year: 1858, cost: 900, description: 'Stahlwerk liefert doppelt so viel Stahl.' },
  { id: 'hinterlader', name: 'Hinterladergewehr', year: 1860, cost: 800, description: 'Infanterie: Angriff +1, Verteidigung +1.' },
  { id: 'lokomotive', name: 'Schwere Lokomotiven', year: 1862, cost: 700, description: 'Jeder Güterzug befördert 5 statt 3 Einheiten.' },
  { id: 'geschuetze', name: 'Gezogene Geschütze', year: 1865, cost: 900, description: 'Artillerie: Angriff +2.' },
  { id: 'dynamit', name: 'Dynamit', year: 1867, cost: 800, description: 'Kohle- und Erzminen bis Stufe 3 ausbaubar.' },
  { id: 'kunstduenger', name: 'Kunstdünger', year: 1870, cost: 800, description: 'Acker-, Weide- und Steppenfelder bis Stufe 3 ausbaubar.' },
  { id: 'elektrizitaet', name: 'Elektrizität', year: 1880, cost: 1500, description: 'Alle Betriebe: Kapazität +50 %.' },
  { id: 'mg', name: 'Maschinengewehr', year: 1885, cost: 1200, description: 'Infanterie: Verteidigung +2.' },
];

export const TECH_BY_ID: Record<string, TechDef> = Object.fromEntries(TECHS.map((t) => [t.id, t]));

export interface NationTemplate {
  name: string;
  title: string;
  color: string;
  capitalName: string;
}

export const NATION_TEMPLATES: NationTemplate[] = [
  { name: 'Varnholm', title: 'Königreich Varnholm', color: '#2f5fa8', capitalName: 'Varnstadt' },
  { name: 'Lindmark', title: 'Großherzogtum Lindmark', color: '#3d8a4a', capitalName: 'Lindenhall' },
  { name: 'Corvalla', title: 'Republik Corvalla', color: '#b8342e', capitalName: 'Port Corva' },
  { name: 'Estravia', title: 'Fürstentum Estravia', color: '#d08a1e', capitalName: 'Estrabel' },
  { name: 'Morvanien', title: 'Kaiserreich Morvanien', color: '#7a3d94', capitalName: 'Morvanburg' },
  { name: 'Halvarden', title: 'Bund von Halvarden', color: '#21857f', capitalName: 'Halvarsund' },
];

export const NEUTRAL_COLOR = '#9a9284';

export const MAP_SIZES = {
  klein: { width: 36, height: 26 },
  mittel: { width: 46, height: 32 },
  gross: { width: 58, height: 40 },
} as const;

export const DIFFICULTY_NAMES = ['Leicht', 'Normal', 'Schwer'];

/** Basistransportkapazität ohne Güterzüge */
export const BASE_TRANSPORT = 8;
export const TRAIN_COST: Partial<Stock> = { stahl: 1, maschinen: 1 };
export const TRAIN_MONEY = 60;

export const FORT_MAX = 3;
export const MAX_TILE_LEVEL = 3;
export const GOLD_VALUE = 45;

export function emptyStock(): Stock {
  return { getreide: 0, vieh: 0, holz: 0, kohle: 0, erz: 0, wolle: 0, bauholz: 0, stahl: 0, tuch: 0, maschinen: 0, waren: 0 };
}

export function emptyUnits(): Units {
  return { inf: 0, kav: 0, art: 0 };
}

export function unitCount(u: Units): number {
  return u.inf + u.kav + u.art;
}

export function seasonName(turn: number): string {
  const year = START_YEAR + Math.floor(turn / 2);
  return `${turn % 2 === 0 ? 'Frühjahr' : 'Herbst'} ${year}`;
}

export function yearOf(turn: number): number {
  return START_YEAR + Math.floor(turn / 2);
}

const PREFIXES = ['', '', '', '', 'Alt', 'Neu', 'Ober', 'Nieder', 'Hoch', 'Süd', 'Klein', 'Groß'];
const ROOTS = [
  'Bern', 'Wald', 'Stein', 'Brun', 'Erl', 'Hag', 'Mar', 'Tann', 'Vell', 'Kor', 'Asch', 'Dorn', 'Fels', 'Gries',
  'Hel', 'Ilm', 'Kar', 'Lau', 'Mos', 'Rab', 'Sel', 'Tor', 'Wen', 'Zell', 'Bal', 'Dra', 'Eber', 'Fal', 'Gol',
  'Har', 'Jor', 'Kel', 'Lor', 'Mer', 'Nav', 'Orl', 'Pell', 'Quen', 'Rost', 'Sar', 'Tal', 'Ved', 'Wal', 'Ysen',
  'Birk', 'Eich', 'Lind', 'Grau', 'Rot', 'Schwarz', 'Weiß', 'Silber', 'Kupfer', 'Ahr', 'Bram', 'Ulr',
];
const SUFFIXES = [
  'au', 'heim', 'feld', 'mark', 'gau', 'land', 'ingen', 'burg', 'tal', 'furt', 'wald', 'berg', 'ia', 'ien',
  'stein', 'rode', 'hausen', 'dorf', 'brück', 'hafen', 'wang', 'see', 'moor', 'hof',
];

const RESERVED = new Set(NATION_TEMPLATES.flatMap((t) => [t.name, t.capitalName]));

export function makeProvinceName(rnd: () => number, used: Set<string>): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    const pre = PREFIXES[Math.floor(rnd() * PREFIXES.length)];
    const root = ROOTS[Math.floor(rnd() * ROOTS.length)];
    const suf = SUFFIXES[Math.floor(rnd() * SUFFIXES.length)];
    if (suf.startsWith(root.toLowerCase().slice(0, 3))) continue;
    const base = root + suf;
    if (RESERVED.has(base)) continue;
    const name = pre ? `${pre}-${base}` : base;
    if (!used.has(name) && !used.has(base)) {
      used.add(name);
      return name;
    }
  }
  const fallback = `Provinz ${used.size + 1}`;
  used.add(fallback);
  return fallback;
}
