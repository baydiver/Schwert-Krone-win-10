import {
  BASE_TRADE,
  BUILDINGS,
  BUILDING_IDS,
  CIV_UPKEEP,
  FISH_YIELD,
  FOOD_GOODS,
  GOLD_VALUE,
  GOOD_IDS,
  GOODS,
  SHIPS,
  SHIP_TYPES,
  TRANSPORT_CAPACITY,
  UNITS,
  UNITS_PER_RATION,
  UNIT_TYPES,
  unitCount,
} from './data';
import { adjacency } from './hex';
import { concessionDelivery, concessionsOf, runMinorTrade } from './minors';
import type { Rng } from './rng';
import type { GameState, GoodId, Nation, Stock, TurnReport } from './types';
import {
  adjustRelation,
  buildingCapacity,
  buildingOutputMult,
  buyPrice,
  blockadedZones,
  connectedTiles,
  hasTech,
  homePortStatus,
  isAtWar,
  landTileCount,
  laborTotal,
  sellPrice,
  shipCapacity,
  tileBlockaded,
  tileOwner,
  tileYield,
  totalUnits,
  tradePrice,
  transportCapacity,
  tradeTreatyCount,
  worldMarketQuota,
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
    rations: 0,
    rationsMissing: 0,
    seaDelivered: 0,
    seaLost: 0,
    tradeCapacity: 0,
    tradeVolume: 0,
    partners: {},
    minorPartners: {},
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

function sum(rec: Partial<Stock>): number {
  return Object.values(rec).reduce((a, b) => a + (b ?? 0), 0);
}

export interface RawProduction {
  /** Gesamte angebundene Förderung (Bahn + Schiff) */
  raw: Partial<Stock>;
  gold: number;
  unconnected: number;
  total: number;
  /** Bahn-Transportkapazität */
  capacity: number;
  delivered: Partial<Stock>;
  /** Über Häfen verschiffte Förderung */
  seaRaw: number;
  seaCapacity: number;
  seaUsed: number;
}

/** Rohstofferträge, die in dieser Runde die Hauptstadt erreichen würden (Vorschau und Abrechnung). */
export function rawProduction(s: GameState, nation: number): RawProduction {
  const n = s.nations[nation];
  const conn = connectedTiles(s, nation);
  const rail: Partial<Stock> = {};
  const sea: Partial<Stock> = {};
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
      else add(conn[t] === 2 ? sea : rail, y.good, y.amount);
    }
  }
  // Konzessionen in Kleinstaaten
  const portOpen = homePortStatus(s, nation) === 'open';
  for (const t of concessionsOf(s, nation)) {
    if (s.provinces[s.tiles[t].province]?.owner !== -1) continue;
    const y = tileYield(s, t);
    if (!y) continue;
    const mode = concessionDelivery(s, nation, t, conn, portOpen);
    if (!mode) {
      unconnected += y.amount;
      continue;
    }
    if (y.good === 'gold') gold += y.amount;
    else add(mode === 2 ? sea : rail, y.good, y.amount);
  }

  // Fischfang: Häfen und Küstenhauptstadt befischen angrenzende Fischgründe
  const blocked = blockadedZones(s, nation);
  const fished = new Set<number>();
  const catchPer = FISH_YIELD + (hasTech(n, 'dampfschiff') ? 1 : 0);
  const adj = adjacency(s.width, s.height);
  const fishFrom = (i: number) => {
    if (!conn[i] || tileOwner(s, i) !== nation || tileBlockaded(s, i, blocked)) return;
    for (const nb of adj[i]) {
      if (!s.tiles[nb].fish || fished.has(nb)) continue;
      fished.add(nb);
      add(conn[i] === 2 ? sea : rail, 'fisch', catchPer);
    }
  };
  fishFrom(n.capitalTile);
  for (let i = 0; i < s.tiles.length; i++) if (s.tiles[i].structure === 'hafen') fishFrom(i);
  const capacity = transportCapacity(n);
  // Blockierte Heimathäfen legen die Handelsflotte still
  const seaCapacity = homePortStatus(s, nation) === 'blockaded' ? 0 : shipCapacity(n);
  const deliveredRail = allocateTransport(rail, capacity, n.transportPlan);
  const deliveredSea = allocateTransport(sea, seaCapacity, n.transportPlan);
  const raw: Partial<Stock> = { ...rail };
  for (const [g, v] of Object.entries(sea) as Array<[GoodId, number]>) add(raw, g, v);
  const delivered: Partial<Stock> = { ...deliveredRail };
  for (const [g, v] of Object.entries(deliveredSea) as Array<[GoodId, number]>) add(delivered, g, v);
  return {
    raw,
    gold,
    unconnected,
    total: sum(rail) + sum(sea),
    capacity,
    delivered,
    seaRaw: sum(sea),
    seaCapacity,
    seaUsed: sum(deliveredSea),
  };
}

