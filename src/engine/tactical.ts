/**
 * Taktische Schlachten: rundenbasierter Kampf auf einem eigenen Schlachtfeld
 * mit geraden Reihen und Bewegung in acht Richtungen.
 *
 * Das Schlachtfeld entsteht aus dem Gelände der umkämpften Provinz (Wälder, Anhöhen,
 * Felsen, Sümpfe, Flüsse mit Furten und Brücken, Küste, Ortschaft, Schanzen je
 * Festungsstufe). Die Logik ist vollständig deterministisch (eigener Zufallszustand),
 * damit Schlachten reproduzierbar und testbar sind.
 */
import { emptyUnits, TERRAINS, UNIT_TYPES } from './data';
import { DIAGONAL, gridAdjacency, gridDistance, isDiagonal } from './grid';
import { Rng } from './rng';
import type { GameState, Nation, TerrainId, UnitType, Units } from './types';
import { hasTech, isCoastal, supplyFactor, unitAttack, unitDefense, unitName } from './world';

export const FIELD_W = 15;
export const FIELD_H = 11;
/** Nach so vielen Runden bricht der Angreifer ab. */
export const ROUND_LIMIT = 12;
/** Höchstzahl gleichzeitig eingesetzter Einheiten je Seite; der Rest steht in Reserve. */
export const MAX_ON_FIELD = 18;
export const MAX_HP = 10;
/** Grundschaden je Angriff */
const K = 2.6;

export type FieldTerrain =
  | 'offen'
  | 'acker'
  | 'wald'
  | 'huegel'
  | 'fels'
  | 'sumpf'
  | 'fluss'
  | 'furt'
  | 'bruecke'
  | 'stadt'
  | 'schanze'
  | 'wasser';

export interface FieldDef {
  name: string;
  /** Bewegungskosten (Infinity = unpassierbar) */
  cost: number;
  /** Deckung: teilt den erlittenen Schaden */
  cover: number;
}

export const FIELD: Record<FieldTerrain, FieldDef> = {
  offen: { name: 'Offenes Gelände', cost: 1, cover: 1 },
  acker: { name: 'Felder', cost: 1, cover: 1 },
  wald: { name: 'Wald', cost: 2, cover: 1.35 },
  huegel: { name: 'Anhöhe', cost: 2, cover: 1.25 },
  fels: { name: 'Felsen', cost: Infinity, cover: 1 },
  sumpf: { name: 'Sumpf', cost: 3, cover: 1.1 },
  fluss: { name: 'Fluss', cost: Infinity, cover: 1 },
  furt: { name: 'Furt', cost: 3, cover: 0.85 },
  bruecke: { name: 'Brücke', cost: 1, cover: 0.9 },
  stadt: { name: 'Ortschaft', cost: 1, cover: 1.5 },
  schanze: { name: 'Schanze', cost: 1, cover: 1.7 },
  wasser: { name: 'Gewässer', cost: Infinity, cover: 1 },
};

export interface TacticalProfile {
  /** Bewegungspunkte je Runde */
  mp: number;
  /** Grundreichweite (1 = nur Nahkampf) */
  range: number;
}

export const TACTICS: Record<UnitType, TacticalProfile> = {
  inf: { mp: 3, range: 2 },
  kav: { mp: 5, range: 1 },
  art: { mp: 2, range: 4 },
};

/** Gewichtung für die KI: Wie wertvoll ist eine Einheit? */
const VALUE: Record<UnitType, number> = { inf: 1, kav: 1.3, art: 1.6 };

export type Side = 0 | 1;

export interface BattleUnit {
  id: number;
  side: Side;
  type: UnitType;
  cell: number;
  hp: number;
  mp: number;
  moved: boolean;
  acted: boolean;
}

export interface BattleSide {
  nation: number;
  name: string;
  color: string;
  human: boolean;
  attack: Record<UnitType, number>;
  defense: Record<UnitType, number>;
  range: Record<UnitType, number>;
  names: Record<UnitType, string>;
  start: Units;
  reserve: Units;
  lost: Units;
  withdrawn: boolean;
}

export type BattleEvent =
  | { kind: 'turn'; side: Side; round: number }
  | { kind: 'enter'; unit: number; cell: number; side: Side; type: UnitType }
  | { kind: 'move'; unit: number; path: number[] }
  | {
      kind: 'attack';
      unit: number;
      target: number;
      melee: boolean;
      damage: number;
      counter: number;
      targetHp: number;
      unitHp: number;
    }
  | { kind: 'withdraw'; side: Side; captured: number[] };

export interface BattleResult {
  winner: Side;
  reason: string;
}

