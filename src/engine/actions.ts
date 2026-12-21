import {
  BUILDINGS,
  FOOD_GOODS,
  FORT_MAX,
  GOODS,
  MAX_BUILDING_LEVEL,
  SHIP_COST,
  SHIP_MONEY,
  TECH_BY_ID,
  TERRAINS,
  TRAIN_COST,
  TRAIN_MONEY,
  UNITS,
  unitCount,
  yearOf,
} from './data';
import type { Result } from './diplomacy';
import { addLog } from './log';
import { canAttack } from './military';
import type { BuildingId, GameState, GoodId, Nation, Stock, UnitType, Units } from './types';
import {
  availableUnits,
  buildingCapacity,
  hasHomePort,
  hasTech,
  influenceOf,
  maxTileLevel,
  provincePrice,
  railNetwork,
  tileCategory,
  tileOwner,
} from './world';
import { adjacency } from './hex';

export interface Cost {
  goods: Partial<Stock>;
  money: number;
}

const ok = (msg = ''): Result => ({ ok: true, msg });
const fail = (msg: string): Result => ({ ok: false, msg });

export function canAfford(n: Nation, c: Cost): boolean {
  if (n.treasury < c.money) return false;
  for (const [g, q] of Object.entries(c.goods) as Array<[GoodId, number]>) if (n.stock[g] < q) return false;
  return true;
}

export function missingText(n: Nation, c: Cost): string {
  const parts: string[] = [];
  if (n.treasury < c.money) parts.push(`${Math.ceil(c.money - n.treasury)} Taler`);
  for (const [g, q] of Object.entries(c.goods) as Array<[GoodId, number]>) {
    if (n.stock[g] < q) parts.push(`${q - n.stock[g]} ${GOODS[g].name}`);
  }
  return parts.length ? `Es fehlt: ${parts.join(', ')}.` : '';
}

export function pay(n: Nation, c: Cost): void {
  n.treasury -= c.money;
  for (const [g, q] of Object.entries(c.goods) as Array<[GoodId, number]>) n.stock[g] -= q;
}

export function costText(c: Cost): string {
  const parts: string[] = [];
  for (const [g, q] of Object.entries(c.goods) as Array<[GoodId, number]>) if (q > 0) parts.push(`${q} ${GOODS[g].name}`);
  if (c.money > 0) parts.push(`${c.money} Taler`);
  return parts.join(', ');
}

// ---------------- Eisenbahn ----------------

export function railCost(s: GameState, tile: number): Cost {
  const f = TERRAINS[s.tiles[tile].terrain].railFactor;
  return {
    goods: { bauholz: Math.ceil(f), stahl: Math.ceil(f) },
    money: Math.round(20 * f),
  };
}

export function railCheck(s: GameState, nation: number, tile: number, net?: Uint8Array): Result {
  const t = s.tiles[tile];
  const n = s.nations[nation];
  if (t.terrain === 'wasser') return fail('Auf dem Meer kann keine Bahn gebaut werden.');
  if (tileOwner(s, tile) !== nation) return fail('Das Feld gehört nicht zu deinem Reich.');
  if (tile === n.capitalTile) return fail('Die Hauptstadt ist bereits der Knotenpunkt des Netzes.');
  if (t.rail) return fail('Hier liegt bereits eine Bahnstrecke.');
  const network = net ?? railNetwork(s, nation);
  const adj = adjacency(s.width, s.height);
  if (!adj[tile].some((nb) => network[nb])) return fail('Die Strecke muss an das bestehende Netz anschließen.');
  const c = railCost(s, tile);
  if (!canAfford(n, c)) return fail(missingText(n, c));
  return ok();
}

export function buildRail(s: GameState, nation: number, tile: number): Result {
  const check = railCheck(s, nation, tile);
  if (!check.ok) return check;
  pay(s.nations[nation], railCost(s, tile));
  s.tiles[tile].rail = true;
  return ok('Bahnstrecke gebaut.');
}

// ---------------- Feldausbau ----------------