/**
 * Verteilt die Transportkapazität gerecht auf alle Güter ("Wasserfüllung"):
 * kleine Mengen kommen vollständig an, große Mengen werden gekappt.
 */
/** Wert im Transportplan für „Vorrang“ */
export const TRANSPORT_PRIORITY = -2;

/**
 * Verteilt die Transportkapazität auf die Güter: zuerst Güter mit Vorrang,
 * dann alle übrigen gerecht („Wasserfüllung“: kleine Mengen kommen vollständig an,
 * große werden gekappt). Höchstmengen aus dem Transportplan werden beachtet.
 */
export function allocateTransport(raw: Partial<Stock>, capacity: number, plan?: Partial<Record<GoodId, number>>): Partial<Stock> {
  const limited: Partial<Stock> = {};
  const prio: Partial<Stock> = {};
  const normal: Partial<Stock> = {};
  for (const g of Object.keys(raw) as GoodId[]) {
    const amount = raw[g] ?? 0;
    if (amount <= 0) continue;
    const p = plan?.[g];
    if (p === TRANSPORT_PRIORITY) prio[g] = amount;
    else if (p !== undefined && p >= 0) {
      const v = Math.min(amount, p);
      if (v > 0) normal[g] = v;
      limited[g] = v;
    } else normal[g] = amount;
  }
  const first = fillEvenly(prio, capacity);
  const used = Object.values(first).reduce((a, b) => a + (b ?? 0), 0);
  const second = fillEvenly(normal, capacity - used);
  const delivered: Partial<Stock> = { ...first };
  for (const [g, v] of Object.entries(second) as Array<[GoodId, number]>) delivered[g] = (delivered[g] ?? 0) + v;
  return delivered;
}

