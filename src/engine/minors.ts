/**
 * Kleinstaaten als Wirtschaftspartner: Handel mit Großmächten, die dort eine
 * Gesandtschaft unterhalten, und Konzessionen auf einzelnen Feldern.
 */
import { CONCESSION_MONEY, GOODS, GOOD_IDS } from './data';
import { adjacency } from './hex';
import type { GameState, GoodId, Nation, Province, Stock } from './types';
import { influenceOf, tileOwner, tileSeaZones, tileYield, tradePrice } from './world';

/** Fertigwaren, die Kleinstaaten einführen */
const MINOR_IMPORTS: GoodId[] = ['waren', 'kleidung', 'moebel', 'papier', 'maschinen', 'konserven'];

export function isMinor(p: Province): boolean {
  return p.owner === -1;
}

/** Was ein Kleinstaat je Runde zum Verkauf anbietet (Erträge seiner nicht vergebenen Felder). */
export function minorOffer(s: GameState, province: number): Partial<Stock> {
  const p = s.provinces[province];
  const offer: Partial<Stock> = {};
  for (const t of p.tiles) {
    if (s.tiles[t].concession !== undefined) continue;
    const y = tileYield(s, t);
    if (!y || y.good === 'gold') continue;
    offer[y.good] = (offer[y.good] ?? 0) + Math.max(1, Math.ceil(y.amount / 2));
  }
  return offer;
}

/** Was ein Kleinstaat je Runde an Fertigwaren nachfragt. */
export function minorDemand(s: GameState, province: number): Partial<Stock> {
  const p = s.provinces[province];
  const size = p.tiles.filter((t) => s.tiles[t].terrain !== 'wasser').length;
  const base = Math.max(1, Math.round(size / 5));
  const demand: Partial<Stock> = { waren: base, kleidung: Math.max(1, Math.round(base * 0.7)), moebel: Math.max(1, Math.round(base * 0.6)) };
  if (size >= 8) demand.papier = 1;
  if (size >= 12) demand.maschinen = 1;
  if (size >= 10) demand.konserven = 1;
  return demand;
}

/** Großmächte, die mit einem Kleinstaat handeln dürfen (Gesandtschaft), nach Einfluss sortiert. */
export function minorPartners(s: GameState, province: number): Nation[] {
  const p = s.provinces[province];
  return s.nations
    .filter((n) => n.alive && n.minorLegations.includes(province))
    .sort((a, b) => influenceOf(p, b.id) - influenceOf(p, a.id) || a.id - b.id);
}

function add(rec: Partial<Stock>, g: GoodId, v: number): void {
  rec[g] = (rec[g] ?? 0) + v;
}

/**
 * Handel mit Kleinstaaten (innerhalb von runTrade aufgerufen): Kleinstaaten kaufen
 * Fertigwaren aus den Verkaufsaufträgen und verkaufen Rohstoffe an die Kaufaufträge.
 * Jede gehandelte Einheit stärkt den Einfluss.
 */
export function runMinorTrade(s: GameState, sells: Map<number, Partial<Stock>>, buys: Map<number, Partial<Stock>>): void {
  for (const p of s.provinces) {
    if (!isMinor(p)) continue;
    const partners = minorPartners(s, p.id);
    if (!partners.length) continue;
    const gain = new Map<number, number>();
    // Kleinstaat kauft Fertigwaren
    const demand = minorDemand(s, p.id);
    for (const g of MINOR_IMPORTS) {
      let want = demand[g] ?? 0;
      for (const n of partners) {
        if (want <= 0) break;
        const sell = sells.get(n.id);
        const offer = Math.min(sell?.[g] ?? 0, n.stock[g]);
        const take = Math.min(want, offer);
        if (take <= 0) continue;
        const unit = Math.max(1, Math.round(tradePrice(s, g) * 1.05));
        n.stock[g] -= take;
        n.treasury += take * unit;
        sell![g] = offer - take;
        want -= take;
        const r = n.report!;
        add(r.sold, g, take);
        r.tradeIncome += take * unit;
        r.minorPartners[p.id] = (r.minorPartners[p.id] ?? 0) + take;
        gain.set(n.id, (gain.get(n.id) ?? 0) + take * 0.25);
      }
    }
    // Kleinstaat verkauft Rohstoffe
    const offer = minorOffer(s, p.id);
    for (const g of GOOD_IDS) {
      let left = offer[g] ?? 0;
      if (left <= 0 || !GOODS[g].raw) continue;
      for (const n of partners) {
        if (left <= 0) break;
        const buy = buys.get(n.id);
        const want = buy?.[g] ?? 0;
        if (want <= 0) continue;
        const unit = Math.max(1, Math.round(tradePrice(s, g) * 0.95));
        const take = Math.min(left, want, Math.floor(n.treasury / unit));
        if (take <= 0) continue;
        n.stock[g] += take;
        n.treasury -= take * unit;
        buy![g] = want - take;
        left -= take;
        const r = n.report!;
        add(r.bought, g, take);
        r.tradeCost += take * unit;
        r.minorPartners[p.id] = (r.minorPartners[p.id] ?? 0) + take;
        gain.set(n.id, (gain.get(n.id) ?? 0) + take * 0.15);
      }
    }
    if (!p.influence || p.influence.length !== s.nations.length) p.influence = s.nations.map((_, i) => p.influence?.[i] ?? 0);
    for (const [id, g] of gain) p.influence[id] = Math.min(100, p.influence[id] + Math.min(4, g));
  }
}

