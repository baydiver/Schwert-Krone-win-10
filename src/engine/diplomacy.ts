import { addLog } from './log';
import type { Rng } from './rng';
import type { GameState, ProposalType, TreatyType } from './types';
import { adjustRelation, hasTech, hasTreaty, militaryStrength } from './world';

export interface Result {
  ok: boolean;
  msg: string;
}

export const TREATY_NAMES: Record<TreatyType, string> = {
  handel: 'Handelsabkommen',
  pakt: 'Nichtangriffspakt',
  buendnis: 'Verteidigungsbündnis',
};

export const PROPOSAL_NAMES: Record<ProposalType, string> = {
  ...TREATY_NAMES,
  frieden: 'Friedensvertrag',
};

/** Mindestbeziehung, damit eine KI einen Vertrag annimmt */
export const TREATY_THRESHOLD: Record<TreatyType, number> = {
  handel: 5,
  pakt: 30,
  buendnis: 55,
};

export function removeTreaties(s: GameState, a: number, b: number, type?: TreatyType): void {
  s.treaties = s.treaties.filter(
    (t) => !(((t.a === a && t.b === b) || (t.a === b && t.b === a)) && (!type || t.type === type)),
  );
}

export function addTreaty(s: GameState, a: number, b: number, type: TreatyType): void {
  if (hasTreaty(s, a, b, type)) return;
  s.treaties.push({ a, b, type, since: s.turn });
  adjustRelation(s, a, b, type === 'handel' ? 5 : 8);
  addLog(s, 'diplo', `${s.nations[a].name} und ${s.nations[b].name} schließen ein ${TREATY_NAMES[type]}.`, [a, b]);
}

function setWar(s: GameState, a: number, b: number): void {
  s.war[a][b] = true;
  s.war[b][a] = true;
  s.warSince[a][b] = s.turn;
  s.warSince[b][a] = s.turn;
  removeTreaties(s, a, b);
}

export function canDeclareWar(s: GameState, a: number, b: number): Result {
  if (a === b) return { ok: false, msg: 'Ungültiges Ziel.' };
  if (!s.nations[a].alive || !s.nations[b].alive) return { ok: false, msg: 'Diese Nation existiert nicht mehr.' };
  if (s.war[a][b]) return { ok: false, msg: 'Ihr befindet euch bereits im Krieg.' };
  if (s.truce[a][b] > s.turn) return { ok: false, msg: `Waffenstillstand bis Runde ${s.truce[a][b]}.` };
  return { ok: true, msg: '' };
}

export function declareWar(s: GameState, a: number, b: number): Result {
  const check = canDeclareWar(s, a, b);
  if (!check.ok) return check;
  const brokePact = hasTreaty(s, a, b, 'pakt') || hasTreaty(s, a, b, 'buendnis');
  setWar(s, a, b);
  adjustRelation(s, a, b, -50);
  for (const other of s.nations) {
    if (other.id === a || other.id === b || !other.alive) continue;
    adjustRelation(s, a, other.id, brokePact ? -20 : -5);
  }
  addLog(
    s,
    'war',
    `${s.nations[a].title} erklärt ${s.nations[b].title} den Krieg!${brokePact ? ' Ein Vertrag wurde gebrochen.' : ''}`,
    [a, b],
  );
  // Verbündete des Angegriffenen treten bei
  for (const t of [...s.treaties]) {
    if (t.type !== 'buendnis') continue;
    const ally = t.a === b ? t.b : t.b === b ? t.a : -1;
    if (ally < 0 || ally === a || !s.nations[ally].alive || s.war[ally][a]) continue;
    setWar(s, ally, a);
    adjustRelation(s, ally, a, -40);
    addLog(s, 'war', `${s.nations[ally].name} steht seinem Verbündeten ${s.nations[b].name} bei und erklärt ${s.nations[a].name} den Krieg.`, [ally, a, b]);
  }
  return { ok: true, msg: 'Krieg erklärt.' };
}

export function makePeace(s: GameState, a: number, b: number): void {
  if (!s.war[a][b]) return;
  s.war[a][b] = false;
  s.war[b][a] = false;
  s.truce[a][b] = s.turn + 8;
  s.truce[b][a] = s.turn + 8;
  adjustRelation(s, a, b, 15);
  s.orders = s.orders.filter((o) => {
    const target = s.provinces[o.to].owner;
    return !((o.owner === a && target === b) || (o.owner === b && target === a));
  });
  addLog(s, 'diplo', `${s.nations[a].name} und ${s.nations[b].name} schließen Frieden.`, [a, b]);
}

/** Bewertet aus Sicht der KI `to`, ob ein Vorschlag von `from` angenommen wird. */
export function aiAccepts(s: GameState, from: number, to: number, type: ProposalType, rng: Rng | null): boolean {
  const rel = s.relations[from][to];
  const bonus = hasTech(s.nations[from], 'telegraf') ? 15 : 0;
  if (type === 'frieden') {
    if (!s.war[from][to]) return false;
    const mine = militaryStrength(s, to) + 1;
    const theirs = militaryStrength(s, from) + 1;
    const duration = s.turn - s.warSince[from][to];
    const ratio = mine / theirs;
    if (ratio < 0.8) return true;
    if (duration >= 6 && ratio < 1.3) return true;
    if (duration >= 14) return true;
    return rng ? rng.chance(0.08) : false;
  }
  if (s.war[from][to]) return false;
  if (type === 'buendnis' && !hasTreaty(s, from, to, 'pakt') && rel + bonus < 70) return false;
  return rel + bonus >= TREATY_THRESHOLD[type];
}

