import { generateWorld } from '../src/engine/mapgen';
import { adjacency } from '../src/engine/hex';
import type { GameSettings } from '../src/engine/types';

const base: GameSettings = { seed: 12345, size: 'mittel', nations: 5, playerNation: 0, difficulty: 1, maxTurns: 100 };

describe('Kartengenerator', () => {
  it('ist deterministisch', () => {
    const a = generateWorld(base);
    const b = generateWorld(base);
    expect(JSON.stringify(a)).toEqual(JSON.stringify(b));
  });

  for (const seed of [1, 2, 3, 42, 999, 2024, 77777]) {
    for (const size of ['klein', 'mittel', 'gross'] as const) {
      it(`erzeugt gültige Welt (seed ${seed}, ${size})`, () => {
        const s = generateWorld({ ...base, seed, size, nations: size === 'klein' ? 4 : 6 });
        const adj = adjacency(s.width, s.height);
        // Jede Provinz ist zusammenhängend und hat Felder
        for (const p of s.provinces) {
          expect(p.tiles.length).toBeGreaterThan(0);
          const set = new Set(p.tiles);
          const seen = new Set([p.tiles[0]]);
          const stack = [p.tiles[0]];
          while (stack.length) {
            const c = stack.pop()!;
            for (const nb of adj[c]) if (set.has(nb) && !seen.has(nb)) { seen.add(nb); stack.push(nb); }
          }
          expect(seen.size).toBe(p.tiles.length);
          expect(set.has(p.center)).toBe(true);
          for (const t of p.tiles) expect(s.tiles[t].province).toBe(p.id);
        }
        // Jede Nation hat Hauptstadt in eigener Provinz und mehrere Provinzen
        for (const n of s.nations) {
          expect(s.provinces[n.capital].owner).toBe(n.id);
          expect(s.tiles[n.capitalTile].province).toBe(n.capital);
          const count = s.provinces.filter((p) => p.owner === n.id).length;
          expect(count).toBeGreaterThanOrEqual(3);
        }
        expect(s.provinces.some((p) => p.owner === -1)).toBe(true);
      });
    }
  }

  it('Statistik', () => {
    const s = generateWorld(base);
    const counts: Record<string, number> = {};
    for (const t of s.tiles) counts[t.terrain] = (counts[t.terrain] ?? 0) + 1;
    const owned = s.nations.map((n) => s.provinces.filter((p) => p.owner === n.id).length);
    console.log(s.width, s.height, 'Provinzen', s.provinces.length, 'neutral', s.provinces.filter(p=>p.owner===-1).length, 'je Nation', owned, counts);
  });
});

describe('Flüsse', () => {
  it('erzeugt zusammenhängende Flussläufe, die am Meer oder in einem anderen Fluss enden', () => {
    for (const seed of [3, 17, 2024]) {
      const s = generateWorld({ ...base, seed });
      const adj = adjacency(s.width, s.height);
      expect(s.rivers!.length).toBeGreaterThan(0);
      for (const r of s.rivers!) {
        expect(r.length).toBeGreaterThanOrEqual(4);
        for (let i = 1; i < r.length; i++) expect(adj[r[i - 1]]).toContain(r[i]);
        for (const t of r) {
          expect(s.tiles[t].terrain).not.toBe('wasser');
          expect(s.tiles[t].river).toBe(true);
        }
        const end = r[r.length - 1];
        const mouth = adj[end].some((nb) => s.tiles[nb].terrain === 'wasser');
        const joins = s.rivers!.some((o) => o !== r && o.includes(end));
        expect(mouth || joins).toBe(true);
      }
    }
  });
});
