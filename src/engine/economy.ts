import { BUILDINGS, BUILDING_IDS, FOOD_GOODS, GOLD_VALUE, GOOD_IDS, GOODS, UNITS, UNIT_TYPES } from './data';
import type { Rng } from './rng';
import type { GameState, GoodId, Nation, Stock, TurnReport } from './types';
import {
  buildingCapacity,
  buildingOutputMult,
  buyPrice,
  connectedTiles,
  landTileCount,
  laborTotal,
  sellPrice,
  tileOwner,
  tileYield,
  totalUnits,
  transportCapacity,
  tradeTreatyCount,
} from './world';

export function emptyReport(): TurnReport {
  return {
    delivered: {},
    lostTransport: 0,
    rawTotal: 0,
    unconnected: 0,
    produced: {},
    consumedInputs: {},
    laborUsed: 0,
    laborTotal: 0,
    foodNeed: 0,
    foodEaten: 0,
    starving: 0,
    sold: {},
    bought: {},
    tradeIncome: 0,
    tradeCost: 0,
    taxes: 0,
    goldIncome: 0,
    upkeep: 0,
    disbanded: 0,
    popGrowth: 0,
  };
}

function add(rec: Partial<Stock>, g: GoodId, v: number): void {
  rec[g] = (rec[g] ?? 0) + v;
}

/** Rohstofferträge, die in dieser Runde die Hauptstadt erreichen würden (Vorschau und Abrechnung). */
export function rawProduction(s: GameState, nation: number): {
  raw: Partial<Stock>;
  gold: number;
  unconnected: number;
  total: number;
  capacity: number;
  delivered: Partial<Stock>;
} {
  const n = s.nations[nation];
  const conn = connectedTiles(s, nation);
  const raw: Partial<Stock> = {};
  let gold = 0;
  let unconnected = 0;
  for (const p of s.provinces) {
    if (p.owner !== nation) continue;
    for (const t of p.tiles) {
      const y = tileYield(s, t);
      if (!y) continue;
      if (!conn[t]) {
        unconnected += y.amount;
        continue;
      }
      if (y.good === 'gold') gold += y.amount;
      else add(raw, y.good, y.amount);
    }
  }
  const total = Object.values(raw).reduce((a, b) => a + (b ?? 0), 0);
  const capacity = transportCapacity(n);
  const delivered = allocateTransport(raw, capacity);
  return { raw, gold, unconnected, total, capacity, delivered };
}

/**
 * Verteilt die Transportkapazität gerecht auf alle Güter ("Wasserfüllung"):
 * kleine Mengen kommen vollständig an, große Mengen werden gekappt.
 */
export function allocateTransport(raw: Partial<Stock>, capacity: number): Partial<Stock> {
  const goods = (Object.keys(raw) as GoodId[]).filter((g) => (raw[g] ?? 0) > 0);
  const delivered: Partial<Stock> = {};
  let left = capacity;
  let open = goods.slice().sort((a, b) => (raw[a] ?? 0) - (raw[b] ?? 0));
  while (open.length && left > 0) {
    const share = Math.floor(left / open.length);
    if (share === 0) {
      // Rest einzeln an die Güter mit der größten offenen Menge
      open.sort((a, b) => (raw[b] ?? 0) - (delivered[b] ?? 0) - ((raw[a] ?? 0) - (delivered[a] ?? 0)));
      for (const g of open) {
        if (left <= 0) break;
        delivered[g] = (delivered[g] ?? 0) + 1;
        left--;
      }
      break;
    }
    const next: GoodId[] = [];
    for (const g of open) {
      const want = (raw[g] ?? 0) - (delivered[g] ?? 0);
      const give = Math.min(want, share);
      delivered[g] = (delivered[g] ?? 0) + give;
      left -= give;
      if (want > give) next.push(g);
    }
    open = next;
  }
  for (const g of goods) if (!delivered[g]) delete delivered[g];
  return delivered;
}

export function foodNeed(n: Nation): number {
  return n.workers + n.skilled;
}

export function armyUpkeep(s: GameState, nation: number): number {
  const u = totalUnits(s, nation);
  let total = 0;
  for (const t of UNIT_TYPES) total += u[t] * UNITS[t].upkeep;
  for (const p of s.provinces) if (p.owner === nation) total += p.fort * 4;
  return total;
}

