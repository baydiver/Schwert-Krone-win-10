/**
 * Ablauf der Schlachten am Rundenende: Spielerschlachten werden – je nach
 * Einstellung – taktisch ausgetragen oder automatisch berechnet.
 */
import { unitCount, TERRAINS } from '../engine/data';
import { LANDING_FACTOR, provinceDefensePower, type PendingAttack } from '../engine/military';
import { createBattle, type Side } from '../engine/tactical';
import { battleSeed, nextBattle, settleNext, type TurnProgress } from '../engine/turn';
import type { GameState, Units } from '../engine/types';
import { armyAttack, nationName } from '../engine/world';
import { openBattle } from './battle';
import { h, raw } from './dom';
import { unitIcon } from './icons';
import { showModal } from './modal';
import { seasonOf } from './render/palette';
import { getSetting } from './storage';

export type BattleMode = 'fragen' | 'taktisch' | 'automatisch';

export const BATTLE_MODES: Array<{ id: BattleMode; label: string }> = [
  { id: 'fragen', label: 'Jedes Mal fragen' },
  { id: 'taktisch', label: 'Immer selbst befehligen' },
  { id: 'automatisch', label: 'Immer automatisch berechnen' },
];

export function battleMode(): BattleMode {
  const m = getSetting<BattleMode>('battleMode', 'fragen');
  return BATTLE_MODES.some((x) => x.id === m) ? m : 'fragen';
}

export interface BattleFlowHooks {
  animations: boolean;
  /** Vor einer Spielerschlacht (z. B. Karte zentrieren, Ladeanzeige ausblenden) */
  onBattle: (a: PendingAttack) => void;
  /** Alle Schlachten sind entschieden */
  done: () => void;
}

/** Trägt alle Schlachten der Runde aus und ruft danach `done` auf. */
export function runBattles(s: GameState, tp: TurnProgress, hooks: BattleFlowHooks): void {
  const mode = battleMode();
  const involves = (a: PendingAttack) => a.owner === s.player || s.provinces[a.to].owner === s.player;
  const step = () => {
    const a = nextBattle(s, tp, (x) => mode !== 'automatisch' && involves(x));
    if (!a) {
      hooks.done();
      return;
    }
    hooks.onBattle(a);
    const fight = () => {
      const humanSide: Side = a.owner === s.player ? 0 : 1;
      try {
        openTactical(humanSide);
      } catch (e) {
        // Lieber automatisch entscheiden, als das Rundenende hängen zu lassen
        console.error(e);
        document.querySelector('.battle-screen')?.remove();
        document.body.classList.remove('in-battle');
        auto();
      }
    };
    const openTactical = (humanSide: Side) => {
      const b = createBattle(s, a.owner, a.units, a.to, battleSeed(tp), humanSide, a.fleet !== undefined);
      openBattle({
        battle: b,
        season: seasonOf(s.turn),
        animations: hooks.animations,
        onFinish: (o) => {
          settleNext(s, tp, o);
          setTimeout(step, 0);
        },
      });
    };
    const auto = () => {
      settleNext(s, tp);
      setTimeout(step, 0);
    };
    if (mode === 'taktisch') fight();
    else askBattle(s, a, fight, auto);
  };
  step();
}

function unitsLine(u: Units): HTMLElement {
  return h(
    'div',
    { class: 'ask-units' },
    ...(['inf', 'kav', 'art'] as const).map((t) => h('span', { class: 'chip' }, raw(unitIcon(t, 16), 'ico'), String(u[t]))),
  );
}

function oddsText(ratio: number): { text: string; cls: string } {
  if (ratio >= 2.2) return { text: 'Der Angreifer ist weit überlegen.', cls: 'good' };
  if (ratio >= 1.4) return { text: 'Der Angreifer ist überlegen.', cls: 'good' };
  if (ratio >= 0.85) return { text: 'Die Kräfte sind etwa ausgeglichen.', cls: 'warn' };
  if (ratio >= 0.55) return { text: 'Der Verteidiger ist überlegen.', cls: 'bad' };
  return { text: 'Der Verteidiger ist weit überlegen.', cls: 'bad' };
}

function askBattle(s: GameState, a: PendingAttack, fight: () => void, auto: () => void): void {
  const p = s.provinces[a.to];
  const attacking = a.owner === s.player;
  const attN = s.nations[a.owner];
  const defName = nationName(s, p.owner);
  const attPower = armyAttack(attN, a.units) * (a.fleet !== undefined ? LANDING_FACTOR : 1);
  const defPower = provinceDefensePower(s, p.id, a.units.art);
  const odds = oddsText(attPower / Math.max(0.1, defPower));
  const hasRiver = p.tiles.some((t) => s.tiles[t].river);
  const terrain = [TERRAINS[s.tiles[p.center].terrain].name, p.fort ? `Festung ${p.fort}` : '', hasRiver ? 'Fluss' : ''].filter(Boolean).join(' · ');
  const side = (title: string, name: string, color: string, u: Units) =>
    h('div', { class: 'ask-side' }, h('h4', null, title), h('div', { class: 'ask-name' }, h('span', { class: 'flag', style: `background:${color}` }), name), unitsLine(u), h('small', null, `${unitCount(u)} Einheiten`));
  const body = h(
    'div',
    { class: 'battle-ask' },
    h(
      'p',
      null,
      a.fleet !== undefined
        ? attacking
          ? `Eure Truppen landen an der Küste von ${p.name} (${defName}).`
          : `${attN.name} landet Truppen an der Küste eurer Provinz ${p.name}!`
        : attacking
          ? `Eure Truppen greifen ${p.name} (${defName}) an.`
          : `${attN.name} greift eure Provinz ${p.name} an!`,
    ),
    h(
      'div',
      { class: 'ask-sides' },
      side('Angreifer', attN.name, attN.color, a.units),
      h('div', { class: 'ask-vs' }, 'gegen'),
      side('Verteidiger', defName, p.owner >= 0 ? s.nations[p.owner].color : '#8a8170', p.garrison),
    ),
    h('p', { class: 'muted' }, `Schlachtfeld: ${terrain}`),
    h('p', { class: `ask-odds ${odds.cls}` }, odds.text),
    h('p', { class: 'muted small' }, 'Selbst befehligen: Ihr führt die Truppen auf einem eigenen Schlachtfeld. Automatisch: Das Ergebnis wird sofort berechnet. Die Voreinstellung lässt sich im Menü ändern.'),
  );
  showModal(a.fleet !== undefined ? `Landung bei ${p.name}` : `Schlacht um ${p.name}`, body, [
    { label: 'Automatisch berechnen', onClick: auto },
    { label: 'Selbst befehligen', primary: true, onClick: fight },
  ], { dismissable: false });
}
