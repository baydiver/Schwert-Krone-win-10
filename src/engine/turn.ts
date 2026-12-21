import { runAi } from './ai';
import { seasonName, TERRAINS } from './data';
import { processCivilians, revealDeposit } from './civilians';
import { driftRelations, updateInfluence } from './diplomacy';
import { runFinances, runProduction, runTrade, updateMarket, zeroFlows } from './economy';
import { addLog } from './log';
import { isContested, prepareOrders, settleAttack, type PendingAttack } from './military';
import { congressEnabled, holdFinalCongress, maybeHoldCongress } from './congress';
import { cleanupConcessions } from './minors';
import { resolveFleets } from './naval';
import { Rng } from './rng';
import { prestige, ranking } from './score';
import type { BattleOutcome } from './tactical';
import type { BattleReport, GameState } from './types';

/** Zustand einer Runde, deren Schlachten nacheinander ausgetragen werden. */
export interface TurnProgress {
  rng: Rng;
  attacks: PendingAttack[];
  next: number;
  reports: BattleReport[];
}

/** Erster Teil des Rundenendes: KI-Züge und Truppenbewegungen. */
export function beginTurn(s: GameState): TurnProgress | null {
  if (s.gameOver) return null;
  const rng = new Rng(s.rngState);

  // Abgelaufene Vorschläge entfernen
  s.proposals = s.proposals.filter((p) => p.turn >= s.turn);

  // 1. KI entscheidet
  for (const n of s.nations) if (n.alive && !n.isPlayer) runAi(s, n.id, rng);

  // 2. Flotten: Bewegung, Seeschlachten, Landungen
  const landings = resolveFleets(s, rng);

  // 3. Truppen ausrücken lassen, Verlegungen ausführen
  return { rng, attacks: prepareOrders(s, rng).concat(landings), next: 0, reports: [] };
}

/**
 * Führt Angriffe automatisch aus, bis einer eine Entscheidung braucht
 * (z. B. eine Schlacht des Spielers). Gibt diesen Angriff zurück oder null.
 */
export function nextBattle(s: GameState, tp: TurnProgress, needsDecision: (a: PendingAttack) => boolean): PendingAttack | null {
  while (tp.next < tp.attacks.length) {
    const a = tp.attacks[tp.next];
    if (isContested(s, a) && needsDecision(a)) return a;
    settleNext(s, tp);
  }
  return null;
}

/** Löst den nächsten Angriff (optional mit dem Ergebnis einer taktischen Schlacht). */
export function settleNext(s: GameState, tp: TurnProgress, outcome?: BattleOutcome): void {
  const a = tp.attacks[tp.next++];
  if (!a) return;
  const r = settleAttack(s, a, tp.rng, outcome);
  if (r) tp.reports.push(r);
}

/** Startwert für eine taktische Schlacht, abgeleitet vom Spielzustand. */
export function battleSeed(tp: TurnProgress): number {
  return tp.rng.int(0x7fffffff);
}

/** Zweiter Teil des Rundenendes: Wirtschaft, Diplomatie, Ereignisse, Sieg-Prüfung. */
export function completeTurn(s: GameState, tp: TurnProgress): void {
  const rng = tp.rng;
  while (tp.next < tp.attacks.length) settleNext(s, tp);
  s.battles = tp.reports;

  // 3. Kolonnen arbeiten (Konzessionen in eroberten Kleinstaaten erlöschen vorher)
  cleanupConcessions(s);
  processCivilians(s);

  // 4. Wirtschaft: Förderung und Industrie, Handel, Finanzen
  const flows = zeroFlows();
  for (const n of s.nations) if (n.alive) runProduction(s, n.id);
  runTrade(s, rng, flows);
  for (const n of s.nations) if (n.alive) runFinances(s, n.id, rng);
  updateMarket(s, flows, rng);

  // 5. Diplomatie und Ereignisse
  driftRelations(s);
  updateInfluence(s);
  cleanupConcessions(s);
  randomEvents(s, rng);
  if (s.turn % 8 === 7) {
    for (const p of s.provinces) if (p.owner === -1 && p.garrison.inf < 3) p.garrison.inf++;
  }

  // 6. Neue Runde vorbereiten
  for (const n of s.nations) n.diploDone = [];
  s.turn++;
  for (const n of s.nations) {
    n.history.prestige.push(prestige(s, n.id));
    n.history.treasury.push(Math.round(n.treasury));
    if (n.history.prestige.length > 200) n.history.prestige.shift();
    if (n.history.treasury.length > 200) n.history.treasury.shift();
  }
  maybeHoldCongress(s);
  checkVictory(s);
  s.rngState = rng.state;
}

