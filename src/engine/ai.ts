import {
  acquireCheck,
  acquireProvince,
  buildFort,
  buildShip,
  buildShipCheck,
  buildTrain,
  buyTech,
  canAfford,
  orderMove,
  railCost,
  recruitUnit,
  recruitUnitCheck,
  recruitWorker,
  recruitWorkerCheck,
  trainExpert,
  trainExpertCheck,
  trainSkilled,
  trainSkilledCheck,
  TRAIN,
  upgradeBuilding,
  upgradeCheck,
  upgradeCost,
  fortCost,
} from './actions';
import { BUILDINGS, BUILDING_IDS, CIV_TYPES, FRESH_FOOD, GOODS, GOOD_IDS, LEGATION_COST, MINOR_LEGATION_COST, SHIPS, TECHS, unitCount, yearOf } from './data';
import { civiliansOf, civilianCost, jobOptions, orderJob, railPlan, recruitCivilian, recruitCivilianCheck } from './civilians';
import {
  aiAccepts,
  addTreaty,
  declareWar,
  legationCheck,
  makePeace,
  minorLegationCheck,
  openLegation,
  openMinorLegation,
  proposalAllowed,
  sendAid,
  aidCheck,
  TREATY_THRESHOLD,
} from './diplomacy';
import { foodNeed, plannedProduction, rationNeed, rawProduction } from './economy';
import { adjacency, hexDistance } from './hex';
import { canAttack, LANDING_FACTOR, provinceDefensePower } from './military';
import { concessionDelivery } from './minors';
import {
  buildWarship,
  buildWarshipCheck,
  fleetCapacity,
  fleetsIn,
  loadTroops,
  ownCoast,
  provinceZones,
  setCourse,
  setLanding,
  unloadTroops,
  zonePath,
} from './naval';
import type { Rng } from './rng';
import type { BuildingId, Civilian, CivType, GameState, GoodId, JobKind, Nation, ProposalType, Stock, TreatyType, Units } from './types';
import {
  armyAttack,
  availableUnits,
  buildingCapacity,
  buildingOutputMult,
  buyPrice,
  connectedTiles,
  tileSeaZones,
  fleetsOf,
  fleetStrength,
  hasHomePort,
  homeZones,
  hasTreaty,
  influenceOf,
  isAtWar,
  isCoastal,
  maxTileLevel,
  militaryStrength,
  provincePrice,
  railNetwork,
  tileCategory,
  tileOwner,
  tileYield,
  totalUnits,
} from './world';

const TECH_PRIORITY = [
  'fruchtwechsel',
  'dampfpumpe',
  'forstwirtschaft',
  'webstuhl',
  'dampfsaege',
  'dampfschiff',
  'bessemer',
  'polytechnikum',
  'lokomotive',
  'hinterlader',
  'telegraf',
  'reiterei',
  'melioration',
  'geschuetze',
  'oelbohrung',
  'dynamit',
  'panzerschiff',
  'kunstduenger',
  'elektrizitaet',
  'mg',
  'schnellfeuer',
  'schlachtschiff',
];

function baseReserve(s: GameState, n: Nation): number {
  const atWar = s.nations.some((o) => o.id !== n.id && s.war[n.id][o.id]);
  return 200 + (atWar ? 200 : 0) + yearOf(s.turn) - 1850;
}

/** Nächste Erfindung, auf die die KI spart. */
function nextTech(s: GameState, n: Nation): (typeof TECHS)[number] | null {
  const year = yearOf(s.turn);
  for (const id of techOrder(n)) {
    if (n.techs.includes(id)) continue;
    const t = TECHS.find((x) => x.id === id)!;
    if (t.year <= year) return t;
  }
  return null;
}

function techOrder(n: Nation): string[] {
  return n.ai.aggression > 0.7 ? ['hinterlader', ...TECH_PRIORITY] : TECH_PRIORITY;
}

/** Rücklage: Grundreserve plus ein Großteil der nächsten Erfindung (außer im Krieg). */
function reserve(s: GameState, n: Nation): number {
  const atWar = s.nations.some((o) => o.id !== n.id && s.war[n.id][o.id]);
  const t = nextTech(s, n);
  return baseReserve(s, n) + (t && !atWar ? Math.round(t.cost * 0.7) : 0);
}

export function runAi(s: GameState, nation: number, rng: Rng): void {
  const n = s.nations[nation];
  if (!n.alive) return;
  aiResearch(s, n);
  aiDiplomacy(s, n, rng);
  aiIndustry(s, n);
  aiTransport(s, n);
  aiCivilians(s, n);
  aiShips(s, n);
  aiMilitary(s, n, rng);
  aiNavy(s, n);
  aiExpansion(s, n, rng);
  aiTrade(s, n);
}

// ---------------- Forschung ----------------

function aiResearch(s: GameState, n: Nation): void {
  // höchstens eine Erfindung pro Runde, in fester Reihenfolge
  const t = nextTech(s, n);
  if (t && n.treasury - t.cost > baseReserve(s, n) + 100) buyTech(s, n.id, t.id);
}

// ---------------- Transport ----------------

function aiTransport(s: GameState, n: Nation): void {
  const provinces = s.provinces.filter((p) => p.owner === n.id).length;
  const maxTrains = 4 + Math.round(provinces * 1.5);
  for (let i = 0; i < 2; i++) {
    const raw = rawProduction(s, n.id);
    if (raw.total <= raw.capacity || n.trains >= maxTrains) return;
    const cut = (g: GoodId) => (raw.raw[g] ?? 0) - (raw.delivered[g] ?? 0);
    const foodShort = foodBalance(s, n) < 0;
    const useful = cut('kohle') + cut('erz') + cut('holz') + cut('wolle') + (foodShort ? cut('getreide') + cut('vieh') : 0);
    const rich = n.treasury > reserve(s, n) + 1500;
    if (useful <= 0 && !rich) return;
    if (n.treasury - TRAIN.money < reserve(s, n) * 0.5) return;
    if (!canAfford(n, TRAIN)) return;
    buildTrain(s, n.id);
  }
}

// ---------------- Kolonnen ----------------

