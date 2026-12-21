import type { BuildingId, CivType, GoodId, ShipType, Stock, TerrainId, UnitType, Units } from './types';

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
  obst: { id: 'obst', name: 'Obst', basePrice: 11, color: '#c8483a', food: true, raw: true },
  fisch: { id: 'fisch', name: 'Fisch', basePrice: 10, color: '#5f87a8', food: true, raw: true },
  holz: { id: 'holz', name: 'Holz', basePrice: 8, color: '#6b8f3a', raw: true },
  kohle: { id: 'kohle', name: 'Kohle', basePrice: 10, color: '#3a3a3a', raw: true },
  erz: { id: 'erz', name: 'Eisenerz', basePrice: 12, color: '#9a5b4a', raw: true },
  wolle: { id: 'wolle', name: 'Wolle', basePrice: 10, color: '#e8e2cf', raw: true },
  baumwolle: { id: 'baumwolle', name: 'Baumwolle', basePrice: 11, color: '#f4f1ea', raw: true },
  erdoel: { id: 'erdoel', name: 'Erdöl', basePrice: 30, color: '#2a2622', raw: true },
  edelsteine: { id: 'edelsteine', name: 'Edelsteine', basePrice: 55, color: '#3aa0a0', raw: true },
  bauholz: { id: 'bauholz', name: 'Bauholz', basePrice: 20, color: '#b8873f', raw: false },
  stahl: { id: 'stahl', name: 'Stahl', basePrice: 42, color: '#7d8b99', raw: false },
  tuch: { id: 'tuch', name: 'Tuch', basePrice: 24, color: '#8c5aa8', raw: false },
  papier: { id: 'papier', name: 'Papier', basePrice: 22, color: '#efe6cf', raw: false },
  brennstoff: { id: 'brennstoff', name: 'Brennstoff', basePrice: 26, color: '#b07a2a', raw: false },
  maschinen: { id: 'maschinen', name: 'Maschinen', basePrice: 95, color: '#4a5f73', raw: false },
  waren: { id: 'waren', name: 'Waren', basePrice: 32, color: '#c9603a', raw: false },
  kleidung: { id: 'kleidung', name: 'Kleidung', basePrice: 34, color: '#3f5f8f', raw: false },
  moebel: { id: 'moebel', name: 'Möbel', basePrice: 36, color: '#8a5a32', raw: false },
  konserven: { id: 'konserven', name: 'Konserven', basePrice: 22, color: '#9aa04a', food: true, raw: false },
  ruestung: { id: 'ruestung', name: 'Rüstungsgüter', basePrice: 58, color: '#5a5f4a', raw: false },
};

export const GOOD_IDS = Object.keys(GOODS) as GoodId[];
export const RAW_GOODS = GOOD_IDS.filter((g) => GOODS[g].raw);
/** Reihenfolge, in der Arbeiter essen (Konserven zuletzt – sie sind Heeresproviant) */
export const FOOD_GOODS: GoodId[] = ['getreide', 'vieh', 'obst', 'fisch', 'konserven'];
/** Frische Nahrung (alles außer Konserven) */
export const FRESH_FOOD: GoodId[] = ['getreide', 'vieh', 'obst', 'fisch'];
/** Fang je Fischgrund und Runde (mit Dampfschifffahrt +1) */
export const FISH_YIELD = 2;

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
  /** Arbeitskraft, die je verarbeiteter Einheit hinzukommt (Kraftwerk) */
  laborBonus?: number;
  /** Erfindung, die für den Bau nötig ist */
  tech?: string;
  /** Stufe zu Spielbeginn (Standard 1) */
  startLevel?: number;
}