// ---------------------------------------------------------------------------
// Konzessionen
// ---------------------------------------------------------------------------

export function concessionCost(s: GameState, tile: number): { goods: Partial<Stock>; money: number } {
  const t = s.tiles[tile];
  const special = t.gold || t.gems || t.well || t.oil ? 80 : t.rich ? 40 : 0;
  return { goods: { papier: 1 }, money: CONCESSION_MONEY + t.level * 30 + special };
}

/** Höchstzahl an Konzessionen, die eine Nation in einem Kleinstaat halten darf. */
export function concessionLimit(s: GameState, province: number): number {
  return Math.max(1, Math.ceil(s.provinces[province].tiles.length / 3));
}

export function concessionCount(s: GameState, nation: number, province: number): number {
  return s.provinces[province].tiles.filter((t) => s.tiles[t].concession === nation).length;
}

/** Prüft, ob eine Nation auf einem Feld eine Konzession erwerben darf (ohne Kosten). */
export function concessionAllowed(s: GameState, nation: number, tile: number): { ok: boolean; msg: string } {
  const t = s.tiles[tile];
  if (t.province < 0) return { ok: false, msg: 'Kein Landfeld.' };
  const p = s.provinces[t.province];
  if (!isMinor(p)) return { ok: false, msg: 'Konzessionen gibt es nur in unabhängigen Kleinstaaten.' };
  if (!s.nations[nation].minorLegations.includes(p.id)) return { ok: false, msg: 'Erst eine Gesandtschaft in diesem Kleinstaat eröffnen.' };
  if (t.concession !== undefined) return { ok: false, msg: t.concession === nation ? 'Die Konzession gehört bereits dir.' : `Konzession von ${s.nations[t.concession].name}.` };
  if (!tileYield(s, tile)) return { ok: false, msg: 'Dieses Feld liefert keine Rohstoffe.' };
  if (concessionCount(s, nation, p.id) >= concessionLimit(s, p.id)) return { ok: false, msg: `Höchstens ${concessionLimit(s, p.id)} Konzessionen in diesem Kleinstaat.` };
  return { ok: true, msg: '' };
}

/**
 * Wie die Erträge einer Konzession ins Reich gelangen:
 * 1 = über die Grenze an ein angebundenes eigenes Feld, 2 = per Schiff, 0 = gar nicht.
 */
export function concessionDelivery(s: GameState, nation: number, tile: number, conn: Uint8Array, homePort: boolean): 0 | 1 | 2 {
  const p = s.provinces[s.tiles[tile].province];
  const adj = adjacency(s.width, s.height);
  for (const t of p.tiles) {
    for (const nb of adj[t]) if (tileOwner(s, nb) === nation && conn[nb] === 1) return 1;
  }
  if (homePort && p.tiles.some((t) => tileSeaZones(s, t).length > 0)) return 2;
  return 0;
}

/** Konzessionen in Provinzen, die nicht mehr unabhängig sind, erlöschen (bzw. gehen im eigenen Reich auf). */
export function cleanupConcessions(s: GameState): void {
  for (const t of s.tiles) {
    if (t.concession === undefined) continue;
    const p = s.provinces[t.province];
    if (!p || p.owner !== -1 || !s.nations[t.concession]?.alive) delete t.concession;
  }
}

/** Alle Konzessionsfelder einer Nation. */
export function concessionsOf(s: GameState, nation: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.tiles.length; i++) if (s.tiles[i].concession === nation) out.push(i);
  return out;
}
