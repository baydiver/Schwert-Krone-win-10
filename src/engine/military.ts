import { emptyUnits, unitCount } from './data';
import { removeTreaties } from './diplomacy';
import { addLog } from './log';
import type { Rng } from './rng';
import { reembark } from './naval';
import type { BattleOutcome } from './tactical';
import type { BattleReport, GameState, MilitaryOrder, Units } from './types';
import { armyAttack, armyDefense, isAtWar, nationName } from './world';
import { TERRAINS } from './data';

export function canAttack(s: GameState, attacker: number, province: number): boolean {
  const owner = s.provinces[province].owner;
  if (owner === attacker) return false;
  if (owner === -1) return true;
  return isAtWar(s, attacker, owner);
}

function applyLosses(u: Units, damage: number, rng: Rng, lost: Units): void {
  let kills = Math.floor(damage) + (rng.next() < damage - Math.floor(damage) ? 1 : 0);
  while (kills > 0 && unitCount(u) > 0) {
    const wInf = u.inf * 1.2;
    const wKav = u.kav * 1.0;
    const wArt = u.art * 0.7;
    const r = rng.next() * (wInf + wKav + wArt);
    if (r < wInf) {
      u.inf--;
      lost.inf++;
    } else if (r < wInf + wKav) {
      u.kav--;
      lost.kav++;
    } else {
      u.art--;
      lost.art++;
    }
    kills--;
  }
}

/** Erwartete Verteidigungskraft einer Provinz (für KI und Vorschau). */
export function provinceDefensePower(s: GameState, province: number, attackerArt = 0): number {
  const p = s.provinces[province];
  const defN = p.owner >= 0 ? s.nations[p.owner] : null;
  const terrain = TERRAINS[s.tiles[p.center].terrain].defense;
  const fort = p.fort * 0.25 * Math.max(0.2, 1 - 0.15 * attackerArt);
  return armyDefense(defN, p.garrison) * (1 + terrain + fort);
}

/** Führt eine Schlacht aus. Die übergebenen Einheiten werden verändert (Überlebende). */
/** Kampfkraft bei einer Landung von See aus */
export const LANDING_FACTOR = 0.8;

export function fightBattle(s: GameState, attacker: number, att: Units, province: number, rng: Rng, attackFactor = 1): BattleReport {
  const p = s.provinces[province];
  const defender = p.owner;
  const attN = s.nations[attacker];
  const defN = defender >= 0 ? s.nations[defender] : null;
  const def = p.garrison;
  const report: BattleReport = {
    turn: s.turn,
    province,
    provinceName: p.name,
    attacker,
    defender,
    attackerBefore: { ...att },
    defenderBefore: { ...def },
    attackerLost: emptyUnits(),
    defenderLost: emptyUnits(),
    captured: false,
  };
  const terrain = TERRAINS[s.tiles[p.center].terrain].defense;
  for (let round = 0; round < 4; round++) {
    if (unitCount(att) === 0 || unitCount(def) === 0) break;
    const fort = p.fort * 0.25 * Math.max(0.2, 1 - 0.15 * att.art);
    const aP = armyAttack(attN, att) * attackFactor * rng.range(0.75, 1.25);
    const dP = armyDefense(defN, def) * (1 + terrain + fort) * rng.range(0.75, 1.25);
    applyLosses(def, aP / 7, rng, report.defenderLost);
    applyLosses(att, dP / 7, rng, report.attackerLost);
  }
  report.captured = unitCount(def) === 0 && unitCount(att) > 0;
  return report;
}

/** Übergibt eine Provinz an einen neuen Besitzer. */
export function transferProvince(s: GameState, province: number, newOwner: number, garrison: Units): void {
  const p = s.provinces[province];
  p.owner = newOwner;
  p.garrison = garrison;
  p.fort = Math.max(0, p.fort - 1);
}

