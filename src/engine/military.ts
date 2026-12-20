import { emptyUnits, unitCount } from './data';
import { removeTreaties } from './diplomacy';
import { addLog } from './log';
import type { Rng } from './rng';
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
export function fightBattle(s: GameState, attacker: number, att: Units, province: number, rng: Rng): BattleReport {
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
    const aP = armyAttack(attN, att) * rng.range(0.75, 1.25);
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

/** Führt alle Truppenbefehle am Rundenende aus. */
export function resolveOrders(s: GameState, rng: Rng): BattleReport[] {
  const reports: BattleReport[] = [];
  const orders: MilitaryOrder[] = rng.shuffle([...s.orders]);
  s.orders = [];
  // Einheiten aus Ursprungsprovinzen entnehmen
  const moving: Array<{ o: MilitaryOrder; units: Units }> = [];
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
    moving.push({ o, units: u });
  }
  // Erst Verlegungen, dann Angriffe
  const moves = moving.filter((m) => s.provinces[m.o.to].owner === m.o.owner);
  const attacks = moving.filter((m) => s.provinces[m.o.to].owner !== m.o.owner);
  for (const m of moves) addUnits(s.provinces[m.o.to].garrison, m.units);
  for (const m of attacks) {
    const attacker = m.o.owner;
    if (!s.nations[attacker].alive) continue;
    const target = s.provinces[m.o.to];
    if (target.owner === attacker) {
      addUnits(target.garrison, m.units);
      continue;
    }
    if (!canAttack(s, attacker, target.id)) {
      const back = retreatTarget(s, attacker, m.o.from);
      if (back >= 0) addUnits(s.provinces[back].garrison, m.units);
      continue;
    }
    const defender = target.owner;
    const report = fightBattle(s, attacker, m.units, target.id, rng);
    reports.push(report);
    const attName = s.nations[attacker].name;
    if (report.captured) {
      const wasCapital = defender >= 0 && s.nations[defender].capital === target.id;
      transferProvince(s, target.id, attacker, m.units);
      s.nations[attacker].victories++;
      if (defender >= 0) {
        addLog(s, 'battle', `${attName} erobert ${target.name} von ${s.nations[defender].name}.`, [attacker, defender]);
        if (wasCapital) capitulate(s, defender, attacker);
      } else {
        addLog(s, 'battle', `${attName} besetzt den Kleinstaat ${target.name}.`, [attacker]);
      }
    } else {
      const lostA = unitCount(report.attackerLost);
      const lostD = unitCount(report.defenderLost);
      addLog(
        s,
        'battle',
        `Angriff von ${attName} auf ${target.name} (${nationName(s, defender)}) abgewehrt. Verluste: ${lostA} zu ${lostD}.`,
        defender >= 0 ? [attacker, defender] : [attacker],
      );
      const back = retreatTarget(s, attacker, m.o.from);
      if (back >= 0) addUnits(s.provinces[back].garrison, m.units);
    }
  }
  return reports;
}

function addUnits(a: Units, b: Units): void {
  a.inf += b.inf;
  a.kav += b.kav;
  a.art += b.art;
}