export function developCost(s: GameState, tile: number): Cost {
  const t = s.tiles[tile];
  const next = t.level + 1;
  const mine = TERRAINS[t.terrain].category === 'bergbau';
  let c: Cost;
  if (next === 1) c = { goods: { bauholz: 1 }, money: 40 };
  else if (next === 2) c = { goods: { bauholz: 1, stahl: 1 }, money: 80 };
  else c = { goods: { stahl: 1, maschinen: 1 }, money: 150 };
  if (mine) c.goods.bauholz = (c.goods.bauholz ?? 0) + 1;
  return c;
}

export function developCheck(s: GameState, nation: number, tile: number): Result {
  const t = s.tiles[tile];
  const n = s.nations[nation];
  if (tileOwner(s, tile) !== nation && t.concession !== nation) return fail('Das Feld gehört nicht zu deinem Reich.');
  if (tile === n.capitalTile) return fail('Die Hauptstadt liefert keine Rohstoffe.');
  const cat = tileCategory(s, tile);
  if (!cat) return fail('Dieses Gelände liefert keine Rohstoffe.');
  if (t.well) return fail('Ölfelder werden durch den Bohrturm erschlossen.');
  const max = maxTileLevel(n, cat);
  if (t.level >= max) {
    return fail(t.level >= 3 ? 'Höchste Ausbaustufe erreicht.' : 'Für die nächste Stufe fehlt eine Erfindung.');
  }
  const c = developCost(s, tile);
  if (!canAfford(n, c)) return fail(missingText(n, c));
  return ok();
}

export function developTile(s: GameState, nation: number, tile: number): Result {
  const check = developCheck(s, nation, tile);
  if (!check.ok) return check;
  pay(s.nations[nation], developCost(s, tile));
  s.tiles[tile].level++;
  return ok(`Ausgebaut auf Stufe ${s.tiles[tile].level}.`);
}

export const DRAIN_COST: Cost = { goods: { maschinen: 1, bauholz: 1 }, money: 60 };

export function drainCheck(s: GameState, nation: number, tile: number): Result {
  const n = s.nations[nation];
  if (tileOwner(s, tile) !== nation) return fail('Das Feld gehört nicht zu deinem Reich.');
  if (s.tiles[tile].terrain !== 'sumpf') return fail('Nur Sümpfe können trockengelegt werden.');
  if (!n.techs.includes('melioration')) return fail('Erfordert die Erfindung „Melioration“.');
  if (!canAfford(n, DRAIN_COST)) return fail(missingText(n, DRAIN_COST));
  return ok();
}

export function drainSwamp(s: GameState, nation: number, tile: number): Result {
  const check = drainCheck(s, nation, tile);
  if (!check.ok) return check;
  pay(s.nations[nation], DRAIN_COST);
  s.tiles[tile].terrain = 'acker';
  s.tiles[tile].level = 0;
  return ok('Der Sumpf wurde zu Ackerland.');
}

// ---------------- Industrie ----------------

export function upgradeCost(n: Nation, b: BuildingId): Cost {
  const lvl = n.buildings[b];
  return {
    goods: { bauholz: 2 + lvl, stahl: 1 + lvl, maschinen: lvl >= 2 ? lvl - 1 : 0 },
    money: 120 * (lvl + 1),
  };
}

export function upgradeCheck(n: Nation, b: BuildingId): Result {
  if (n.buildings[b] >= MAX_BUILDING_LEVEL) return fail('Höchste Ausbaustufe erreicht.');
  const tech = BUILDINGS[b].tech;
  if (tech && !n.techs.includes(tech)) return fail(`Erfordert die Erfindung „${TECH_BY_ID[tech]?.name ?? tech}“.`);
  const c = upgradeCost(n, b);
  if (!canAfford(n, c)) return fail(missingText(n, c));
  return ok();
}

export function upgradeBuilding(s: GameState, nation: number, b: BuildingId): Result {
  const n = s.nations[nation];
  const check = upgradeCheck(n, b);
  if (!check.ok) return check;
  pay(n, upgradeCost(n, b));
  n.buildings[b]++;
  return ok(`${BUILDINGS[b].name} auf Stufe ${n.buildings[b]} erweitert.`);
}

