import {
  BASE_TRANSPORT,
  BUILDINGS,
  MAX_TILE_LEVEL,
  SHIPS,
  SHIP_GENERATIONS,
  TERRAINS,
  UNITS,
  UNIT_GENERATIONS,
  UNSUPPLIED_FACTOR,
  type TechCategory,
} from './data';
import { adjacency, hexDistance } from './hex';
import type { BuildingId, Fleet, GameState, GoodId, Nation, Province, ShipType, UnitType, Units } from './types';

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
  const rich = t.rich ? 1 : 0;
  if (t.well) return { good: 'erdoel', amount: 2 + t.level + rich };
  if (t.gold) return { good: 'gold', amount: t.level + 1 + rich };
  if (t.gems) return { good: 'edelsteine', amount: t.level + 1 + rich };
  const res = t.crop ?? TERRAINS[t.terrain].resource;
  if (!res) return null;
  // Flussauen sind fruchtbarer
  const riverBonus = t.river && TERRAINS[t.terrain].category === 'agrar' ? 1 : 0;
  return { good: res, amount: t.level + 1 + riverBonus + rich };
}

/** Bezeichnung eines Feldes einschließlich Sonderkultur. */
export function tileTerrainName(s: GameState, tile: number): string {
  const t = s.tiles[tile];
  if (t.crop === 'obst') return 'Obstgärten';
  if (t.crop === 'baumwolle') return 'Baumwollfelder';
  if (t.terrain === 'wasser' && t.fish) return 'Fischgründe';
  return TERRAINS[t.terrain].name;
}

/** Ausbaukategorie eines Feldes (welche Kolonne es ausbaut). */
export function tileCategory(s: GameState, tile: number): TechCategory | null {
  const t = s.tiles[tile];
  if (t.gold || t.well || t.gems) return 'bergbau';
  return TERRAINS[t.terrain].category;
}