function tileValue(s: GameState, tile: number, foodShort: boolean): number {
  const y = tileYield(s, tile);
  if (!y) return 0;
  if (y.good === 'gold') return 4 * y.amount;
  let v = GOODS[y.good].basePrice / 10;
  if (GOODS[y.good].food && foodShort) v *= 2.5;
  if (y.good === 'kohle' || y.good === 'erz') v *= 1.3;
  return v * y.amount;
}

function foodBalance(s: GameState, n: Nation): number {
  const raw = rawProduction(s, n.id);
  return FRESH_FOOD.reduce((a, g) => a + (raw.delivered[g] ?? 0), 0) - foodNeed(n);
}

const SURVEYABLE = new Set(['huegel', 'gebirge', 'steppe', 'sumpf']);

interface JobChoice {
  tile: number;
  kind: JobKind;
}

function ownTiles(s: GameState, n: Nation): number[] {
  const out: number[] = [];
  for (const p of s.provinces) if (p.owner === n.id) out.push(...p.tiles);
  return out;
}

function chooseJob(
  s: GameState,
  n: Nation,
  civ: Civilian,
  ctx: { conn: Uint8Array; net: Uint8Array; foodShort: boolean; claimed: Set<number>; tiles: number[] },
): JobChoice | null {
  const adj = adjacency(s.width, s.height);
  const { conn, net, foodShort, claimed, tiles } = ctx;
  const valid = (c: JobChoice | null): JobChoice | null => {
    if (!c) return null;
    const opt = jobOptions(s, civ, c.tile).find((o) => o.kind === c.kind);
    return opt && opt.check.ok ? c : null;
  };
  switch (civ.type) {
    case 'vermesser': {
      const cands = tiles
        .filter((t) => !s.tiles[t].surveyed && SURVEYABLE.has(s.tiles[t].terrain) && !claimed.has(t) && t !== n.capitalTile)
        .sort((a, b) => hexDistance(s.width, civ.tile, a) - hexDistance(s.width, civ.tile, b));
      for (const t of cands.slice(0, 4)) {
        const c = valid({ tile: t, kind: 'erkunden' });
        if (c) return c;
      }
      return null;
    }
    case 'pioniere': {
      // Heimathafen für Handels- und Kriegsflotte an der offenen See
      const oceanCoast = (t: number) => isCoastal(s, t) && tileSeaZones(s, t).length > 0;
      const homePortJob = (): JobChoice | null => {
        if (hasHomePort(s, n.id, net)) return null;
        const coastOnNet = tiles.find((t) => net[t] && t !== n.capitalTile && !s.tiles[t].structure && oceanCoast(t) && !claimed.has(t));
        if (coastOnNet !== undefined) {
          const c = valid({ tile: coastOnNet, kind: 'hafen' });
          if (c) return c;
        }
        let bestCoast = -1;
        let bestLen = 7;
        for (const t of tiles) {
          if (!oceanCoast(t) || claimed.has(t) || s.tiles[t].structure) continue;
          const plan = railPlan(s, n.id, t);
          if (plan && plan.length > 0 && plan.length < bestLen) {
            bestLen = plan.length;
            bestCoast = t;
          }
        }
        return bestCoast >= 0 ? valid({ tile: bestCoast, kind: 'bahn' }) : null;
      };
      // a) Depot an einer Strecke, die viele nicht angebundene Felder erreicht
      let best: JobChoice | null = null;
      let bestScore = 2;
      for (const t of tiles) {
        if (!net[t] || s.tiles[t].structure || t === n.capitalTile || claimed.has(t)) continue;
        let gain = 0;
        for (const x of [t, ...adj[t]]) if (!conn[x] && tileOwner(s, x) === n.id) gain += tileValue(s, x, foodShort);
        if (gain > bestScore) {
          bestScore = gain;
          best = { tile: t, kind: 'depot' };
        }
      }
      if (valid(best)) return best;
      // Nach den ersten Jahren hat der Heimathafen Vorrang vor weiteren Strecken
      if (s.turn >= 6) {
        const c = homePortJob();
        if (c) return c;
      }
      // b) Bahnstrecke zu einem lohnenden, noch nicht angebundenen Gebiet
      best = null;
      bestScore = 0;
      for (const t of tiles) {
        if (conn[t] || s.tiles[t].rail || claimed.has(t) || !tileYield(s, t)) continue;
        let cluster = 0;
        for (const x of [t, ...adj[t]]) if (!conn[x] && tileOwner(s, x) === n.id) cluster += tileValue(s, x, foodShort);
        const plan = railPlan(s, n.id, t);
        if (!plan || plan.length === 0 || plan.length > 7) continue;
        const score = cluster / (plan.length + 1);
        if (score > bestScore) {
          bestScore = score;
          best = { tile: t, kind: 'bahn' };
        }
      }
      if (valid(best)) return best;
      // c) Heimathafen (falls noch nicht in der Frühphase gebaut)
      {
        const c = homePortJob();
        if (c) return c;
      }
      // d) Hafen in Gebieten ohne Bahnverbindung
      if (hasHomePort(s, n.id, net)) {
        best = null;
        bestScore = 3;
        for (const t of tiles) {
          if (conn[t] || s.tiles[t].structure || claimed.has(t) || !isCoastal(s, t)) continue;
          if (railPlan(s, n.id, t)) continue;
          let cluster = 0;
          for (const x of [t, ...adj[t]]) if (!conn[x] && tileOwner(s, x) === n.id) cluster += tileValue(s, x, foodShort);
          if (cluster > bestScore) {
            bestScore = cluster;
            best = { tile: t, kind: 'hafen' };
          }
        }
        if (valid(best)) return best;
      }
      return null;
    }
    case 'erschliesser': {
      // Konzessionen auf den ertragreichsten Feldern befreundeter Kleinstaaten
      const portOpen = hasHomePort(s, n.id, net);
      let best: JobChoice | null = null;
      let bestScore = 0.4;
      for (const pid of n.minorLegations) {
        const p = s.provinces[pid];
        if (p.owner !== -1) continue;
        for (const t of p.tiles) {
          if (claimed.has(t) || s.tiles[t].concession !== undefined) continue;
          const mode = concessionDelivery(s, n.id, t, conn, portOpen);
          if (!mode) continue;
          let score = tileValue(s, t, foodShort);
          if (s.tiles[t].gems || s.tiles[t].well) score *= 1.4;
          score /= 1 + hexDistance(s.width, civ.tile, t) / 14;
          if (score > bestScore) {
            bestScore = score;
            best = { tile: t, kind: 'konzession' };
          }
        }
      }
      return valid(best);
    }
    default: {
      const wanted = civ.type === 'agrar' ? 'agrar' : civ.type === 'forst' ? 'forst' : 'bergbau';
      let best: JobChoice | null = null;
      let bestScore = 0;
      for (const t of tiles) {
        if (claimed.has(t) || t === n.capitalTile) continue;
        const tile = s.tiles[t];
        let score = 0;
        let kind: JobKind = 'ausbau';
        if (civ.type === 'agrar' && tile.terrain === 'sumpf') {
          if (!n.techs.includes('melioration')) continue;
          score = 0.9;
          kind = 'trockenlegen';
        } else if (civ.type === 'bergbau' && tile.oil && !tile.well) {
          if (!n.techs.includes('oelbohrung')) continue;
          score = 6;
        } else {
          if (tileCategory(s, t) !== wanted) continue;
          const y = tileYield(s, t);
          if (!y) continue;
          if (tile.level >= maxTileLevel(n, tileCategory(s, t))) continue;
          score = y.good === 'gold' ? 5 : GOODS[y.good].basePrice / 10;
          if (y.good !== 'gold' && GOODS[y.good].food && foodShort) score *= 3;
        }
        if (!conn[t]) score *= 0.25;
        score /= 1 + hexDistance(s.width, civ.tile, t) / 12;
        if (score > bestScore) {
          bestScore = score;
          best = { tile: t, kind };
        }
      }
      return valid(best);
    }
  }
}