export const BUILDINGS: Record<BuildingId, BuildingDef> = {
  kraftwerk: {
    id: 'kraftwerk',
    name: 'Elektrizitätswerk',
    inputs: { brennstoff: 1 },
    outputs: {},
    labor: 0,
    laborBonus: 3,
    capPerLevel: 2,
    tech: 'elektrizitaet',
    startLevel: 0,
    description: 'Verbrennt Brennstoff aus dem Lager und treibt Maschinen an: jede Einheit liefert 3 zusätzliche Arbeitskraft.',
  },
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
  spinnerei: {
    id: 'spinnerei',
    name: 'Baumwollspinnerei',
    inputs: { baumwolle: 1 },
    outputs: { tuch: 1 },
    labor: 1,
    capPerLevel: 3,
    startLevel: 0,
    description: 'Spinnt und webt Baumwolle zu Tuch – eine zweite Quelle neben der Wolle.',
  },
  papiermuehle: {
    id: 'papiermuehle',
    name: 'Papiermühle',
    inputs: { holz: 1 },
    outputs: { papier: 1 },
    labor: 1,
    capPerLevel: 2,
    description: 'Stellt Papier her – für die Ausbildung von Fachkräften, Vermessung und Planung.',
  },
  raffinerie: {
    id: 'raffinerie',
    name: 'Raffinerie',
    inputs: { erdoel: 1 },
    outputs: { brennstoff: 2 },
    labor: 1,
    capPerLevel: 2,
    tech: 'oelbohrung',
    startLevel: 0,
    description: 'Destilliert Erdöl zu Brennstoff für Elektrizitätswerke und den Export.',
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
  konservenfabrik: {
    id: 'konservenfabrik',
    name: 'Konservenfabrik',
    inputs: { getreide: 1, vieh: 1 },
    outputs: { konserven: 3 },
    labor: 2,
    capPerLevel: 2,
    description: 'Verarbeitet Getreide und Vieh zu haltbaren Konserven – nahrhafter Proviant für Arbeiter und Heer.',
  },
  kleiderfabrik: {
    id: 'kleiderfabrik',
    name: 'Kleiderfabrik',
    inputs: { tuch: 1 },
    outputs: { kleidung: 1 },
    labor: 1,
    capPerLevel: 2,
    description: 'Näht Kleidung. Jeder neue Arbeiter braucht Kleidung und Möbel.',
  },
  manufaktur: {
    id: 'manufaktur',
    name: 'Warenmanufaktur',
    inputs: { tuch: 1, bauholz: 1 },
    outputs: { waren: 2 },
    labor: 1,
    capPerLevel: 3,
    description: 'Fertigt Konsumgüter. Waren locken neue Arbeiter an, bilden Fachkräfte aus und sind ein begehrtes Exportgut.',
  },
  moebelfabrik: {
    id: 'moebelfabrik',
    name: 'Möbeltischlerei',
    inputs: { bauholz: 1 },
    outputs: { moebel: 1 },
    labor: 1,
    capPerLevel: 2,
    description: 'Fertigt Möbel für die Wohnungen neuer Arbeiter und für den Export.',
  },
  waffenfabrik: {
    id: 'waffenfabrik',
    name: 'Waffenfabrik',
    inputs: { stahl: 1, tuch: 1 },
    outputs: { ruestung: 1 },
    labor: 2,
    capPerLevel: 2,
    description: 'Stellt Gewehre, Säbel und Uniformen her – die Ausrüstung für neue Regimenter.',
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
  inf: { id: 'inf', name: 'Infanterie', plural: 'Infanterie', attack: 2, defense: 3, cost: { ruestung: 1 }, money: 30, upkeep: 2 },
  kav: { id: 'kav', name: 'Kavallerie', plural: 'Kavallerie', attack: 3, defense: 2, cost: { ruestung: 1, vieh: 2 }, money: 45, upkeep: 3 },
  art: { id: 'art', name: 'Artillerie', plural: 'Artillerie', attack: 4, defense: 2, cost: { ruestung: 2, maschinen: 1 }, money: 70, upkeep: 4 },
};

/** Bezeichnungen der Einheiten je Entwicklungsstufe (Generation 1–3). */
export const UNIT_GENERATIONS: Record<UnitType, Array<{ name: string; tech: string | null }>> = {
  inf: [
    { name: 'Linieninfanterie', tech: null },
    { name: 'Jäger', tech: 'hinterlader' },
    { name: 'Schützen', tech: 'mg' },
  ],
  kav: [
    { name: 'Dragoner', tech: null },
    { name: 'Husaren', tech: 'reiterei' },
  ],
  art: [
    { name: 'Feldkanonen', tech: null },
    { name: 'Gezogene Geschütze', tech: 'geschuetze' },
    { name: 'Schnellfeuergeschütze', tech: 'schnellfeuer' },
  ],
};

export interface ShipDef {
  id: ShipType;
  name: string;
  plural: string;
  attack: number;
  defense: number;
  cost: Partial<Stock>;
  money: number;
  upkeep: number;
}

export const SHIPS: Record<ShipType, ShipDef> = {
  kriegsschiff: { id: 'kriegsschiff', name: 'Kriegsschiff', plural: 'Kriegsschiffe', attack: 3, defense: 3, cost: { bauholz: 2, stahl: 2, maschinen: 1, ruestung: 1 }, money: 150, upkeep: 4 },
  transporter: { id: 'transporter', name: 'Transporter', plural: 'Transporter', attack: 0, defense: 1, cost: { bauholz: 2, stahl: 1 }, money: 80, upkeep: 2 },
};
export const SHIP_TYPES: ShipType[] = ['kriegsschiff', 'transporter'];

export const SHIP_GENERATIONS: Record<ShipType, Array<{ name: string; tech: string | null }>> = {
  kriegsschiff: [
    { name: 'Fregatte', tech: null },
    { name: 'Panzerfregatte', tech: 'panzerschiff' },
    { name: 'Schlachtschiff', tech: 'schlachtschiff' },
  ],
  transporter: [
    { name: 'Transportsegler', tech: null },
    { name: 'Truppendampfer', tech: 'dampfschiff' },
  ],
};
/** Truppen je Transporter */
export const TRANSPORT_CAPACITY = 4;
/** Seegebiete, die eine Flotte je Runde durchfährt (mit Dampfschifffahrt eines mehr) */
export const FLEET_SPEED = 2;

export function emptyShips(): Record<ShipType, number> {
  return { kriegsschiff: 0, transporter: 0 };
}

/** Jeweils 3 Einheiten verbrauchen eine Konserve Proviant pro Runde. */
export const UNITS_PER_RATION = 3;
/** Kampfkraft eines unversorgten Heeres */
export const UNSUPPLIED_FACTOR = 0.8;

export interface CivDef {
  id: CivType;
  name: string;
  short: string;
  cost: Partial<Stock>;
  money: number;
  description: string;
}

/** Fachkolonnen, die auf der Karte arbeiten. */
export const CIVILIANS: Record<CivType, CivDef> = {
  vermesser: { id: 'vermesser', name: 'Landvermesser', short: 'Vermesser', cost: { papier: 1 }, money: 80, description: 'Erkundet Hügel, Gebirge, Steppen und Sümpfe nach verborgenen Bodenschätzen (Gold, Edelsteine, Erdöl, reiche Adern).' },
  pioniere: { id: 'pioniere', name: 'Pionierkolonne', short: 'Pioniere', cost: { maschinen: 1, papier: 1 }, money: 150, description: 'Verlegt Bahnstrecken und baut Depots und Häfen, die die Rohstoffe der Umgebung einsammeln.' },
  agrar: { id: 'agrar', name: 'Agrarkolonne', short: 'Agrar', cost: { waren: 1 }, money: 100, description: 'Baut Acker-, Weide- und Steppenland aus und legt mit Melioration Sümpfe trocken.' },
  forst: { id: 'forst', name: 'Forstkolonne', short: 'Forst', cost: { waren: 1 }, money: 100, description: 'Erschließt Wälder für mehr Holz.' },
  bergbau: { id: 'bergbau', name: 'Bergbaukolonne', short: 'Bergbau', cost: { maschinen: 1, waren: 1 }, money: 120, description: 'Treibt Kohle-, Erz- und Goldminen voran und bohrt nach Erdöl.' },
  erschliesser: {
    id: 'erschliesser',
    name: 'Erschließer',
    short: 'Erschließer',
    cost: { papier: 1, waren: 1 },
    money: 120,
    description: 'Erwirbt Konzessionen auf Feldern in Kleinstaaten mit eigener Gesandtschaft. Ihre Erträge fließen ins eigene Reich – per Schiff oder über die Grenze.',
  },
};
export const CIV_TYPES = Object.keys(CIVILIANS) as CivType[];
/** Kolonnen, mit denen jede Nation startet */
export const START_CIVS: CivType[] = ['vermesser', 'pioniere', 'agrar', 'forst', 'bergbau'];
/** Grundpreis einer Konzession in Talern (plus Aufschlag je Ausbaustufe und Bodenschatz) */
export const CONCESSION_MONEY = 70;
/** Felder, die eine Kolonne pro Runde zurücklegt */
export const CIV_MOVE = 6;
export const CIV_UPKEEP = 2;

export const DEPOT_COST: Partial<Stock> = { bauholz: 2, stahl: 1 };
export const DEPOT_MONEY = 60;
export const HAFEN_COST: Partial<Stock> = { bauholz: 3, stahl: 2 };
export const HAFEN_MONEY = 120;

export const SHIP_COST: Partial<Stock> = { bauholz: 2, stahl: 1, maschinen: 1 };
export const SHIP_MONEY = 100;
/** Handel ohne eigene Schiffe (fremde Frachter) */
export const BASE_TRADE = 10;

export const LEGATION_COST = [0, 400, 800];
export const MINOR_LEGATION_COST = 250;
export const AID_COST = 150;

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
  { id: 'dampfschiff', name: 'Dampfschifffahrt', year: 1856, cost: 600, description: 'Handelsschiffe befördern 6 statt 4 Einheiten.' },
  { id: 'telegraf', name: 'Telegraf', year: 1857, cost: 500, description: 'Bessere Diplomatie: Verträge werden leichter angenommen, Gesandtschaften gewinnen schneller Einfluss.' },
  { id: 'reiterei', name: 'Leichte Reiterei', year: 1858, cost: 600, description: 'Kavallerie wird zu Husaren: Angriff +1.' },
  { id: 'polytechnikum', name: 'Polytechnikum', year: 1859, cost: 700, description: 'Facharbeiter können zu Meistern (4 Arbeitskraft) ausgebildet werden.' },
  { id: 'bessemer', name: 'Bessemer-Verfahren', year: 1858, cost: 900, description: 'Stahlwerk liefert doppelt so viel Stahl.' },
  { id: 'hinterlader', name: 'Hinterladergewehr', year: 1860, cost: 800, description: 'Infanterie wird zu Jägern: Angriff +1, Verteidigung +1.' },
  { id: 'lokomotive', name: 'Schwere Lokomotiven', year: 1862, cost: 700, description: 'Jeder Güterzug befördert 5 statt 3 Einheiten.' },
  { id: 'geschuetze', name: 'Gezogene Geschütze', year: 1865, cost: 900, description: 'Artillerie: Angriff +2.' },
  { id: 'oelbohrung', name: 'Ölbohrung', year: 1866, cost: 700, description: 'Bergbaukolonnen können auf erkundeten Ölfeldern Bohrtürme errichten.' },
  { id: 'dynamit', name: 'Dynamit', year: 1867, cost: 800, description: 'Kohle- und Erzminen bis Stufe 3 ausbaubar.' },
  { id: 'kunstduenger', name: 'Kunstdünger', year: 1870, cost: 800, description: 'Acker-, Weide- und Steppenfelder bis Stufe 3 ausbaubar.' },
  { id: 'elektrizitaet', name: 'Elektrizität', year: 1880, cost: 1500, description: 'Alle Betriebe: Kapazität +50 %.' },
  { id: 'mg', name: 'Maschinengewehr', year: 1885, cost: 1200, description: 'Infanterie wird zu Schützen: Verteidigung +2.' },
  { id: 'schnellfeuer', name: 'Schnellfeuergeschütze', year: 1888, cost: 1300, description: 'Artillerie: Angriff +2, Verteidigung +1.' },
  { id: 'panzerschiff', name: 'Panzerschiffe', year: 1861, cost: 900, description: 'Kriegsschiffe werden zu Panzerfregatten: Angriff +2, Verteidigung +3.' },
  { id: 'schlachtschiff', name: 'Schlachtschiffe', year: 1884, cost: 1400, description: 'Kriegsschiffe werden zu Schlachtschiffen: Angriff +3, Verteidigung +3.' },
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
  { name: 'Valdrien', title: 'Herzogtum Valdrien', color: '#b8407a', capitalName: 'Valdenburg' },
];

export const NEUTRAL_COLOR = '#9a9284';

export const MAP_SIZES = {
  klein: { width: 36, height: 26 },
  mittel: { width: 46, height: 32 },
  gross: { width: 58, height: 40 },
} as const;

export const DIFFICULTY_NAMES = ['Leicht', 'Normal', 'Schwer'];

/** Basistransportkapazität ohne Güterzüge */
export const BASE_TRANSPORT = 10;
export const TRAIN_COST: Partial<Stock> = { stahl: 1, maschinen: 1 };
export const TRAIN_MONEY = 60;

export const FORT_MAX = 3;
export const MAX_TILE_LEVEL = 3;
export const GOLD_VALUE = 45;

export function emptyStock(): Stock {
  return {
    getreide: 0, vieh: 0, holz: 0, kohle: 0, erz: 0, wolle: 0, bauholz: 0, stahl: 0, tuch: 0, maschinen: 0, waren: 0,
    erdoel: 0, konserven: 0, ruestung: 0,
    obst: 0, baumwolle: 0, fisch: 0, edelsteine: 0, papier: 0, kleidung: 0, moebel: 0, brennstoff: 0,
  };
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