export function taxIncome(s: GameState, n: Nation): number {
  const base = n.rural * 0.5 + n.workers * 3 + n.skilled * 5;
  const tradeBonus = 1 + 0.03 * Math.min(4, tradeTreatyCount(s, n.id));
  return Math.round(base * tradeBonus);
}

export type ProductionLimit = 'kapazitaet' | 'rohstoffe' | 'arbeit' | 'vorgabe' | 'keine';

/** Wie viel ein Betrieb in dieser Runde tatsächlich herstellen kann (Vorschau). */
export function plannedProduction(
  n: Nation,
  stock: Stock,
): { amounts: Record<string, number>; laborUsed: number; limits: Record<string, ProductionLimit> } {
  let labor = laborTotal(n);
  const amounts: Record<string, number> = {};
  const limits: Record<string, ProductionLimit> = {};
  const st = { ...stock };
  let used = 0;
  for (const b of BUILDING_IDS) {
    const def = BUILDINGS[b];
    const cap = buildingCapacity(n, b);
    const wanted = n.production[b] < 0 ? cap : Math.min(cap, n.production[b]);
    let maxByInput = Infinity;
    for (const [g, q] of Object.entries(def.inputs) as Array<[GoodId, number]>) {
      maxByInput = Math.min(maxByInput, Math.floor(st[g] / q));
    }
    const maxByLabor = Math.floor((labor + 1e-9) / def.labor);
    const amount = Math.max(0, Math.min(wanted, maxByInput, maxByLabor));
    amounts[b] = amount;
    if (cap === 0) limits[b] = 'keine';
    else if (amount === cap) limits[b] = 'kapazitaet';
    else if (amount === maxByInput && maxByInput < wanted) limits[b] = 'rohstoffe';
    else if (amount === maxByLabor && maxByLabor < wanted) limits[b] = 'arbeit';
    else limits[b] = 'vorgabe';
    labor -= amount * def.labor;
    used += amount * def.labor;
    for (const [g, q] of Object.entries(def.inputs) as Array<[GoodId, number]>) st[g] -= q * amount;
    const mult = buildingOutputMult(n, b);
    for (const [g, q] of Object.entries(def.outputs) as Array<[GoodId, number]>) st[g] += q * amount * mult;
  }
  return { amounts, laborUsed: used, limits };
}