export function setProduction(s: GameState, nation: number, b: BuildingId, amount: number): void {
  const n = s.nations[nation];
  if (amount < 0) n.production[b] = -1;
  else n.production[b] = Math.max(0, Math.min(buildingCapacity(n, b), Math.floor(amount)));
}

export const TRAIN: Cost = { goods: TRAIN_COST, money: TRAIN_MONEY };

export function buildTrain(s: GameState, nation: number): Result {
  const n = s.nations[nation];
  if (!canAfford(n, TRAIN)) return fail(missingText(n, TRAIN));
  pay(n, TRAIN);
  n.trains++;
  return ok('Ein neuer Güterzug nimmt den Betrieb auf.');
}

// ---------------- Arbeitskräfte ----------------

export const RECRUIT_WORKER: Cost = { goods: { kleidung: 1, moebel: 1 }, money: 20 };
export const TRAIN_SKILLED: Cost = { goods: { papier: 1, waren: 1 }, money: 90 };
export const TRAIN_EXPERT: Cost = { goods: { papier: 2, waren: 2 }, money: 200 };
export const MIN_RURAL = 8;

export function recruitWorkerCheck(n: Nation): Result {
  if (n.rural <= MIN_RURAL) return fail('Die Landbevölkerung ist zu klein.');
  if (FOOD_GOODS.reduce((a, g) => a + n.stock[g], 0) < 1) return fail('Es fehlt Nahrung (1 Einheit Getreide, Vieh, Obst, Fisch oder Konserven).');
  if (!canAfford(n, RECRUIT_WORKER)) return fail(missingText(n, RECRUIT_WORKER));
  return ok();
}

export function recruitWorker(s: GameState, nation: number): Result {
  const n = s.nations[nation];
  const check = recruitWorkerCheck(n);
  if (!check.ok) return check;
  pay(n, RECRUIT_WORKER);
  const food = FOOD_GOODS.find((g) => n.stock[g] > 0)!;
  n.stock[food]--;
  n.rural--;
  n.workers++;
  return ok('Ein neuer Arbeiter zieht in die Hauptstadt.');
}

export function trainSkilledCheck(n: Nation): Result {
  if (n.workers < 1) return fail('Keine ungelernten Arbeiter vorhanden.');
  if (!canAfford(n, TRAIN_SKILLED)) return fail(missingText(n, TRAIN_SKILLED));
  return ok();
}

export function trainSkilled(s: GameState, nation: number): Result {
  const n = s.nations[nation];
  const check = trainSkilledCheck(n);
  if (!check.ok) return check;
  pay(n, TRAIN_SKILLED);
  n.workers--;
  n.skilled++;
  return ok('Ein Arbeiter wurde zum Facharbeiter ausgebildet.');
}

export function trainExpertCheck(n: Nation): Result {
  if (!hasTech(n, 'polytechnikum')) return fail('Erfordert die Erfindung „Polytechnikum“.');
  if (n.skilled < 1) return fail('Keine Facharbeiter vorhanden.');
  if (!canAfford(n, TRAIN_EXPERT)) return fail(missingText(n, TRAIN_EXPERT));
  return ok();
}

export function trainExpert(s: GameState, nation: number): Result {
  const n = s.nations[nation];
  const check = trainExpertCheck(n);
  if (!check.ok) return check;
  pay(n, TRAIN_EXPERT);
  n.skilled--;
  n.experts++;
  return ok('Ein Facharbeiter wurde zum Meister ausgebildet.');
}

// ---------------- Transportplan und Handelspartner ----------------

/** value: undefined = automatisch, -2 = Vorrang, Zahl ≥ 0 = Höchstmenge je Runde */
export function setTransportPlan(s: GameState, nation: number, g: GoodId, value: number | undefined): void {
  const n = s.nations[nation];
  n.transportPlan ??= {};
  if (value === undefined) delete n.transportPlan[g];
  else n.transportPlan[g] = value < 0 ? -2 : Math.floor(value);
}

