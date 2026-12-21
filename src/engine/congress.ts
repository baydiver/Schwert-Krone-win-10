/**
 * Kongress der Nationen: ab 1860 alle zehn Jahre eine Abstimmung über die führende Macht.
 * Großmächte stimmen mit ihren Provinzen, Kleinstaaten für die einflussreichste Macht.
 * Wer zwei Drittel aller Stimmen auf sich vereint, gewinnt das Spiel. Bleibt die Entscheidung
 * aus, bestimmt am Ende der Epoche ein Schlusskongress mit einfacher Mehrheit die Siegerin.
 */
import { seasonName } from './data';
import { addLog } from './log';
import { prestige } from './score';
import type { CongressResult, GameState } from './types';
import { hasTreaty, influenceOf, isAtWar, militaryStrength } from './world';

/** Runden zwischen zwei Kongressen (zehn Jahre) */
export const CONGRESS_INTERVAL = 20;
/** Anteil der Stimmen, der für den Sieg nötig ist */
export const CONGRESS_MAJORITY = 2 / 3;

export function congressEnabled(s: GameState): boolean {
  return s.settings.congress !== false;
}

/** Runde des nächsten Kongresses (der letzte tagt am Ende der Epoche), oder null. */
export function nextCongressTurn(s: GameState): number | null {
  if (!congressEnabled(s)) return null;
  const next = Math.max(CONGRESS_INTERVAL, Math.ceil((s.turn + 1) / CONGRESS_INTERVAL) * CONGRESS_INTERVAL);
  if (s.turn >= s.settings.maxTurns) return null;
  return Math.min(next, s.settings.maxTurns);
}

/** Die beiden Mächte mit dem höchsten Prestige. */
export function congressCandidates(s: GameState): number[] {
  return s.nations
    .filter((n) => n.alive)
    .map((n) => ({ id: n.id, p: prestige(s, n.id) }))
    .sort((a, b) => b.p - a.p || a.id - b.id)
    .slice(0, 2)
    .map((x) => x.id);
}

/** Wie eine Großmacht über einen Kandidaten denkt (höher = eher Zustimmung). */
function sympathy(s: GameState, voter: number, cand: number, maxStrength: number): number {
  if (voter === cand) return 1000;
  if (isAtWar(s, voter, cand)) return -100;
  let v = s.relations[voter][cand];
  v += 20 * (militaryStrength(s, cand) / Math.max(1, maxStrength));
  if (hasTreaty(s, voter, cand, 'buendnis')) v += 25;
  if (hasTreaty(s, voter, cand, 'pakt')) v += 10;
  if (hasTreaty(s, voter, cand, 'handel')) v += 8;
  return v;
}

/** Stimmen einer Großmacht: eine je Provinz, die Hauptstadt zählt dreifach. */
export function nationVotes(s: GameState, nation: number): number {
  const n = s.nations[nation];
  let v = 0;
  for (const p of s.provinces) if (p.owner === nation) v += p.id === n.capital ? 3 : 1;
  return v;
}

