import { buildShip, buildShipCheck } from '../src/engine/actions';
import { civiliansOf, jobOptions, orderJob, processCivilians, railPlan, recruitCivilian } from '../src/engine/civilians';
import { emptyStock } from '../src/engine/data';
import { openLegation, openMinorLegation, proposalAllowed, setEmbargo, updateInfluence } from '../src/engine/diplomacy';
import { emptyReport, runFinances, runTrade, zeroFlows } from '../src/engine/economy';
import { newGame } from '../src/engine/game';
import { adjacency } from '../src/engine/hex';
import { Rng } from '../src/engine/rng';
import { endTurn } from '../src/engine/turn';
import type { GameState } from '../src/engine/types';
import { connectedTiles, hasHomePort, isCoastal, railNetwork, tileOwner, unitName } from '../src/engine/world';

function game(seed = 11): GameState {
  return newGame({ seed, size: 'mittel', nations: 4, playerNation: 0, difficulty: 1, maxTurns: 100 });
}

function richen(s: GameState, n = 0): void {
  const nat = s.nations[n];
  nat.treasury = 100000;
  for (const g of Object.keys(nat.stock) as Array<keyof typeof nat.stock>) nat.stock[g] = 100;
}

function civ(s: GameState, type: string, owner = 0) {
  return civiliansOf(s, owner).find((c) => c.type === type)!;
}

describe('Kolonnen', () => {
  it('jede Nation startet mit fünf Kolonnen in der Hauptstadt', () => {
    const s = game();
    for (const n of s.nations) {
      const mine = civiliansOf(s, n.id);
      expect(mine.map((c) => c.type).sort()).toEqual(['agrar', 'bergbau', 'forst', 'pioniere', 'vermesser']);
      for (const c of mine) expect(c.tile).toBe(n.capitalTile);
    }
  });

  it('Landvermesser decken verborgene Bodenschätze auf', () => {
    const s = game(5);
    richen(s);
    const me = 0;
    const tile = s.provinces.filter((p) => p.owner === me).flatMap((p) => p.tiles).find((t) => !s.tiles[t].surveyed && ['huegel', 'gebirge', 'steppe', 'sumpf'].includes(s.tiles[t].terrain))!;
    expect(tile).toBeDefined();
    s.tiles[tile].deposit = 'gold';
    const v = civ(s, 'vermesser');
    expect(orderJob(s, me, v.id, tile, 'erkunden').ok).toBe(true);
    for (let i = 0; i < 4 && v.job; i++) processCivilians(s);
    expect(v.job).toBeNull();
    expect(s.tiles[tile].surveyed).toBe(true);
    expect(s.tiles[tile].gold).toBe(true);
  });

  it('Pioniere bauen eine Strecke Feld für Feld und ein Depot bindet das Umland an', () => {
    const s = game(8);
    richen(s);
    const me = 0;
    const adj = adjacency(s.width, s.height);
    const conn0 = connectedTiles(s, me);
    // ein nicht angebundenes eigenes Feld mit kurzem Weg zum Netz
    const target = s.provinces.filter((p) => p.owner === me).flatMap((p) => p.tiles).find((t) => {
      if (conn0[t] || s.tiles[t].terrain === 'wasser') return false;
      const plan = railPlan(s, me, t);
      return plan !== null && plan.length >= 2 && plan.length <= 4;
    })!;
    expect(target).toBeDefined();
    const plan = railPlan(s, me, target)!;
    const p = civ(s, 'pioniere');
    expect(orderJob(s, me, p.id, target, 'bahn').ok).toBe(true);
    for (let i = 0; i < 20 && p.job; i++) processCivilians(s);
    for (const t of plan) expect(s.tiles[t].rail).toBe(true);
    expect(railNetwork(s, me)[target]).toBe(1);
    // ohne Depot nicht angebunden
    expect(connectedTiles(s, me)[target]).toBe(0);
    expect(jobOptions(s, p, target).find((o) => o.kind === 'depot')!.check.ok).toBe(true);
    expect(orderJob(s, me, p.id, target, 'depot').ok).toBe(true);
    for (let i = 0; i < 5 && p.job; i++) processCivilians(s);
    expect(s.tiles[target].structure).toBe('depot');
    const conn = connectedTiles(s, me);
    expect(conn[target]).toBe(1);
    for (const nb of adj[target]) if (tileOwner(s, nb) === me) expect(conn[nb]).toBeGreaterThan(0);
  });

  it('Agrarkolonnen bauen Felder aus, Kolonnen kosten einen Arbeiter', () => {
    const s = game(9);
    richen(s);
    const me = 0;
    const farm = s.provinces.filter((p) => p.owner === me).flatMap((p) => p.tiles).find((t) => s.tiles[t].terrain === 'acker' && s.tiles[t].level === 0 && t !== s.nations[me].capitalTile)!;
    const a = civ(s, 'agrar');
    expect(orderJob(s, me, a.id, farm, 'ausbau').ok).toBe(true);
    for (let i = 0; i < 4 && a.job; i++) processCivilians(s);
    expect(s.tiles[farm].level).toBe(1);
    const w = s.nations[me].workers;
    expect(recruitCivilian(s, me, 'agrar').ok).toBe(true);
    expect(s.nations[me].workers).toBe(w - 1);
  });

  it('ein Hafen außerhalb des Netzes bindet per Schiff an, wenn es einen Heimathafen gibt', () => {
    for (const seed of [3, 12, 21, 33, 47]) {
      const s = game(seed);
      richen(s);
      const me = 0;
      if (!hasHomePort(s, me)) continue;
      const conn0 = connectedTiles(s, me);
      const coast = s.provinces.filter((p) => p.owner === me).flatMap((p) => p.tiles).find((t) => isCoastal(s, t) && !conn0[t] && !s.tiles[t].structure);
      if (coast === undefined) continue;
      s.tiles[coast].structure = 'hafen';
      expect(connectedTiles(s, me)[coast]).toBe(2);
      return;
    }
  });
});

