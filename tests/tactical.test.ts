import { unitCount } from '../src/engine/data';
import { newGame, serialize } from '../src/engine/game';
import { gridAdjacency, gridDistance, isDiagonal } from '../src/engine/grid';
import { attackKind, settleAttack } from '../src/engine/military';
import { Rng } from '../src/engine/rng';
import {
  attackTargets,
  attackUnit,
  autoResolve,
  battleOutcome,
  createBattle,
  endSideTurn,
  FIELD,
  MAX_ON_FIELD,
  moveUnit,
  reachable,
  ROUND_LIMIT,
  sideUnits,
  withdraw,
  type TacticalBattle,
} from '../src/engine/tactical';
import { beginTurn, completeTurn, endTurn, nextBattle, settleNext } from '../src/engine/turn';
import type { GameState, Units } from '../src/engine/types';

function game(seed = 11): GameState {
  return newGame({ seed, size: 'mittel', nations: 4, playerNation: 0, difficulty: 1, maxTurns: 100 });
}

/** Eine Provinz von Nation 1 (nicht die Hauptstadt) mit einer Nachbarprovinz von Nation 0 oder neutral. */
function target(s: GameState) {
  return s.provinces.find((p) => p.owner === 1 && p.id !== s.nations[1].capital)!;
}

function battle(s: GameState, att: Units, def: Units, fort = 0, seed = 1): TacticalBattle {
  const p = target(s);
  p.garrison = { ...def };
  p.fort = fort;
  return createBattle(s, 0, { ...att }, p.id, seed, null);
}

function passableFrom(b: TacticalBattle, starts: number[], goal: number): boolean {
  const adj = gridAdjacency(b.w, b.h);
  const seen = new Set(starts);
  const queue = [...starts];
  while (queue.length) {
    const x = queue.shift()!;
    if (x === goal) return true;
    for (const y of adj[x]) {
      if (seen.has(y) || FIELD[b.field[y]].cost === Infinity) continue;
      seen.add(y);
      queue.push(y);
    }
  }
  return false;
}

describe('Taktische Schlachten – Schlachtfeld', () => {
  it('ist für denselben Startwert identisch', () => {
    const s = game();
    const a = battle(s, { inf: 5, kav: 1, art: 1 }, { inf: 3, kav: 0, art: 1 }, 1, 42);
    const b = battle(s, { inf: 5, kav: 1, art: 1 }, { inf: 3, kav: 0, art: 1 }, 1, 42);
    expect(a.field).toEqual(b.field);
    expect(a.units).toEqual(b.units);
  });

  it('der Angreifer kann die Ortschaft immer erreichen', () => {
    for (const seed of [3, 11, 29, 77]) {
      const s = game(seed);
      for (const p of s.provinces.slice(0, 40)) {
        p.garrison = { inf: 1, kav: 0, art: 0 };
        const b = createBattle(s, 0, { inf: 2, kav: 0, art: 0 }, p.id, seed * 31 + p.id, null);
        expect(passableFrom(b, b.deploy[0], b.town)).toBe(true);
        expect(b.field[b.town]).toBe('stadt');
      }
    }
  });

  it('bei einer Landung marschieren die Angreifer am Strand auf', () => {
    const s = game();
    const p = target(s);
    p.garrison = { inf: 2, kav: 0, art: 0 };
    const b = createBattle(s, 0, { inf: 6, kav: 1, art: 1 }, p.id, 12, null, true);
    expect(b.landing).toBe(true);
    for (let c = 0; c < b.w; c++) expect(b.field[c]).toBe('wasser');
    for (const u of sideUnits(b, 0)) expect(Math.floor(u.cell / b.w)).toBeLessThanOrEqual(2);
    expect(passableFrom(b, b.deploy[0], b.town)).toBe(true);
  });

  it('Festungsstufen erzeugen Schanzen vor der Ortschaft', () => {
    const s = game();
    for (const fort of [0, 1, 2, 3]) {
      const b = battle(s, { inf: 3, kav: 0, art: 0 }, { inf: 2, kav: 0, art: 0 }, fort, 5);
      const n = b.field.filter((t) => t === 'schanze').length;
      expect(n).toBe(fort * 3);
    }
  });

  it('stellt höchstens MAX_ON_FIELD Einheiten auf und hält den Rest in Reserve', () => {
    const s = game();
    const b = battle(s, { inf: 20, kav: 5, art: 5 }, { inf: 2, kav: 0, art: 0 });
    const mine = sideUnits(b, 0);
    expect(mine.length).toBe(MAX_ON_FIELD);
    expect(b.sides[0].reserve.inf + b.sides[0].reserve.kav + b.sides[0].reserve.art).toBe(30 - MAX_ON_FIELD);
    // gemischter Aufmarsch
    expect(mine.some((u) => u.type === 'kav')).toBe(true);
    expect(mine.some((u) => u.type === 'art')).toBe(true);
  });
});