export function togglePreferred(s: GameState, nation: number, other: number): Result {
  const n = s.nations[nation];
  if (nation === other) return fail('Ungültiger Partner.');
  n.preferred ??= [];
  if (n.preferred.includes(other)) {
    n.preferred = n.preferred.filter((x) => x !== other);
    return ok(`${s.nations[other].name} ist kein bevorzugter Handelspartner mehr.`);
  }
  n.preferred.push(other);
  return ok(`${s.nations[other].name} wird beim Einkauf bevorzugt.`);
}

// ---------------- Handelsflotte ----------------

export const SHIP: Cost = { goods: SHIP_COST, money: SHIP_MONEY };

export function buildShipCheck(s: GameState, nation: number): Result {
  const n = s.nations[nation];
  if (!hasHomePort(s, nation)) return fail('Für eine Werft braucht es eine Küstenhauptstadt oder einen Hafen am Schienennetz.');
  if (!canAfford(n, SHIP)) return fail(missingText(n, SHIP));
  return ok();
}

export function buildShip(s: GameState, nation: number): Result {
  const check = buildShipCheck(s, nation);
  if (!check.ok) return check;
  const n = s.nations[nation];
  pay(n, SHIP);
  n.merchantShips++;
  return ok('Ein neues Handelsschiff läuft vom Stapel.');
}

// ---------------- Militär ----------------

export function unitCost(t: UnitType): Cost {
  return { goods: UNITS[t].cost, money: UNITS[t].money };
}

export function recruitUnitCheck(s: GameState, nation: number, t: UnitType): Result {
  const n = s.nations[nation];
  if (s.provinces[n.capital].owner !== nation) return fail('Die Hauptstadt ist verloren.');
  if (n.rural <= MIN_RURAL) return fail('Die Landbevölkerung ist zu klein für Rekruten.');
  const c = unitCost(t);
  if (!canAfford(n, c)) return fail(missingText(n, c));
  return ok();
}

export function recruitUnit(s: GameState, nation: number, t: UnitType): Result {
  const check = recruitUnitCheck(s, nation, t);
  if (!check.ok) return check;
  const n = s.nations[nation];
  pay(n, unitCost(t));
  n.rural--;
  s.provinces[n.capital].garrison[t]++;
  return ok(`${UNITS[t].name} in ${n.capitalName} aufgestellt.`);
}

export function fortCost(level: number): Cost {
  return { goods: { stahl: 2, bauholz: 2 }, money: 100 * (level + 1) };
}

export function fortCheck(s: GameState, nation: number, province: number): Result {
  const p = s.provinces[province];
  const n = s.nations[nation];
  if (p.owner !== nation) return fail('Die Provinz gehört nicht zu deinem Reich.');
  if (p.fort >= FORT_MAX) return fail('Die Festung ist voll ausgebaut.');
  const c = fortCost(p.fort);
  if (!canAfford(n, c)) return fail(missingText(n, c));
  return ok();
}

export function buildFort(s: GameState, nation: number, province: number): Result {
  const check = fortCheck(s, nation, province);
  if (!check.ok) return check;
  const p = s.provinces[province];
  pay(s.nations[nation], fortCost(p.fort));
  p.fort++;
  return ok(`Festung in ${p.name} auf Stufe ${p.fort} ausgebaut.`);
}

export function orderCheck(s: GameState, nation: number, from: number, to: number, units: Units): Result {
  const pf = s.provinces[from];
  if (pf.owner !== nation) return fail('Die Truppen gehören nicht dir.');
  if (!pf.neighbors.includes(to)) return fail('Das Ziel grenzt nicht an diese Provinz.');
  const target = s.provinces[to];
  if (target.owner !== nation && !canAttack(s, nation, to)) {
    return fail('Ein Angriff ist nur auf Kleinstaaten oder Kriegsgegner möglich.');
  }
  if (unitCount(units) <= 0) return fail('Keine Einheiten ausgewählt.');
  const avail = availableUnits(s, from);
  if (units.inf > avail.inf || units.kav > avail.kav || units.art > avail.art) return fail('Nicht genug Einheiten verfügbar.');
  return ok();
}