/** Eine Nation kapituliert nach dem Verlust ihrer Hauptstadt. */
export function capitulate(s: GameState, loser: number, winner: number): void {
  const L = s.nations[loser];
  const W = s.nations[winner];
  L.alive = false;
  L.defeatedTurn = s.turn;
  for (const p of s.provinces) {
    if (p.owner === loser) {
      p.owner = winner;
      p.garrison = emptyUnits();
    }
  }
  W.treasury += Math.max(0, Math.floor(L.treasury / 2));
  L.treasury = 0;
  for (const other of s.nations) {
    if (other.id === loser) continue;
    s.war[loser][other.id] = false;
    s.war[other.id][loser] = false;
    removeTreaties(s, loser, other.id);
  }
  s.orders = s.orders.filter((o) => o.owner !== loser);
  s.fleets = s.fleets.filter((f) => f.owner !== loser);
  s.proposals = s.proposals.filter((p) => p.from !== loser && p.to !== loser);
  addLog(s, 'war', `${L.title} kapituliert! ${W.name} übernimmt alle Provinzen.`, [loser, winner]);
}

function retreatTarget(s: GameState, owner: number, from: number): number {
  if (s.provinces[from].owner === owner) return from;
  for (const q of s.provinces[from].neighbors) if (s.provinces[q].owner === owner) return q;
  const n = s.nations[owner];
  if (n.alive && s.provinces[n.capital].owner === owner) return n.capital;
  return -1;
}

/** Rückzugsziel für die Verteidiger einer Provinz (Nachbarprovinz desselben Besitzers). */
function defenderRetreatTarget(s: GameState, province: number): number {
  const owner = s.provinces[province].owner;
  if (owner < 0) return -1;
  for (const q of s.provinces[province].neighbors) if (s.provinces[q].owner === owner) return q;
  const cap = s.nations[owner].capital;
  if (cap !== province && s.provinces[cap].owner === owner) return cap;
  return -1;
}

/** Ein Angriff, der am Rundenende ausgeführt wird (Truppen sind bereits unterwegs). */
export interface PendingAttack {
  owner: number;
  /** Ausgangsprovinz; -1 bei einer Landung von See */
  from: number;
  to: number;
  units: Units;
  /** Flotte, von der aus gelandet wird */
  fleet?: number;
}

/**
 * Entnimmt alle befohlenen Truppen ihren Provinzen, führt Verlegungen aus
 * und gibt die Angriffe in Ausführungsreihenfolge zurück.
 */
export function prepareOrders(s: GameState, rng: Rng): PendingAttack[] {
  const orders: MilitaryOrder[] = rng.shuffle([...s.orders]);
  s.orders = [];
  const moving: PendingAttack[] = [];
  for (const o of orders) {
    const from = s.provinces[o.from];
    if (from.owner !== o.owner || !s.nations[o.owner].alive) continue;
    if (!from.neighbors.includes(o.to)) continue;
    const u: Units = {
      inf: Math.min(o.units.inf, from.garrison.inf),
      kav: Math.min(o.units.kav, from.garrison.kav),
      art: Math.min(o.units.art, from.garrison.art),
    };
    if (unitCount(u) === 0) continue;
    from.garrison.inf -= u.inf;
    from.garrison.kav -= u.kav;
    from.garrison.art -= u.art;
    moving.push({ owner: o.owner, from: o.from, to: o.to, units: u });
  }
  // Erst Verlegungen, dann Angriffe
  const attacks: PendingAttack[] = [];
  for (const m of moving) {
    if (s.provinces[m.to].owner === m.owner) addUnits(s.provinces[m.to].garrison, m.units);
    else attacks.push(m);
  }
  return attacks;
}

/** Was mit einem Angriff jetzt geschieht: Vereinigung, Abbruch oder Schlacht. */
export function attackKind(s: GameState, a: PendingAttack): 'join' | 'blocked' | 'battle' | 'none' {
  if (!s.nations[a.owner].alive) return 'none';
  const target = s.provinces[a.to];
  if (target.owner === a.owner) return 'join';
  if (!canAttack(s, a.owner, target.id)) return 'blocked';
  return 'battle';
}

/** Braucht der Angriff eine echte Schlacht (Verteidiger vorhanden)? */
export function isContested(s: GameState, a: PendingAttack): boolean {
  return attackKind(s, a) === 'battle' && unitCount(s.provinces[a.to].garrison) > 0;
}

