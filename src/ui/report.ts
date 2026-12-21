import { seasonName, unitCount } from '../engine/data';
import { ranking } from '../engine/score';
import { nationName } from '../engine/world';
import type { App } from './app';
import { fmt, h } from './dom';
import { showModal } from './modal';
import { financeSection } from './panels/chronicle';
import { flag, unitsLine } from './panels/common';
import { navalBattleRows } from './panels/naval';
import { setSetting } from './storage';

export function showTurnReport(app: App, fromTurn: number): void {
  const s = app.state!;
  const me = s.player;
  const n = s.nations[me];
  const events = s.log.filter((l) => l.turn === fromTurn && (l.nations.length === 0 || l.nations.includes(me) || l.kind === 'war'));
  const battles = s.battles.filter((b) => b.attacker === me || b.defender === me);
  const proposals = s.proposals.filter((p) => p.to === me);
  const body = h('div', { class: 'report' });
  if (events.length) {
    body.append(
      h('h4', null, 'Ereignisse'),
      h('ul', { class: 'events' }, ...events.map((e) => h('li', { class: e.kind }, e.text))),
    );
  }
  if (battles.length) {
    body.append(h('h4', null, 'Schlachten'));
    for (const b of battles) {
      const won = (b.attacker === me && b.captured) || (b.defender === me && !b.captured);
      body.append(
        h(
          'div',
          { class: `battle ${won ? 'won' : 'lost'}` },
          h('b', null, `${b.provinceName}: ${won ? 'Sieg' : 'Niederlage'}${b.landing ? ' (Landung)' : ''}`),
          h('span', { class: 'small' }, ` – ${nationName(s, b.attacker)} gegen ${nationName(s, b.defender)}. Verluste: `),
          unitsLine(b.attackerLost, '0'),
          h('span', { class: 'small' }, ' zu '),
          unitsLine(b.defenderLost, '0'),
        ),
      );
    }
  }
  if (s.congress && s.congress.turn === s.turn) {
    const c = s.congress;
    body.append(
      h('h4', null, 'Kongress der Nationen'),
      h(
        'p',
        { class: `note ${c.winner === null ? 'info' : c.winner === me ? 'good' : 'bad'}` },
        c.candidates.map((x) => `${s.nations[x].name}: ${c.votes[x]} Stimmen`).join(' · '),
        ` · Enthaltungen ${c.abstain} · ${c.final ? `Schlusskongress, ${c.total} Stimmen` : `nötig ${c.needed} von ${c.total}`}. `,
        c.winner === null ? 'Keine Zweidrittelmehrheit – der Kongress tritt später wieder zusammen.' : `${s.nations[c.winner].title} ist gewählt.`,
      ),
    );
  }
  const naval = (s.navalBattles ?? []).filter((b) => b.attacker === me || b.defender === me);
  if (naval.length) {
    body.append(h('h4', null, 'Seeschlachten'), ...navalBattleRows(s, naval));
  }
  if (n.blockaded) body.append(h('p', { class: 'note bad' }, 'Deine Heimathäfen sind blockiert: Seehandel und Verschiffung ruhen, bis die Blockade gebrochen ist.'));
  if (proposals.length) {
    body.append(h('p', { class: 'note info' }, `${proposals.length} diplomatische${proposals.length > 1 ? ' Angebote warten' : 's Angebot wartet'} auf deine Antwort (Reiter Diplomatie).`));
  }
  if (n.report) {
    body.append(financeSection(n.report));
    if (n.report.starving) body.append(h('p', { class: 'note bad' }, `${n.report.starving} Arbeiter blieben hungrig – einige kehrten aufs Land zurück.`));
    if (n.report.lostTransport) body.append(h('p', { class: 'note warn' }, `${n.report.lostTransport} Einheiten Rohstoffe blieben wegen fehlender Transportkapazität liegen.`));
  }
  if (!body.children.length) body.append(h('p', { class: 'muted' }, 'Eine ruhige Zeit.'));
  const buttons = [
    {
      label: 'Nicht mehr anzeigen',
      onClick: () => setSetting('turnReport', false),
    },
    { label: 'Weiter', primary: true },
  ];
  if (proposals.length) {
    buttons.splice(1, 0, { label: 'Zur Diplomatie', onClick: () => app.setTab('diplomatie') } as (typeof buttons)[number]);
  }
  showModal(`Bericht: ${seasonName(fromTurn)}`, body, buttons);
}

export function showGameOver(app: App): void {
  const s = app.state!;
  const go = s.gameOver;
  if (!go) return;
  const rank = ranking(s);
  const body = h(
    'div',
    { class: 'report gameover' },
    h('p', { class: 'big' }, go.reason),
    h(
      'table',
      { class: 'table compact' },
      h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, 'Nation'), h('th', null, 'Prestige'), h('th', null, 'Provinzen'), h('th', null, 'Truppen'))),
      h(
        'tbody',
        null,
        ...rank.map((r, i) => {
          const n = s.nations[r.id];
          let units = 0;
          for (const p of s.provinces) if (p.owner === n.id) units += unitCount(p.garrison);
          return h(
            'tr',
            { class: n.id === s.player ? 'me' : '' },
            h('td', null, n.alive ? String(i + 1) : '†'),
            h('td', null, flag(n.color), ` ${n.title}`),
            h('td', { class: 'num' }, fmt(r.prestige)),
            h('td', { class: 'num' }, String(s.provinces.filter((p) => p.owner === n.id).length)),
            h('td', { class: 'num' }, String(units)),
          );
        }),
      ),
    ),
  );
  showModal(go.playerWon ? 'Sieg!' : 'Das Spiel ist vorbei', body, [
    { label: 'Karte ansehen' },
    { label: 'Neues Spiel', primary: true, onClick: () => app.onQuitToMenu() },
  ], { className: go.playerWon ? 'victory' : 'defeat' });
}