describe('Taktische Schlachten – Reihen und Bewegung', () => {
  it('kennt acht Richtungen; schräge Wege sind länger', () => {
    const W = 15;
    const at = (c: number, r: number) => r * W + c;
    expect(gridAdjacency(W, 11)[at(5, 5)].length).toBe(8);
    expect(gridAdjacency(W, 11)[0].length).toBe(3);
    expect(gridDistance(W, at(5, 5), at(6, 6))).toBe(1);
    expect(gridDistance(W, at(5, 5), at(7, 6))).toBe(2);
    expect(gridDistance(W, at(5, 5), at(7, 7))).toBe(3);
    expect(gridDistance(W, at(5, 5), at(9, 5))).toBe(4);
  });

  it('Flüsse lassen sich nur über Brücken und Furten queren', () => {
    let rivers = 0;
    for (const seed of [3, 11, 29, 77]) {
      const s = game(seed);
      for (const p of s.provinces.slice(0, 40)) {
        p.garrison = { inf: 1, kav: 0, art: 0 };
        const b = createBattle(s, 0, { inf: 2, kav: 0, art: 0 }, p.id, seed * 31 + p.id, null);
        if (!b.field.includes('bruecke')) continue;
        rivers++;
        b.field = b.field.map((t) => (t === 'bruecke' || t === 'furt' ? 'fluss' : t));
        expect(passableFrom(b, b.deploy[0], b.town)).toBe(false);
      }
    }
    expect(rivers).toBeGreaterThan(5);
  });

  it('schräge Schritte kosten anderthalb Bewegungspunkte', () => {
    const s = game();
    const b = battle(s, { inf: 1, kav: 0, art: 0 }, { inf: 1, kav: 0, art: 0 });
    b.field = b.field.map(() => 'offen');
    const u = sideUnits(b, 0)[0];
    u.cell = 5 * b.w + 2;
    sideUnits(b, 1)[0].cell = 5 * b.w + 13;
    for (const [x, r] of reachable(b, u)) {
      if (gridAdjacency(b.w, b.h)[u.cell].includes(x)) expect(r.cost).toBe(isDiagonal(b.w, u.cell, x) ? 1.5 : 1);
      expect(r.cost).toBeLessThanOrEqual(3);
    }
    expect(reachable(b, u).has(8 * b.w + 5)).toBe(false);
    expect(reachable(b, u).has(7 * b.w + 4)).toBe(true);
  });
});

