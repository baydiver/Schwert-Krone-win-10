import { BUILDING_IDS, unitCount } from './data';
import type { GameState } from './types';
import { totalUnits } from './world';

/** Prestige einer Nation – entscheidet am Ende der Epoche über den Sieg. */
export function prestige(s: GameState, id: number): number {
  const n = s.nations[id];
  if (!n.alive) return 0;
  let provinces = 0;
  let rails = 0;
  let levels = 0;
  for (const p of s.provinces) {
    if (p.owner !== id) continue;
    provinces++;
    for (const t of p.tiles) {
      if (s.tiles[t].rail) rails++;
      levels += s.tiles[t].level;
    }
  }
  let industry = 0;
  for (const b of BUILDING_IDS) industry += n.buildings[b];
  const army = unitCount(totalUnits(s, id));
  let fleet = 0;
  for (const f of s.fleets ?? []) if (f.owner === id) fleet += f.ships.kriegsschiff * 3 + f.ships.transporter;
  return Math.round(
    provinces * 12 +
      industry * 6 +
      n.techs.length * 10 +
      (n.workers + n.skilled * 2) * 1.5 +
      rails +
      levels * 2 +
      army * 1.5 +
      fleet +
      n.merchantShips +
      n.victories * 4 +
      Math.max(0, n.treasury) / 250,
  );
}

export function ranking(s: GameState): Array<{ id: number; prestige: number }> {
  return s.nations
    .map((n) => ({ id: n.id, prestige: prestige(s, n.id) }))
    .sort((a, b) => b.prestige - a.prestige);
}