export interface TacticalBattle {
  province: number;
  /** Landung von See aus */
  landing: boolean;
  provinceName: string;
  terrainName: string;
  w: number;
  h: number;
  field: FieldTerrain[];
  town: number;
  deploy: [number[], number[]];
  fort: number;
  sides: [BattleSide, BattleSide];
  units: BattleUnit[];
  round: number;
  active: Side;
  rngState: number;
  nextId: number;
  log: string[];
  /** Ereignisse für die Darstellung; die Oberfläche leert die Liste. */
  events: BattleEvent[];
  result: BattleResult | null;
}

/** Ergebnis einer Schlacht für die strategische Ebene. */
export interface BattleOutcome {
  attacker: Units;
  defender: Units;
  defenderRetreated: boolean;
  attackerWon: boolean;
  rounds: number;
}

// ---------------------------------------------------------------------------
// Aufbau
// ---------------------------------------------------------------------------

const MILITIA_COLOR = '#8a8170';

function makeSide(s: GameState, nation: number, units: Units, human: boolean): BattleSide {
  const n: Nation | null = nation >= 0 ? s.nations[nation] : null;
  const sf = supplyFactor(n);
  const attack = {} as Record<UnitType, number>;
  const defense = {} as Record<UnitType, number>;
  const range = {} as Record<UnitType, number>;
  const names = {} as Record<UnitType, string>;
  for (const t of UNIT_TYPES) {
    attack[t] = unitAttack(n, t) * sf;
    defense[t] = unitDefense(n, t) * sf;
    range[t] = TACTICS[t].range;
    names[t] = n ? unitName(n, t) : t === 'inf' ? 'Landwehr' : unitName(null, t);
  }
  if (n && hasTech(n, 'geschuetze')) range.art += 1;
  return {
    nation,
    name: n ? n.name : 'Landwehr',
    color: n ? n.color : MILITIA_COLOR,
    human,
    attack,
    defense,
    range,
    names,
    start: { ...units },
    reserve: { ...units },
    lost: emptyUnits(),
    withdrawn: false,
  };
}

interface GeneratedField {
  field: FieldTerrain[];
  town: number;
  deploy: [number[], number[]];
}

function passable(t: FieldTerrain): boolean {
  return FIELD[t].cost !== Infinity;
}