describe('Handel zwischen Nationen', () => {
  function tradeSetup() {
    const s = game(4);
    for (const n of s.nations) {
      n.stock = emptyStock();
      n.treasury = 1000;
      n.report = emptyReport();
      n.report.tradeCapacity = 20;
      n.buy = {};
      n.sell = {};
    }
    return s;
  }

  it('Verkäufe gehen bevorzugt an kaufende Nationen zum Handelspreis', () => {
    const s = tradeSetup();
    s.nations[0].stock.stahl = 10;
    s.nations[0].sell.stahl = 10;
    s.nations[1].buy.stahl = 6;
    const price = Math.round(s.market.price.stahl);
    runTrade(s, new Rng(1), zeroFlows());
    expect(s.nations[1].stock.stahl).toBe(6);
    expect(s.nations[1].treasury).toBe(1000 - 6 * price);
    expect(s.nations[0].stock.stahl).toBe(0);
    expect(s.nations[0].report!.partners[1]).toBe(6);
  });

  it('Embargo verhindert den Handel, dann greift der Weltmarkt', () => {
    const s = tradeSetup();
    s.nations[0].stock.stahl = 10;
    s.nations[0].sell.stahl = 10;
    s.nations[1].buy.stahl = 6;
    setEmbargo(s, 1, 0, true);
    runTrade(s, new Rng(1), zeroFlows());
    expect(s.nations[0].report!.partners[1]).toBeUndefined();
    expect(s.nations[1].stock.stahl).toBe(6); // vom Weltmarkt
  });

  it('Laderaum begrenzt das Handelsvolumen', () => {
    const s = tradeSetup();
    s.nations[0].report!.tradeCapacity = 4;
    s.nations[0].stock.waren = 50;
    s.nations[0].sell.waren = 50;
    runTrade(s, new Rng(1), zeroFlows());
    expect(s.nations[0].stock.waren).toBe(46);
  });

  it('Handelsschiffe brauchen einen Heimathafen', () => {
    const s = game(6);
    richen(s);
    const ships = s.nations[0].merchantShips;
    expect(buildShipCheck(s, 0).ok).toBe(hasHomePort(s, 0));
    if (hasHomePort(s, 0)) {
      buildShip(s, 0);
      expect(s.nations[0].merchantShips).toBe(ships + 1);
    }
  });
});

describe('Heer, Diplomatie und Kleinstaaten', () => {
  it('ohne Konserven ist das Heer unversorgt', () => {
    const s = game();
    s.nations[0].stock.konserven = 0;
    s.nations[0].report = emptyReport();
    runFinances(s, 0, new Rng(1));
    expect(s.nations[0].unsupplied).toBe(true);
    expect(s.nations[0].report!.rationsMissing).toBeGreaterThan(0);
  });

  it('Einheiten steigen mit Erfindungen auf', () => {
    const s = game();
    const n = s.nations[0];
    expect(unitName(n, 'inf')).toBe('Linieninfanterie');
    n.techs.push('hinterlader');
    expect(unitName(n, 'inf')).toBe('Jäger');
    n.techs.push('mg');
    expect(unitName(n, 'inf')).toBe('Schützen');
  });

  it('Pakte erfordern eine Gesandtschaft', () => {
    const s = game();
    richen(s);
    expect(proposalAllowed(s, 0, 1, 'pakt').ok).toBe(false);
    expect(openLegation(s, 0, 1).ok).toBe(true);
    expect(proposalAllowed(s, 0, 1, 'pakt').ok).toBe(true);
    expect(s.nations[0].legations[1]).toBe(1);
  });

  it('Kleinstaaten schließen sich bei vollem Einfluss freiwillig an', () => {
    const s = game();
    richen(s);
    const target = s.provinces.find((p) => p.owner === -1)!;
    expect(openMinorLegation(s, 0, target.id).ok).toBe(true);
    target.influence![0] = 98;
    updateInfluence(s);
    expect(target.owner).toBe(0);
    expect(s.nations[0].minorLegations).not.toContain(target.id);
  });

  it('eine KI-Partie mit allen Systemen läuft 40 Runden', () => {
    const s = game(77);
    for (const n of s.nations) n.isPlayer = false;
    for (let i = 0; i < 40; i++) endTurn(s);
    const busy = s.civilians.filter((c) => c.job).length;
    expect(busy).toBeGreaterThan(0);
    const depots = s.tiles.filter((t) => t.structure === 'depot').length;
    expect(depots).toBeGreaterThan(s.nations.length * 3);
  });
});
