import {
  acquireCheck,
  acquireProvince,
  buildFort,
  buildRail,
  buildTrain,
  buyTech,
  canAfford,
  developCheck,
  developTile,
  drainCheck,
  drainSwamp,
  orderMove,
  railCheck,
  railCost,
  recruitUnit,
  recruitUnitCheck,
  recruitWorker,
  recruitWorkerCheck,
  trainSkilled,
  trainSkilledCheck,
  TRAIN,
  upgradeBuilding,
  upgradeCheck,
  upgradeCost,
  fortCost,
} from './actions';
import { BUILDINGS, BUILDING_IDS, GOODS, GOOD_IDS, TECHS, TERRAINS, unitCount, yearOf } from './data';
import { aiAccepts, addTreaty, declareWar, makePeace, proposalAllowed, TREATY_THRESHOLD } from './diplomacy';
import { foodNeed, plannedProduction, rawProduction } from './economy';
import { adjacency } from './hex';
import { canAttack, provinceDefensePower } from './military';
import type { Rng } from './rng';
import type { GameState, GoodId, Nation, ProposalType, Stock, TreatyType, Units } from './types';
import {
  armyAttack,
  availableUnits,
  buildingCapacity,
  buyPrice,
  connectedTiles,
  hasTreaty,
  isAtWar,
  maxTileLevel,
  militaryStrength,
  provincePrice,
  railNetwork,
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
  'bessemer',
  'lokomotive',
  'hinterlader',
  'telegraf',
  'melioration',
  'geschuetze',
  'dynamit',
  'kunstduenger',
  'elektrizitaet',
  'mg',
];

function reserve(s: GameState, n: Nation): number {
  const atWar = s.nations.some((o) => o.id !== n.id && s.war[n.id][o.id]);
  return 200 + (atWar ? 200 : 0) + yearOf(s.turn) - 1850;
}

export function runAi(s: GameState, nation: number, rng: Rng): void {
  const n = s.nations[nation];
  if (!n.alive) return;
  aiDiplomacy(s, n, rng);
  aiResearch(s, n);
  aiIndustry(s, n);
  aiTransport(s, n);
  aiRails(s, n);
  aiDevelop(s, n);
  aiMilitary(s, n, rng);
  aiExpansion(s, n, rng);
  aiTrade(s, n);
}

// ---------------- Forschung ----------------

function aiResearch(s: GameState, n: Nation): void {
  const year = yearOf(s.turn);
  const order = n.ai.aggression > 0.7 ? ['hinterlader', ...TECH_PRIORITY] : TECH_PRIORITY;
  for (const id of order) {
    if (n.techs.includes(id)) continue;
    const t = TECHS.find((x) => x.id === id)!;
    if (t.year > year) continue;
    if (n.treasury - t.cost > reserve(s, n) + 150) {
      buyTech(s, n.id, id);
    }
    return; // höchstens eine Erfindung pro Runde, und nicht über teure hinwegspringen
  }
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
    if (n.stock.stahl < 4 && !rich) return;
    if (n.treasury - TRAIN.money < reserve(s, n) * 0.5) return;
    if (!canAfford(n, TRAIN)) return;
    buildTrain(s, n.id);
  }
}

// ---------------- Eisenbahn ----------------

function tileValue(s: GameState, tile: number, foodShort: boolean): number {
  const y = tileYield(s, tile);
  if (!y) return 0;
  if (y.good === 'gold') return 4 * y.amount;
  let v = GOODS[y.good].basePrice / 10;
  if (GOODS[y.good].food && foodShort) v *= 2.5;
  if (y.good === 'kohle' || y.good === 'erz') v *= 1.3;
  return v * y.amount;
}