describe('Taktische Schlachten – Regeln', () => {
  it('Bewegung endet nicht auf besetzten oder unpassierbaren Feldern', () => {
    const s = game();
    const b = battle(s, { inf: 6, kav: 2, art: 1 }, { inf: 3, kav: 0, art: 0 });
    for (const u of sideUnits(b, 0)) {
      for (const x of reachable(b, u).keys()) {
        expect(b.units.some((o) => o.cell === x)).toBe(false);
        expect(FIELD[b.field[x]].cost).not.toBe(Infinity);
      }
    }
  });

  it('Artillerie kann nicht in derselben Runde ziehen und feuern', () => {
    const s = game();
    const b = battle(s, { inf: 1, kav: 0, art: 1 }, { inf: 1, kav: 0, art: 0 });
    const art = sideUnits(b, 0).find((u) => u.type === 'art')!;
    const dest = [...reachable(b, art).keys()][0];
    expect(moveUnit(b, art.id, dest)).toBe(true);
    expect(attackTargets(b, art)).toEqual([]);
  });

  it('ein Angriff verursacht Schaden; Gegenschlag nur in Reichweite des Ziels', () => {
    const s = game();
    const b = battle(s, { inf: 1, kav: 0, art: 1 }, { inf: 1, kav: 0, art: 0 });
    // Ziel direkt in Reichweite der Artillerie stellen (3 Felder, außerhalb der Infanteriereichweite)
    const art = sideUnits(b, 0).find((u) => u.type === 'art')!;
    const enemy = sideUnits(b, 1)[0];
    const W = b.w;
    const row = Math.floor(art.cell / W);
    enemy.cell = row * W + (art.cell % W) + 3;
    b.field[enemy.cell] = 'offen';
    const before = enemy.hp;
    expect(attackUnit(b, art.id, enemy.id)).toBe(true);
    const ev = b.events.find((e) => e.kind === 'attack');
    expect(ev && ev.kind === 'attack' && ev.counter).toBe(0);
    const e2 = b.units.find((u) => u.id === enemy.id);
    expect(!e2 || e2.hp < before).toBe(true);
    // Jede Einheit greift nur einmal je Runde an
    expect(attackUnit(b, art.id, enemy.id)).toBe(false);
  });

  it('nur die aktive Seite darf handeln', () => {
    const s = game();
    const b = battle(s, { inf: 2, kav: 0, art: 0 }, { inf: 2, kav: 0, art: 0 });
    const def = sideUnits(b, 1)[0];
    const dest = [...reachable(b, { ...def, mp: 3 }).keys()][0];
    expect(moveUnit(b, def.id, dest)).toBe(false);
    endSideTurn(b);
    expect(b.active).toBe(1);
  });

  it('nach dem Rundenlimit gilt der Angriff als abgebrochen', () => {
    const s = game();
    const b = battle(s, { inf: 1, kav: 0, art: 0 }, { inf: 1, kav: 0, art: 0 });
    for (let k = 0; k < ROUND_LIMIT * 2 && !b.result; k++) endSideTurn(b);
    expect(b.result?.winner).toBe(1);
    expect(battleOutcome(b).attackerWon).toBe(false);
  });

  it('Rückzug beendet die Schlacht zugunsten des Gegners', () => {
    const s = game();
    const b = battle(s, { inf: 4, kav: 0, art: 0 }, { inf: 2, kav: 0, art: 0 });
    withdraw(b, 0);
    expect(b.result?.winner).toBe(1);
    expect(unitCount(battleOutcome(b).attacker)).toBeLessThanOrEqual(4);
  });
});