function generateField(s: GameState, province: number, rng: Rng, landing = false): GeneratedField {
  const W = FIELD_W;
  const H = FIELD_H;
  const N = W * H;
  const adj = gridAdjacency(W, H);
  const p = s.provinces[province];
  const counts: Partial<Record<TerrainId, number>> = {};
  let land = 0;
  let river = false;
  let coast = false;
  for (const t of p.tiles) {
    const tile = s.tiles[t];
    if (tile.terrain === 'wasser') continue;
    counts[tile.terrain] = (counts[tile.terrain] ?? 0) + 1;
    land++;
    if (tile.river) river = true;
    if (isCoastal(s, t)) coast = true;
  }
  const share = (k: TerrainId) => (counts[k] ?? 0) / Math.max(1, land);
  const field: FieldTerrain[] = new Array(N).fill('offen');
  const mid = H >> 1;
  const townCol = W - 4;
  const town = mid * W + townCol;

  const blob = (kind: FieldTerrain, count: number, minSize: number, maxSize: number, colMin = 0, colMax = W - 1) => {
    for (let c = 0; c < count; c++) {
      const col = colMin + rng.int(colMax - colMin + 1);
      const row = rng.int(H);
      let frontier = [row * W + col];
      const size = minSize + rng.int(maxSize - minSize + 1);
      let placed = 0;
      while (frontier.length && placed < size) {
        const k = rng.int(frontier.length);
        const x = frontier[k];
        frontier.splice(k, 1);
        if (field[x] !== 'offen' && field[x] !== 'acker') continue;
        field[x] = kind;
        placed++;
        frontier = frontier.concat(adj[x].filter((y) => !isDiagonal(W, x, y) && (field[y] === 'offen' || field[y] === 'acker')));
      }
    }
  };

  blob('acker', Math.round(share('acker') * 7 + share('weide') * 2 + rng.int(2)), 3, 6);
  blob('wald', Math.round(share('wald') * 12 + 1 + rng.int(2)), 2, 6);
  blob('huegel', Math.round(share('huegel') * 9 + share('gebirge') * 5 + rng.int(2)), 2, 5);
  blob('fels', Math.round(share('gebirge') * 7), 1, 3, 2, W - 3);
  blob('sumpf', Math.round(share('sumpf') * 10), 2, 5);

  // Landung: Die Angreifer kommen über den Strand am oberen Rand
  if (landing) {
    for (let c = 0; c < W; c++) field[c] = 'wasser';
  } else if (coast && rng.chance(0.65)) {
    // Küste am oberen oder unteren Rand
    const top = rng.chance(0.5);
    const edge = top ? 0 : H - 1;
    const inner = top ? 1 : H - 2;
    for (let c = 0; c < W; c++) field[edge * W + c] = 'wasser';
    const from = rng.int(W);
    const len = 3 + rng.int(5);
    for (let c = from; c < Math.min(W, from + len); c++) field[inner * W + c] = 'wasser';
  }

  // Fluss von oben nach unten mit Brücke und Furten
  if (river) {
    let col = 5 + rng.int(4);
    // Je Reihe ein Feld; verschiebt sich der Lauf seitlich, zwei – so bleibt er geschlossen
    // und lässt sich nur über Brücke und Furten queren.
    const rows: number[][] = [];
    for (let row = 0; row < H; row++) {
      const cells = [row * W + col];
      const next = Math.max(4, Math.min(9, col + (row < H - 1 && rng.chance(0.55) ? (rng.chance(0.5) ? 1 : -1) : 0)));
      if (next !== col) cells.push(row * W + next);
      col = next;
      rows.push(cells);
    }
    for (const cells of rows) for (const x of cells) field[x] = 'fluss';
    const cross = (row: number, kind: 'bruecke' | 'furt') => {
      // Keine Furt in der Mündung: dort ist ringsum offenes Wasser
      const c = rows[row].map((x) => x % W);
      if (field[row * W + Math.min(...c) - 1] === 'wasser' || field[row * W + Math.max(...c) + 1] === 'wasser') return;
      for (const x of rows[row]) if (field[x] === 'fluss') field[x] = kind;
    };
    cross(mid - 1 + rng.int(3), 'bruecke');
    const fords = 1 + rng.int(2);
    for (let k = 0; k < fords; k++) cross(rng.chance(0.5) ? 1 + rng.int(3) : H - 2 - rng.int(3), 'furt');
  }

  // Ortschaft
  const isCapital = p.owner >= 0 && s.nations[p.owner].capital === province;
  field[town] = 'stadt';
  const townExtra = adj[town].filter((x) => passable(field[x]) || field[x] === 'fels');
  rng.shuffle(townExtra);
  for (const x of townExtra.slice(0, isCapital ? 4 : 2)) field[x] = 'stadt';

  // Schanzen im Halbkreis vor der Ortschaft (Richtung Angreifer)
  const fortCells = Math.min(9, p.fort * 3);
  if (fortCells > 0) {
    const ring = (d: number) => {
      const list: number[] = [];
      for (let x = 0; x < N; x++) {
        if (gridDistance(W, x, town) !== d) continue;
        if (x % W > townCol) continue;
        if (field[x] === 'stadt' || field[x] === 'wasser' || field[x] === 'fluss' || field[x] === 'bruecke') continue;
        list.push(x);
      }
      list.sort((a, b) => a % W - (b % W) || Math.abs(Math.floor(a / W) - mid) - Math.abs(Math.floor(b / W) - mid));
      return list;
    };
    const cand = ring(2).concat(ring(3));
    for (const x of cand.slice(0, fortCells)) field[x] = 'schanze';
  }

  // Aufmarschräume: Angreifer links (oder am Strand), Verteidiger um die Ortschaft
  const attackerDeploy: number[] = [];
  if (landing) {
    for (let row = 1; row <= 2; row++) {
      for (let c = 0; c <= W - 6; c++) {
        const x = row * W + c;
        if (field[x] === 'fels' || field[x] === 'sumpf' || field[x] === 'wasser') field[x] = 'offen';
        if (passable(field[x])) attackerDeploy.push(x);
      }
    }
  } else {
    for (let row = 0; row < H; row++) {
      for (let c = 0; c < 2; c++) {
        const x = row * W + c;
        if (field[x] === 'fels' || field[x] === 'sumpf') field[x] = 'offen';
        if (passable(field[x])) attackerDeploy.push(x);
      }
    }
  }

  // Zusammenhang sicherstellen: notfalls eine Schneise entlang der Mittelzeile
  if (!reachableFrom(field, adj, attackerDeploy, town)) {
    for (let c = 0; c <= townCol; c++) {
      const x = mid * W + c;
      if (field[x] === 'fluss') field[x] = 'furt';
      else if (!passable(field[x])) field[x] = 'offen';
    }
  }

  const defenderDeploy: number[] = [];
  for (let x = 0; x < N; x++) {
    if (!passable(field[x])) continue;
    if (gridDistance(W, x, town) <= 3 && x % W >= 7) defenderDeploy.push(x);
  }
  return { field, town, deploy: [attackerDeploy, defenderDeploy] };
}