/** Beendet die laufende Runde vollständig; alle Schlachten werden automatisch berechnet. */
export function endTurn(s: GameState): void {
  const tp = beginTurn(s);
  if (!tp) return;
  completeTurn(s, tp);
}

function randomEvents(s: GameState, rng: Rng): void {
  for (const n of s.nations) {
    if (!n.alive || !rng.chance(0.05)) continue;
    const r = rng.next();
    if (r < 0.25 && n.stock.getreide > 4) {
      const lost = Math.ceil(n.stock.getreide * 0.4);
      n.stock.getreide -= lost;
      addLog(s, 'econ', `Missernte in ${n.name}: ${lost} Getreide verdorben.`, [n.id]);
    } else if (r < 0.45) {
      const candidates = s.provinces
        .filter((p) => p.owner === n.id)
        .flatMap((p) => p.tiles)
        .filter((t) => !s.tiles[t].surveyed && TERRAINS[s.tiles[t].terrain].category === 'bergbau');
      if (candidates.length) {
        const t = rng.pick(candidates);
        if (!s.tiles[t].deposit) s.tiles[t].deposit = 'gold';
        const found = revealDeposit(s, t);
        addLog(s, 'econ', `Zufallsfund in ${s.provinces[s.tiles[t].province].name} (${n.name}): ${found}!`, [n.id]);
      }
    } else if (r < 0.65) {
      const amount = 100 + rng.int(150);
      n.treasury += amount;
      addLog(s, 'econ', `Eine Anleihe bringt ${n.name} ${amount} Taler ein.`, [n.id]);
    } else if (r < 0.85) {
      const amount = 2 + rng.int(4);
      n.rural += amount;
      addLog(s, 'econ', `Einwanderer lassen sich in ${n.name} nieder (+${amount} Landbevölkerung).`, [n.id]);
    } else if (n.workers > 4) {
      n.workers -= 1;
      n.rural += 1;
      addLog(s, 'econ', `Ein Streik in ${n.capitalName}: Ein Arbeiter kehrt aufs Land zurück.`, [n.id]);
    }
  }
}

export function checkVictory(s: GameState): void {
  if (s.gameOver) return;
  const player = s.nations[s.player];
  const alive = s.nations.filter((n) => n.alive);
  if (!player.alive) {
    const conqueror = s.provinces[player.capital].owner;
    s.gameOver = {
      winner: conqueror,
      playerWon: false,
      reason: `${player.capitalName} ist gefallen. ${player.title} hat kapituliert.`,
    };
    return;
  }
  if (alive.length === 1) {
    s.gameOver = { winner: alive[0].id, playerWon: alive[0].id === s.player, reason: 'Alle Rivalen wurden unterworfen.' };
    return;
  }
  const total = s.provinces.length;
  for (const n of alive) {
    const owned = s.provinces.filter((p) => p.owner === n.id).length;
    if (owned >= total * 0.5) {
      s.gameOver = {
        winner: n.id,
        playerWon: n.id === s.player,
        reason: `${n.title} kontrolliert die Hälfte aller Provinzen und erringt die Vorherrschaft.`,
      };
      return;
    }
  }
  if (s.turn >= s.settings.maxTurns && congressEnabled(s)) {
    holdFinalCongress(s);
  } else if (s.turn >= s.settings.maxTurns) {
    const best = ranking(s)[0];
    s.gameOver = {
      winner: best.id,
      playerWon: best.id === s.player,
      reason: `Die Epoche endet im ${seasonName(s.turn)}. ${s.nations[best.id].title} genießt das höchste Prestige.`,
    };
  }
}