describe('Taktische Schlachten – KI und Ergebnis', () => {
  it('die KI führt Schlachten zu Ende; Überlegenheit setzt sich durch', () => {
    const s = game();
    let wins = 0;
    for (let k = 0; k < 12; k++) {
      const b = battle(s, { inf: 10, kav: 2, art: 3 }, { inf: 3, kav: 0, art: 1 }, 1, 100 + k);
      autoResolve(b);
      expect(b.result).not.toBeNull();
      expect(b.round).toBeLessThanOrEqual(ROUND_LIMIT);
      const o = battleOutcome(b);
      expect(unitCount(o.attacker)).toBeLessThanOrEqual(15);
      expect(unitCount(o.defender)).toBeLessThanOrEqual(4);
      if (o.attackerWon) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(10);
  });

  it('ein schwacher Angreifer scheitert an einer befestigten Stellung', () => {
    const s = game();
    let wins = 0;
    for (let k = 0; k < 10; k++) {
      const b = battle(s, { inf: 3, kav: 0, art: 0 }, { inf: 4, kav: 0, art: 1 }, 2, 300 + k);
      autoResolve(b);
      if (battleOutcome(b).attackerWon) wins++;
    }
    expect(wins).toBeLessThanOrEqual(1);
  });

  it('das Ergebnis einer taktischen Schlacht wird auf die Karte übertragen', () => {
    const s = game();
    const p = target(s);
    const from = p.neighbors.find((q) => s.provinces[q].owner !== 1)!;
    s.provinces[from].owner = 0;
    s.war[0][1] = true;
    s.war[1][0] = true;
    p.garrison = { inf: 2, kav: 0, art: 0 };
    const a = { owner: 0, from, to: p.id, units: { inf: 8, kav: 2, art: 2 } };
    expect(attackKind(s, a)).toBe('battle');
    const b = createBattle(s, 0, a.units, p.id, 9, 0);
    autoResolve(b);
    const o = battleOutcome(b);
    const report = settleAttack(s, a, new Rng(1), o)!;
    expect(report.tactical).toBe(true);
    expect(report.captured).toBe(o.attackerWon);
    if (o.attackerWon) {
      expect(p.owner).toBe(0);
      expect(p.garrison).toEqual(o.attacker);
    }
  });

  it('räumende Verteidiger ziehen sich in eine Nachbarprovinz zurück', () => {
    const s = game();
    const p = target(s);
    const home = p.neighbors.find((q) => s.provinces[q].owner === 1)!;
    const from = p.neighbors.find((q) => s.provinces[q].owner !== 1)!;
    s.provinces[from].owner = 0;
    s.war[0][1] = true;
    s.war[1][0] = true;
    p.garrison = { inf: 3, kav: 0, art: 0 };
    const before = unitCount(s.provinces[home].garrison);
    const a = { owner: 0, from, to: p.id, units: { inf: 6, kav: 0, art: 0 } };
    const b = createBattle(s, 0, a.units, p.id, 4, 1);
    withdraw(b, 1);
    const o = battleOutcome(b);
    settleAttack(s, a, new Rng(1), o);
    expect(p.owner).toBe(0);
    expect(unitCount(s.provinces[home].garrison)).toBe(before + unitCount(o.defender));
  });
});

describe('Rundenablauf mit Schlachten', () => {
  it('schrittweises Rundenende entspricht endTurn', () => {
    const a = game(17);
    const b = game(17);
    for (let k = 0; k < 6; k++) {
      endTurn(a);
      const tp = beginTurn(b)!;
      expect(nextBattle(b, tp, () => false)).toBeNull();
      completeTurn(b, tp);
    }
    expect(serialize(b)).toEqual(serialize(a));
  });

  it('hält bei Spielerschlachten an, bis sie entschieden sind', () => {
    const s = game(5);
    const me = s.player;
    const p = s.provinces.find((x) => x.owner === me && x.neighbors.some((q) => s.provinces[q].owner === -1))!;
    const q = s.provinces[p.neighbors.find((i) => s.provinces[i].owner === -1)!];
    q.garrison = { inf: 2, kav: 0, art: 0 };
    p.garrison = { inf: 6, kav: 1, art: 1 };
    s.orders.push({ id: s.nextId++, owner: me, from: p.id, to: q.id, units: { inf: 6, kav: 1, art: 1 } });
    const tp = beginTurn(s)!;
    const pending = nextBattle(s, tp, (x) => x.owner === me);
    expect(pending?.to).toBe(q.id);
    // Truppen sind unterwegs, Provinz noch nicht entschieden
    expect(q.owner).toBe(-1);
    const bt = createBattle(s, me, pending!.units, q.id, 77, 0);
    autoResolve(bt);
    const o = battleOutcome(bt);
    // Ergebnis übernehmen und Runde abschließen
    settleNext(s, tp, o);
    completeTurn(s, tp);
    expect(s.battles.some((r) => r.tactical && r.province === q.id)).toBe(true);
    if (o.attackerWon) expect(q.owner).toBe(me);
  });
});