function fillEvenly(raw: Partial<Stock>, capacity: number): Partial<Stock> {
  const goods = (Object.keys(raw) as GoodId[]).filter((g) => (raw[g] ?? 0) > 0);
  const delivered: Partial<Stock> = {};
  let left = Math.max(0, capacity);
  let open = goods.slice().sort((a, b) => (raw[a] ?? 0) - (raw[b] ?? 0));
  while (open.length && left > 0) {
    const share = Math.floor(left / open.length);
    if (share === 0) {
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
  return n.workers + n.skilled + n.experts;
}

/** Konserven, die das Heer pro Runde als Proviant braucht. */
export function rationNeed(s: GameState, nation: number): number {
  const units = unitCount(totalUnits(s, nation));
  return units > 0 ? Math.ceil(units / UNITS_PER_RATION) : 0;
}

export function armyUpkeep(s: GameState, nation: number): number {
  const u = totalUnits(s, nation);
  let total = 0;
  for (const t of UNIT_TYPES) total += u[t] * UNITS[t].upkeep;
  for (const p of s.provinces) if (p.owner === nation) total += p.fort * 4;
  total += s.civilians.filter((c) => c.owner === nation).length * CIV_UPKEEP;
  for (const f of s.fleets ?? []) if (f.owner === nation) for (const t of SHIP_TYPES) total += f.ships[t] * SHIPS[t].upkeep;
  return total;
}

export function taxIncome(s: GameState, n: Nation): number {
  const base = n.rural * 0.5 + n.workers * 3 + n.skilled * 5 + n.experts * 8;
  const tradeBonus = 1 + 0.03 * Math.min(4, tradeTreatyCount(s, n.id));
  return Math.round(base * tradeBonus);
}

/** Laderaum für den Außenhandel: fremde Frachter plus die eigene Flotte, soweit nicht für Küstentransport gebraucht. */
export function tradeCapacity(s: GameState, nation: number, raw = rawProduction(s, nation)): number {
  return BASE_TRADE + Math.max(0, raw.seaCapacity - raw.seaUsed);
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
    const maxByLabor = def.labor > 0 ? Math.floor((labor + 1e-9) / def.labor) : Infinity;
    const amount = Math.max(0, Math.min(wanted, maxByInput, maxByLabor));
    amounts[b] = amount;
    if (cap === 0) limits[b] = 'keine';
    else if (amount === cap) limits[b] = 'kapazitaet';
    else if (amount === maxByInput && maxByInput < wanted) limits[b] = 'rohstoffe';
    else if (amount === maxByLabor && maxByLabor < wanted) limits[b] = 'arbeit';
    else limits[b] = 'vorgabe';
    labor -= amount * def.labor;
    labor += amount * (def.laborBonus ?? 0);
    used += amount * def.labor;
    for (const [g, q] of Object.entries(def.inputs) as Array<[GoodId, number]>) st[g] -= q * amount;
    const mult = buildingOutputMult(n, b);
    for (const [g, q] of Object.entries(def.outputs) as Array<[GoodId, number]>) st[g] += q * amount * mult;
  }
  return { amounts, laborUsed: used, limits };
}

/** Schritt 1 am Rundenende: Förderung, Industrie, Proviant und Ernährung. */
export function runProduction(s: GameState, nation: number): void {
  const n = s.nations[nation];
  if (!n.alive) return;
  const r = emptyReport();
  const st = n.stock;

  const raw = rawProduction(s, nation);
  for (const [g, v] of Object.entries(raw.delivered) as Array<[GoodId, number]>) {
    st[g] += v;
    add(r.delivered, g, v);
  }
  r.rawTotal = raw.total;
  r.lostTransport = Math.max(0, raw.total - raw.seaRaw - raw.capacity);
  r.seaDelivered = raw.seaUsed;
  r.seaLost = Math.max(0, raw.seaRaw - raw.seaUsed);
  r.unconnected = raw.unconnected;
  r.goldIncome = raw.gold * GOLD_VALUE;
  r.tradeCapacity = tradeCapacity(s, nation, raw);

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
  n.report = r;
}

/** Schritt 3 am Rundenende: Proviant, Ernährung, Steuern, Unterhalt, Bevölkerung. */
export function runFinances(s: GameState, nation: number, rng: Rng): void {
  const n = s.nations[nation];
  if (!n.alive) return;
  const r = n.report ?? emptyReport();
  const st = n.stock;

  // Proviant für das Heer
  const rations = rationNeed(s, nation);
  const given = Math.min(rations, st.konserven);
  st.konserven -= given;
  r.rations = rations;
  r.rationsMissing = rations - given;
  n.unsupplied = r.rationsMissing > 0;

  // Ernährung der Arbeiterschaft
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
    const leave = Math.min(n.workers, Math.ceil(remaining / 2));
    n.workers -= leave;
    n.rural += leave;
  }

  r.taxes = taxIncome(s, n);
  if (!n.isPlayer) r.taxes = Math.round(r.taxes * [0.85, 1, 1.2][s.settings.difficulty]);
  r.upkeep = armyUpkeep(s, nation);
  n.treasury += r.taxes + r.goldIncome - r.upkeep;
  if (n.treasury < 0) {
    const prov = s.provinces
      .filter((p) => p.owner === nation && unitCount(p.garrison) > 0)
      .sort((a, b) => unitCount(b.garrison) - unitCount(a.garrison))[0];
    if (prov) {
      if (prov.garrison.art > 0) prov.garrison.art--;
      else if (prov.garrison.kav > 0) prov.garrison.kav--;
      else prov.garrison.inf--;
      r.disbanded = 1;
    } else {
      // Ohne Landtruppen wird ein Schiff abgemustert (zuerst leere Transporter)
      const fleets = (s.fleets ?? []).filter((f) => f.owner === nation);
      const trans = fleets.find((f) => f.ships.transporter > 0 && unitCount(f.cargo) <= (f.ships.transporter - 1) * TRANSPORT_CAPACITY);
      const war = fleets.find((f) => f.ships.kriegsschiff > 0);
      const f = trans ?? war;
      if (f) {
        if (f === trans) f.ships.transporter--;
        else f.ships.kriegsschiff--;
        if (f.ships.kriegsschiff + f.ships.transporter === 0) s.fleets = s.fleets.filter((x) => x !== f);
        r.disbanded = 1;
      }
    }
  }

  const cap = Math.round(landTileCount(s, nation) * 1.5) + 10;
  if (r.starving === 0 && n.rural < cap) {
    const growth = Math.max(1, Math.round(n.rural * 0.015 + (rng.chance(0.5) ? 0.5 : 0)));
    const g = Math.min(growth, cap - n.rural);
    n.rural += g;
    r.popGrowth = g;
  } else if (n.rural > cap) {
    n.rural = Math.max(cap, n.rural - 1);
  }

  for (const g of GOOD_IDS) if (st[g] < 0) st[g] = 0;
  n.report = r;
}

function canTrade(s: GameState, a: number, b: number): boolean {
  if (a === b) return false;
  if (isAtWar(s, a, b)) return false;
  if (s.nations[a].embargo.includes(b) || s.nations[b].embargo.includes(a)) return false;
  return true;
}

/**
 * Schritt 2: Handel. Verkaufsangebote aller Nationen werden zuerst an kaufende Nationen
 * vermittelt (zum Handelspreis, ggf. mit Subvention), der Rest geht an den bzw. kommt vom Weltmarkt.
 * Jede Nation kann nur so viel handeln, wie ihr Laderaum zulässt.
 */