function aiCivilians(s: GameState, n: Nation): void {
  const res = reserve(s, n);
  const net = railNetwork(s, n.id);
  const conn = connectedTiles(s, n.id, net);
  const foodShort = foodBalance(s, n) < 2;
  const mine = civiliansOf(s, n.id);
  const claimed = new Set<number>();
  for (const c of mine) if (c.job) claimed.add(c.job.target);
  const tiles = ownTiles(s, n);
  for (const civ of mine) {
    if (civ.job) continue;
    if (n.treasury < res * 0.5) break;
    const choice = chooseJob(s, n, civ, { conn, net, foodShort, claimed, tiles });
    if (!choice) continue;
    if (orderJob(s, n.id, civ.id, choice.tile, choice.kind).ok) claimed.add(choice.tile);
  }
  // Fehlende Kolonnen aufstellen (höchstens eine pro Runde)
  const provinces = s.provinces.filter((p) => p.owner === n.id).length;
  const unsurveyed = tiles.some((t) => !s.tiles[t].surveyed && SURVEYABLE.has(s.tiles[t].terrain));
  const desired: Record<CivType, number> = {
    vermesser: unsurveyed ? 1 : 0,
    pioniere: 2 + (provinces > 8 ? 1 : 0),
    agrar: 1 + (foodShort ? 1 : 0),
    forst: 1,
    bergbau: 1 + (provinces > 8 ? 1 : 0),
    erschliesser: n.minorLegations.length > 0 && n.treasury > res + 600 ? 1 : 0,
  };
  for (const type of CIV_TYPES) {
    const ofType = mine.filter((c) => c.type === type);
    if (ofType.length >= desired[type]) continue;
    // Solange eine Kolonne dieses Typs untätig ist oder auf Material wartet, keine neue
    if (ofType.some((c) => !c.job || !c.job.paid)) continue;
    const cost = civilianCost(type);
    if (n.treasury - cost.money < res + 200) break;
    if (recruitCivilianCheck(s, n.id, type).ok) {
      recruitCivilian(s, n.id, type);
      break;
    }
  }
}

function aiShips(s: GameState, n: Nation): void {
  const r = n.report;
  if (!r) return;
  const provinces = s.provinces.filter((p) => p.owner === n.id).length;
  if (n.merchantShips >= 4 + Math.floor(provinces / 2)) return;
  let surplus = 0;
  for (const g of GOOD_IDS) surplus += n.sell[g] ?? 0;
  const tight = r.tradeVolume >= r.tradeCapacity - 2 || r.seaLost > 0 || surplus > r.tradeCapacity;
  if (!tight || n.treasury < reserve(s, n) + 250) return;
  if (buildShipCheck(s, n.id).ok) buildShip(s, n.id);
}

// ---------------- Industrie & Arbeitskräfte ----------------

function projectedStock(s: GameState, n: Nation): Stock {
  const raw = rawProduction(s, n.id);
  const st = { ...n.stock };
  for (const [g, v] of Object.entries(raw.delivered) as Array<[GoodId, number]>) st[g] += v;
  return st;
}

const VALUE_WEIGHT: Record<string, number> = {
  kraftwerk: 1.6,
  papiermuehle: 1.0,
  spinnerei: 1.15,
  raffinerie: 1.2,
  kleiderfabrik: 1.1,
  moebelfabrik: 1.1,
  konservenfabrik: 1.1,
  waffenfabrik: 1.2,
  maschinenfabrik: 1.4,
  stahlwerk: 1.3,
  manufaktur: 1.15,
  weberei: 1,
  saegewerk: 1.05,
};

/** Stapeln sich die Erzeugnisse eines Betriebs bereits im Lager? */
function overstocked(n: Nation, b: BuildingId): boolean {
  const outs = Object.keys(BUILDINGS[b].outputs) as GoodId[];
  if (!outs.length) return false;
  const limit = 20 + buildingCapacity(n, b) * 4;
  return outs.every((g) => n.stock[g] > limit);
}

/** Einkaufsliste der KI für diese Runde (wird von aiTrade ausgewertet). */
const shopping = new Map<number, Partial<Stock>>();