export function orderMove(s: GameState, nation: number, from: number, to: number, units: Units): Result {
  const check = orderCheck(s, nation, from, to, units);
  if (!check.ok) return check;
  const existing = s.orders.find((o) => o.owner === nation && o.from === from && o.to === to);
  if (existing) {
    existing.units.inf += units.inf;
    existing.units.kav += units.kav;
    existing.units.art += units.art;
  } else {
    s.orders.push({ id: s.nextId++, owner: nation, from, to, units: { ...units } });
  }
  const attack = s.provinces[to].owner !== nation;
  return ok(attack ? `Angriff auf ${s.provinces[to].name} befohlen.` : `Verlegung nach ${s.provinces[to].name} befohlen.`);
}

export function cancelOrder(s: GameState, nation: number, id: number): void {
  s.orders = s.orders.filter((o) => !(o.id === id && o.owner === nation));
}

// ---------------- Forschung ----------------

export function techCheck(s: GameState, nation: number, id: string): Result {
  const t = TECH_BY_ID[id];
  const n = s.nations[nation];
  if (!t) return fail('Unbekannte Erfindung.');
  if (n.techs.includes(id)) return fail('Bereits erforscht.');
  if (yearOf(s.turn) < t.year) return fail(`Erst ab ${t.year} verfügbar.`);
  if (n.treasury < t.cost) return fail(`Es fehlen ${Math.ceil(t.cost - n.treasury)} Taler.`);
  return ok();
}

export function buyTech(s: GameState, nation: number, id: string): Result {
  const check = techCheck(s, nation, id);
  if (!check.ok) return check;
  const n = s.nations[nation];
  const t = TECH_BY_ID[id];
  n.treasury -= t.cost;
  n.techs.push(id);
  addLog(s, 'tech', `${n.name} erwirbt die Erfindung „${t.name}“.`, [nation]);
  return ok(`„${t.name}“ erworben.`);
}

// ---------------- Kleinstaaten ----------------

export function acquireCheck(s: GameState, nation: number, province: number): Result {
  const p = s.provinces[province];
  const n = s.nations[nation];
  if (p.owner !== -1) return fail('Nur unabhängige Kleinstaaten können per Vertrag angeschlossen werden.');
  const infl = influenceOf(p, nation);
  if (infl < 50) return fail(`Dein Einfluss reicht nicht (${Math.round(infl)} von 50). Eröffne eine Gesandtschaft oder leiste Entwicklungshilfe.`);
  const price = provincePrice(s, p, nation);
  if (n.treasury < price) return fail(`Es fehlen ${Math.ceil(price - n.treasury)} Taler.`);
  return ok();
}

export function acquireProvince(s: GameState, nation: number, province: number): Result {
  const check = acquireCheck(s, nation, province);
  if (!check.ok) return check;
  const p = s.provinces[province];
  const n = s.nations[nation];
  n.treasury -= provincePrice(s, p, nation);
  p.owner = nation;
  p.influence = undefined;
  // Die Miliz schließt sich an
  s.orders = s.orders.filter((o) => o.to !== province || o.owner === nation);
  addLog(s, 'diplo', `${p.name} schließt sich per Vertrag ${n.title} an.`, [nation]);
  return ok(`${p.name} gehört nun zu ${n.name}.`);
}

// ---------------- Handel ----------------

export function setTradeOrder(s: GameState, nation: number, g: GoodId, side: 'buy' | 'sell', amount: number): void {
  const n = s.nations[nation];
  const v = Math.max(0, Math.min(999, Math.floor(amount)));
  if (side === 'buy') {
    if (v > 0) delete n.sell[g];
    if (v > 0) n.buy[g] = v;
    else delete n.buy[g];
  } else {
    if (v > 0) delete n.buy[g];
    if (v > 0) n.sell[g] = v;
    else delete n.sell[g];
  }
}
