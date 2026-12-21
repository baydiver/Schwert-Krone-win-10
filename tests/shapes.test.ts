import { newGame } from '../src/engine/game';
import { adjacency, tileCenter } from '../src/engine/hex';
import { MapShapes } from '../src/ui/render/shapes';

describe('Umrisse der Weltkarte', () => {
  const s = newGame({ seed: 4711, size: 'mittel', nations: 5, playerNation: 0, difficulty: 1, maxTurns: 100 });
  const shapes = new MapShapes(s, 26);
  const center = (i: number) => tileCenter(i % s.width, Math.floor(i / s.width), 26);

  it('jede Feldmitte liegt im eigenen Umriss und in keinem benachbarten', () => {
    const adj = adjacency(s.width, s.height);
    for (let i = 0; i < s.tiles.length; i++) {
      const [x, y] = center(i);
      expect(shapes.contains(i, x, y)).toBe(true);
      expect(adj[i].some((nb) => shapes.contains(nb, x, y))).toBe(false);
    }
  });

  it('im Raster ist jedes Feld ein Sechseck', () => {
    const grid = new MapShapes(s, 26, true);
    const i = 10 * s.width + 10;
    const [x, y] = center(i);
    const pts = grid.outline(i);
    expect(pts.length).toBe(6);
    for (const [px, py] of pts) expect(Math.hypot(px - x, py - y)).toBeCloseTo(26, 5);
  });

  it('benachbarte Felder teilen sich dieselbe Grenzlinie', () => {
    const adj = adjacency(s.width, s.height);
    const i = Math.floor(s.height / 2) * s.width + Math.floor(s.width / 2);
    const own = new Set(shapes.outline(i).map((p) => p.join()));
    for (const nb of adj[i]) {
      const shared = shapes.outline(nb).filter((p) => own.has(p.join()));
      expect(shared.length).toBe(9);
    }
  });
});