export function runTrade(s: GameState, rng: Rng, flows: Record<GoodId, number>): void {
  const alive = s.nations.filter((n) => n.alive);
  const sells = new Map<number, Partial<Stock>>();
  const buys = new Map<number, Partial<Stock>>();
  for (const n of alive) {
    const r = n.report ?? (n.report = emptyReport());
    const cap = r.tradeCapacity || tradeCapacity(s, n.id);
    r.tradeCapacity = cap;
    const sell: Partial<Stock> = {};
    const buy: Partial<Stock> = {};
    let total = 0;
    for (const g of GOOD_IDS) {
      const sv = Math.min(Math.max(0, Math.floor(n.sell[g] ?? 0)), n.stock[g]);
      const bv = Math.max(0, Math.floor(n.buy[g] ?? 0));
      if (sv > 0) sell[g] = sv;
      if (bv > 0) buy[g] = bv;
      total += sv + bv;
    }
    if (total > cap) {
      const f = cap / total;
      for (const g of GOOD_IDS) {
        if (sell[g]) sell[g] = Math.floor(sell[g]! * f);
        if (buy[g]) buy[g] = Math.floor(buy[g]! * f);
      }
    }
    sells.set(n.id, sell);
    buys.set(n.id, buy);
  }

  // Zuerst der Handel mit Kleinstaaten (nur mit Gesandtschaft)
  runMinorTrade(s, sells, buys);

  const relationGain = new Map<string, number>();
  const quota = worldMarketQuota(s);
  for (const g of GOOD_IDS) {
    const price = tradePrice(s, g);
    const buyers = rng.shuffle(alive.filter((n) => (buys.get(n.id)![g] ?? 0) > 0));
    for (const buyer of buyers) {
      let want = buys.get(buyer.id)![g] ?? 0;
      const sellers = rng.shuffle(alive.filter((n) => (sells.get(n.id)![g] ?? 0) > 0 && canTrade(s, n.id, buyer.id)));
      // Bevorzugte Partner des Käufers zuerst, dann Partner mit Handelsabkommen
      const rank = (x: Nation) =>
        (buyer.preferred?.includes(x.id) ? 2 : 0) +
        (s.treaties.some((t) => t.type === 'handel' && ((t.a === x.id && t.b === buyer.id) || (t.b === x.id && t.a === buyer.id))) ? 1 : 0);
      sellers.sort((a, b) => rank(b) - rank(a));
      for (const seller of sellers) {
        if (want <= 0) break;
        const offer = sells.get(seller.id)![g] ?? 0;
        const discount = (seller.subsidy[buyer.id] ?? 0) / 100;
        const unit = Math.max(1, Math.round(price * (1 - discount)));
        const take = Math.min(want, offer, Math.floor(buyer.treasury / unit));
        if (take <= 0) continue;
        seller.stock[g] -= take;
        buyer.stock[g] += take;
        buyer.treasury -= take * unit;
        seller.treasury += take * unit;
        const sr = seller.report!;
        const br = buyer.report!;
        add(sr.sold, g, take);
        add(br.bought, g, take);
        sr.tradeIncome += take * unit;
        br.tradeCost += take * unit;
        sr.partners[buyer.id] = (sr.partners[buyer.id] ?? 0) + take;
        br.partners[seller.id] = (br.partners[seller.id] ?? 0) + take;
        sells.get(seller.id)![g] = offer - take;
        want -= take;
        const key = seller.id < buyer.id ? `${seller.id}-${buyer.id}` : `${buyer.id}-${seller.id}`;
        relationGain.set(key, (relationGain.get(key) ?? 0) + take * 0.04);
      }
      // Rest vom Weltmarkt
      if (want > 0) {
        const unit = buyPrice(s, g);
        const take = Math.min(want, quota, Math.floor(buyer.treasury / unit));
        if (take > 0) {
          buyer.stock[g] += take;
          buyer.treasury -= take * unit;
          add(buyer.report!.bought, g, take);
          buyer.report!.tradeCost += take * unit;
          flows[g] -= take;
        }
      }
    }
  }
  // Unverkaufte Angebote gehen an den Weltmarkt; was er nicht aufnimmt, bleibt im Lager
  for (const seller of alive) {
    const sell = sells.get(seller.id)!;
    for (const g of GOOD_IDS) {
      const left = Math.min(sell[g] ?? 0, seller.stock[g], quota);
      if (left <= 0) continue;
      const unit = sellPrice(s, seller.id, g);
      seller.stock[g] -= left;
      seller.treasury += left * unit;
      add(seller.report!.sold, g, left);
      seller.report!.tradeIncome += left * unit;
      flows[g] += left;
    }
  }
  for (const n of alive) {
    const r = n.report!;
    r.tradeVolume = sum(r.sold) + sum(r.bought);
  }
  for (const [key, gain] of relationGain) {
    const [a, b] = key.split('-').map(Number);
    adjustRelation(s, a, b, Math.min(1.5, gain));
  }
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
