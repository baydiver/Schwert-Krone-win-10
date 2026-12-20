import {
  BASE_TRANSPORT,
  BUILDINGS,
  MAX_TILE_LEVEL,
  TERRAINS,
  UNITS,
  type TechCategory,
} from './data';
import { adjacency, hexDistance } from './hex';
import type { BuildingId, GameState, GoodId, Nation, Province, UnitType, Units } from './types';

export function tileOwner(s: GameState, tile: number): number {
  const p = s.tiles[tile].province;
  return p < 0 ? -1 : s.provinces[p].owner;
}

export function nationProvinces(s: GameState, nation: number): Province[] {
  return s.provinces.filter((p) => p.owner === nation);
}

export function hasTech(n: Nation, tech: string): boolean {
  return n.techs.includes(tech);
}

export function isAtWar(s: GameState, a: number, b: number): boolean {
  if (a < 0 || b < 0) return false;
  return s.war[a][b];
}

export function hasTreaty(s: GameState, a: number, b: number, type: string): boolean {
  return s.treaties.some((t) => t.type === type && ((t.a === a && t.b === b) || (t.a === b && t.b === a)));
}

export function tradeTreatyCount(s: GameState, n: number): number {
  return s.treaties.filter((t) => t.type === 'handel' && (t.a === n || t.b === n)).length;
}

export function areNeighbors(s: GameState, a: number, b: number): boolean {
  for (const p of s.provinces) {
    if (p.owner !== a) continue;
    for (const q of p.neighbors) if (s.provinces[q].owner === b) return true;
  }
  return false;
}

/** Höchste erlaubte Ausbaustufe eines Feldes für eine Nation. */
export function maxTileLevel(n: Nation, category: TechCategory | null): number {
  if (!category) return 0;
  let lvl = 1;
  if (category === 'agrar') {
    if (hasTech(n, 'fruchtwechsel')) lvl = 2;
    if (hasTech(n, 'kunstduenger')) lvl = 3;
  } else if (category === 'forst') {
    if (hasTech(n, 'forstwirtschaft')) lvl = 2;
    if (hasTech(n, 'dampfsaege') && lvl >= 2) lvl = 3;
  } else if (category === 'bergbau') {
    if (hasTech(n, 'dampfpumpe')) lvl = 2;
    if (hasTech(n, 'dynamit')) lvl = 3;
  }
  return Math.min(lvl, MAX_TILE_LEVEL);
}

/** Was ein Feld liefert (ohne Rücksicht auf Anbindung). */
export function tileYield(s: GameState, tile: number): { good: GoodId | 'gold'; amount: number } | null {
  const t = s.tiles[tile];
  if (t.province < 0) return null;
  const owner = s.provinces[t.province].owner;
  if (owner >= 0 && s.nations[owner].capitalTile === tile) return null; // Hauptstadt
  if (t.gold) return { good: 'gold', amount: t.level + 1 };
  const res = TERRAINS[t.terrain].resource;
  if (!res) return null;
  // Flussauen sind fruchtbarer
  const riverBonus = t.river && TERRAINS[t.terrain].category === 'agrar' ? 1 : 0;
  return { good: res, amount: t.level + 1 + riverBonus };
}

/** Schienennetz einer Nation, das mit der Hauptstadt verbunden ist. */
export function railNetwork(s: GameState, nation: number): Uint8Array {
  const net = new Uint8Array(s.tiles.length);
  const n = s.nations[nation];
  if (!n.alive) return net;
  const adj = adjacency(s.width, s.height);
  const start = n.capitalTile;
  if (tileOwner(s, start) !== nation) return net;
  const stack = [start];
  net[start] = 1;
  while (stack.length) {
    const cur = stack.pop()!;
    for (const nb of adj[cur]) {
      if (net[nb]) continue;
      if (!s.tiles[nb].rail) continue;
      if (tileOwner(s, nb) !== nation) continue;
      net[nb] = 1;
      stack.push(nb);
    }
  }
  return net;
}

/** Felder, deren Erträge die Hauptstadt erreichen. */
export function connectedTiles(s: GameState, nation: number, net = railNetwork(s, nation)): Uint8Array {
  const out = new Uint8Array(s.tiles.length);
  const n = s.nations[nation];
  if (!n.alive) return out;
  const adj = adjacency(s.width, s.height);
  for (let i = 0; i < s.tiles.length; i++) {
    if (!net[i]) continue;
    out[i] = 1;
    for (const nb of adj[i]) if (tileOwner(s, nb) === nation) out[nb] = 1;
  }
  // Umland der Hauptstadt (Radius 1) ist immer angebunden – bereits durch net[capital] abgedeckt.
  return out;
}

export function transportCapacity(n: Nation): number {
  const perTrain = hasTech(n, 'lokomotive') ? 5 : 3;
  return BASE_TRANSPORT + n.trains * perTrain;
}

export function buildingCapacity(n: Nation, b: BuildingId): number {
  const base = n.buildings[b] * BUILDINGS[b].capPerLevel;
  return hasTech(n, 'elektrizitaet') ? Math.floor(base * 1.5) : base;
}

