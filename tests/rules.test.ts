import {
  acquireCheck,
  acquireProvince,
  buildRail,
  developTile,
  orderMove,
  railCheck,
  recruitUnit,
  recruitWorker,
  upgradeBuilding,
} from '../src/engine/actions';
import { emptyStock } from '../src/engine/data';
import { addTreaty, declareWar, makePeace, proposeToAi, sendGift } from '../src/engine/diplomacy';
import { allocateTransport, plannedProduction } from '../src/engine/economy';
import { deserialize, newGame, serialize } from '../src/engine/game';
import { adjacency } from '../src/engine/hex';
import { fightBattle, resolveOrders } from '../src/engine/military';
import { Rng } from '../src/engine/rng';
import { endTurn } from '../src/engine/turn';
import type { GameState } from '../src/engine/types';
import { railNetwork, tileOwner } from '../src/engine/world';

function game(seed = 11): GameState {
  return newGame({ seed, size: 'klein', nations: 4, playerNation: 0, difficulty: 1, maxTurns: 100 });
}

function richen(s: GameState, n = 0): void {
  const nat = s.nations[n];
  nat.treasury = 100000;
  for (const g of Object.keys(nat.stock) as Array<keyof typeof nat.stock>) nat.stock[g] = 100;
}

describe('Eisenbahn', () => {
  it('nur angrenzend an das Netz und mit Kosten', () => {
    const s = game();
    richen(s);
    const me = 0;
    const adj = adjacency(s.width, s.height);
    const net = railNetwork(s, me);
    const candidate = s.tiles.findIndex((t, i) => !t.rail && t.terrain !== 'wasser' && tileOwner(s, i) === me && adj[i].some((nb) => net[nb]) && i !== s.nations[me].capitalTile);
    const far = s.tiles.findIndex((t, i) => !t.rail && t.terrain !== 'wasser' && tileOwner(s, i) === me && !adj[i].some((nb) => net[nb]));
    expect(candidate).toBeGreaterThanOrEqual(0);
    expect(railCheck(s, me, far).ok).toBe(false);
    const before = s.nations[me].stock.stahl;
    expect(buildRail(s, me, candidate).ok).toBe(true);
    expect(s.tiles[candidate].rail).toBe(true);
    expect(s.nations[me].stock.stahl).toBeLessThan(before);
    // Fremdes Gebiet
    const foreign = s.tiles.findIndex((t, i) => t.terrain !== 'wasser' && tileOwner(s, i) === 1);
    expect(railCheck(s, me, foreign).ok).toBe(false);
  });
});

describe('Ausbau', () => {
  it('Stufen sind durch Erfindungen begrenzt', () => {
    const s = game();
    richen(s);
    const me = 0;
    const farm = s.provinces.filter((p) => p.owner === me).flatMap((p) => p.tiles).find((t) => s.tiles[t].terrain === 'acker' && s.tiles[t].level === 0 && t !== s.nations[me].capitalTile)!;
    expect(developTile(s, me, farm).ok).toBe(true);
    expect(s.tiles[farm].level).toBe(1);
    expect(developTile(s, me, farm).ok).toBe(false); // ohne Fruchtwechsel
    s.nations[me].techs.push('fruchtwechsel');
    expect(developTile(s, me, farm).ok).toBe(true);
    expect(s.tiles[farm].level).toBe(2);
  });
});

describe('Wirtschaft', () => {
  it('Transport verteilt gerecht', () => {
    const d = allocateTransport({ getreide: 20, erz: 1, kohle: 2, holz: 10 }, 12);
    expect(d.erz).toBe(1);
    expect(d.kohle).toBe(2);
    const total = Object.values(d).reduce((a, b) => a + (b ?? 0), 0);
    expect(total).toBe(12);
    expect(allocateTransport({ getreide: 3 }, 10)).toEqual({ getreide: 3 });
  });

  it('Produktion achtet auf Rohstoffe und Arbeitskraft', () => {
    const s = game();
    const n = s.nations[0];
    const st = emptyStock();
    st.holz = 2;
    st.kohle = 5;
    st.erz = 1;
    const plan = plannedProduction(n, st);
    expect(plan.amounts.saegewerk).toBe(2);
    expect(plan.limits.saegewerk).toBe('rohstoffe');
    expect(plan.amounts.stahlwerk).toBe(1);
    n.workers = 0;
    n.skilled = 0;
    const none = plannedProduction(n, { ...st, holz: 10 });
    expect(none.amounts.saegewerk).toBe(0);
    expect(none.limits.saegewerk).toBe('arbeit');
  });

  it('Betriebe erweitern und Arbeiter anwerben', () => {
    const s = game();
    richen(s);
    expect(upgradeBuilding(s, 0, 'stahlwerk').ok).toBe(true);
    expect(s.nations[0].buildings.stahlwerk).toBe(2);
    const w = s.nations[0].workers;
    expect(recruitWorker(s, 0).ok).toBe(true);
    expect(s.nations[0].workers).toBe(w + 1);
  });
});