function reachableFrom(field: FieldTerrain[], adj: number[][], starts: number[], goal: number): boolean {
  const seen = new Uint8Array(field.length);
  const queue = [...starts];
  for (const x of starts) seen[x] = 1;
  while (queue.length) {
    const x = queue.shift()!;
    if (x === goal) return true;
    for (const y of adj[x]) {
      if (seen[y] || !passable(field[y])) continue;
      seen[y] = 1;
      queue.push(y);
    }
  }
  return false;
}

/** Erzeugt eine taktische Schlacht um eine Provinz. */
export function createBattle(
  s: GameState,
  attacker: number,
  attackerUnits: Units,
  province: number,
  seed: number,
  humanSide: Side | null,
  landing = false,
): TacticalBattle {
  const p = s.provinces[province];
  const rng = new Rng(seed);
  const gen = generateField(s, province, rng, landing);
  const defenderSide = makeSide(s, p.owner, p.garrison, humanSide === 1);
  if (p.owner < 0) defenderSide.name = p.name;
  const b: TacticalBattle = {
    province,
    landing,
    provinceName: p.name,
    terrainName: TERRAINS[s.tiles[p.center].terrain].name,
    w: FIELD_W,
    h: FIELD_H,
    field: gen.field,
    town: gen.town,
    deploy: gen.deploy,
    fort: p.fort,
    sides: [makeSide(s, attacker, attackerUnits, humanSide === 0), defenderSide],
    units: [],
    round: 1,
    active: 0,
    rngState: rng.state,
    nextId: 1,
    log: [],
    events: [],
    result: null,
  };
  deployReserves(b, 1);
  startSideTurn(b);
  b.log.push(landing ? `Die Landung bei ${p.name} beginnt.` : `Die Schlacht um ${p.name} beginnt.`);
  return b;
}

// ---------------------------------------------------------------------------
// Abfragen
// ---------------------------------------------------------------------------

export function unitAt(b: TacticalBattle, cell: number): BattleUnit | undefined {
  return b.units.find((u) => u.cell === cell);
}

export function findUnit(b: TacticalBattle, id: number): BattleUnit | undefined {
  return b.units.find((u) => u.id === id);
}

export function sideUnits(b: TacticalBattle, side: Side): BattleUnit[] {
  return b.units.filter((u) => u.side === side);
}

export function distance(b: TacticalBattle, a: number, c: number): number {
  return gridDistance(b.w, a, c);
}

function neighbors(b: TacticalBattle, x: number): number[] {
  return gridAdjacency(b.w, b.h)[x];
}

function moveCost(type: UnitType, t: FieldTerrain): number {
  const base = FIELD[t].cost;
  if (base === Infinity) return base;
  if (type === 'kav' && (t === 'wald' || t === 'sumpf')) return base + 1;
  if (type === 'art' && (t === 'wald' || t === 'sumpf' || t === 'huegel')) return base + 1;
  return base;
}

function inEnemyZone(b: TacticalBattle, side: Side, cell: number): boolean {
  for (const y of neighbors(b, cell)) {
    const o = unitAt(b, y);
    if (o && o.side !== side) return true;
  }
  return false;
}

/** Felder, die eine Einheit in dieser Runde erreichen kann (Ziel → Kosten, Vorgänger). */
export function reachable(b: TacticalBattle, u: BattleUnit): Map<number, { cost: number; prev: number }> {
  const result = new Map<number, { cost: number; prev: number }>();
  if (u.mp <= 0) return result;
  const best = new Map<number, number>([[u.cell, 0]]);
  const prev = new Map<number, number>();
  const occupant = new Map<number, BattleUnit>();
  for (const o of b.units) occupant.set(o.cell, o);
  const full = u.mp >= TACTICS[u.type].mp;
  let frontier = [u.cell];
  while (frontier.length) {
    const next: number[] = [];
    for (const x of frontier) {
      const cx = best.get(x)!;
      if (x !== u.cell && inEnemyZone(b, u.side, x)) continue; // Wirkungsbereich des Feindes stoppt
      for (const y of neighbors(b, x)) {
        const o = occupant.get(y);
        if (o && o.side !== u.side) continue;
        const base = moveCost(u.type, b.field[y]);
        if (base === Infinity) continue;
        let c = cx + base * (isDiagonal(b.w, x, y) ? DIAGONAL : 1);
        if (c > u.mp) {
          // Mit vollen Bewegungspunkten ist ein Schritt immer möglich
          if (x === u.cell && full) c = u.mp;
          else continue;
        }
        if (best.has(y) && best.get(y)! <= c) continue;
        best.set(y, c);
        prev.set(y, x);
        next.push(y);
      }
    }
    frontier = next;
  }
  for (const [x, c] of best) {
    if (x === u.cell) continue;
    if (occupant.has(x)) continue;
    result.set(x, { cost: c, prev: prev.get(x)! });
  }
  return result;
}