export function buildingOutputMult(n: Nation, b: BuildingId): number {
  if (b === 'saegewerk' && hasTech(n, 'dampfsaege')) return 2;
  if (b === 'weberei' && hasTech(n, 'webstuhl')) return 2;
  if (b === 'stahlwerk' && hasTech(n, 'bessemer')) return 2;
  return 1;
}

export function laborTotal(n: Nation): number {
  return n.workers + n.skilled * 2;
}

export function maxBuildPoints(n: Nation): number {
  return 4 + Math.floor(n.skilled / 2) + (hasTech(n, 'telegraf') ? 1 : 0);
}

export function unitAttack(n: Nation | null, t: UnitType): number {
  let a = UNITS[t].attack;
  if (n) {
    if (t === 'inf' && hasTech(n, 'hinterlader')) a += 1;
    if (t === 'art' && hasTech(n, 'geschuetze')) a += 2;
  }
  return a;
}

export function unitDefense(n: Nation | null, t: UnitType): number {
  let d = UNITS[t].defense;
  if (n) {
    if (t === 'inf' && hasTech(n, 'hinterlader')) d += 1;
    if (t === 'inf' && hasTech(n, 'mg')) d += 2;
  }
  return d;
}

export function armyAttack(n: Nation | null, u: Units): number {
  return u.inf * unitAttack(n, 'inf') + u.kav * unitAttack(n, 'kav') + u.art * unitAttack(n, 'art');
}

export function armyDefense(n: Nation | null, u: Units): number {
  return u.inf * unitDefense(n, 'inf') + u.kav * unitDefense(n, 'kav') + u.art * unitDefense(n, 'art');
}

/** Gesamtstärke aller Truppen einer Nation (für KI und Übersicht). */
export function militaryStrength(s: GameState, nation: number): number {
  const n = s.nations[nation];
  let total = 0;
  for (const p of s.provinces) {
    if (p.owner !== nation) continue;
    total += (armyAttack(n, p.garrison) + armyDefense(n, p.garrison)) / 2;
  }
  return total;
}

export function provinceDefenseBonus(s: GameState, p: Province): number {
  const terrain = s.tiles[p.center].terrain;
  return TERRAINS[terrain].defense + p.fort * 0.25;
}

/** Einheiten, die in einer Provinz bereits für Befehle verplant sind. */
export function reservedUnits(s: GameState, province: number): Units {
  const r: Units = { inf: 0, kav: 0, art: 0 };
  for (const o of s.orders) {
    if (o.from !== province) continue;
    r.inf += o.units.inf;
    r.kav += o.units.kav;
    r.art += o.units.art;
  }
  return r;
}

export function availableUnits(s: GameState, province: number): Units {
  const p = s.provinces[province];
  const r = reservedUnits(s, province);
  return {
    inf: Math.max(0, p.garrison.inf - r.inf),
    kav: Math.max(0, p.garrison.kav - r.kav),
    art: Math.max(0, p.garrison.art - r.art),
  };
}

export function totalUnits(s: GameState, nation: number): Units {
  const u: Units = { inf: 0, kav: 0, art: 0 };
  for (const p of s.provinces) {
    if (p.owner !== nation) continue;
    u.inf += p.garrison.inf;
    u.kav += p.garrison.kav;
    u.art += p.garrison.art;
  }
  return u;
}

export function landTileCount(s: GameState, nation: number): number {
  let c = 0;
  for (const p of s.provinces) if (p.owner === nation) c += p.tiles.length;
  return c;
}

export function sellPrice(s: GameState, nation: number, g: GoodId): number {
  const bonus = Math.min(3, tradeTreatyCount(s, nation)) * 0.02;
  return Math.max(1, Math.round(s.market.price[g] * (0.9 + bonus)));
}

export function buyPrice(s: GameState, g: GoodId): number {
  return Math.max(1, Math.round(s.market.price[g] * 1.1));
}

export function distanceToCapital(s: GameState, nation: number, tile: number): number {
  return hexDistance(s.width, s.nations[nation].capitalTile, tile);
}

/** Preis, um einen unabhängigen Kleinstaat per Anschlussvertrag zu erwerben. */
export function provincePrice(s: GameState, p: Province): number {
  let value = 250 + p.tiles.length * 35;
  for (const t of p.tiles) {
    if (s.tiles[t].gold) value += 120;
    const terr = s.tiles[t].terrain;
    if (terr === 'huegel' || terr === 'gebirge') value += 15;
  }
  value += (p.garrison.inf + p.garrison.kav + p.garrison.art) * 40;
  // Spätere Erwerbungen werden teurer (Kleinstaaten werden misstrauischer)
  const neutralsLeft = s.provinces.filter((q) => q.owner === -1).length;
  const total = s.provinces.length;
  value *= 1 + 0.8 * (1 - neutralsLeft / Math.max(1, total));
  return Math.round(value / 10) * 10;
}

export function nationName(s: GameState, id: number): string {
  if (id < 0) return 'Unabhängig';
  return s.nations[id].name;
}

export function relation(s: GameState, a: number, b: number): number {
  return s.relations[a][b];
}

export function adjustRelation(s: GameState, a: number, b: number, delta: number): void {
  if (a === b || a < 0 || b < 0) return;
  const v = Math.max(-100, Math.min(100, s.relations[a][b] + delta));
  s.relations[a][b] = v;
  s.relations[b][a] = v;
}
