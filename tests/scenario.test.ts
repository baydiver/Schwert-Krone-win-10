import { MAP_SIZES } from '../src/engine/data';
import { newGame, serialize } from '../src/engine/game';
import { MIN_PLAY_TURNS, SCENARIOS } from '../src/engine/scenario';
import { endTurn } from '../src/engine/turn';
import type { GameSettings } from '../src/engine/types';

function settings(extra: Partial<GameSettings> = {}): GameSettings {
  return { seed: 4711, size: 'mittel', nations: 5, playerNation: 0, difficulty: 1, maxTurns: 100, ...extra };
}

describe('Weltgröße', () => {
  it('sieben Großmächte finden auf jeder Kartengröße Platz', () => {
    for (const size of Object.keys(MAP_SIZES) as Array<keyof typeof MAP_SIZES>) {
      const s = newGame(settings({ size, nations: 7, seed: 31 }));
      expect(s.nations.length).toBe(7);
      const capitals = new Set(s.nations.map((n) => n.capitalTile));
      expect(capitals.size).toBe(7);
      for (const n of s.nations) expect(s.provinces.filter((p) => p.owner === n.id).length).toBeGreaterThanOrEqual(3);
      expect(s.provinces.some((p) => p.owner === -1)).toBe(true);
    }
  });
});

describe('Szenarien', () => {
  it('„Gründerjahre“ beginnt 1865 mit einer entwickelten Welt', () => {
    const base = newGame(settings());
    const s = newGame(settings({ scenario: 'gruender' }));
    expect(s.turn).toBe(SCENARIOS.gruender.startTurn);
    expect(s.nations[s.player].isPlayer).toBe(true);
    expect(s.nations[s.player].alive).toBe(true);
    const rails = (x: typeof s) => x.tiles.filter((t) => t.rail).length;
    expect(rails(s)).toBeGreaterThan(rails(base));
    expect(s.nations.every((n) => n.techs.length > 0)).toBe(true);
    // Zu Beginn herrscht Frieden zwischen den Großmächten
    for (const a of s.nations) for (const b of s.nations) expect(s.war[a.id][b.id]).toBe(false);
    expect(s.gameOver).toBeNull();
    expect(s.log.length).toBe(1);
    expect(s.settings.maxTurns).toBeGreaterThanOrEqual(s.turn + MIN_PLAY_TURNS);
    // Das Spiel läuft danach normal weiter
    endTurn(s);
    expect(s.turn).toBe(SCENARIOS.gruender.startTurn + 1);
  });

  it('Szenarien sind deterministisch', () => {
    const a = newGame(settings({ scenario: 'wettruesten', size: 'klein', seed: 99 }));
    const b = newGame(settings({ scenario: 'wettruesten', size: 'klein', seed: 99 }));
    expect(a.turn).toBe(SCENARIOS.wettruesten.startTurn);
    expect(serialize(a)).toBe(serialize(b));
  });
});
