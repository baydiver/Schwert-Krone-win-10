import { runTrade, zeroFlows } from '../src/engine/economy';
import { newGame } from '../src/engine/game';
import { Rng } from '../src/engine/rng';
import type { GameState } from '../src/engine/types';
import { WORLD_MARKET_QUOTA } from '../src/engine/world';

function game(market?: 'begrenzt' | 'frei'): GameState {
  const s = newGame({ seed: 11, size: 'mittel', nations: 4, playerNation: 0, difficulty: 1, maxTurns: 100, market });
  for (const n of s.nations) {
    n.buy = {};
    n.sell = {};
    n.treasury = 5000;
    n.merchantShips = 20;
  }
  return s;
}

describe('Weltmarkt', () => {
  it('nimmt begrenzt nur wenige Einheiten je Ware ab, der Rest bleibt im Lager', () => {
    const s = game('begrenzt');
    s.nations[0].stock.waren = 12;
    s.nations[0].sell = { waren: 12 };
    runTrade(s, new Rng(1), zeroFlows());
    expect(s.nations[0].stock.waren).toBe(12 - WORLD_MARKET_QUOTA);
  });

  it('liefert begrenzt nur wenige Einheiten je Ware', () => {
    const s = game('begrenzt');
    const before = s.nations[0].stock.holz;
    s.nations[0].buy = { holz: 12 };
    runTrade(s, new Rng(1), zeroFlows());
    expect(s.nations[0].stock.holz).toBe(before + WORLD_MARKET_QUOTA);
  });

  it('andere Großmächte kaufen über die Grenze hinaus', () => {
    const s = game('begrenzt');
    s.nations[0].stock.waren = 12;
    s.nations[0].sell = { waren: 12 };
    s.nations[1].buy = { waren: 8 };
    runTrade(s, new Rng(1), zeroFlows());
    expect(s.nations[0].stock.waren).toBe(0);
  });

  it('ist frei unbegrenzt (auch in älteren Spielständen ohne Angabe)', () => {
    for (const m of ['frei', undefined] as const) {
      const s = game(m);
      s.nations[0].stock.waren = 12;
      s.nations[0].sell = { waren: 12 };
      runTrade(s, new Rng(1), zeroFlows());
      expect(s.nations[0].stock.waren).toBe(0);
    }
  });
});