export function pathTo(b: TacticalBattle, u: BattleUnit, cell: number, reach = reachable(b, u)): number[] {
  const path = [cell];
  let x = cell;
  while (x !== u.cell) {
    const r = reach.get(x);
    if (!r) break;
    x = r.prev;
    path.push(x);
  }
  return path.reverse();
}

export function unitRange(b: TacticalBattle, u: BattleUnit, fromCell = u.cell): number {
  let r = b.sides[u.side].range[u.type];
  if (u.type === 'art' && b.field[fromCell] === 'huegel') r += 1;
  return r;
}

/** Kann die Einheit (vom angegebenen Feld aus) noch angreifen? */
export function canAttackFrom(u: BattleUnit, fromCell: number): boolean {
  if (u.acted) return false;
  if (u.type === 'art' && (u.moved || fromCell !== u.cell)) return false;
  return true;
}

export function attackTargets(b: TacticalBattle, u: BattleUnit, fromCell = u.cell): BattleUnit[] {
  if (!canAttackFrom(u, fromCell)) return [];
  const range = unitRange(b, u, fromCell);
  return b.units.filter((t) => t.side !== u.side && distance(b, fromCell, t.cell) <= range);
}

function hpFactor(hp: number): number {
  return 0.35 + (0.65 * Math.max(0, hp)) / MAX_HP;
}

export interface DamageEstimate {
  damage: number;
  counter: number;
  melee: boolean;
}

/** Erwarteter Schaden eines Angriffs und des Gegenschlags. */
export function estimateAttack(b: TacticalBattle, u: BattleUnit, t: BattleUnit, fromCell = u.cell): DamageEstimate {
  const S = b.sides[u.side];
  const T = b.sides[t.side];
  const dist = distance(b, fromCell, t.cell);
  const melee = dist === 1 && u.type !== 'art';
  const moved = u.moved || fromCell !== u.cell;
  const tTerrain = b.field[t.cell];
  let cover = FIELD[tTerrain].cover;
  if (u.type === 'art') cover = 1 + (cover - 1) * 0.5;
  if (melee && u.type === 'kav' && (tTerrain === 'wald' || tTerrain === 'sumpf' || tTerrain === 'stadt' || tTerrain === 'schanze')) cover *= 1.2;
  let mult = 1;
  if (melee && u.type === 'kav' && moved) mult *= 1.35;
  if (!melee && u.type === 'inf' && dist >= 2) mult *= 0.65;
  if (!melee && u.type === 'inf' && moved) mult *= 0.85;
  if (b.field[fromCell] === 'huegel' && !melee) mult *= 1.1;
  let flank = 0;
  for (const y of neighbors(b, t.cell)) {
    if (y === fromCell) continue;
    const o = unitAt(b, y);
    if (o && o.side === u.side && o.id !== u.id) flank++;
  }
  mult *= 1 + 0.12 * Math.min(3, flank);
  const damage = (K * S.attack[u.type] * hpFactor(u.hp) * mult) / (T.defense[t.type] * cover);

  const counter = damage < t.hp ? counterDamage(b, u, t, fromCell, melee, t.hp - damage) : 0;
  return { damage, counter, melee };
}

/** Gegenschlag des Ziels, falls der Angreifer in seiner Reichweite steht. */
function counterDamage(b: TacticalBattle, u: BattleUnit, t: BattleUnit, fromCell: number, melee: boolean, targetHp: number): number {
  if (targetHp <= 0) return 0;
  if (distance(b, fromCell, t.cell) > unitRange(b, t)) return 0;
  const S = b.sides[u.side];
  const T = b.sides[t.side];
  let uCover = FIELD[b.field[fromCell]].cover;
  if (t.type === 'art') uCover = 1 + (uCover - 1) * 0.5;
  const factor = melee ? (t.type === 'art' ? 0.4 : 0.6) : 0.45;
  return (K * T.attack[t.type] * hpFactor(targetHp) * factor) / (S.defense[u.type] * uCover);
}

function roll(rng: Rng, x: number): number {
  const v = x * rng.range(0.7, 1.3);
  const f = Math.floor(v);
  return f + (rng.next() < v - f ? 1 : 0);
}