/** Zählt die Stimmen, ohne etwas zu verändern (auch als Vorschau). */
export function tallyCongress(s: GameState): CongressResult {
  const cands = congressCandidates(s);
  const votes: Record<number, number> = {};
  for (const c of cands) votes[c] = 0;
  const ballots: CongressResult['ballots'] = [];
  let total = 0;
  let abstain = 0;
  const maxStrength = Math.max(1, ...s.nations.filter((n) => n.alive).map((n) => militaryStrength(s, n.id)));
  for (const n of s.nations) {
    if (!n.alive) continue;
    const w = nationVotes(s, n.id);
    if (w <= 0) continue;
    total += w;
    let choice = -1;
    if (cands.includes(n.id)) choice = n.id;
    else if (n.id === s.player && s.playerVote === null) choice = -1;
    else if (n.id === s.player && typeof s.playerVote === 'number' && cands.includes(s.playerVote)) choice = s.playerVote;
    else {
      let best = -Infinity;
      for (const c of cands) {
        const v = sympathy(s, n.id, c, maxStrength);
        if (v > best) {
          best = v;
          choice = c;
        }
      }
      if (best < -15) choice = -1;
    }
    if (choice >= 0) votes[choice] += w;
    else abstain += w;
    ballots.push({ voter: n.name, nation: n.id, votes: w, for: choice });
  }
  // Kleinstaaten: je eine Stimme für die einflussreichste Kandidatin
  const minorFor: Record<number, number> = {};
  let minorAbstain = 0;
  for (const p of s.provinces) {
    if (p.owner !== -1) continue;
    total += 1;
    let choice = -1;
    let best = 9.99;
    for (const c of cands) {
      const infl = influenceOf(p, c);
      if (infl > best) {
        best = infl;
        choice = c;
      }
    }
    if (choice >= 0) {
      votes[choice] += 1;
      minorFor[choice] = (minorFor[choice] ?? 0) + 1;
    } else {
      abstain += 1;
      minorAbstain++;
    }
  }
  ballots.push({ voter: 'Kleinstaaten', nation: -1, votes: Object.values(minorFor).reduce((a, b) => a + b, 0) + minorAbstain, for: -1, split: minorFor });
  let winner: number | null = null;
  for (const c of cands) if (votes[c] >= Math.ceil(total * CONGRESS_MAJORITY)) winner = c;
  return { turn: s.turn, candidates: cands, votes, abstain, total, needed: Math.ceil(total * CONGRESS_MAJORITY), winner, ballots };
}

/** Hält den Kongress ab, falls diese Runde einer fällig ist. */
export function maybeHoldCongress(s: GameState): void {
  if (!congressEnabled(s) || s.gameOver) return;
  if (s.turn < CONGRESS_INTERVAL || s.turn % CONGRESS_INTERVAL !== 0 || s.turn >= s.settings.maxTurns) return;
  const r = tallyCongress(s);
  s.congress = r;
  const [a, b] = r.candidates;
  const text = `Kongress der Nationen (${seasonName(s.turn)}): ${s.nations[a].name} ${r.votes[a]} Stimmen${b !== undefined ? `, ${s.nations[b].name} ${r.votes[b]}` : ''}, Enthaltungen ${r.abstain} – nötig sind ${r.needed} von ${r.total}.`;
  addLog(s, 'diplo', text, []);
  if (r.winner !== null) {
    const w = s.nations[r.winner];
    addLog(s, 'diplo', `Der Kongress wählt ${w.title} mit Zweidrittelmehrheit zur führenden Macht der Welt.`, []);
    s.gameOver = {
      winner: r.winner,
      playerWon: r.winner === s.player,
      reason: `Der Kongress der Nationen hat ${w.title} mit ${r.votes[r.winner]} von ${r.total} Stimmen zur führenden Macht der Welt gewählt.`,
    };
  }
  s.playerVote = undefined;
}

/** Schlusskongress am Ende der Epoche: Die meisten Stimmen entscheiden, bei Gleichstand das Prestige. */
export function holdFinalCongress(s: GameState): void {
  const r = tallyCongress(s);
  // Kandidatinnen sind nach Prestige geordnet, bei Gleichstand bleibt also die erste vorn
  const winner = r.candidates.reduce((best, c) => (r.votes[c] > r.votes[best] ? c : best), r.candidates[0]);
  s.congress = { ...r, winner, final: true };
  const w = s.nations[winner];
  const tally = r.candidates.map((c) => `${s.nations[c].name} ${r.votes[c]}`).join(', ');
  addLog(s, 'diplo', `Schlusskongress (${seasonName(s.turn)}): ${tally}, Enthaltungen ${r.abstain}. ${w.title} führt die Welt ins neue Zeitalter.`, []);
  s.gameOver = {
    winner,
    playerWon: winner === s.player,
    reason: `Die Epoche endet im ${seasonName(s.turn)}. Der Schlusskongress wählt ${w.title} mit ${r.votes[winner]} von ${r.total} Stimmen zur führenden Macht der Welt.`,
  };
  s.playerVote = undefined;
}
