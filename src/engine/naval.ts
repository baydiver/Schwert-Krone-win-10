/**
 * Seestreitkräfte: Seegebiete, Flotten, Seeschlachten, Blockaden und Landungen.
 */
import { canAfford, missingText, pay } from './actions';
import { emptyShips, emptyUnits, FLEET_SPEED, SHIPS, SHIP_TYPES, TRANSPORT_CAPACITY, unitCount } from './data';
import { adjacency, tileCenter } from './hex';
import { addLog } from './log';
import type { Result } from './diplomacy';
import type { PendingAttack } from './military';
import { canAttack } from './military';
import { Rng } from './rng';
import type { Fleet, GameState, NavalReport, Province, SeaZone, ShipType, Units } from './types';
import {
  availableUnits,
  blockadedZones,
  fleetsOf,
  hasTech,
  homePortStatus,
  homeZones,
  isAtWar,
  nationName,
  shipAttack,
  shipDefense,
  shipName,
} from './world';

const ok = (msg = ''): Result => ({ ok: true, msg });
const fail = (msg: string): Result => ({ ok: false, msg });

// ---------------------------------------------------------------------------
// Seegebiete
// ---------------------------------------------------------------------------

const DIRS = ['Ost', 'Südost', 'Süd', 'Südwest', 'West', 'Nordwest', 'Nord', 'Nordost'];

/**
 * Teilt das offene Meer in Seegebiete auf (deterministisch aus Karte und Startwert)
 * und trägt die Zugehörigkeit in die Wasserfelder ein.
 */