// ---------------------------------------------------------------------------
// Aktionen
// ---------------------------------------------------------------------------

function isActiveUnit(b: TacticalBattle, u: BattleUnit | undefined): u is BattleUnit {
  return !!u && !b.result && u.side === b.active;
}

export function moveUnit(b: TacticalBattle, unitId: number, cell: number): boolean {
  const u = findUnit(b, unitId);
  if (!isActiveUnit(b, u)) return false;
  const reach = reachable(b, u);
  const r = reach.get(cell);
  if (!r) return false;
  const path = pathTo(b, u, cell, reach);
  u.cell = cell;
  u.mp = inEnemyZone(b, u.side, cell) ? 0 : Math.max(0, u.mp - r.cost);
  u.moved = true;
  b.events.push({ kind: 'move', unit: u.id, path });
  return true;
}

export function attackUnit(b: TacticalBattle, unitId: number, targetId: number): boolean {
  const u = findUnit(b, unitId);
  const t = findUnit(b, targetId);
  if (!isActiveUnit(b, u) || !t || t.side === u.side) return false;
  if (!attackTargets(b, u).some((x) => x.id === t.id)) return false;
  const rng = new Rng(b.rngState);
  const est = estimateAttack(b, u, t);
  const damage = Math.min(t.hp, roll(rng, est.damage));
  t.hp -= damage;
  let counter = 0;
  const expectedCounter = counterDamage(b, u, t, u.cell, est.melee, t.hp);
  if (expectedCounter > 0) {
    counter = Math.min(u.hp, roll(rng, expectedCounter));
    u.hp -= counter;
  }
  b.rngState = rng.state;
  u.acted = true;
  u.mp = 0;
  b.events.push({ kind: 'attack', unit: u.id, target: t.id, melee: est.melee, damage, counter, targetHp: t.hp, unitHp: u.hp });
  const S = b.sides[u.side];
  const T = b.sides[t.side];
  const action = est.melee ? (u.type === 'kav' ? 'Attacke' : 'Sturmangriff') : u.type === 'art' ? 'Geschützfeuer' : 'Salve';
  let line = `${S.name} · ${S.names[u.type]} → ${T.names[t.type]}: ${action}, ${damage} Schaden`;
  if (counter > 0) line += ` (Gegenschlag ${counter})`;
  if (t.hp <= 0) line += ` – ${T.names[t.type]} aufgerieben`;
  if (u.hp <= 0) line += ` – ${S.names[u.type]} aufgerieben`;
  b.log.push(line + '.');
  removeDead(b);
  checkResult(b);
  return true;
}

function removeDead(b: TacticalBattle): void {
  for (const u of b.units) if (u.hp <= 0) b.sides[u.side].lost[u.type]++;
  b.units = b.units.filter((u) => u.hp > 0);
}

function remaining(b: TacticalBattle, side: Side): number {
  const r = b.sides[side].reserve;
  return sideUnits(b, side).length + r.inf + r.kav + r.art;
}

function checkResult(b: TacticalBattle): void {
  if (b.result) return;
  if (remaining(b, 1) === 0) {
    b.result = { winner: 0, reason: `Die Verteidiger von ${b.provinceName} sind geschlagen.` };
  } else if (remaining(b, 0) === 0) {
    b.result = { winner: 1, reason: 'Die Angreifer sind aufgerieben.' };
  }
  if (b.result) b.log.push(b.result.reason);
}

