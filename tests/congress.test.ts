import { checkVictory } from '../src/engine/turn';
import { CONGRESS_INTERVAL, congressCandidates, maybeHoldCongress, nationVotes, nextCongressTurn, tallyCongress } from '../src/engine/congress';
import { newGame } from '../src/engine/game';
import { prestige } from '../src/engine/score';
import type { GameState } from '../src/engine/types';

function game(seed = 11, congress = true): GameState {
  return newGame({ seed, size: 'mittel', nations: 4, playerNation: 0, difficulty: 1, maxTurns: 100, congress });
}

describe('Kongress der Nationen', () => {
  it('tagt erstmals 1860 und dann alle zehn Jahre', () => {
    const s = game();
    expect(nextCongressTurn(s)).toBe(CONGRESS_INTERVAL);
    s.turn = 21;
    expect(nextCongressTurn(s)).toBe(2 * CONGRESS_INTERVAL);
    s.turn = 5;
    maybeHoldCongress(s);
    expect(s.congress).toBeUndefined();
    s.turn = CONGRESS_INTERVAL;
    maybeHoldCongress(s);
    expect(s.congress?.turn).toBe(CONGRESS_INTERVAL);
  });

  it('zählt alle Stimmen; Kandidaten sind die beiden prestigereichsten Mächte', () => {
    const s = game();
    const t = tallyCongress(s);
    expect(t.candidates.length).toBe(2);
    const sum = t.candidates.reduce((a, c) => a + t.votes[c], 0) + t.abstain;
    expect(sum).toBe(t.total);
    const minors = s.provinces.filter((p) => p.owner === -1).length;
    const nationTotal = s.nations.reduce((a, n) => a + nationVotes(s, n.id), 0);
    expect(t.total).toBe(minors + nationTotal);
    expect(t.needed).toBe(Math.ceil((t.total * 2) / 3));
    const ranked = s.nations.map((n) => ({ id: n.id, p: prestige(s, n.id) })).sort((a, b) => b.p - a.p);
    expect(congressCandidates(s)[0]).toBe(ranked[0].id);
  });

  it('eine übermächtige Macht wird gewählt und gewinnt', () => {
    const s = game();
    const big = 1;
    // fast alle Provinzen an Nation 1, Kleinstaaten unter ihrem Einfluss
    for (const p of s.provinces) {
      if (p.owner === -1) p.influence = s.nations.map((n) => (n.id === big ? 80 : 0));
      else if (p.owner !== big && s.nations[p.owner].capital !== p.id) p.owner = big;
    }
    s.turn = CONGRESS_INTERVAL;
    maybeHoldCongress(s);
    expect(s.congress?.winner).toBe(big);
    expect(s.gameOver?.winner).toBe(big);
    expect(s.gameOver?.playerWon).toBe(false);
  });

  it('die Stimme des Spielers zählt (Enthaltung)', () => {
    const s = game();
    const t = tallyCongress(s);
    if (t.candidates.includes(s.player)) return; // Spieler steht selbst zur Wahl
    s.playerVote = null;
    const abstain = tallyCongress(s).abstain;
    s.playerVote = t.candidates[0];
    const withVote = tallyCongress(s);
    expect(withVote.abstain).toBeLessThanOrEqual(abstain);
    expect(withVote.votes[t.candidates[0]]).toBeGreaterThanOrEqual(tallyCongress({ ...s, playerVote: null }).votes[t.candidates[0]]);
  });

  it('lässt sich abschalten', () => {
    const s = game(11, false);
    expect(nextCongressTurn(s)).toBeNull();
    s.turn = CONGRESS_INTERVAL;
    maybeHoldCongress(s);
    expect(s.congress).toBeUndefined();
  });

  it('Kriegsschiffe zählen zum Prestige', () => {
    const s = game();
    const before = prestige(s, 0);
    s.fleets.push({ id: s.nextId++, owner: 0, zone: 0, ships: { kriegsschiff: 4, transporter: 0 }, cargo: { inf: 0, kav: 0, art: 0 }, dest: null, landing: null });
    expect(prestige(s, 0)).toBe(before + 12);
  });
});

describe('Schlusskongress', () => {
  it('am Ende der Epoche entscheiden die meisten Stimmen', () => {
    const s = game();
    s.turn = s.settings.maxTurns - 1;
    expect(nextCongressTurn(s)).toBe(s.settings.maxTurns);
    s.turn = s.settings.maxTurns;
    const t = tallyCongress(s);
    const most = Math.max(...t.candidates.map((c) => t.votes[c]));
    checkVictory(s);
    expect(s.congress?.final).toBe(true);
    expect(s.gameOver).not.toBeNull();
    expect(t.votes[s.gameOver!.winner]).toBe(most);
  });

  it('ohne Kongress entscheidet das Prestige', () => {
    const s = game(11, false);
    s.turn = s.settings.maxTurns;
    checkVictory(s);
    const best = s.nations.map((n) => ({ id: n.id, p: prestige(s, n.id) })).sort((a, b) => b.p - a.p)[0];
    expect(s.gameOver?.winner).toBe(best.id);
    expect(s.congress).toBeUndefined();
  });
});