export function generateSeaZones(s: GameState): SeaZone[] {
  const W = s.width;
  const H = s.height;
  const N = W * H;
  const adj = adjacency(W, H);
  const isWater = (i: number) => s.tiles[i].terrain === 'wasser';
  for (const t of s.tiles) delete t.sea;

  // Offenes Meer: Wasser, das mit dem Kartenrand verbunden ist
  const ocean = new Uint8Array(N);
  const queue: number[] = [];
  for (let i = 0; i < N; i++) {
    const col = i % W;
    const row = Math.floor(i / W);
    if ((col === 0 || row === 0 || col === W - 1 || row === H - 1) && isWater(i)) {
      ocean[i] = 1;
      queue.push(i);
    }
  }
  for (let k = 0; k < queue.length; k++) {
    for (const y of adj[queue[k]]) {
      if (!ocean[y] && isWater(y)) {
        ocean[y] = 1;
        queue.push(y);
      }
    }
  }
  const oceanTiles = queue;
  if (!oceanTiles.length) return [];

  // Gleichmäßig verteilte Keime (Farthest Point Sampling über Wasserwege)
  const K = Math.max(4, Math.min(40, Math.round(oceanTiles.length / 40)));
  const rng = new Rng(s.settings.seed ^ 0x51ed27);
  const coastalWater = oceanTiles.filter((i) => adj[i].some((y) => !isWater(y)));
  const first = (coastalWater.length ? coastalWater : oceanTiles)[rng.int((coastalWater.length || oceanTiles.length))];
  const seeds = [first];
  const dist = new Int32Array(N).fill(1 << 29);
  const relax = (seed: number) => {
    const q = [seed];
    dist[seed] = 0;
    for (let k = 0; k < q.length; k++) {
      const x = q[k];
      for (const y of adj[x]) {
        if (!ocean[y] || dist[y] <= dist[x] + 1) continue;
        dist[y] = dist[x] + 1;
        q.push(y);
      }
    }
  };
  relax(first);
  while (seeds.length < K) {
    let best = -1;
    let bd = -1;
    for (const i of oceanTiles) {
      // Küstennahe Felder leicht bevorzugen, damit jede Küste ein eigenes Gebiet bekommt
      const bonus = adj[i].some((y) => !isWater(y)) ? 1 : 0;
      const d = dist[i] + bonus;
      if (d > bd) {
        bd = d;
        best = i;
      }
    }
    if (best < 0 || dist[best] < 3) break;
    seeds.push(best);
    relax(best);
  }

  // Zuordnung: Mehrquellen-Breitensuche
  const zoneOf = new Int32Array(N).fill(-1);
  const q2: number[] = [];
  seeds.forEach((x, z) => {
    zoneOf[x] = z;
    q2.push(x);
  });
  for (let k = 0; k < q2.length; k++) {
    const x = q2[k];
    for (const y of adj[x]) {
      if (!ocean[y] || zoneOf[y] >= 0) continue;
      zoneOf[y] = zoneOf[x];
      q2.push(y);
    }
  }

  // Sehr kleine Gebiete mit einem Nachbarn verschmelzen
  const countZones = () => {
    const c = new Map<number, number>();
    for (const i of oceanTiles) c.set(zoneOf[i], (c.get(zoneOf[i]) ?? 0) + 1);
    return c;
  };
  let sizes = countZones();
  for (const [z, n] of [...sizes]) {
    if (n >= 8) continue;
    const nb = new Map<number, number>();
    for (const i of oceanTiles) {
      if (zoneOf[i] !== z) continue;
      for (const y of adj[i]) if (ocean[y] && zoneOf[y] !== z) nb.set(zoneOf[y], (nb.get(zoneOf[y]) ?? 0) + 1);
    }
    let target = -1;
    let tb = -1;
    for (const [o, c] of nb) if (c > tb) (tb = c), (target = o);
    if (target >= 0) for (const i of oceanTiles) if (zoneOf[i] === z) zoneOf[i] = target;
  }
  sizes = countZones();
  const ids = [...sizes.keys()].sort((a, b) => a - b);
  const remap = new Map(ids.map((z, k) => [z, k]));

  const zones: SeaZone[] = ids.map((_, k) => ({ id: k, name: '', tiles: [], center: -1, neighbors: [], coast: [] }));
  for (const i of oceanTiles) {
    const z = remap.get(zoneOf[i])!;
    zones[z].tiles.push(i);
    s.tiles[i].sea = z;
  }
  for (const zone of zones) {
    const nb = new Set<number>();
    const coast = new Map<number, number>();
    let sx = 0;
    let sy = 0;
    for (const i of zone.tiles) {
      const [x, y] = tileCenter(i % W, Math.floor(i / W), 1);
      sx += x;
      sy += y;
      for (const y2 of adj[i]) {
        const z2 = s.tiles[y2].sea;
        if (z2 !== undefined && z2 !== zone.id) nb.add(z2);
        const p = s.tiles[y2].province;
        if (s.tiles[y2].terrain !== 'wasser' && p >= 0) coast.set(p, (coast.get(p) ?? 0) + 1);
      }
    }
    zone.neighbors = [...nb].sort((a, b) => a - b);
    zone.coast = [...coast.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([p]) => p);
    const cx = sx / zone.tiles.length;
    const cy = sy / zone.tiles.length;
    // Mittelpunkt: nahe am Schwerpunkt, nicht am Kartenrand, möglichst küstennah
    let best = zone.tiles[0];
    let bs = Infinity;
    for (const i of zone.tiles) {
      const col = i % W;
      const row = Math.floor(i / W);
      const [x, y] = tileCenter(col, row, 1);
      const edge = col <= 0 || row <= 0 || col >= W - 1 || row >= H - 1 ? 30 : 0;
      const coastal = adj[i].some((y2) => !isWater(y2)) ? -1.5 : 0;
      const v = (x - cx) ** 2 + (y - cy) ** 2 + edge + coastal;
      if (v < bs) {
        bs = v;
        best = i;
      }
    }
    zone.center = best;
  }
  nameZones(s, zones);
  return zones;
}