function aiIndustry(s: GameState, n: Nation): void {
  for (const b of BUILDING_IDS) n.production[b] = -1;
  const res = reserve(s, n);
  const rich = n.treasury > res + 600;
  const list: Partial<Stock> = {};
  shopping.set(n.id, list);
  let st = projectedStock(s, n);
  let plan = plannedProduction(n, st);

  // Arbeitskräfte, wenn Betriebe an fehlender Arbeit scheitern
  const recruit = (max: number) => {
    for (let i = 0; i < max; i++) {
      const fb = foodBalance(s, n) + FRESH_FOOD.reduce((a, g) => a + n.stock[g], 0);
      if (fb < 2 && !rich) break;
      if (n.treasury < res * 0.6) break;
      if (!recruitWorkerCheck(n).ok) {
        if (n.stock.kleidung < 1) list.kleidung = (list.kleidung ?? 0) + 2;
        if (n.stock.moebel < 1) list.moebel = (list.moebel ?? 0) + 2;
        break;
      }
      recruitWorker(s, n.id);
    }
  };
  if (BUILDING_IDS.some((b) => plan.limits[b] === 'arbeit')) {
    recruit(rich ? 3 : 2);
    if (n.stock.waren >= 2 && n.stock.papier >= 2 && n.treasury > res + 250 && n.skilled < n.workers * 0.7 && trainSkilledCheck(n).ok) {
      trainSkilled(s, n.id);
    }
    if (n.skilled >= 2 && n.stock.waren >= 4 && n.stock.papier >= 3 && n.treasury > res + 400 && trainExpertCheck(n).ok) {
      trainExpert(s, n.id);
    }
    st = projectedStock(s, n);
    plan = plannedProduction(n, st);
  }

  // Engpassanalyse: Betrieb mit dem größten Rohstoffpolster erweitern
  const candidates = BUILDING_IDS.filter((b) => !BUILDINGS[b].tech || n.techs.includes(BUILDINGS[b].tech!)).map((b) => {
    const def = BUILDINGS[b];
    const cap = Math.max(1, buildingCapacity(n, b));
    let ratio = Infinity;
    for (const [g, q] of Object.entries(def.inputs) as Array<[GoodId, number]>) ratio = Math.min(ratio, st[g] / (q * cap));
    return { b, score: ratio * VALUE_WEIGHT[b], ratio };
  })
    .filter((c) => c.ratio >= 1.2 && !overstocked(n, c.b))
    .sort((a, b) => b.score - a.score);
  let done = 0;
  for (const c of candidates) {
    if (done >= (rich ? 2 : 1)) break;
    const cost = upgradeCost(n, c.b);
    if (n.treasury - cost.money < res * 0.8) break;
    const check = upgradeCheck(n, c.b);
    if (!check.ok) {
      // Fehlende Baustoffe auf die Einkaufsliste setzen
      for (const [g, q] of Object.entries(cost.goods) as Array<[GoodId, number]>) {
        if (n.stock[g] < q) list[g] = Math.max(list[g] ?? 0, q - n.stock[g]);
      }
      break;
    }
    upgradeBuilding(s, n.id, c.b);
    done++;
    const free = n.workers + n.skilled * 2 - plan.laborUsed;
    if (free < BUILDINGS[c.b].labor * BUILDINGS[c.b].capPerLevel) recruit(2);
  }
  reserveMaterials(s, n, list);
  // Konsumgüter nicht auf Halde produzieren
  for (const b of ['kleiderfabrik', 'moebelfabrik', 'papiermuehle'] as const) {
    if (overstocked(n, b)) n.production[b] = Math.min(n.production[b] < 0 ? buildingCapacity(n, b) : n.production[b], 1);
  }
  // Papier für Ausbildung und Kolonnen: notfalls Holz zukaufen
  if (n.stock.papier < 4 && buildingCapacity(n, 'papiermuehle') > 0) list.holz = (list.holz ?? 0) + buildingCapacity(n, 'papiermuehle');
}

/**
 * Bauholz und Stahl für wartende Kolonnen-Aufträge und Güterzüge zurückhalten:
 * nachgelagerte Betriebe werden gedrosselt, Fehlendes kommt auf die Einkaufsliste.
 */
function reserveMaterials(s: GameState, n: Nation, list: Partial<Stock>): void {
  const need: Partial<Stock> = {};
  const addNeed = (goods: Partial<Stock>) => {
    for (const [g, q] of Object.entries(goods) as Array<[GoodId, number]>) need[g] = (need[g] ?? 0) + q;
  };
  for (const c of civiliansOf(s, n.id)) {
    if (!c.job || c.job.paid) continue;
    const tile = c.job.kind === 'bahn' ? c.job.path![0] : c.job.target;
    const opt = jobOptions(s, c, tile).find((o) => o.kind === c.job!.kind);
    if (c.job.kind === 'bahn') addNeed(railCost(s, tile).goods);
    else if (opt) addNeed(opt.cost.goods);
  }
  const raw = rawProduction(s, n.id);
  if (raw.total - raw.seaRaw > raw.capacity) addNeed(TRAIN.goods);
  const army = unitCount(totalUnits(s, n.id));
  if (army < desiredArmy(s, n)) addNeed({ ruestung: 2 });
  if (Object.keys(need).length === 0) return;

  // Vorschau: was nach Sägewerk, Stahlwerk und Weberei vorhanden ist
  const st = projectedStock(s, n);
  for (const b of ['saegewerk', 'stahlwerk', 'weberei'] as const) {
    const def = BUILDINGS[b];
    const amount = Math.min(
      buildingCapacity(n, b),
      ...(Object.entries(def.inputs) as Array<[GoodId, number]>).map(([g, q]) => Math.floor(st[g] / q)),
    );
    for (const [g, q] of Object.entries(def.inputs) as Array<[GoodId, number]>) st[g] -= q * amount;
    for (const [g, q] of Object.entries(def.outputs) as Array<[GoodId, number]>) st[g] += q * amount * buildingOutputMult(n, b);
  }
  for (const b of ['waffenfabrik', 'maschinenfabrik', 'manufaktur', 'moebelfabrik', 'kleiderfabrik'] as const) {
    const def = BUILDINGS[b];
    let allowed = buildingCapacity(n, b);
    for (const [g, q] of Object.entries(def.inputs) as Array<[GoodId, number]>) {
      allowed = Math.min(allowed, Math.floor(Math.max(0, st[g] - (need[g] ?? 0)) / q));
    }
    // Maschinen und Rüstung selbst sind ebenfalls Bedarf – dann nicht drosseln
    const outputs = Object.keys(def.outputs) as GoodId[];
    if (outputs.some((g) => (need[g] ?? 0) > n.stock[g])) allowed = buildingCapacity(n, b);
    n.production[b] = allowed;
    for (const [g, q] of Object.entries(def.inputs) as Array<[GoodId, number]>) st[g] -= q * allowed;
  }
  for (const [g, q] of Object.entries(need) as Array<[GoodId, number]>) {
    if (st[g] < q) list[g] = Math.max(list[g] ?? 0, q - Math.max(0, st[g]));
  }
}

