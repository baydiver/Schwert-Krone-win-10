import { recruitCivilian, processCivilians, orderJob, jobOptions } from '../src/engine/civilians';
import { GOOD_IDS } from '../src/engine/data';
import { openMinorLegation, updateInfluence } from '../src/engine/diplomacy';
import { emptyReport, rawProduction, runTrade, zeroFlows } from '../src/engine/economy';
import { newGame } from '../src/engine/game';
import { adjacency } from '../src/engine/hex';
import { cleanupConcessions, concessionAllowed, concessionLimit, minorDemand, minorOffer } from '../src/engine/minors';
import { Rng } from '../src/engine/rng';
import type { GameState } from '../src/engine/types';
import { connectedTiles, influenceOf } from '../src/engine/world';

function game(seed = 11): GameState {
  return newGame({ seed, size: 'mittel', nations: 4, playerNation: 0, difficulty: 1, maxTurns: 100 });
}

function richen(s: GameState, n = 0): void {
  const nat = s.nations[n];
  nat.treasury = 100000;
  for (const g of GOOD_IDS) nat.stock[g] = 50;
}

/** Ein Kleinstaat, der an das (angebundene) Reich der Nation grenzt. */
function neighborMinor(s: GameState, nation: number) {
  const conn = connectedTiles(s, nation);
  const adj = adjacency(s.width, s.height);
  return s.provinces.find(
    (p) => p.owner === -1 && p.tiles.some((t) => adj[t].some((nb) => conn[nb] === 1 && s.provinces[s.tiles[nb].province]?.owner === nation)),
  );
}

function freshReports(s: GameState): void {
  for (const n of s.nations) n.report = emptyReport();
}

describe('Handel mit Kleinstaaten', () => {
  it('Kleinstaaten bieten Rohstoffe an und fragen Fertigwaren nach', () => {
    const s = game();
    const p = s.provinces.find((x) => x.owner === -1)!;
    const offer = minorOffer(s, p.id);
    const demand = minorDemand(s, p.id);
    expect(Object.values(offer).reduce((a, b) => a + (b ?? 0), 0)).toBeGreaterThan(0);
    expect(demand.waren).toBeGreaterThan(0);
    expect(demand.kleidung).toBeGreaterThan(0);
  });

  it('nur mit Gesandtschaft wird gehandelt; der Einfluss steigt', () => {
    const s = game();
    const me = 0;
    richen(s, me);
    const p = s.provinces.find((x) => x.owner === -1)!;
    for (const n of s.nations) {
      n.sell = {};
      n.buy = {};
    }
    s.nations[me].sell = { waren: 10, kleidung: 10 };
    freshReports(s);
    runTrade(s, new Rng(1), zeroFlows());
    expect(s.nations[me].report!.minorPartners[p.id] ?? 0).toBe(0);

    openMinorLegation(s, me, p.id);
    const before = influenceOf(p, me);
    s.nations[me].sell = { waren: 10, kleidung: 10 };
    const waren = s.nations[me].stock.waren;
    freshReports(s);
    runTrade(s, new Rng(1), zeroFlows());
    const r = s.nations[me].report!;
    expect(r.minorPartners[p.id]).toBeGreaterThan(0);
    expect(s.nations[me].stock.waren).toBeLessThan(waren);
    expect(influenceOf(p, me)).toBeGreaterThan(before);
  });

  it('Kleinstaaten verkaufen Rohstoffe an Kaufaufträge', () => {
    const s = game();
    const me = 0;
    richen(s, me);
    const p = s.provinces.find((x) => x.owner === -1)!;
    openMinorLegation(s, me, p.id);
    const offer = minorOffer(s, p.id);
    const [g, amount] = Object.entries(offer).find(([, v]) => (v ?? 0) > 0)! as [keyof typeof offer, number];
    for (const n of s.nations) {
      n.sell = {};
      n.buy = {};
    }
    s.nations[me].buy = { [g]: amount };
    const before = s.nations[me].stock[g];
    freshReports(s);
    runTrade(s, new Rng(1), zeroFlows());
    expect(s.nations[me].stock[g]).toBe(before + amount);
    expect(s.nations[me].report!.minorPartners[p.id]).toBe(amount);
  });
});

describe('Konzessionen', () => {
  it('ein Erschließer erwirbt eine Konzession, deren Erträge ins Reich fließen', () => {
    let s = game(11);
    let me = 0;
    let p = neighborMinor(s, me);
    for (const seed of [11, 4711, 777, 99, 5, 23]) {
      s = game(seed);
      me = s.nations.findIndex((n) => neighborMinor(s, n.id));
      if (me >= 0) {
        p = neighborMinor(s, me);
        break;
      }
    }
    expect(p).toBeDefined();
    p = p!;
    richen(s, me);
    const tile = p.tiles.find((t) => concessionAllowed(s, me, t).msg === 'Erst eine Gesandtschaft in diesem Kleinstaat eröffnen.')!;
    expect(tile).toBeDefined();
    openMinorLegation(s, me, p.id);
    expect(recruitCivilian(s, me, 'erschliesser').ok).toBe(true);
    const civ = s.civilians.find((c) => c.owner === me && c.type === 'erschliesser')!;
    const opt = jobOptions(s, civ, tile).find((o) => o.kind === 'konzession')!;
    expect(opt.check.ok).toBe(true);
    const rawBefore = rawProduction(s, me).total;
    expect(orderJob(s, me, civ.id, tile, 'konzession').ok).toBe(true);
    for (let k = 0; k < 6 && s.tiles[tile].concession === undefined; k++) processCivilians(s);
    expect(s.tiles[tile].concession).toBe(me);
    expect(rawProduction(s, me).total).toBeGreaterThan(rawBefore);
    // Ausbau durch eigene Kolonnen ist auf Konzessionsfeldern erlaubt
    const anyCiv = s.civilians.find((c) => c.owner === me && ['agrar', 'forst', 'bergbau'].includes(c.type) && jobOptions(s, c, tile).some((o) => o.kind === 'ausbau'));
    expect(anyCiv).toBeDefined();
  });

  it('Konzessionen sind je Kleinstaat begrenzt und erlöschen bei einem Besitzerwechsel', () => {
    const s = game(11);
    const me = 0;
    const p = s.provinces.find((x) => x.owner === -1 && x.tiles.length >= 6)!;
    openMinorLegation(s, me, p.id);
    const limit = concessionLimit(s, p.id);
    let given = 0;
    for (const t of p.tiles) {
      if (given >= limit) break;
      if (concessionAllowed(s, me, t).ok) {
        s.tiles[t].concession = me;
        given++;
      }
    }
    const next = p.tiles.find((t) => s.tiles[t].concession === undefined && concessionAllowed(s, me, t).msg.startsWith('Höchstens'));
    expect(next).toBeDefined();
    p.owner = 1;
    cleanupConcessions(s);
    expect(p.tiles.some((t) => s.tiles[t].concession !== undefined)).toBe(false);
  });

  it('Konzessionen stärken den Einfluss', () => {
    const s = game(11);
    const me = 0;
    const p = s.provinces.find((x) => x.owner === -1)!;
    p.influence = s.nations.map(() => 0);
    s.tiles[p.tiles[0]].concession = me;
    updateInfluence(s);
    expect(influenceOf(p, me)).toBeGreaterThan(0);
  });
});