export function proposalAllowed(s: GameState, from: number, to: number, type: ProposalType): Result {
  if (!s.nations[to].alive) return { ok: false, msg: 'Diese Nation existiert nicht mehr.' };
  if (type === 'frieden') {
    if (!s.war[from][to]) return { ok: false, msg: 'Kein Krieg.' };
    return { ok: true, msg: '' };
  }
  if (s.war[from][to]) return { ok: false, msg: 'Im Krieg sind keine Verträge möglich.' };
  if (hasTreaty(s, from, to, type)) return { ok: false, msg: 'Vertrag besteht bereits.' };
  return { ok: true, msg: '' };
}

/** Spieler (oder KI) schlägt einer KI-Nation etwas vor; die Antwort kommt sofort. */
export function proposeToAi(s: GameState, from: number, to: number, type: ProposalType, rng: Rng | null): Result {
  const allowed = proposalAllowed(s, from, to, type);
  if (!allowed.ok) return allowed;
  const n = s.nations[from];
  if (n.diploDone.includes(to)) return { ok: false, msg: 'Mit dieser Nation wurde in dieser Runde bereits verhandelt.' };
  n.diploDone.push(to);
  const accepted = aiAccepts(s, from, to, type, rng);
  if (!accepted) {
    adjustRelation(s, from, to, -1);
    return { ok: false, msg: `${s.nations[to].name} lehnt den ${PROPOSAL_NAMES[type]} ab.` };
  }
  if (type === 'frieden') makePeace(s, from, to);
  else addTreaty(s, from, to, type);
  return { ok: true, msg: `${s.nations[to].name} nimmt den ${PROPOSAL_NAMES[type]} an.` };
}

export function sendGift(s: GameState, from: number, to: number, amount: number): Result {
  const n = s.nations[from];
  if (!s.nations[to].alive) return { ok: false, msg: 'Diese Nation existiert nicht mehr.' };
  if (n.treasury < amount) return { ok: false, msg: 'Nicht genug Geld in der Staatskasse.' };
  if (n.diploDone.includes(to)) return { ok: false, msg: 'Mit dieser Nation wurde in dieser Runde bereits verhandelt.' };
  n.diploDone.push(to);
  n.treasury -= amount;
  s.nations[to].treasury += amount;
  const delta = Math.round(amount / 15);
  adjustRelation(s, from, to, delta);
  return { ok: true, msg: `${s.nations[to].name} nimmt das Geschenk dankend an (Beziehung +${delta}).` };
}

export function cancelTreaty(s: GameState, a: number, b: number, type: TreatyType): Result {
  if (!hasTreaty(s, a, b, type)) return { ok: false, msg: 'Kein solcher Vertrag.' };
  removeTreaties(s, a, b, type);
  adjustRelation(s, a, b, type === 'handel' ? -5 : -15);
  addLog(s, 'diplo', `${s.nations[a].name} kündigt das ${TREATY_NAMES[type]} mit ${s.nations[b].name}.`, [a, b]);
  return { ok: true, msg: 'Vertrag gekündigt.' };
}

/** Spieler antwortet auf einen KI-Vorschlag. */
export function respondProposal(s: GameState, proposalId: number, accept: boolean): Result {
  const idx = s.proposals.findIndex((p) => p.id === proposalId);
  if (idx < 0) return { ok: false, msg: 'Vorschlag nicht mehr gültig.' };
  const p = s.proposals[idx];
  s.proposals.splice(idx, 1);
  if (!accept) {
    adjustRelation(s, p.from, p.to, -3);
    return { ok: true, msg: 'Vorschlag abgelehnt.' };
  }
  const allowed = proposalAllowed(s, p.from, p.to, p.type);
  if (!allowed.ok) return allowed;
  if (p.type === 'frieden') makePeace(s, p.from, p.to);
  else addTreaty(s, p.from, p.to, p.type);
  return { ok: true, msg: `${PROPOSAL_NAMES[p.type]} angenommen.` };
}

/** Beziehungen verändern sich jede Runde etwas. */
export function driftRelations(s: GameState): void {
  const n = s.nations.length;
  const border: boolean[][] = s.nations.map(() => s.nations.map(() => false));
  for (const p of s.provinces) {
    if (p.owner < 0) continue;
    for (const q of p.neighbors) {
      const o = s.provinces[q].owner;
      if (o >= 0 && o !== p.owner) border[p.owner][o] = true;
    }
  }
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      let r = s.relations[a][b];
      if (s.war[a][b]) r -= 1;
      // Grenzstreitigkeiten zwischen Nachbarn ohne Vertrag
      if (border[a][b] && !hasTreaty(s, a, b, 'pakt') && !hasTreaty(s, a, b, 'buendnis')) r -= 0.35;
      if (hasTreaty(s, a, b, 'handel')) r += 0.6;
      if (hasTreaty(s, a, b, 'pakt')) r += 0.4;
      if (hasTreaty(s, a, b, 'buendnis')) r += 0.6;
      if (r > 25) r -= 0.4;
      else if (r < -25) r += 0.4;
      r = Math.max(-100, Math.min(100, r));
      s.relations[a][b] = r;
      s.relations[b][a] = r;
    }
  }
}