/** Bringt Reserven auf freie Felder des Aufmarschraums. */
function deployReserves(b: TacticalBattle, side: Side): void {
  const S = b.sides[side];
  const mid = b.h >> 1;
  const order: UnitType[] = ['inf', 'art', 'kav'];
  const score = (x: number, t: UnitType): number => {
    const col = x % b.w;
    const row = Math.floor(x / b.w);
    const dm = Math.abs(row - mid);
    const cover = FIELD[b.field[x]].cover;
    if (side === 0 && b.landing) {
      const dt = distance(b, x, b.town);
      if (t === 'art') return (row === 1 ? 6 : 0) - Math.abs(dt - 5);
      if (t === 'kav') return -Math.abs(dt - 6) + (row === 1 ? 1 : 0);
      return -dt * 2 + cover;
    }
    if (side === 0) {
      if (t === 'art') return (1 - col) * 10 - dm + (b.field[x] === 'huegel' ? 3 : 0);
      if (t === 'kav') return col * 4 + dm * 0.8;
      return col * 10 - dm + cover;
    }
    const dt = distance(b, x, b.town);
    if (t === 'inf') return cover * 10 - dt;
    if (t === 'art') return col * 2 + (b.field[x] === 'huegel' || b.field[x] === 'stadt' ? 4 : 0) - dt;
    return -dt + (cover < 1.2 ? 2 : 0);
  };
  // Gattungen anteilig einsetzen, damit jede Seite gemischt aufmarschiert
  const pickType = (): UnitType | null => {
    let best: UnitType | null = null;
    let bestRatio = 0;
    for (const t of order) {
      if (S.reserve[t] <= 0) continue;
      const ratio = S.reserve[t] / Math.max(1, S.start[t]);
      if (ratio > bestRatio + 1e-9) {
        bestRatio = ratio;
        best = t;
      }
    }
    return best;
  };
  while (sideUnits(b, side).length < MAX_ON_FIELD) {
    const t = pickType();
    if (!t) return;
    let best = -1;
    let bestScore = -Infinity;
    for (const x of b.deploy[side]) {
      if (unitAt(b, x)) continue;
      const v = score(x, t);
      if (v > bestScore) {
        bestScore = v;
        best = x;
      }
    }
    if (best < 0) return;
    const u: BattleUnit = { id: b.nextId++, side, type: t, cell: best, hp: MAX_HP, mp: 0, moved: false, acted: false };
    b.units.push(u);
    S.reserve[t]--;
    b.events.push({ kind: 'enter', unit: u.id, cell: best, side, type: t });
  }
}

function startSideTurn(b: TacticalBattle): void {
  deployReserves(b, b.active);
  for (const u of b.units) {
    if (u.side !== b.active) continue;
    u.mp = TACTICS[u.type].mp;
    u.moved = false;
    u.acted = false;
  }
  b.events.push({ kind: 'turn', side: b.active, round: b.round });
}

/** Beendet den Zug der aktiven Seite. */
export function endSideTurn(b: TacticalBattle): void {
  if (b.result) return;
  checkResult(b);
  if (b.result) return;
  if (b.active === 0) {
    b.active = 1;
  } else {
    b.active = 0;
    b.round++;
    if (b.round > ROUND_LIMIT) {
      b.round = ROUND_LIMIT;
      b.result = { winner: 1, reason: `Die Dämmerung bricht herein – der Angriff auf ${b.provinceName} wird abgebrochen.` };
      b.log.push(b.result.reason);
      return;
    }
  }
  startSideTurn(b);
}

/** Eine Seite zieht sich zurück; Einheiten im Nahkontakt können abgeschnitten werden. */
export function withdraw(b: TacticalBattle, side: Side): void {
  if (b.result) return;
  const rng = new Rng(b.rngState);
  const captured: number[] = [];
  for (const u of sideUnits(b, side)) {
    if (inEnemyZone(b, side, u.cell) && rng.chance(0.35)) {
      captured.push(u.id);
      u.hp = 0;
    }
  }
  b.rngState = rng.state;
  removeDead(b);
  b.sides[side].withdrawn = true;
  b.events.push({ kind: 'withdraw', side, captured });
  const S = b.sides[side];
  b.result = {
    winner: side === 0 ? 1 : 0,
    reason:
      side === 0
        ? `${S.name} bricht den Angriff ab und zieht sich zurück${captured.length ? ` (${captured.length} Einheiten abgeschnitten)` : ''}.`
        : `${S.name} räumt ${b.provinceName}${captured.length ? ` (${captured.length} Einheiten abgeschnitten)` : ''}.`,
  };
  b.log.push(b.result.reason);
}

/** Überlebende je Seite (auf dem Feld und in Reserve). */
export function survivors(b: TacticalBattle, side: Side): Units {
  const u = { ...b.sides[side].reserve };
  for (const x of sideUnits(b, side)) u[x.type]++;
  return u;
}

export function battleOutcome(b: TacticalBattle): BattleOutcome {
  return {
    attacker: survivors(b, 0),
    defender: survivors(b, 1),
    defenderRetreated: b.sides[1].withdrawn,
    attackerWon: b.result?.winner === 0,
    rounds: b.round,
  };
}

// ---------------------------------------------------------------------------
// KI
// ---------------------------------------------------------------------------

function sideStrength(b: TacticalBattle, side: Side, mode: 'attack' | 'defense'): number {
  const S = b.sides[side];
  const vals = mode === 'attack' ? S.attack : S.defense;
  let total = 0;
  for (const u of sideUnits(b, side)) {
    const cover = mode === 'defense' ? FIELD[b.field[u.cell]].cover : 1;
    total += vals[u.type] * hpFactor(u.hp) * cover;
  }
  for (const t of UNIT_TYPES) total += vals[t] * S.reserve[t];
  return total;
}

