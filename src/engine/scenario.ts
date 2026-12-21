/**
 * Startszenarien: Spätere Starts entwickeln die Welt bis zum Startjahr vor
 * (alle Mächte unter KI-Führung, ohne Kriege zwischen Großmächten).
 */
import { seasonName } from './data';
import { endTurn } from './turn';
import type { GameState, ScenarioId } from './types';

export interface ScenarioDef {
  id: ScenarioId;
  name: string;
  startTurn: number;
  description: string;
}

export const SCENARIOS: Record<ScenarioId, ScenarioDef> = {
  aufbruch: {
    id: 'aufbruch',
    name: '1850 – Aufbruch',
    startTurn: 0,
    description: 'Ein junges Industriezeitalter: wenige Bahnen, kleine Betriebe, alles ist offen.',
  },
  gruender: {
    id: 'gruender',
    name: '1865 – Gründerjahre',
    startTurn: 30,
    description: 'Die Mächte haben Bahnnetze, Häfen und erste Fabriken aufgebaut; viele Kleinstaaten sind schon vergeben.',
  },
  wettruesten: {
    id: 'wettruesten',
    name: '1880 – Wettrüsten',
    startTurn: 60,
    description: 'Ausgebaute Industriestaaten mit modernen Heeren und Flotten ringen um die letzten Kleinstaaten.',
  },
};

export const SCENARIO_IDS = Object.keys(SCENARIOS) as ScenarioId[];

/** Mindestens so viele Runden bleiben nach dem Start eines Szenarios. */
export const MIN_PLAY_TURNS = 40;

export function scenarioOf(s: GameState): ScenarioDef {
  return SCENARIOS[s.settings.scenario ?? 'aufbruch'] ?? SCENARIOS.aufbruch;
}

/** Wendet das Szenario auf ein frisch erzeugtes Spiel an. */
export function applyScenario(s: GameState): void {
  const sc = scenarioOf(s);
  if (sc.startTurn <= 0) return;
  const me = s.player;
  const settings = { ...s.settings };
  s.nations[me].isPlayer = false;
  // Vorlaufzeit: keine Kriege zwischen Großmächten, kein Kongress, kein Spielende
  for (let a = 0; a < s.nations.length; a++) for (let b = 0; b < s.nations.length; b++) if (a !== b) s.truce[a][b] = sc.startTurn;
  s.settings.congress = false;
  s.settings.maxTurns = sc.startTurn + 1000;
  for (let t = 0; t < sc.startTurn; t++) {
    endTurn(s);
    s.gameOver = null;
  }
  s.settings = { ...settings, maxTurns: Math.max(settings.maxTurns, sc.startTurn + MIN_PLAY_TURNS) };
  const n = s.nations[me];
  n.isPlayer = true;
  n.buy = {};
  n.sell = {};
  s.orders = s.orders.filter((o) => o.owner !== me);
  s.proposals = [];
  s.battles = [];
  s.navalBattles = [];
  s.playerVote = undefined;
  s.log = [
    {
      turn: s.turn,
      kind: 'info',
      text: `${sc.name}: Im ${seasonName(s.turn)} übernimmst du die Führung von ${n.title}.`,
      nations: [],
    },
  ];
}