function aiRails(s: GameState, n: Nation): void {
  const adj = adjacency(s.width, s.height);
  const foodShort = foodBalance(s, n) < 1;
  let guard = 0;
  while (n.buildPoints > 0 && guard++ < 6) {
    if (n.treasury < reserve(s, n) * 0.6) return;
    const net = railNetwork(s, n.id);
    const conn = connectedTiles(s, n.id, net);
    // Kandidaten direkt am Netz
    let best = -1;
    let bestScore = 0;
    for (let i = 0; i < s.tiles.length; i++) {
      if (s.tiles[i].rail || net[i] || tileOwner(s, i) !== n.id || s.tiles[i].terrain === 'wasser') continue;
      if (!adj[i].some((nb) => net[nb])) continue;
      let gain = 0;
      for (const t of [i, ...adj[i]]) if (!conn[t] && tileOwner(s, t) === n.id) gain += tileValue(s, t, foodShort);
      const c = railCost(s, i);
      const score = gain / (c.money / 20);
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    if (best < 0) best = railTowardsUnconnected(s, n, net, conn);
    if (best < 0) return;
    const check = railCheck(s, n.id, best, net);
    if (!check.ok) return;
    buildRail(s, n.id, best);
  }
}

/** Erster Schritt eines Pfades vom Netz zu den nächsten nicht angebundenen Rohstofffeldern. */
function railTowardsUnconnected(s: GameState, n: Nation, net: Uint8Array, conn: Uint8Array): number {
  const adj = adjacency(s.width, s.height);
  const prev = new Int32Array(s.tiles.length).fill(-2);
  const queue: number[] = [];
  for (let i = 0; i < s.tiles.length; i++) if (net[i]) {
    prev[i] = -1;
    queue.push(i);
  }
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    if (!net[cur] && !conn[cur] && tileYield(s, cur)) {
      // zurückverfolgen bis zum ersten Feld außerhalb des Netzes
      let step = cur;
      while (prev[step] >= 0 && !net[prev[step]]) step = prev[step];
      return step;
    }
    for (const nb of adj[cur]) {
      if (prev[nb] !== -2 || tileOwner(s, nb) !== n.id || s.tiles[nb].terrain === 'wasser') continue;
      prev[nb] = cur;
      queue.push(nb);
    }
  }
  return -1;
}

// ---------------- Feldausbau ----------------

function foodBalance(s: GameState, n: Nation): number {
  const raw = rawProduction(s, n.id);
  return (raw.delivered.getreide ?? 0) + (raw.delivered.vieh ?? 0) - foodNeed(n);
}

function aiDevelop(s: GameState, n: Nation): void {
  let guard = 0;
  while (n.buildPoints > 0 && guard++ < 6) {
    if (n.treasury < reserve(s, n) * 0.7) return;
    const raw = rawProduction(s, n.id);
    const conn = connectedTiles(s, n.id);
    const foodShort = foodBalance(s, n) < 2;
    const transportTight = raw.total >= raw.capacity;
    let best = -1;
    let bestScore = 0;
    for (const p of s.provinces) {
      if (p.owner !== n.id) continue;
      for (const t of p.tiles) {
        if (!conn[t]) continue;
        if (s.tiles[t].terrain === 'sumpf' && drainCheck(s, n.id, t).ok) {
          if (0.8 > bestScore) {
            bestScore = 0.8;
            best = t;
          }
          continue;
        }
        const y = tileYield(s, t);
        if (!y) continue;
        const cat = s.tiles[t].gold ? 'bergbau' : TERRAINS[s.tiles[t].terrain].category;
        if (s.tiles[t].level >= maxTileLevel(n, cat)) continue;
        let score = y.good === 'gold' ? 5 : GOODS[y.good].basePrice / 10;
        if (y.good !== 'gold' && GOODS[y.good].food && foodShort) score *= 3;
        if (transportTight && y.good !== 'gold') score *= 0.5;
        if (score > bestScore) {
          bestScore = score;
          best = t;
        }
      }
    }
    if (best < 0) return;
    if (s.tiles[best].terrain === 'sumpf') {
      if (!drainSwamp(s, n.id, best).ok) return;
      continue;
    }
    if (!developCheck(s, n.id, best).ok) return;
    developTile(s, n.id, best);
  }
}

// ---------------- Industrie & Arbeitskräfte ----------------