export function isCoastal(s: GameState, tile: number): boolean {
  if (s.tiles[tile].terrain === 'wasser') return false;
  return adjacency(s.width, s.height)[tile].some((nb) => s.tiles[nb].terrain === 'wasser');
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

// ---------------------------------------------------------------------------
// Seegebiete, Blockade, Heimathäfen
// ---------------------------------------------------------------------------

/** Seegebiete, die an ein Küstenfeld grenzen. */
export function tileSeaZones(s: GameState, tile: number): number[] {
  const out: number[] = [];
  for (const nb of adjacency(s.width, s.height)[tile]) {
    const z = s.tiles[nb].sea;
    if (z !== undefined && !out.includes(z)) out.push(z);
  }
  return out;
}

/** Seegebiete, in denen feindliche Kriegsschiffe kreuzen und keine eigenen stehen. */
export function blockadedZones(s: GameState, nation: number): Set<number> {
  const enemy = new Set<number>();
  const own = new Set<number>();
  for (const f of s.fleets ?? []) {
    if (f.ships.kriegsschiff <= 0) continue;
    if (f.owner === nation) own.add(f.zone);
    else if (isAtWar(s, nation, f.owner)) enemy.add(f.zone);
  }
  for (const z of own) enemy.delete(z);
  return enemy;
}

/** Ein Küstenfeld ist blockiert, wenn alle angrenzenden Seegebiete blockiert sind. */
export function tileBlockaded(s: GameState, tile: number, blocked: Set<number>): boolean {
  if (!blocked.size) return false;
  const zones = tileSeaZones(s, tile);
  return zones.length > 0 && zones.every((z) => blocked.has(z));
}

/** Heimathäfen: Küstenhauptstadt und Häfen am Schienennetz. */
export function homePortTiles(s: GameState, nation: number, net = railNetwork(s, nation)): number[] {
  const n = s.nations[nation];
  const out: number[] = [];
  if (!n.alive) return out;
  if (tileOwner(s, n.capitalTile) === nation && isCoastal(s, n.capitalTile) && tileSeaZones(s, n.capitalTile).length) out.push(n.capitalTile);
  for (let i = 0; i < s.tiles.length; i++) if (net[i] && s.tiles[i].structure === 'hafen' && i !== n.capitalTile) out.push(i);
  return out;
}

/** 'none': kein Heimathafen, 'open': mindestens einer frei, 'blockaded': alle blockiert. */
export function homePortStatus(s: GameState, nation: number, net = railNetwork(s, nation)): 'none' | 'open' | 'blockaded' {
  const ports = homePortTiles(s, nation, net);
  if (!ports.length) {
    // Küstenhauptstadt an einem Binnensee o. Ä.
    const n = s.nations[nation];
    if (n.alive && isCoastal(s, n.capitalTile) && tileOwner(s, n.capitalTile) === nation) return 'open';
    return 'none';
  }
  const blocked = blockadedZones(s, nation);
  return ports.some((t) => !tileBlockaded(s, t, blocked)) ? 'open' : 'blockaded';
}

/** Hat die Nation einen nicht blockierten Heimathafen (Küstenhauptstadt oder Hafen am Schienennetz)? */
export function hasHomePort(s: GameState, nation: number, net = railNetwork(s, nation)): boolean {
  return homePortStatus(s, nation, net) === 'open';
}

/** Seegebiete, in denen neue Schiffe einer Nation vom Stapel laufen. */
export function homeZones(s: GameState, nation: number, net = railNetwork(s, nation)): number[] {
  const blocked = blockadedZones(s, nation);
  const out: number[] = [];
  for (const t of homePortTiles(s, nation, net)) {
    for (const z of tileSeaZones(s, t)) if (!blocked.has(z) && !out.includes(z)) out.push(z);
  }
  return out;
}

export function fleetsOf(s: GameState, nation: number): Fleet[] {
  return (s.fleets ?? []).filter((f) => f.owner === nation);
}

export function shipAttack(n: Nation | null, t: ShipType): number {
  let a = SHIPS[t].attack;
  if (n && t === 'kriegsschiff') {
    if (hasTech(n, 'panzerschiff')) a += 2;
    if (hasTech(n, 'schlachtschiff')) a += 3;
  }
  return a;
}

export function shipDefense(n: Nation | null, t: ShipType): number {
  let d = SHIPS[t].defense;
  if (n && t === 'kriegsschiff') {
    if (hasTech(n, 'panzerschiff')) d += 3;
    if (hasTech(n, 'schlachtschiff')) d += 3;
  }
  return d;
}

export function shipName(n: Nation | null, t: ShipType): string {
  let name = SHIP_GENERATIONS[t][0].name;
  if (n) for (const g of SHIP_GENERATIONS[t]) if (!g.tech || hasTech(n, g.tech)) name = g.name;
  return name;
}

export function fleetStrength(s: GameState, f: Fleet): number {
  const n = s.nations[f.owner];
  return f.ships.kriegsschiff * (shipAttack(n, 'kriegsschiff') + shipDefense(n, 'kriegsschiff')) + f.ships.transporter * shipDefense(n, 'transporter');
}

/**
 * Felder, deren Erträge die Hauptstadt erreichen:
 * 1 = über Hauptstadt, Depot oder Hafen am Schienennetz (Bahn), 2 = über einen Hafen per Schiff.
 * Gesammelt wird im Umkreis von einem Feld um jede Sammelstelle.
 */
export function connectedTiles(s: GameState, nation: number, net = railNetwork(s, nation)): Uint8Array {
  const out = new Uint8Array(s.tiles.length);
  const n = s.nations[nation];
  if (!n.alive) return out;
  const adj = adjacency(s.width, s.height);
  const homePort = hasHomePort(s, nation, net);
  const blocked = blockadedZones(s, nation);
  const collect = (i: number, mode: number) => {
    if (tileOwner(s, i) === nation && (out[i] === 0 || mode < out[i])) out[i] = mode;
    for (const nb of adj[i]) if (tileOwner(s, nb) === nation && (out[nb] === 0 || mode < out[nb])) out[nb] = mode;
  };
  if (tileOwner(s, n.capitalTile) === nation) collect(n.capitalTile, 1);
  for (let i = 0; i < s.tiles.length; i++) {
    const st = s.tiles[i].structure;
    if (!st || tileOwner(s, i) !== nation) continue;
    if (net[i]) collect(i, 1);
    else if (st === 'hafen' && homePort && !tileBlockaded(s, i, blocked)) collect(i, 2);
  }
  return out;
}

export function transportCapacity(n: Nation): number {
  const perTrain = hasTech(n, 'lokomotive') ? 5 : 3;
  return BASE_TRANSPORT + n.trains * perTrain;
}

/** Laderaum der Handelsflotte (für Küstentransport und Außenhandel). */
export function shipCapacity(n: Nation): number {
  return n.merchantShips * (hasTech(n, 'dampfschiff') ? 6 : 4);
}

export function buildingCapacity(n: Nation, b: BuildingId): number {
  const base = n.buildings[b] * BUILDINGS[b].capPerLevel;
  return hasTech(n, 'elektrizitaet') ? Math.floor(base * 1.5) : base;
}

export function buildingOutputMult(n: Nation, b: BuildingId): number {
  if (b === 'saegewerk' && hasTech(n, 'dampfsaege')) return 2;
  if ((b === 'weberei' || b === 'spinnerei') && hasTech(n, 'webstuhl')) return 2;
  if (b === 'stahlwerk' && hasTech(n, 'bessemer')) return 2;
  return 1;
}

export function laborTotal(n: Nation): number {
  return n.workers + n.skilled * 2 + n.experts * 4;
}

export function unitAttack(n: Nation | null, t: UnitType): number {
  let a = UNITS[t].attack;
  if (n) {
    if (t === 'inf' && hasTech(n, 'hinterlader')) a += 1;
    if (t === 'kav' && hasTech(n, 'reiterei')) a += 1;
    if (t === 'art' && hasTech(n, 'geschuetze')) a += 2;
    if (t === 'art' && hasTech(n, 'schnellfeuer')) a += 2;
  }
  return a;
}

export function unitDefense(n: Nation | null, t: UnitType): number {
  let d = UNITS[t].defense;
  if (n) {
    if (t === 'inf' && hasTech(n, 'hinterlader')) d += 1;
    if (t === 'inf' && hasTech(n, 'mg')) d += 2;
    if (t === 'art' && hasTech(n, 'schnellfeuer')) d += 1;
  }
  return d;
}

/** Aktuelle Generation (Bezeichnung) einer Einheitengattung. */
export function unitName(n: Nation | null, t: UnitType): string {
  const gens = UNIT_GENERATIONS[t];
  let name = gens[0].name;
  if (n) for (const g of gens) if (!g.tech || hasTech(n, g.tech)) name = g.name;
  return name;
}

export function supplyFactor(n: Nation | null): number {
  return n && n.unsupplied ? UNSUPPLIED_FACTOR : 1;
}

export function armyAttack(n: Nation | null, u: Units): number {
  return (u.inf * unitAttack(n, 'inf') + u.kav * unitAttack(n, 'kav') + u.art * unitAttack(n, 'art')) * supplyFactor(n);
}

export function armyDefense(n: Nation | null, u: Units): number {
  return (u.inf * unitDefense(n, 'inf') + u.kav * unitDefense(n, 'kav') + u.art * unitDefense(n, 'art')) * supplyFactor(n);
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
  for (const f of s.fleets ?? []) {
    if (f.owner !== nation) continue;
    u.inf += f.cargo.inf;
    u.kav += f.cargo.kav;
    u.art += f.cargo.art;
  }
  return u;
}

export function landTileCount(s: GameState, nation: number): number {
  let c = 0;
  for (const p of s.provinces) if (p.owner === nation) c += p.tiles.length;
  return c;
}

/** Handelspreis zwischen Nationen */
export function tradePrice(s: GameState, g: GoodId): number {
  return Math.max(1, Math.round(s.market.price[g]));
}

/** Erlös beim Verkauf an den Weltmarkt (wenn keine Nation kauft) */
export function sellPrice(s: GameState, nation: number, g: GoodId): number {
  const bonus = Math.min(3, tradeTreatyCount(s, nation)) * 0.02;
  return Math.max(1, Math.round(s.market.price[g] * (0.85 + bonus)));
}

/** Preis beim Einkauf vom Weltmarkt (wenn keine Nation liefert) */
/** So viele Einheiten je Ware, Nation und Runde nimmt bzw. liefert der begrenzte Weltmarkt. */
export const WORLD_MARKET_QUOTA = 4;

export function worldMarketQuota(s: GameState): number {
  return s.settings.market === 'begrenzt' ? WORLD_MARKET_QUOTA : Infinity;
}

export function buyPrice(s: GameState, g: GoodId): number {
  return Math.max(1, Math.round(s.market.price[g] * 1.15));
}

export function influenceOf(p: Province, nation: number): number {
  return p.influence ? (p.influence[nation] ?? 0) : 0;
}

export function distanceToCapital(s: GameState, nation: number, tile: number): number {
  return hexDistance(s.width, s.nations[nation].capitalTile, tile);
}

/** Preis, um einen unabhängigen Kleinstaat per Anschlussvertrag zu erwerben (Einfluss senkt ihn). */
export function provincePrice(s: GameState, p: Province, nation = -1): number {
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
  if (nation >= 0) value *= 1 - Math.min(100, influenceOf(p, nation)) / 200;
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