// ---------------- Handel ----------------

function aiTrade(s: GameState, n: Nation): void {
  n.buy = {};
  n.sell = {};
  const atWar = s.nations.some((o) => o.id !== n.id && s.war[n.id][o.id]);
  const rations = rationNeed(s, n.id);
  const keep: Stock = {
    getreide: foodNeed(n) * 2 + buildingCapacity(n, 'konservenfabrik'),
    vieh: 4 + buildingCapacity(n, 'konservenfabrik'),
    obst: 2,
    fisch: 2,
    holz: buildingCapacity(n, 'saegewerk') + buildingCapacity(n, 'papiermuehle'),
    kohle: buildingCapacity(n, 'stahlwerk'),
    erz: buildingCapacity(n, 'stahlwerk'),
    wolle: buildingCapacity(n, 'weberei'),
    baumwolle: buildingCapacity(n, 'spinnerei'),
    edelsteine: 0,
    papier: 6,
    brennstoff: buildingCapacity(n, 'kraftwerk') * 2,
    kleidung: 5,
    moebel: 5,
    bauholz: 10,
    stahl: atWar ? 14 : 10,
    tuch: atWar ? 8 : 6,
    maschinen: 4,
    waren: 6,
    erdoel: buildingCapacity(n, 'raffinerie'),
    konserven: rations * 3 + 4,
    ruestung: atWar ? 10 : 5,
  };
  const raw = rawProduction(s, n.id);
  for (const g of GOOD_IDS) {
    const surplus = n.stock[g] - keep[g];
    if (surplus > 0) n.sell[g] = Math.floor(surplus * (GOODS[g].raw ? 1 : 0.8));
  }
  // Nahrung zukaufen
  const foodIn = FRESH_FOOD.reduce((a, g) => a + n.stock[g] + (raw.delivered[g] ?? 0), 0);
  const need = foodNeed(n) + 2;
  if (foodIn < need) {
    const g: GoodId = [...FRESH_FOOD].sort((a, b) => buyPrice(s, a) - buyPrice(s, b))[0];
    for (const f of FRESH_FOOD) delete n.sell[f];
    n.buy[g] = need - foodIn;
  }
  // Einkaufsliste aus der Industrieplanung
  const res = reserve(s, n);
  const list = shopping.get(n.id);
  if (list && n.treasury > res * 0.8) {
    for (const [g, q] of Object.entries(list) as Array<[GoodId, number]>) {
      if (q <= 0) continue;
      delete n.sell[g];
      n.buy[g] = Math.max(n.buy[g] ?? 0, q);
    }
  }
  // Fehlende Vorprodukte zukaufen, wenn genug Geld da ist
  if (n.treasury > res + 150) {
    const budgetFactor = n.treasury > res + 1500 ? 3 : 1;
    const st = { ...n.stock };
    for (const [g, v] of Object.entries(raw.delivered) as Array<[GoodId, number]>) st[g] += v;
    for (const b of ['stahlwerk', 'weberei', 'saegewerk', 'maschinenfabrik', 'manufaktur'] as const) {
      const def = BUILDINGS[b];
      const cap = buildingCapacity(n, b);
      for (const [g, q] of Object.entries(def.inputs) as Array<[GoodId, number]>) {
        const short = cap * q - st[g];
        if (short <= 0) continue;
        if (!GOODS[g].raw && n.treasury < res + 800) continue;
        if (s.market.price[g] > GOODS[g].basePrice * 1.6) continue;
        delete n.sell[g];
        const amount = Math.min(4 * budgetFactor, short);
        n.buy[g] = Math.max(n.buy[g] ?? 0, amount);
        st[g] += amount;
      }
    }
  }
  fitTradeToCapacity(s, n);
}

/** Bei knappem Laderaum: Einkäufe zuerst, dann die wertvollsten Verkäufe. */
function fitTradeToCapacity(s: GameState, n: Nation): void {
  const cap = n.report?.tradeCapacity ?? 0;
  if (cap <= 0) return;
  let used = 0;
  const buys = GOOD_IDS.filter((g) => (n.buy[g] ?? 0) > 0).sort((a, b) => GOODS[b].basePrice - GOODS[a].basePrice);
  for (const g of buys) {
    const want = n.buy[g]!;
    const take = Math.min(want, Math.max(0, Math.floor(cap * 0.6) - used));
    if (take <= 0) delete n.buy[g];
    else n.buy[g] = take;
    used += take;
  }
  const sells = GOOD_IDS.filter((g) => (n.sell[g] ?? 0) > 0).sort((a, b) => s.market.price[b] - s.market.price[a]);
  for (const g of sells) {
    const want = Math.min(n.sell[g]!, n.stock[g]);
    const take = Math.min(want, Math.max(0, cap - used));
    if (take <= 0) delete n.sell[g];
    else n.sell[g] = take;
    used += take;
  }
}

// ---------------- Militär ----------------

function enemies(s: GameState, n: Nation): number[] {
  return s.nations.filter((o) => o.alive && o.id !== n.id && s.war[n.id][o.id]).map((o) => o.id);
}

