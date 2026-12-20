import { generateWorld } from './mapgen';
import { prestige } from './score';
import type { GameSettings, GameState } from './types';
import { maxBuildPoints } from './world';

export const SAVE_VERSION = 1;

export function newGame(settings: GameSettings): GameState {
  const s = generateWorld(settings);
  for (const n of s.nations) {
    n.buildPoints = maxBuildPoints(n);
    n.history.prestige.push(prestige(s, n.id));
    n.history.treasury.push(n.treasury);
  }
  return s;
}

export function serialize(s: GameState): string {
  return JSON.stringify(s);
}

export function deserialize(text: string): GameState {
  const data = JSON.parse(text) as GameState;
  if (!data || typeof data !== 'object' || !Array.isArray(data.tiles) || !Array.isArray(data.nations)) {
    throw new Error('Keine gültige Spielstanddatei.');
  }
  if (data.version !== SAVE_VERSION) {
    throw new Error(`Spielstand-Version ${data.version} wird nicht unterstützt.`);
  }
  return data;
}
