import { BUILDINGS, BUILDING_IDS, GOODS, GOOD_IDS } from './data';
import { generateSpecials, generateWorld } from './mapgen';
import { generateSeaZones } from './naval';
import { applyScenario } from './scenario';
import { prestige } from './score';
import type { GameSettings, GameState } from './types';
export const SAVE_VERSION = 4;

export function newGame(settings: GameSettings): GameState {
  const s = generateWorld(settings);
  for (const n of s.nations) {
    n.history.prestige.push(prestige(s, n.id));
    n.history.treasury.push(n.treasury);
  }
  applyScenario(s);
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
  // Spielstände der Version 2 erhalten Seegebiete und eine leere Flotte
  if (data.version === 2) {
    data.seaZones = generateSeaZones(data);
    data.fleets = [];
    data.navalBattles = [];
    data.version = 3;
  }
  // Version 3 → 4: neue Waren und Betriebe, Sonderkulturen, Fischgründe, Edelsteine
  if (data.version === 3) {
    for (const n of data.nations) {
      for (const g of GOOD_IDS) n.stock[g] ??= 0;
      n.stock.papier = Math.max(n.stock.papier, 4);
      n.stock.kleidung = Math.max(n.stock.kleidung, 4);
      n.stock.moebel = Math.max(n.stock.moebel, 4);
      for (const b of BUILDING_IDS) {
        n.buildings[b] ??= BUILDINGS[b].startLevel ?? 1;
        n.production[b] ??= -1;
      }
    }
    for (const g of GOOD_IDS) {
      data.market.price[g] ??= GOODS[g].basePrice;
      data.market.history[g] ??= [GOODS[g].basePrice];
    }
    generateSpecials(data.tiles, data.width, data.height, data.settings.seed, data.nations.map((n) => n.capitalTile));
    data.version = 4;
  }
  if (data.version !== SAVE_VERSION) {
    throw new Error(
      data.version < SAVE_VERSION
        ? 'Dieser Spielstand stammt aus einer älteren Spielversion und kann nicht mehr geladen werden.'
        : `Spielstand-Version ${data.version} wird nicht unterstützt.`,
    );
  }
  return data;
}