function desiredArmy(s: GameState, n: Nation): number {
  const provinces = s.provinces.filter((p) => p.owner === n.id).length;
  const years = yearOf(s.turn) - 1850;
  const atWar = enemies(s, n).length > 0;
  const wealth = Math.min(10, Math.max(0, n.treasury - 1500) / 600);
  return Math.round(5 + provinces * 0.9 + years * 0.15 + n.ai.aggression * 5 + (atWar ? 6 : 0) + wealth);
}

function aiMilitary(s: GameState, n: Nation, rng: Rng): void {
  const foes = enemies(s, n);
  const atWar = foes.length > 0;
  // Rekrutieren
  let guard = 0;
  while (guard++ < 4) {
    const units = totalUnits(s, n.id);
    if (unitCount(units) >= desiredArmy(s, n)) break;
    if (n.treasury < reserve(s, n) * (atWar ? 0.4 : 1)) break;
    const r = rng.next();
    let t: 'inf' | 'kav' | 'art' = 'inf';
    if (r < 0.2 && units.art < units.inf / 2) t = 'art';
    else if (r < 0.4) t = 'kav';
    if (!recruitUnitCheck(s, n.id, t).ok) {
      t = 'inf';
      if (!recruitUnitCheck(s, n.id, t).ok) break;
    }
    recruitUnit(s, n.id, t);
  }

  // Festung in bedrohten Provinzen
  if (atWar && n.treasury > reserve(s, n) + 300) {
    const threatened = s.provinces
      .filter((p) => p.owner === n.id && p.fort < 2 && p.neighbors.some((q) => foes.includes(s.provinces[q].owner)))
      .sort((a, b) => (b.id === n.capital ? 1 : 0) - (a.id === n.capital ? 1 : 0));
    if (threatened[0] && canAfford(n, fortCost(threatened[0].fort))) buildFort(s, n.id, threatened[0].id);
  }

  const owned = s.provinces.filter((p) => p.owner === n.id);
  // Bedrohung je Provinz
  const threat = new Map<number, number>();
  for (const p of owned) {
    let t = p.id === n.capital ? 2 : 0.5;
    for (const q of p.neighbors) {
      const o = s.provinces[q].owner;
      if (o === n.id) continue;
      if (o >= 0 && foes.includes(o)) t += 4 + provinceDefensePower(s, q) / 6;
      else if (o >= 0) t += s.relations[n.id][o] < 0 ? 1.5 : 0.7;
      else t += 0.3;
    }
    threat.set(p.id, t);
  }

  // Angriffe planen
  const targets = new Set<number>();
  for (const p of owned) for (const q of p.neighbors) {
    const tp = s.provinces[q];
    if (tp.owner === n.id) continue;
    if (tp.owner >= 0 && foes.includes(tp.owner)) targets.add(q);
    else if (tp.owner === -1 && !atWar && n.ai.greed > 0.45 && yearOf(s.turn) >= 1852) targets.add(q);
  }
  const sortedTargets = [...targets].sort((a, b) => {
    const pa = s.provinces[a];
    const pb = s.provinces[b];
    const capA = pa.owner >= 0 && s.nations[pa.owner].capital === a ? -50 : 0;
    const capB = pb.owner >= 0 && s.nations[pb.owner].capital === b ? -50 : 0;
    return provinceDefensePower(s, a) + capA - (provinceDefensePower(s, b) + capB);
  });
  let neutralAttacks = 0;
  for (const target of sortedTargets) {
    const tp = s.provinces[target];
    if (!canAttack(s, n.id, target)) continue;
    if (tp.owner === -1) {
      if (neutralAttacks >= 1) continue;
      // Lieber kaufen, wenn günstig
      if (provincePrice(s, tp) < n.treasury - reserve(s, n)) continue;
    }
    const sources = tp.neighbors.filter((q) => s.provinces[q].owner === n.id);
    const force: Array<{ from: number; units: Units }> = [];
    const sum: Units = { inf: 0, kav: 0, art: 0 };
    for (const src of sources) {
      const avail = availableUnits(s, src);
      const keepUnits = Math.ceil((threat.get(src) ?? 1) / 3);
      const u: Units = { ...avail };
      // Mindestbesatzung zurücklassen (bevorzugt Infanterie)
      let keepLeft = keepUnits;
      while (keepLeft > 0 && unitCount(u) > 0) {
        if (u.inf > 0) u.inf--;
        else if (u.art > 0) u.art--;
        else u.kav--;
        keepLeft--;
      }
      if (unitCount(u) === 0) continue;
      force.push({ from: src, units: u });
      sum.inf += u.inf;
      sum.kav += u.kav;
      sum.art += u.art;
    }
    if (unitCount(sum) === 0) continue;
    const attack = armyAttack(n, sum);
    const defense = provinceDefensePower(s, target, sum.art);
    const margin = tp.owner === -1 ? 1.6 : 1.35 - n.ai.aggression * 0.25;
    if (attack < defense * margin + 1) continue;
    for (const f of force) {
      orderMove(s, n.id, f.from, target, f.units);
    }
    if (tp.owner === -1) neutralAttacks++;
  }

  // Truppen zu bedrohten Grenzen verlegen
  for (const p of owned) {
    const myThreat = threat.get(p.id) ?? 0;
    const avail = availableUnits(s, p.id);
    const total = unitCount(avail);
    const keepUnits = Math.max(1, Math.ceil(myThreat / 2));
    if (total <= keepUnits) continue;
    let bestNb = -1;
    let bestThreat = myThreat * 1.5 + 1;
    for (const q of p.neighbors) {
      if (s.provinces[q].owner !== n.id) continue;
      const t = (threat.get(q) ?? 0) - unitCount(s.provinces[q].garrison) * 0.3;
      if (t > bestThreat) {
        bestThreat = t;
        bestNb = q;
      }
    }
    if (bestNb < 0) continue;
    let surplus = total - keepUnits;
    const u: Units = { inf: 0, kav: 0, art: 0 };
    for (const t of ['kav', 'art', 'inf'] as const) {
      const take = Math.min(avail[t], surplus);
      u[t] = take;
      surplus -= take;
    }
    if (unitCount(u) > 0) orderMove(s, n.id, p.id, bestNb, u);
  }
}

// ---------------- Flotte ----------------