function sub(a: Units, b: Units): Units {
  return { inf: Math.max(0, a.inf - b.inf), kav: Math.max(0, a.kav - b.kav), art: Math.max(0, a.art - b.art) };
}

/**
 * Führt einen Angriff aus. Ohne Ergebnis wird die Schlacht automatisch berechnet;
 * mit Ergebnis (aus einer taktischen Schlacht) werden dessen Überlebende übernommen.
 */
export function settleAttack(s: GameState, a: PendingAttack, rng: Rng, outcome?: BattleOutcome): BattleReport | null {
  const kind = attackKind(s, a);
  if (kind === 'none') return null;
  const attacker = a.owner;
  const target = s.provinces[a.to];
  if (kind === 'join') {
    addUnits(target.garrison, a.units);
    return null;
  }
  const sendBack = (u: Units) => {
    if (a.fleet !== undefined) {
      reembark(s, a.fleet, u);
      return;
    }
    const back = retreatTarget(s, attacker, a.from);
    if (back >= 0) addUnits(s.provinces[back].garrison, u);
  };
  if (kind === 'blocked') {
    sendBack(a.units);
    return null;
  }
  const defender = target.owner;
  let report: BattleReport;
  let defenderEscaped: Units | null = null;
  if (outcome) {
    const def = target.garrison;
    report = {
      turn: s.turn,
      province: target.id,
      provinceName: target.name,
      attacker,
      defender,
      attackerBefore: { ...a.units },
      defenderBefore: { ...def },
      attackerLost: sub(a.units, outcome.attacker),
      defenderLost: sub(def, outcome.defender),
      captured: outcome.attackerWon && unitCount(outcome.attacker) > 0,
      tactical: true,
    };
    if (a.fleet !== undefined) report.landing = true;
    a.units = { ...outcome.attacker };
    if (outcome.defenderRetreated && unitCount(outcome.defender) > 0) defenderEscaped = { ...outcome.defender };
    target.garrison = outcome.attackerWon ? emptyUnits() : { ...outcome.defender };
  } else {
    report = fightBattle(s, attacker, a.units, target.id, rng, a.fleet !== undefined ? LANDING_FACTOR : 1);
    if (a.fleet !== undefined) report.landing = true;
  }
  const attName = s.nations[attacker].name;
  if (report.captured) {
    const wasCapital = defender >= 0 && s.nations[defender].capital === target.id;
    if (defenderEscaped) {
      const to = defenderRetreatTarget(s, target.id);
      if (to >= 0) addUnits(s.provinces[to].garrison, defenderEscaped);
    }
    transferProvince(s, target.id, attacker, a.units);
    s.nations[attacker].victories++;
    if (defender >= 0) {
      addLog(s, 'battle', `${attName} erobert ${target.name} von ${s.nations[defender].name}${a.fleet !== undefined ? ' mit einer Landung' : ''}.`, [attacker, defender]);
      if (wasCapital) capitulate(s, defender, attacker);
    } else {
      addLog(s, 'battle', `${attName} besetzt den Kleinstaat ${target.name}${a.fleet !== undefined ? ' von See aus' : ''}.`, [attacker]);
    }
  } else {
    const lostA = unitCount(report.attackerLost);
    const lostD = unitCount(report.defenderLost);
    addLog(
      s,
      'battle',
      `${a.fleet !== undefined ? 'Landung' : 'Angriff'} von ${attName} ${a.fleet !== undefined ? 'in' : 'auf'} ${target.name} (${nationName(s, defender)}) abgewehrt. Verluste: ${lostA} zu ${lostD}.`,
      defender >= 0 ? [attacker, defender] : [attacker],
    );
    sendBack(a.units);
  }
  return report;
}

/** Führt alle Truppenbefehle am Rundenende automatisch aus. */
export function resolveOrders(s: GameState, rng: Rng): BattleReport[] {
  const reports: BattleReport[] = [];
  for (const a of prepareOrders(s, rng)) {
    const r = settleAttack(s, a, rng);
    if (r) reports.push(r);
  }
  return reports;
}

function addUnits(a: Units, b: Units): void {
  a.inf += b.inf;
  a.kav += b.kav;
  a.art += b.art;
}