/** Wirtschaftsabrechnung einer Nation am Rundenende. Gibt den Netto-Marktfluss je Gut zurück. */
export function runEconomy(s: GameState, nation: number, rng: Rng, flows: Record<GoodId, number>): void {
  const n = s.nations[nation];
  if (!n.alive) return;
  const r = emptyReport();
  const st = n.stock;

  // 1. Rohstoffe
  const raw = rawProduction(s, nation);
  for (const [g, v] of Object.entries(raw.delivered) as Array<[GoodId, number]>) {
    st[g] += v;
    add(r.delivered, g, v);
  }
  r.rawTotal = raw.total;
  r.lostTransport = Math.max(0, raw.total - raw.capacity);
  r.unconnected = raw.unconnected;
  r.goldIncome = raw.gold * GOLD_VALUE;

  // 2. Industrie
  r.laborTotal = laborTotal(n);
  const plan = plannedProduction(n, st);
  for (const b of BUILDING_IDS) {
    const amount = plan.amounts[b];
    if (amount <= 0) continue;
    const def = BUILDINGS[b];
    for (const [g, q] of Object.entries(def.inputs) as Array<[GoodId, number]>) {
      st[g] -= q * amount;
      add(r.consumedInputs, g, q * amount);
    }
    const mult = buildingOutputMult(n, b);
    for (const [g, q] of Object.entries(def.outputs) as Array<[GoodId, number]>) {
      st[g] += q * amount * mult;
      add(r.produced, g, q * amount * mult);
    }
  }
  r.laborUsed = plan.laborUsed;

  // 3. Handel (Verkauf vor Kauf)
  for (const g of GOOD_IDS) {
    const want = Math.max(0, Math.floor(n.sell[g] ?? 0));
    const amount = Math.min(want, st[g]);
    if (amount > 0) {
      const price = sellPrice(s, nation, g);
      st[g] -= amount;
      n.treasury += amount * price;
      r.tradeIncome += amount * price;
      add(r.sold, g, amount);
      flows[g] += amount;
    }
  }
  for (const g of GOOD_IDS) {
    const want = Math.max(0, Math.floor(n.buy[g] ?? 0));
    if (want <= 0) continue;
    const price = buyPrice(s, g);
    const affordable = Math.max(0, Math.floor(n.treasury / price));
    const amount = Math.min(want, affordable);
    if (amount > 0) {
      st[g] += amount;
      n.treasury -= amount * price;
      r.tradeCost += amount * price;
      add(r.bought, g, amount);
      flows[g] -= amount;
    }
  }

  // 4. Ernährung
  const need = foodNeed(n);
  r.foodNeed = need;
  let remaining = need;
  for (const g of FOOD_GOODS) {
    const eat = Math.min(remaining, st[g]);
    st[g] -= eat;
    remaining -= eat;
    r.foodEaten += eat;
  }
  if (remaining > 0) {
    r.starving = remaining;
    // Hungernde Arbeiter kehren aufs Land zurück
    const leave = Math.min(n.workers, Math.ceil(remaining / 2));
    n.workers -= leave;
    n.rural += leave;
  }

  // 5. Steuern, Gold, Unterhalt
  r.taxes = taxIncome(s, n);
  if (!n.isPlayer) r.taxes = Math.round(r.taxes * [0.85, 1, 1.2][s.settings.difficulty]);
  r.upkeep = armyUpkeep(s, nation);
  n.treasury += r.taxes + r.goldIncome - r.upkeep;
  if (n.treasury < 0) {
    // Zahlungsunfähig: eine Einheit wird entlassen
    const prov = s.provinces
      .filter((p) => p.owner === nation && p.garrison.inf + p.garrison.kav + p.garrison.art > 0)
      .sort((a, b) => b.garrison.inf + b.garrison.kav + b.garrison.art - (a.garrison.inf + a.garrison.kav + a.garrison.art))[0];
    if (prov) {
      if (prov.garrison.art > 0) prov.garrison.art--;
      else if (prov.garrison.kav > 0) prov.garrison.kav--;
      else prov.garrison.inf--;
      r.disbanded = 1;
    }
  }

  // 6. Bevölkerung
  const cap = Math.round(landTileCount(s, nation) * 1.5) + 10;
  if (r.starving === 0 && n.rural < cap) {
    const growth = Math.max(1, Math.round(n.rural * 0.015 + (rng.chance(0.5) ? 0.5 : 0)));
    const g = Math.min(growth, cap - n.rural);
    n.rural += g;
    r.popGrowth = g;
  } else if (n.rural > cap) {
    n.rural = Math.max(cap, n.rural - 1);
  }

  // Bestände niemals negativ
  for (const g of GOOD_IDS) if (st[g] < 0) st[g] = 0;
  n.report = r;
}

/** Marktpreise anhand des Netto-Angebots aller Nationen anpassen. */
export function updateMarket(s: GameState, flows: Record<GoodId, number>, rng: Rng): void {
  const alive = Math.max(1, s.nations.filter((n) => n.alive).length);
  for (const g of GOOD_IDS) {
    const base = GOODS[g].basePrice;
    let p = s.market.price[g];
    const net = flows[g] / alive;
    p *= Math.exp(-0.012 * net);
    p += (base - p) * 0.12;
    p *= 1 + (rng.next() - 0.5) * 0.04;
    p = Math.max(base * 0.35, Math.min(base * 3, p));
    s.market.price[g] = Math.round(p * 10) / 10;
    const h = s.market.history[g];
    h.push(s.market.price[g]);
    if (h.length > 60) h.shift();
  }
}

export function zeroFlows(): Record<GoodId, number> {
  const f = {} as Record<GoodId, number>;
  for (const g of GOOD_IDS) f[g] = 0;
  return f;
}

/** Hilfsfunktion: Besitzer-Check für Felder (für Aktionen). */
export function ownsTile(s: GameState, nation: number, tile: number): boolean {
  return tileOwner(s, tile) === nation;
}