function nameZones(s: GameState, zones: SeaZone[]): void {
  const used = new Map<string, number>();
  const [mx, my] = tileCenter(s.width / 2, s.height / 2, 1);
  for (const z of zones) {
    let name: string;
    if (z.coast.length) {
      const p = s.provinces[z.coast[0]];
      name = z.id % 2 === 0 ? `Bucht von ${p.name}` : `See vor ${p.name}`;
    } else {
      const [x, y] = tileCenter(z.center % s.width, Math.floor(z.center / s.width), 1);
      const ang = Math.atan2(y - my, x - mx);
      const k = ((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8;
      name = `${DIRS[k]}meer`;
    }
    const n = used.get(name) ?? 0;
    used.set(name, n + 1);
    z.name = n === 0 ? name : `${name} ${['', 'II', 'III', 'IV', 'V', 'VI'][n] ?? n + 1}`;
  }
}

/** Kürzester Weg zwischen zwei Seegebieten (ohne Start, mit Ziel). */
export function zonePath(s: GameState, from: number, to: number): number[] {
  if (from === to) return [];
  const prev = new Map<number, number>([[from, -1]]);
  const q = [from];
  for (let k = 0; k < q.length; k++) {
    const z = q[k];
    if (z === to) break;
    for (const n of s.seaZones[z].neighbors) {
      if (prev.has(n)) continue;
      prev.set(n, z);
      q.push(n);
    }
  }
  if (!prev.has(to)) return [];
  const path: number[] = [];
  for (let z = to; z !== from; z = prev.get(z)!) path.push(z);
  return path.reverse();
}

/** Seegebiete an der Küste einer Provinz. */
export function provinceZones(s: GameState, province: number): number[] {
  return s.seaZones.filter((z) => z.coast.includes(province)).map((z) => z.id);
}

export function fleetSpeed(s: GameState, f: Fleet): number {
  return FLEET_SPEED + (hasTech(s.nations[f.owner], 'dampfschiff') ? 1 : 0);
}

export function fleetCapacity(f: Fleet): number {
  return f.ships.transporter * TRANSPORT_CAPACITY;
}

export function shipCount(f: Fleet): number {
  return f.ships.kriegsschiff + f.ships.transporter;
}

export function findFleet(s: GameState, id: number): Fleet | undefined {
  return s.fleets.find((f) => f.id === id);
}

export function fleetsIn(s: GameState, zone: number): Fleet[] {
  return s.fleets.filter((f) => f.zone === zone);
}

export function shipCost(t: ShipType) {
  return { goods: SHIPS[t].cost, money: SHIPS[t].money };
}

// ---------------------------------------------------------------------------
// Aktionen
// ---------------------------------------------------------------------------

export function buildWarshipCheck(s: GameState, nation: number, t: ShipType): Result {
  const n = s.nations[nation];
  const status = homePortStatus(s, nation);
  if (status === 'none') return fail('Kriegsschiffe und Transporter brauchen eine Küstenhauptstadt oder einen Hafen am Schienennetz.');
  if (status === 'blockaded') return fail('Alle Heimathäfen sind blockiert.');
  if (!homeZones(s, nation).length) return fail('Kein Heimathafen liegt am offenen Meer. Pioniere bauen Häfen an der Küste.');
  const c = shipCost(t);
  if (!canAfford(n, c)) return fail(missingText(n, c));
  return ok();
}

function newFleet(s: GameState, owner: number, zone: number): Fleet {
  const f: Fleet = { id: s.nextId++, owner, zone, ships: emptyShips(), cargo: emptyUnits(), dest: null, landing: null };
  s.fleets.push(f);
  return f;
}

/** Flotte ohne Auftrag in einem Seegebiet (zum Zusammenlegen). */
function idleFleetAt(s: GameState, owner: number, zone: number): Fleet | undefined {
  return s.fleets.find((f) => f.owner === owner && f.zone === zone && f.dest === null && f.landing === null);
}

export function buildWarship(s: GameState, nation: number, t: ShipType): Result {
  const check = buildWarshipCheck(s, nation, t);
  if (!check.ok) return check;
  const n = s.nations[nation];
  pay(n, shipCost(t));
  const zone = homeZones(s, nation)[0];
  const f = idleFleetAt(s, nation, zone) ?? newFleet(s, nation, zone);
  f.ships[t]++;
  return ok(`${shipName(n, t)} läuft in der ${s.seaZones[zone].name} vom Stapel.`);
}

export function setCourse(s: GameState, nation: number, fleetId: number, dest: number | null): Result {
  const f = findFleet(s, fleetId);
  if (!f || f.owner !== nation) return fail('Flotte nicht gefunden.');
  if (dest === null || dest === f.zone) {
    f.dest = null;
    return ok('Die Flotte bleibt auf Position.');
  }
  if (!s.seaZones[dest]) return fail('Unbekanntes Seegebiet.');
  if (!zonePath(s, f.zone, dest).length) return fail('Dieses Seegebiet ist nicht erreichbar.');
  f.dest = dest;
  // Eine Landung gilt nur, wenn das Ziel an der neuen Route liegt
  if (f.landing !== null && !s.seaZones[dest].coast.includes(f.landing)) f.landing = null;
  const turns = Math.ceil(zonePath(s, f.zone, dest).length / fleetSpeed(s, f));
  return ok(`Kurs auf ${s.seaZones[dest].name} (${turns} ${turns === 1 ? 'Runde' : 'Runden'}).`);
}

/** Provinzen, in denen die Flotte nach Ankunft landen könnte. */
export function landingTargets(s: GameState, f: Fleet): Province[] {
  const zone = s.seaZones[f.dest ?? f.zone];
  return zone.coast.map((p) => s.provinces[p]).filter((p) => p.owner !== f.owner && canAttack(s, f.owner, p.id));
}

export function setLanding(s: GameState, nation: number, fleetId: number, province: number | null): Result {
  const f = findFleet(s, fleetId);
  if (!f || f.owner !== nation) return fail('Flotte nicht gefunden.');
  if (province === null) {
    f.landing = null;
    return ok('Landung abgesagt.');
  }
  if (unitCount(f.cargo) === 0) return fail('Die Flotte hat keine Truppen an Bord.');
  if (!landingTargets(s, f).some((p) => p.id === province)) return fail('Dort ist keine Landung möglich.');
  f.landing = province;
  return ok(`Landung in ${s.provinces[province].name} befohlen.`);
}

/** Eigene Küstenprovinzen am Standort der Flotte. */
export function ownCoast(s: GameState, f: Fleet): Province[] {
  return s.seaZones[f.zone].coast.map((p) => s.provinces[p]).filter((p) => p.owner === f.owner);
}

export function loadCheck(s: GameState, nation: number, fleetId: number, province: number): Result {
  const f = findFleet(s, fleetId);
  if (!f || f.owner !== nation) return fail('Flotte nicht gefunden.');
  if (!f.ships.transporter) return fail('Die Flotte hat keine Transporter.');
  if (!ownCoast(s, f).some((p) => p.id === province)) return fail('Die Provinz liegt nicht an diesem Seegebiet.');
  const free = fleetCapacity(f) - unitCount(f.cargo);
  if (free <= 0) return fail('Die Transporter sind voll.');
  if (unitCount(availableUnits(s, province)) === 0) return fail('Dort stehen keine freien Truppen.');
  return ok();
}

/** Schifft Truppen ein; ohne Angabe so viele wie möglich, gemischt nach Gattungen. */
export function loadTroops(s: GameState, nation: number, fleetId: number, province: number, wanted?: Units): Result {
  const check = loadCheck(s, nation, fleetId, province);
  if (!check.ok) return check;
  const f = findFleet(s, fleetId)!;
  const p = s.provinces[province];
  const avail = availableUnits(s, province);
  const want: Units = wanted ? { inf: Math.min(wanted.inf, avail.inf), kav: Math.min(wanted.kav, avail.kav), art: Math.min(wanted.art, avail.art) } : avail;
  let free = fleetCapacity(f) - unitCount(f.cargo);
  let moved = 0;
  let progress = true;
  while (free > 0 && progress) {
    progress = false;
    for (const t of ['inf', 'art', 'kav'] as const) {
      if (free > 0 && want[t] > 0) {
        want[t]--;
        p.garrison[t]--;
        f.cargo[t]++;
        free--;
        moved++;
        progress = true;
      }
    }
  }
  return ok(`${moved} ${moved === 1 ? 'Einheit' : 'Einheiten'} in ${p.name} eingeschifft.`);
}

export function unloadTroops(s: GameState, nation: number, fleetId: number, province: number): Result {
  const f = findFleet(s, fleetId);
  if (!f || f.owner !== nation) return fail('Flotte nicht gefunden.');
  if (!unitCount(f.cargo)) return fail('Keine Truppen an Bord.');
  if (!ownCoast(s, f).some((p) => p.id === province)) return fail('Die Provinz liegt nicht an diesem Seegebiet.');
  const p = s.provinces[province];
  const n = unitCount(f.cargo);
  p.garrison.inf += f.cargo.inf;
  p.garrison.kav += f.cargo.kav;
  p.garrison.art += f.cargo.art;
  f.cargo = emptyUnits();
  if (f.landing !== null) f.landing = null;
  return ok(`${n} ${n === 1 ? 'Einheit' : 'Einheiten'} in ${p.name} ausgeschifft.`);
}

// ---------------------------------------------------------------------------
// Rundenende
// ---------------------------------------------------------------------------

function sumShips(list: Fleet[]): Record<ShipType, number> {
  const r = emptyShips();
  for (const f of list) for (const t of SHIP_TYPES) r[t] += f.ships[t];
  return r;
}

function sideAttack(s: GameState, owner: number, list: Fleet[]): number {
  const n = s.nations[owner];
  let a = 0;
  for (const f of list) for (const t of SHIP_TYPES) a += f.ships[t] * shipAttack(n, t);
  return a;
}

function sideDefense(s: GameState, owner: number, list: Fleet[]): number {
  const n = s.nations[owner];
  let d = 0;
  let c = 0;
  for (const f of list) {
    for (const t of SHIP_TYPES) {
      d += f.ships[t] * shipDefense(n, t);
      c += f.ships[t];
    }
  }
  return c ? d / c : 1;
}

/** Versenkt Schiffe einer Seite; Transporter werden von Kriegsschiffen gedeckt. */
function sinkShips(list: Fleet[], hits: number, rng: Rng, lost: Record<ShipType, number>): number {
  let troopsLost = 0;
  let kills = Math.floor(hits) + (rng.next() < hits - Math.floor(hits) ? 1 : 0);
  while (kills > 0) {
    const war = list.reduce((a, f) => a + f.ships.kriegsschiff, 0);
    const trans = list.reduce((a, f) => a + f.ships.transporter, 0);
    if (war + trans === 0) break;
    const wTrans = war > 0 ? 0.6 : 1;
    const r = rng.next() * (war + trans * wTrans);
    const type: ShipType = r < war ? 'kriegsschiff' : 'transporter';
    const cand = list.filter((f) => f.ships[type] > 0);
    const f = cand[rng.int(cand.length)];
    f.ships[type]--;
    lost[type]++;
    if (type === 'transporter') {
      // Truppen, die nicht mehr in die übrigen Transporter passen, gehen unter
      let over = unitCount(f.cargo) - fleetCapacity(f);
      while (over > 0) {
        const t = f.cargo.inf > 0 ? 'inf' : f.cargo.kav > 0 ? 'kav' : 'art';
        f.cargo[t]--;
        over--;
        troopsLost++;
      }
    }
    kills--;
  }
  return troopsLost;
}

function navalBattle(s: GameState, zone: number, a: number, b: number, rng: Rng): NavalReport {
  const A = s.fleets.filter((f) => f.zone === zone && f.owner === a);
  const B = s.fleets.filter((f) => f.zone === zone && f.owner === b);
  const report: NavalReport = {
    turn: s.turn,
    zone,
    zoneName: s.seaZones[zone].name,
    attacker: a,
    defender: b,
    attackerBefore: sumShips(A),
    defenderBefore: sumShips(B),
    attackerLost: emptyShips(),
    defenderLost: emptyShips(),
    troopsLost: 0,
  };
  for (let round = 0; round < 3; round++) {
    const sa = sumShips(A);
    const sb = sumShips(B);
    if (sa.kriegsschiff + sa.transporter === 0 || sb.kriegsschiff + sb.transporter === 0) break;
    if (sa.kriegsschiff === 0 && sb.kriegsschiff === 0) break;
    const aP = sideAttack(s, a, A) * rng.range(0.75, 1.25);
    const bP = sideAttack(s, b, B) * rng.range(0.75, 1.25);
    const dA = sideDefense(s, a, A);
    const dB = sideDefense(s, b, B);
    report.troopsLost += sinkShips(B, aP / (2.5 * dB), rng, report.defenderLost);
    report.troopsLost += sinkShips(A, bP / (2.5 * dA), rng, report.attackerLost);
  }
  return report;
}

/** Nächstgelegenes eigenes Heimatgebiet (für den Rückzug). */
function retreatZone(s: GameState, f: Fleet): number {
  const homes = homeZones(s, f.owner);
  let best = f.zone;
  let bl = Infinity;
  for (const z of homes) {
    const l = z === f.zone ? 0 : zonePath(s, f.zone, z).length || Infinity;
    if (l < bl) {
      bl = l;
      best = z;
    }
  }
  return best;
}

function mergeFleets(s: GameState): void {
  const out: Fleet[] = [];
  for (const f of s.fleets) {
    if (shipCount(f) === 0) continue;
    if (!s.nations[f.owner]?.alive) continue;
    const idle = f.dest === null && f.landing === null;
    const host = idle ? out.find((o) => o.owner === f.owner && o.zone === f.zone && o.dest === null && o.landing === null) : undefined;
    if (host) {
      for (const t of SHIP_TYPES) host.ships[t] += f.ships[t];
      host.cargo.inf += f.cargo.inf;
      host.cargo.kav += f.cargo.kav;
      host.cargo.art += f.cargo.art;
    } else {
      out.push(f);
    }
  }
  s.fleets = out;
}

/**
 * Flottenbewegungen, Seeschlachten und Landungen am Rundenende.
 * Gibt die Landungen als Angriffe zurück (sie werden wie Landangriffe ausgetragen).
 */
export function resolveFleets(s: GameState, rng: Rng): PendingAttack[] {
  s.navalBattles = [];
  if (!s.fleets.length) return [];
  // 1. Bewegung
  const arrived = new Map<number, number>();
  for (const f of s.fleets) {
    if (f.dest === null) continue;
    const path = zonePath(s, f.zone, f.dest);
    if (!path.length) {
      f.dest = null;
      continue;
    }
    const steps = Math.min(path.length, fleetSpeed(s, f));
    f.zone = path[steps - 1];
    arrived.set(f.id, s.turn);
    if (f.zone === f.dest) f.dest = null;
  }
  // 2. Seeschlachten
  for (const zone of s.seaZones) {
    let guard = 0;
    while (guard++ < 6) {
      const here = s.fleets.filter((f) => f.zone === zone.id && shipCount(f) > 0);
      const owners = [...new Set(here.map((f) => f.owner))];
      let pair: [number, number] | null = null;
      for (let i = 0; i < owners.length && !pair; i++) {
        for (let j = i + 1; j < owners.length && !pair; j++) {
          const a = owners[i];
          const b = owners[j];
          if (!isAtWar(s, a, b)) continue;
          const wa = here.some((f) => f.owner === a && f.ships.kriegsschiff > 0);
          const wb = here.some((f) => f.owner === b && f.ships.kriegsschiff > 0);
          if (!wa && !wb) continue;
          // Angreifer ist, wer in dieses Gebiet eingelaufen ist
          const aMoved = here.some((f) => f.owner === a && arrived.has(f.id));
          pair = aMoved ? [a, b] : [b, a];
        }
      }
      if (!pair) break;
      const [a, b] = pair;
      const r = navalBattle(s, zone.id, a, b, rng);
      s.navalBattles.push(r);
      const lostA = r.attackerLost.kriegsschiff + r.attackerLost.transporter;
      const lostB = r.defenderLost.kriegsschiff + r.defenderLost.transporter;
      addLog(
        s,
        'battle',
        `Seeschlacht in der ${zone.name}: ${nationName(s, a)} gegen ${nationName(s, b)} – versenkt ${lostA} zu ${lostB} Schiffe${r.troopsLost ? `, ${r.troopsLost} Einheiten ertrunken` : ''}.`,
        [a, b],
      );
      // Unterlegene Seite (ohne Kriegsschiffe) zieht sich zurück
      for (const side of [a, b]) {
        const mine = s.fleets.filter((f) => f.zone === zone.id && f.owner === side && shipCount(f) > 0);
        const other = side === a ? b : a;
        const theirWar = s.fleets.some((f) => f.zone === zone.id && f.owner === other && f.ships.kriegsschiff > 0);
        const myWar = mine.some((f) => f.ships.kriegsschiff > 0);
        if (!myWar && theirWar) {
          for (const f of mine) {
            f.zone = retreatZone(s, f);
            f.dest = null;
            f.landing = null;
          }
        }
      }
      s.fleets = s.fleets.filter((f) => shipCount(f) > 0);
      if (lostA + lostB === 0) break;
    }
  }
  // 3. Landungen und Ausschiffen
  const landings: PendingAttack[] = [];
  for (const f of s.fleets) {
    if (f.landing === null || f.dest !== null) continue;
    const target = s.provinces[f.landing];
    if (!s.seaZones[f.zone].coast.includes(target.id) || unitCount(f.cargo) === 0) {
      if (unitCount(f.cargo) === 0) f.landing = null;
      continue;
    }
    if (target.owner === f.owner) {
      target.garrison.inf += f.cargo.inf;
      target.garrison.kav += f.cargo.kav;
      target.garrison.art += f.cargo.art;
    } else if (canAttack(s, f.owner, target.id)) {
      landings.push({ owner: f.owner, from: -1, to: target.id, units: { ...f.cargo }, fleet: f.id });
    } else {
      f.landing = null;
      continue;
    }
    f.cargo = emptyUnits();
    f.landing = null;
  }
  mergeFleets(s);
  // 4. Blockaden melden
  for (const n of s.nations) {
    if (!n.alive) continue;
    const blocked = homePortStatus(s, n.id) === 'blockaded';
    if (blocked && !n.blockaded) addLog(s, 'war', `Die Häfen von ${n.name} sind blockiert: kein Seehandel und keine Verschiffung.`, [n.id]);
    else if (!blocked && n.blockaded) addLog(s, 'war', `Die Blockade der Häfen von ${n.name} ist gebrochen.`, [n.id]);
    n.blockaded = blocked;
  }
  return landings;
}

/** Truppen, die von einer Landung zurück an Bord gehen. */
export function reembark(s: GameState, fleetId: number, units: Units): void {
  const f = findFleet(s, fleetId);
  if (!f) return;
  const room = Math.max(0, fleetCapacity(f) - unitCount(f.cargo));
  let left = room;
  for (const t of ['art', 'kav', 'inf'] as const) {
    const n = Math.min(units[t], left);
    f.cargo[t] += n;
    left -= n;
  }
}

/** Blockierte Seegebiete einer Nation (für Anzeige). */
export function blockadeInfo(s: GameState, nation: number): Set<number> {
  return blockadedZones(s, nation);
}

export { fleetsOf };