function aiNavy(s: GameState, n: Nation): void {
  const zones = homeZones(s, n.id);
  const foes = enemies(s, n);
  const mine = fleetsOf(s, n.id);
  const war = mine.reduce((a, f) => a + f.ships.kriegsschiff, 0);
  const trans = mine.reduce((a, f) => a + f.ships.transporter, 0);
  if (!zones.length && !mine.length) return;
  // Schiffbau
  if (zones.length) {
    const coastal = s.provinces.filter((p) => p.owner === n.id && provinceZones(s, p.id).length > 0).length;
    const foeNavy = foes.reduce((a, o) => a + fleetsOf(s, o).reduce((b, f) => b + f.ships.kriegsschiff, 0), 0);
    const wantWar = Math.min(8, Math.round(coastal / 4 + n.ai.aggression * 2) + (foes.length ? 1 + Math.ceil(foeNavy * 0.8) : 0));
    const army = unitCount(totalUnits(s, n.id));
    const wantTrans = foes.length && army >= 10 ? 2 : 0;
    const res = reserve(s, n);
    if (war < wantWar && n.treasury > res + SHIPS.kriegsschiff.money + 150 && buildWarshipCheck(s, n.id, 'kriegsschiff').ok) {
      buildWarship(s, n.id, 'kriegsschiff');
    } else if (trans < wantTrans && n.treasury > res + SHIPS.transporter.money + 100 && buildWarshipCheck(s, n.id, 'transporter').ok) {
      buildWarship(s, n.id, 'transporter');
    }
  }
  const home = zones[0] ?? -1;
  // Beladene Flotten ohne Auftrag ausschiffen (z. B. nach Friedensschluss)
  for (const f of fleetsOf(s, n.id)) {
    if (unitCount(f.cargo) === 0 || f.landing !== null || f.dest !== null) continue;
    const coast = ownCoast(s, f);
    if (coast.length) unloadTroops(s, n.id, f.id, coast[0].id);
    else if (home >= 0) setCourse(s, n.id, f.id, home);
  }
  if (foes.length) aiInvasion(s, n);
  // Kriegsflotten: feindliche Häfen blockieren oder heimkehren
  for (const f of fleetsOf(s, n.id)) {
    if (f.landing !== null || unitCount(f.cargo) > 0 || f.dest !== null) continue;
    if (f.ships.kriegsschiff > 0 && foes.length) {
      const mineStr = fleetStrength(s, f);
      let best = -1;
      let bestScore = -Infinity;
      for (const o of foes) {
        for (const z of homeZones(s, o)) {
          const enemyStr = fleetsIn(s, z)
            .filter((x) => x.owner === o)
            .reduce((a, x) => a + fleetStrength(s, x), 0);
          if (mineStr < enemyStr * (1.3 - n.ai.aggression * 0.4)) continue;
          const dist = z === f.zone ? 0 : zonePath(s, f.zone, z).length;
          if (z !== f.zone && dist === 0) continue;
          const score = -dist - enemyStr * 0.05;
          if (score > bestScore) {
            bestScore = score;
            best = z;
          }
        }
      }
      if (best >= 0) {
        if (best !== f.zone) setCourse(s, n.id, f.id, best);
        continue;
      }
    }
    if (home >= 0 && !zones.includes(f.zone)) setCourse(s, n.id, f.id, home);
  }
}

/** Landung in einer schwach verteidigten feindlichen Küstenprovinz. */
function aiInvasion(s: GameState, n: Nation): void {
  const foes = enemies(s, n);
  for (const f of fleetsOf(s, n.id)) {
    if (!f.ships.transporter || unitCount(f.cargo) > 0 || f.landing !== null || f.dest !== null) continue;
    const sources = ownCoast(s, f)
      .map((p) => ({ p, avail: availableUnits(s, p.id) }))
      .filter((x) => unitCount(x.avail) > 1)
      .sort((a, b) => unitCount(b.avail) - unitCount(a.avail));
    if (!sources.length) continue;
    const src = sources[0];
    // Was passt in die Transporter? (eine Einheit bleibt zurück)
    const cap = Math.min(fleetCapacity(f), unitCount(src.avail) - 1);
    const load: Units = { inf: 0, kav: 0, art: 0 };
    let left = cap;
    const pool = { ...src.avail };
    while (left > 0) {
      let moved = false;
      for (const t of ['inf', 'art', 'kav'] as const) {
        if (left > 0 && pool[t] > 0) {
          pool[t]--;
          load[t]++;
          left--;
          moved = true;
        }
      }
      if (!moved) break;
    }
    const power = armyAttack(n, load) * LANDING_FACTOR;
    let best: { zone: number; province: number; score: number } | null = null;
    for (const z of s.seaZones) {
      const dist = z.id === f.zone ? 0 : zonePath(s, f.zone, z.id).length;
      if (z.id !== f.zone && dist === 0) continue;
      if (dist > 6) continue;
      for (const pid of z.coast) {
        const p = s.provinces[pid];
        if (p.owner < 0 || !foes.includes(p.owner) || !canAttack(s, n.id, pid)) continue;
        const def = provinceDefensePower(s, pid, load.art);
        if (power < def * 1.5 + 1) continue;
        const capital = s.nations[p.owner].capital === pid ? 25 : 0;
        const score = capital + p.tiles.length * 0.5 - dist * 2 - def;
        if (!best || score > best.score) best = { zone: z.id, province: pid, score };
      }
    }
    if (!best) continue;
    loadTroops(s, n.id, f.id, src.p.id, load);
    if (best.zone !== f.zone) setCourse(s, n.id, f.id, best.zone);
    setLanding(s, n.id, f.id, best.province);
    // Geleitschutz: Kriegsschiffe im selben Gebiet fahren mit
    for (const e of fleetsOf(s, n.id)) {
      if (e.id === f.id || e.zone !== f.zone || e.dest !== null || e.ships.kriegsschiff === 0 || unitCount(e.cargo) > 0) continue;
      if (best.zone !== e.zone) setCourse(s, n.id, e.id, best.zone);
    }
    return;
  }
}

// ---------------- Kleinstaaten erwerben ----------------

