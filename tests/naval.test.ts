import { emptyUnits, TRANSPORT_CAPACITY, unitCount } from '../src/engine/data';
import { rawProduction, runFinances } from '../src/engine/economy';
import { deserialize, newGame, SAVE_VERSION, serialize } from '../src/engine/game';
import { adjacency } from '../src/engine/hex';
import { capitulate } from '../src/engine/military';
import {
  buildWarship,
  buildWarshipCheck,
  fleetCapacity,
  loadTroops,
  resolveFleets,
  setCourse,
  setLanding,
  unloadTroops,
  zonePath,
} from '../src/engine/naval';
import { Rng } from '../src/engine/rng';
import { endTurn } from '../src/engine/turn';
import type { Fleet, GameState, Units } from '../src/engine/types';
import { homePortStatus, homeZones, isCoastal, tileSeaZones } from '../src/engine/world';

function game(seed = 11): GameState {
  return newGame({ seed, size: 'mittel', nations: 4, playerNation: 0, difficulty: 1, maxTurns: 100 });
}

function richen(s: GameState, n: number): void {
  const nat = s.nations[n];
  nat.treasury = 100000;
  for (const g of Object.keys(nat.stock) as Array<keyof typeof nat.stock>) nat.stock[g] = 100;
}

function fleet(s: GameState, owner: number, zone: number, war: number, trans: number, cargo: Units = emptyUnits()): Fleet {
  const f: Fleet = { id: s.nextId++, owner, zone, ships: { kriegsschiff: war, transporter: trans }, cargo, dest: null, landing: null };
  s.fleets.push(f);
  return f;
}

/** Sorgt dafür, dass eine Nation einen Heimathafen hat (Küstenhauptstadt oder Hafen am Netz). */
function withHomePort(s: GameState, nation: number): number {
  if (homeZones(s, nation).length) return homeZones(s, nation)[0];
  const n = s.nations[nation];
  const own = s.provinces.filter((p) => p.owner === nation).flatMap((p) => p.tiles);
  const coast = own.find((t) => isCoastal(s, t) && tileSeaZones(s, t).length > 0)!;
  s.tiles[coast].structure = 'hafen';
  s.tiles[coast].rail = true;
  // Bahnverbindung zur Hauptstadt: einfache Breitensuche über eigenes Land
  const adj = adjacency(s.width, s.height);
  const prev = new Map<number, number>([[n.capitalTile, -1]]);
  const q = [n.capitalTile];
  for (let k = 0; k < q.length; k++) {
    for (const y of adj[q[k]]) {
      if (prev.has(y) || s.tiles[y].terrain === 'wasser' || s.provinces[s.tiles[y].province]?.owner !== nation) continue;
      prev.set(y, q[k]);
      q.push(y);
    }
  }
  for (let x = coast; x !== -1 && x !== undefined; x = prev.get(x)!) s.tiles[x].rail = true;
  return homeZones(s, nation)[0];
}

describe('Seegebiete', () => {
  it('jedes Meeresfeld am offenen Meer gehört zu genau einem Seegebiet', () => {
    for (const seed of [11, 4711, 777]) {
      const s = game(seed);
      expect(s.seaZones.length).toBeGreaterThanOrEqual(4);
      const counted = new Set<number>();
      for (const z of s.seaZones) for (const t of z.tiles) {
        expect(s.tiles[t].sea).toBe(z.id);
        counted.add(t);
      }
      for (let i = 0; i < s.tiles.length; i++) if (s.tiles[i].sea !== undefined) expect(counted.has(i)).toBe(true);
    }
  });

  it('Nachbarschaften sind symmetrisch und alle Gebiete erreichbar', () => {
    const s = game(4711);
    for (const z of s.seaZones) {
      for (const n of z.neighbors) expect(s.seaZones[n].neighbors).toContain(z.id);
      expect(s.tiles[z.center].sea).toBe(z.id);
    }
    for (const z of s.seaZones.slice(1)) expect(zonePath(s, 0, z.id).length).toBeGreaterThan(0);
  });

  it('Küstenprovinzen grenzen wirklich an das Seegebiet', () => {
    const s = game(777);
    const adj = adjacency(s.width, s.height);
    for (const z of s.seaZones) {
      for (const pid of z.coast) {
        expect(s.provinces[pid].tiles.some((t) => adj[t].some((y) => s.tiles[y].sea === z.id))).toBe(true);
      }
    }
  });

  it('alte Spielstände (Version 2) erhalten Seegebiete', () => {
    const s = game(11);
    const data = JSON.parse(serialize(s));
    data.version = 2;
    delete data.seaZones;
    delete data.fleets;
    delete data.navalBattles;
    for (const t of data.tiles) delete t.sea;
    const loaded = deserialize(JSON.stringify(data));
    expect(loaded.version).toBe(SAVE_VERSION);
    expect(loaded.seaZones.length).toBe(s.seaZones.length);
    expect(loaded.fleets).toEqual([]);
  });
});