function projectedStock(s: GameState, n: Nation): Stock {
  const raw = rawProduction(s, n.id);
  const st = { ...n.stock };
  for (const [g, v] of Object.entries(raw.delivered) as Array<[GoodId, number]>) st[g] += v;
  return st;
}

const VALUE_WEIGHT: Record<string, number> = {
  maschinenfabrik: 1.4,
  stahlwerk: 1.3,
  manufaktur: 1.15,
  weberei: 1,
  saegewerk: 1.05,
};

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
      const fb = foodBalance(s, n) + n.stock.getreide + n.stock.vieh;
      if (fb < 2 && !rich) break;
      if (n.treasury < res * 0.6) break;
      if (!recruitWorkerCheck(n).ok) {
        if (n.stock.waren < 1) list.waren = (list.waren ?? 0) + 2;
        break;
      }
      recruitWorker(s, n.id);
    }
  };
  if (BUILDING_IDS.some((b) => plan.limits[b] === 'arbeit')) {
    recruit(rich ? 3 : 2);
    if (n.stock.waren >= 3 && n.treasury > res + 250 && n.skilled < n.workers * 0.7 && trainSkilledCheck(n).ok) {
      trainSkilled(s, n.id);
    }
    st = projectedStock(s, n);
    plan = plannedProduction(n, st);
  }

  // Engpassanalyse: Betrieb mit dem größten Rohstoffpolster erweitern
  const candidates = BUILDING_IDS.map((b) => {
    const def = BUILDINGS[b];
    const cap = Math.max(1, buildingCapacity(n, b));
    let ratio = Infinity;
    for (const [g, q] of Object.entries(def.inputs) as Array<[GoodId, number]>) ratio = Math.min(ratio, st[g] / (q * cap));
    return { b, score: ratio * VALUE_WEIGHT[b], ratio };
  })
    .filter((c) => c.ratio >= 1.2)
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
}

// ---------------- Handel ----------------

function aiTrade(s: GameState, n: Nation): void {
  n.buy = {};
  n.sell = {};
  const atWar = s.nations.some((o) => o.id !== n.id && s.war[n.id][o.id]);
  const keep: Stock = {
    getreide: foodNeed(n) * 2,
    vieh: 4,
    holz: buildingCapacity(n, 'saegewerk'),
    kohle: buildingCapacity(n, 'stahlwerk'),
    erz: buildingCapacity(n, 'stahlwerk'),
    wolle: buildingCapacity(n, 'weberei'),
    bauholz: 10,
    stahl: atWar ? 14 : 10,
    tuch: atWar ? 8 : 5,
    maschinen: 4,
    waren: 5,
  };
  const raw = rawProduction(s, n.id);
  for (const g of GOOD_IDS) {
    const surplus = n.stock[g] - keep[g];
    if (surplus > 0) n.sell[g] = Math.floor(surplus * (GOODS[g].raw ? 1 : 0.8));
  }
  // Nahrung zukaufen
  const foodIn = n.stock.getreide + n.stock.vieh + (raw.delivered.getreide ?? 0) + (raw.delivered.vieh ?? 0);
  const need = foodNeed(n) + 2;
  if (foodIn < need) {
    const g: GoodId = buyPrice(s, 'getreide') <= buyPrice(s, 'vieh') ? 'getreide' : 'vieh';
    delete n.sell.getreide;
    delete n.sell.vieh;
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

// ---------------- Kleinstaaten erwerben ----------------

function aiExpansion(s: GameState, n: Nation, rng: Rng): void {
  if (!rng.chance(0.15 + n.ai.greed * 0.25)) return;
  const options = s.provinces
    .filter((p) => p.owner === -1 && acquireCheck(s, n.id, p.id).ok)
    .map((p) => ({ p, price: provincePrice(s, p) }))
    .filter((o) => n.treasury - o.price > reserve(s, n) + 150)
    .sort((a, b) => a.price / a.p.tiles.length - b.price / b.p.tiles.length);
  if (options.length) acquireProvince(s, n.id, options[0].p.id);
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
