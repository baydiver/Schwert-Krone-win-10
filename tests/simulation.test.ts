import { newGame } from '../src/engine/game';
import { endTurn } from '../src/engine/turn';
import { GOOD_IDS, unitCount } from '../src/engine/data';
import { ranking } from '../src/engine/score';
import { totalUnits } from '../src/engine/world';
import type { GameSettings, GameState } from '../src/engine/types';

function simulate(settings: GameSettings, turns: number): GameState {
  const s = newGame(settings);
  // Alle Nationen von der KI steuern lassen
  for (const n of s.nations) n.isPlayer = false;
  for (let i = 0; i < turns && !s.gameOver; i++) {
    endTurn(s);
    for (const n of s.nations) {
      expect(Number.isFinite(n.treasury)).toBe(true);
      for (const g of GOOD_IDS) {
        expect(Number.isFinite(n.stock[g])).toBe(true);
        expect(n.stock[g]).toBeGreaterThanOrEqual(0);
      }
      expect(n.workers).toBeGreaterThanOrEqual(0);
    }
    for (const p of s.provinces) {
      expect(p.garrison.inf).toBeGreaterThanOrEqual(0);
      expect(p.garrison.kav).toBeGreaterThanOrEqual(0);
      expect(p.garrison.art).toBeGreaterThanOrEqual(0);
    }
  }
  return s;
}

describe('Simulation', () => {
  for (const seed of [7, 31337, 4242]) {
    it(`spielt 100 Runden ohne Fehler (seed ${seed})`, () => {
      const s = simulate({ seed, size: 'mittel', nations: 5, playerNation: 0, difficulty: 1, maxTurns: 100 }, 100);
      const lines = s.nations.map((n) => {
        const prov = s.provinces.filter((p) => p.owner === n.id).length;
        const u = totalUnits(s, n.id);
        return `${n.name.padEnd(10)} alive=${n.alive} prov=${prov} T=${Math.round(n.treasury)} W=${n.workers}/${n.skilled} R=${n.rural} trains=${n.trains} techs=${n.techs.length} B=${Object.values(n.buildings).join(',')} army=${unitCount(u)} vict=${n.victories}`;
      });
      console.log(`seed ${seed} turn ${s.turn} over=${JSON.stringify(s.gameOver)}\n` + lines.join('\n') + '\n' + JSON.stringify(ranking(s)) + '\nPreise ' + JSON.stringify(s.market.price) + '\nNeutral: ' + s.provinces.filter(p=>p.owner===-1).length + '\nKriege: ' + s.log.filter(l=>l.kind==='war').length + ' Schlachten: ' + s.log.filter(l=>l.kind==='battle').length);
    });
  }

  it('ist deterministisch', () => {
    const a = simulate({ seed: 99, size: 'klein', nations: 4, playerNation: 0, difficulty: 1, maxTurns: 100 }, 30);
    const b = simulate({ seed: 99, size: 'klein', nations: 4, playerNation: 0, difficulty: 1, maxTurns: 100 }, 30);
    expect(JSON.stringify(a)).toEqual(JSON.stringify(b));
  });
});