describe('Flotten', () => {
  it('Schiffe brauchen einen Heimathafen und laufen dort vom Stapel', () => {
    const s = game(11);
    const me = 0;
    richen(s, me);
    s.fleets = [];
    if (homePortStatus(s, me) === 'none') expect(buildWarshipCheck(s, me, 'kriegsschiff').ok).toBe(false);
    const hz = withHomePort(s, me);
    expect(buildWarship(s, me, 'kriegsschiff').ok).toBe(true);
    expect(buildWarship(s, me, 'transporter').ok).toBe(true);
    const mine = s.fleets.filter((f) => f.owner === me);
    expect(mine.length).toBe(1);
    expect(mine[0].zone).toBe(hz);
    expect(mine[0].ships).toEqual({ kriegsschiff: 1, transporter: 1 });
  });

  it('Flotten fahren je Runde höchstens ihre Reichweite', () => {
    const s = game(4711);
    s.fleets = [];
    const far = s.seaZones.map((z) => z.id).sort((a, b) => zonePath(s, 0, b).length - zonePath(s, 0, a).length)[0];
    const f = fleet(s, 0, 0, 1, 0);
    const path = zonePath(s, 0, far);
    expect(path.length).toBeGreaterThan(2);
    expect(setCourse(s, 0, f.id, far).ok).toBe(true);
    resolveFleets(s, new Rng(1));
    const g = s.fleets.find((x) => x.owner === 0)!;
    expect(g.zone).toBe(path[1]);
    for (let k = 0; k < 10 && g.dest !== null; k++) resolveFleets(s, new Rng(k));
    expect(s.fleets.find((x) => x.owner === 0)!.zone).toBe(far);
  });

  it('Einschiffen beachtet Laderaum und freie Truppen; Ausschiffen setzt sie ab', () => {
    const s = game(4711);
    s.fleets = [];
    const me = 0;
    const p = s.provinces.find((x) => x.owner === me && s.seaZones.some((z) => z.coast.includes(x.id)))!;
    const z = s.seaZones.find((x) => x.coast.includes(p.id))!;
    p.garrison = { inf: 10, kav: 2, art: 2 };
    const f = fleet(s, me, z.id, 0, 2);
    expect(loadTroops(s, me, f.id, p.id).ok).toBe(true);
    expect(unitCount(f.cargo)).toBe(2 * TRANSPORT_CAPACITY);
    expect(unitCount(p.garrison)).toBe(14 - 2 * TRANSPORT_CAPACITY);
    expect(f.cargo.art).toBeGreaterThan(0);
    expect(loadTroops(s, me, f.id, p.id).ok).toBe(false);
    expect(unloadTroops(s, me, f.id, p.id).ok).toBe(true);
    expect(unitCount(p.garrison)).toBe(14);
    expect(unitCount(f.cargo)).toBe(0);
  });

  it('Seeschlacht: die stärkere Flotte versenkt mehr, Transporter verlieren ihre Truppen', () => {
    let attackerLosses = 0;
    let defenderLosses = 0;
    for (let k = 0; k < 10; k++) {
      const s = game(4711);
      s.fleets = [];
      s.war[0][1] = true;
      s.war[1][0] = true;
      const z = s.seaZones[3].id;
      const a = fleet(s, 0, s.seaZones[3].neighbors[0], 5, 0);
      fleet(s, 1, z, 1, 2, { inf: 6, kav: 1, art: 1 });
      setCourse(s, 0, a.id, z);
      resolveFleets(s, new Rng(100 + k));
      const r = s.navalBattles[0];
      expect(r).toBeDefined();
      attackerLosses += r.attackerLost.kriegsschiff;
      defenderLosses += r.defenderLost.kriegsschiff + r.defenderLost.transporter;
      for (const f of s.fleets) expect(unitCount(f.cargo)).toBeLessThanOrEqual(fleetCapacity(f));
    }
    expect(defenderLosses).toBeGreaterThan(attackerLosses * 2);
  });

  it('Blockade: feindliche Kriegsschiffe vor allen Heimathäfen legen den Seehandel still', () => {
    const s = game(11);
    s.fleets = [];
    const me = 0;
    withHomePort(s, me);
    const before = rawProduction(s, me).seaCapacity;
    expect(homePortStatus(s, me)).toBe('open');
    s.war[me][1] = true;
    s.war[1][me] = true;
    const zones = new Set<number>();
    for (const t of s.tiles.map((_, i) => i).filter((i) => s.tiles[i].structure === 'hafen' || i === s.nations[me].capitalTile)) {
      for (const z of tileSeaZones(s, t)) zones.add(z);
    }
    for (const z of zones) fleet(s, 1, z, 2, 0);
    expect(homePortStatus(s, me)).toBe('blockaded');
    expect(rawProduction(s, me).seaCapacity).toBe(0);
    expect(before).toBeGreaterThan(0);
    richen(s, me);
    expect(buildWarshipCheck(s, me, 'kriegsschiff').ok).toBe(false);
    // Eine eigene Kriegsflotte bricht die Blockade
    fleet(s, me, [...zones][0], 1, 0);
    expect(homePortStatus(s, me)).toBe('open');
  });

  it('Landung erobert eine schwach verteidigte Küstenprovinz', () => {
    const s = game(4711);
    s.fleets = [];
    const me = 0;
    s.nations[me].isPlayer = false;
    const target = s.provinces.find((p) => p.owner === -1 && s.seaZones.some((z) => z.coast.includes(p.id)))!;
    const z = s.seaZones.find((x) => x.coast.includes(target.id))!;
    target.garrison = { inf: 1, kav: 0, art: 0 };
    target.fort = 0;
    const f = fleet(s, me, z.id, 1, 2, { inf: 6, kav: 1, art: 1 });
    expect(setLanding(s, me, f.id, target.id).ok).toBe(true);
    // KI-Züge der anderen Nationen ausschalten, damit nur die Landung zählt
    for (const n of s.nations) n.alive = n.id === me || n.alive;
    endTurn(s);
    const report = s.battles.find((b) => b.province === target.id);
    expect(report?.landing).toBe(true);
    expect(target.owner).toBe(me);
  });

  it('gescheiterte Landungen gehen zurück an Bord', () => {
    const s = game(4711);
    s.fleets = [];
    const me = 0;
    const target = s.provinces.find((p) => p.owner === -1 && s.seaZones.some((z) => z.coast.includes(p.id)))!;
    const z = s.seaZones.find((x) => x.coast.includes(target.id))!;
    target.garrison = { inf: 12, kav: 0, art: 2 };
    target.fort = 3;
    const f = fleet(s, me, z.id, 0, 1, { inf: 2, kav: 0, art: 0 });
    setLanding(s, me, f.id, target.id);
    endTurn(s);
    expect(target.owner).toBe(-1);
    const back = s.fleets.find((x) => x.owner === me)!;
    expect(unitCount(back.cargo)).toBeLessThanOrEqual(2);
  });

  it('bei Schulden ohne Landtruppen werden Schiffe abgemustert', () => {
    const s = game(11);
    s.fleets = [];
    const me = 0;
    for (const p of s.provinces) if (p.owner === me) p.garrison = emptyUnits();
    fleet(s, me, 0, 2, 1);
    s.nations[me].treasury = -500;
    runFinances(s, me, new Rng(3));
    const ships = s.fleets.filter((f) => f.owner === me).reduce((a, f) => a + f.ships.kriegsschiff + f.ships.transporter, 0);
    expect(ships).toBe(2);
    expect(s.nations[me].report?.disbanded).toBe(1);
  });

  it('bei der Kapitulation verschwindet die Flotte', () => {
    const s = game(11);
    fleet(s, 1, 0, 2, 1);
    capitulate(s, 1, 0);
    expect(s.fleets.some((f) => f.owner === 1)).toBe(false);
  });

  it('KI-Spiel über 100 Runden mit Seestreitkräften bleibt stimmig', () => {
    const s = newGame({ seed: 4711, size: 'mittel', nations: 5, playerNation: 0, difficulty: 1, maxTurns: 100 });
    s.nations[0].isPlayer = false;
    let maxShips = 0;
    for (let k = 0; k < 100 && !s.gameOver; k++) {
      endTurn(s);
      maxShips = Math.max(maxShips, s.fleets.reduce((a, f) => a + f.ships.kriegsschiff + f.ships.transporter, 0));
      for (const f of s.fleets) {
        expect(f.ships.kriegsschiff).toBeGreaterThanOrEqual(0);
        expect(f.ships.transporter).toBeGreaterThanOrEqual(0);
        expect(f.ships.kriegsschiff + f.ships.transporter).toBeGreaterThan(0);
        expect(unitCount(f.cargo)).toBeLessThanOrEqual(fleetCapacity(f));
        expect(s.nations[f.owner].alive).toBe(true);
        expect(s.seaZones[f.zone]).toBeDefined();
      }
    }
    expect(maxShips).toBeGreaterThan(2);
  });
});