function aiExpansion(s: GameState, n: Nation, rng: Rng): void {
  const res = reserve(s, n);
  // Gesandtschaften in benachbarten Kleinstaaten
  if (n.minorLegations.length < 2 + Math.round(n.ai.greed * 2) && n.treasury > res + MINOR_LEGATION_COST + 300 && rng.chance(0.3 + n.ai.greed * 0.4)) {
    const neighbors = new Set<number>();
    for (const p of s.provinces) if (p.owner === n.id) for (const q of p.neighbors) if (s.provinces[q].owner === -1) neighbors.add(q);
    const pick = [...neighbors].filter((q) => minorLegationCheck(s, n.id, q).ok).sort((a, b) => s.provinces[b].tiles.length - s.provinces[a].tiles.length)[0];
    if (pick !== undefined) openMinorLegation(s, n.id, pick);
  }
  // Entwicklungshilfe, wenn ein Anschluss in Reichweite ist
  for (const q of n.minorLegations) {
    const p = s.provinces[q];
    if (influenceOf(p, n.id) >= 75 && n.treasury > res + 400 && aidCheck(s, n.id, q).ok) sendAid(s, n.id, q);
  }
  if (!rng.chance(0.15 + n.ai.greed * 0.25)) return;
  const options = s.provinces
    .filter((p) => p.owner === -1 && acquireCheck(s, n.id, p.id).ok)
    .map((p) => ({ p, price: provincePrice(s, p, n.id) }))
    .filter((o) => n.treasury - o.price > res + 150)
    .sort((a, b) => a.price / a.p.tiles.length - b.price / b.p.tiles.length);
  if (options.length) acquireProvince(s, n.id, options[0].p.id);
}

/** Gesandtschaften und Botschaften bei anderen Großmächten. */
function aiLegations(s: GameState, n: Nation, rng: Rng): void {
  const res = reserve(s, n);
  if (!rng.chance(0.35)) return;
  const others = s.nations.filter((o) => o.alive && o.id !== n.id && !s.war[n.id][o.id]);
  // Erst Gesandtschaften bei Nachbarn und Partnern, später Botschaften
  const candidates = others
    .filter((o) => legationCheck(s, n.id, o.id).ok)
    .sort((a, b) => s.relations[n.id][b.id] + (sharesBorder(s, n.id, b.id) ? 20 : 0) - (s.relations[n.id][a.id] + (sharesBorder(s, n.id, a.id) ? 20 : 0)));
  for (const o of candidates) {
    const level = n.legations[o.id] ?? 0;
    const cost = LEGATION_COST[level + 1];
    if (n.treasury - cost < res + (level === 0 ? 500 : 1500)) continue;
    openLegation(s, n.id, o.id);
    return;
  }
}

// ---------------- Diplomatie ----------------

function pendingProposal(s: GameState, from: number, to: number): boolean {
  return s.proposals.some((p) => p.from === from && p.to === to);
}

function propose(s: GameState, n: Nation, to: number, type: ProposalType, rng: Rng): void {
  if (!proposalAllowed(s, n.id, to, type).ok) return;
  const target = s.nations[to];
  if (target.isPlayer) {
    if (pendingProposal(s, n.id, to)) return;
    s.proposals.push({ id: s.nextId++, from: n.id, to, type, turn: s.turn });
    return;
  }
  if (aiAccepts(s, n.id, to, type, rng)) {
    if (type === 'frieden') makePeace(s, n.id, to);
    else addTreaty(s, n.id, to, type as TreatyType);
  }
}

function aiDiplomacy(s: GameState, n: Nation, rng: Rng): void {
  aiLegations(s, n, rng);
  const myStrength = militaryStrength(s, n.id) + 1;
  // Frieden, wenn der Krieg schlecht läuft
  for (const foe of enemies(s, n)) {
    // Will die KI Frieden? Gleiche Logik wie Annahme, nur aus eigener Sicht
    if (aiAccepts(s, foe, n.id, 'frieden', rng)) {
      const enemy = s.nations[foe];
      if (enemy.isPlayer) propose(s, n, foe, 'frieden', rng);
      else if (aiAccepts(s, n.id, foe, 'frieden', rng)) makePeace(s, n.id, foe);
    }
  }
  // Kriegserklärung
  const atWar = enemies(s, n).length > 0;
  if (!atWar && s.turn >= 8) {
    for (const other of s.nations) {
      if (!other.alive || other.id === n.id) continue;
      if (hasTreaty(s, n.id, other.id, 'pakt') || hasTreaty(s, n.id, other.id, 'buendnis')) continue;
      if (s.truce[n.id][other.id] > s.turn) continue;
      if (!sharesBorder(s, n.id, other.id)) continue;
      const rel = s.relations[n.id][other.id];
      const theirs = militaryStrength(s, other.id) + 1;
      const ratio = myStrength / theirs;
      const playerFactor = other.isPlayer ? [0.4, 0.8, 1.1][s.settings.difficulty] : 1;
      const wantsWar = rel < 15 - n.ai.aggression * 20 && ratio > 1.35 - n.ai.aggression * 0.3;
      if (wantsWar && rng.chance(0.06 * n.ai.aggression * playerFactor)) {
        declareWar(s, n.id, other.id);
        break;
      }
    }
  }
  // Verträge vorschlagen
  if (rng.chance(0.2)) {
    const others = s.nations.filter((o) => o.alive && o.id !== n.id && !isAtWar(s, n.id, o.id));
    if (others.length) {
      const o = rng.pick(others);
      const rel = s.relations[n.id][o.id];
      const types: TreatyType[] = ['buendnis', 'pakt', 'handel'];
      for (const t of types) {
        if (hasTreaty(s, n.id, o.id, t)) continue;
        if (rel >= TREATY_THRESHOLD[t] + 5) {
          if (t === 'buendnis' && !hasTreaty(s, n.id, o.id, 'pakt')) continue;
          propose(s, n, o.id, t, rng);
          break;
        }
      }
    }
  }
}

function sharesBorder(s: GameState, a: number, b: number): boolean {
  for (const p of s.provinces) {
    if (p.owner !== a) continue;
    for (const q of p.neighbors) if (s.provinces[q].owner === b) return true;
  }
  return false;
}