/** Gibt die KI-Seite die Schlacht verloren? */
export function shouldWithdraw(b: TacticalBattle, side: Side): boolean {
  if (side !== 0 || b.round < 3) return false;
  return sideStrength(b, 0, 'attack') < 0.3 * sideStrength(b, 1, 'defense');
}

function positional(b: TacticalBattle, u: BattleUnit, cell: number, enemies: BattleUnit[]): number {
  const cover = FIELD[b.field[cell]].cover;
  const me = b.sides[u.side];
  let s = (cover - 1) * (u.side === 1 ? 6 : 3);
  let threat = 0;
  let minD = Infinity;
  for (const e of enemies) {
    const d = distance(b, e.cell, cell);
    if (d < minD) minD = d;
    const E = b.sides[e.side];
    const reach = Math.ceil(TACTICS[e.type].mp / 1.5) + E.range[e.type];
    if (d > reach) continue;
    let c = e.type === 'art' ? 1 + (cover - 1) * 0.5 : cover;
    if (e.type === 'kav' && cover > 1.3) c *= 1.2;
    threat += (K * E.attack[e.type] * hpFactor(e.hp)) / (me.defense[u.type] * c);
  }
  s -= threat * (u.side === 0 ? 0.12 : 0.35) * VALUE[u.type];
  const range = unitRange(b, u, cell);
  if (u.side === 0) {
    // Der Angreifer steht unter Zeitdruck: je später, desto entschlossener
    const urgency = 1.1 + 0.12 * b.round;
    if (u.type === 'art') {
      s -= Math.max(0, minD - range) * urgency * 0.8;
      if (minD <= 1) s -= 3;
    } else {
      s -= minD * urgency;
    }
  } else {
    s -= distance(b, cell, b.town) * 0.5;
    if (u.type === 'art' && minD <= 1) s -= 3;
  }
  return s;
}

function aiActUnit(b: TacticalBattle, u: BattleUnit): void {
  const enemies = b.units.filter((e) => e.side !== u.side);
  if (!enemies.length) return;
  const candidates = [u.cell, ...reachable(b, u).keys()];
  let best = { score: -Infinity, cell: u.cell, target: -1 };
  for (const cell of candidates) {
    let score = positional(b, u, cell, enemies);
    let attackBest = 0;
    let target = -1;
    for (const t of enemies) {
      if (!canAttackFrom(u, cell) || distance(b, cell, t.cell) > unitRange(b, u, cell)) continue;
      const est = estimateAttack(b, u, t, cell);
      const dealt = Math.min(est.damage, t.hp);
      let v = dealt * VALUE[t.type] - est.counter * VALUE[u.type] * 1.15;
      if (est.damage >= t.hp * 0.9) v += 4 * VALUE[t.type];
      if (v < 0.25) continue;
      if (v > attackBest) {
        attackBest = v;
        target = t.id;
      }
    }
    score += attackBest;
    if (score > best.score + 1e-9) best = { score, cell, target };
  }
  if (best.cell !== u.cell) moveUnit(b, u.id, best.cell);
  if (best.target >= 0 && !b.result) {
    const t = findUnit(b, best.target);
    if (t && attackTargets(b, u).some((x) => x.id === t.id)) attackUnit(b, u.id, t.id);
  }
}

/** Die KI führt den kompletten Zug der aktiven Seite aus und beendet ihn. */
export function aiTakeTurn(b: TacticalBattle): void {
  if (b.result) return;
  const side = b.active;
  if (shouldWithdraw(b, side)) {
    withdraw(b, side);
    return;
  }
  const rank = (u: BattleUnit) => {
    const hasTarget = attackTargets(b, u).length > 0 ? 0 : 10;
    const type = u.type === 'art' ? 0 : u.type === 'inf' ? 1 : 2;
    return hasTarget + type;
  };
  const order = sideUnits(b, side).sort((a, c) => rank(a) - rank(c) || a.id - c.id).map((u) => u.id);
  for (const id of order) {
    if (b.result) return;
    const u = findUnit(b, id);
    if (!u || u.acted) continue;
    aiActUnit(b, u);
  }
  if (!b.result) endSideTurn(b);
}

/** Lässt die KI die Schlacht für beide Seiten zu Ende führen. */
export function autoResolve(b: TacticalBattle): void {
  let guard = 0;
  while (!b.result && guard++ < ROUND_LIMIT * 2 + 4) aiTakeTurn(b);
  if (!b.result) {
    b.result = { winner: 1, reason: 'Die Schlacht endet ohne Entscheidung.' };
  }
}
