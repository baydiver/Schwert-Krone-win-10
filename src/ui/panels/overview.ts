import { BUILDING_IDS, DIFFICULTY_NAMES, seasonName, START_YEAR } from '../../engine/data';
import { ranking } from '../../engine/score';
import { militaryStrength } from '../../engine/world';
import type { App } from '../app';
import { fmt, h, raw } from '../dom';
import { flag, row, section } from './common';

export function renderOverview(app: App): HTMLElement {
  const s = app.state!;
  const me = s.player;
  const root = h('div', { class: 'panel' });
  const rank = ranking(s);
  const totalProv = s.provinces.length;

  root.append(
    section(
      'Rangliste',
      h(
        'table',
        { class: 'table compact' },
        h(
          'thead',
          null,
          h('tr', null, h('th', null, '#'), h('th', null, 'Nation'), h('th', null, 'Prestige'), h('th', null, 'Provinzen'), h('th', null, 'Industrie'), h('th', null, 'Heer')),
        ),
        h(
          'tbody',
          null,
          ...rank.map((r, i) => {
            const n = s.nations[r.id];
            const prov = s.provinces.filter((p) => p.owner === n.id).length;
            const industry = BUILDING_IDS.reduce((a, b) => a + n.buildings[b], 0);
            return h(
              'tr',
              { class: `${n.id === me ? 'me' : ''} ${n.alive ? '' : 'dead'}` },
              h('td', null, n.alive ? String(i + 1) : '†'),
              h('td', null, flag(n.color), ` ${n.name}`),
              h('td', { class: 'num' }, fmt(r.prestige)),
              h('td', { class: 'num' }, `${prov} (${Math.round((prov / totalProv) * 100)} %)`),
              h('td', { class: 'num' }, n.alive ? String(industry) : '–'),
              h('td', { class: 'num' }, n.alive ? fmt(militaryStrength(s, n.id)) : '–'),
            );
          }),
        ),
      ),
    ),
  );

  root.append(section('Prestige im Verlauf', prestigeChart(app)));

  const endYear = START_YEAR + Math.floor(s.settings.maxTurns / 2);
  root.append(
    section(
      'Siegbedingungen',
      h(
        'ul',
        { class: 'hints' },
        h('li', null, h('b', null, 'Vorherrschaft: '), `Kontrolliere mindestens die Hälfte aller Provinzen (${Math.ceil(totalProv / 2)} von ${totalProv}).`),
        h('li', null, h('b', null, 'Eroberung: '), 'Erobere die Hauptstädte aller Rivalen. Eine Nation kapituliert, sobald ihre Hauptstadt fällt.'),
        h('li', null, h('b', null, 'Prestige: '), `Wer zum Ende der Epoche (${seasonName(s.settings.maxTurns)}) das höchste Prestige hat, gewinnt.`),
        h('li', null, h('b', null, 'Niederlage: '), 'Fällt deine Hauptstadt, ist das Spiel verloren.'),
      ),
      h('p', { class: 'muted small' }, 'Prestige entsteht durch Provinzen, Industrie, Erfindungen, Arbeiterschaft, Bahnstrecken, Ausbauten, Heer, Siege und Staatsschatz.'),
    ),
  );

  root.append(
    section(
      'Spiel',
      row('Karte', `${s.settings.size} (${s.width}×${s.height}), Startwert ${s.settings.seed}`),
      row('Schwierigkeit', DIFFICULTY_NAMES[s.settings.difficulty]),
      row('Dauer', `${s.settings.maxTurns} Runden (bis ${endYear})`),
    ),
  );
  return root;
}

function prestigeChart(app: App): HTMLElement {
  const s = app.state!;
  const W = 340;
  const H = 150;
  const series = s.nations.map((n) => n.history.prestige);
  const len = Math.max(...series.map((x) => x.length));
  if (len < 2) return h('p', { class: 'muted' }, 'Noch keine Daten – beende ein paar Runden.');
  const max = Math.max(10, ...series.flat());
  const lines = s.nations
    .map((n) => {
      const vals = n.history.prestige;
      const offset = len - vals.length;
      const pts = vals.map((v, i) => `${(((i + offset) / (len - 1)) * (W - 10) + 5).toFixed(1)},${(H - 5 - (v / max) * (H - 15)).toFixed(1)}`).join(' ');
      return `<polyline points="${pts}" fill="none" stroke="${n.color}" stroke-width="${n.id === s.player ? 2.6 : 1.4}" opacity="${n.alive ? 1 : 0.4}"/>`;
    })
    .join('');
  const grid = [0.25, 0.5, 0.75].map((f) => `<line x1="5" x2="${W - 5}" y1="${H - 5 - f * (H - 15)}" y2="${H - 5 - f * (H - 15)}" stroke="#c9b99a" stroke-dasharray="2 3"/>`).join('');
  return raw(`<svg class="chart" viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="none">${grid}${lines}</svg>`);
}