describe('Militär', () => {
  it('Übermacht erobert, Kapitulation bei Verlust der Hauptstadt', () => {
    const s = game(5);
    const rng = new Rng(1);
    const me = 0;
    // Feindliche Hauptstadt neben eine eigene Provinz "verlegen" ist schwierig – wir nehmen eine echte Nachbarschaft
    let pair: [number, number] | null = null;
    for (const p of s.provinces) {
      if (p.owner !== me) continue;
      for (const q of p.neighbors) if (s.provinces[q].owner >= 0 && s.provinces[q].owner !== me) pair = [p.id, q];
    }
    expect(pair).not.toBeNull();
    const [from, to] = pair!;
    const enemy = s.provinces[to].owner;
    declareWar(s, me, enemy);
    expect(s.war[me][enemy]).toBe(true);
    s.provinces[from].garrison = { inf: 30, kav: 10, art: 10 };
    // Zielprovinz zur Hauptstadt des Gegners machen, um Kapitulation zu prüfen
    s.nations[enemy].capital = to;
    s.nations[enemy].capitalTile = s.provinces[to].center;
    expect(orderMove(s, me, from, to, { inf: 30, kav: 10, art: 10 }).ok).toBe(true);
    const reports = resolveOrders(s, rng);
    expect(reports[0].captured).toBe(true);
    expect(s.provinces[to].owner).toBe(me);
    expect(s.nations[enemy].alive).toBe(false);
    expect(s.provinces.some((p) => p.owner === enemy)).toBe(false);
  });

  it('Schlacht verändert Truppen nachvollziehbar', () => {
    const s = game(6);
    const neutral = s.provinces.find((p) => p.owner === -1)!;
    neutral.garrison = { inf: 5, kav: 0, art: 0 };
    const att = { inf: 1, kav: 0, art: 0 };
    const r = fightBattle(s, 0, att, neutral.id, new Rng(3));
    expect(r.captured).toBe(false);
    expect(att.inf).toBeLessThanOrEqual(1);
  });

  it('Rekrutierung verbraucht Rohstoffe und Landbevölkerung', () => {
    const s = game();
    const n = s.nations[0];
    const cap = s.provinces[n.capital];
    const before = cap.garrison.inf;
    const rural = n.rural;
    expect(recruitUnit(s, 0, 'inf').ok).toBe(true);
    expect(cap.garrison.inf).toBe(before + 1);
    expect(n.rural).toBe(rural - 1);
  });
});

describe('Diplomatie', () => {
  it('Bündnispartner treten dem Krieg bei, Frieden schafft Waffenstillstand', () => {
    const s = game();
    addTreaty(s, 1, 2, 'buendnis');
    declareWar(s, 0, 1);
    expect(s.war[0][1]).toBe(true);
    expect(s.war[2][0]).toBe(true);
    makePeace(s, 0, 1);
    expect(s.war[0][1]).toBe(false);
    expect(s.truce[0][1]).toBeGreaterThan(s.turn);
    expect(declareWar(s, 0, 1).ok).toBe(false);
  });

  it('Geschenke verbessern Beziehungen, nur eine Verhandlung je Runde', () => {
    const s = game();
    const before = s.relations[0][1];
    expect(sendGift(s, 0, 1, 300).ok).toBe(true);
    expect(s.relations[0][1]).toBeGreaterThan(before);
    expect(proposeToAi(s, 0, 1, 'handel', null).msg).toMatch(/bereits verhandelt/);
  });

  it('Kleinstaaten per Vertrag erwerben', () => {
    const s = game();
    richen(s);
    const target = s.provinces.find((p) => p.owner === -1 && p.neighbors.some((q) => s.provinces[q].owner === 0));
    if (!target) return;
    expect(acquireCheck(s, 0, target.id).ok).toBe(false); // ohne Einfluss
    target.influence![0] = 60;
    expect(acquireCheck(s, 0, target.id).ok).toBe(true);
    expect(acquireProvince(s, 0, target.id).ok).toBe(true);
    expect(target.owner).toBe(0);
  });
});

describe('Spielstand', () => {
  it('Speichern und Laden ergibt denselben Zustand', () => {
    const s = game();
    for (let i = 0; i < 5; i++) endTurn(s);
    const copy = deserialize(serialize(s));
    expect(copy).toEqual(s);
    endTurn(copy);
    endTurn(s);
    expect(serialize(copy)).toEqual(serialize(s));
  });

  it('lehnt ungültige Dateien ab', () => {
    expect(() => deserialize('{"foo":1}')).toThrow();
    expect(() => deserialize('kein json')).toThrow();
  });
});
