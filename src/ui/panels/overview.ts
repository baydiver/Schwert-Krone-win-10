import { BUILDING_IDS, DIFFICULTY_NAMES, seasonName, START_YEAR } from '../../engine/data';
import { ranking } from '../../engine/score';
import { congressEnabled, nextCongressTurn, tallyCongress } from '../../engine/congress';
import { scenarioOf } from '../../engine/scenario';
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

  root.append(congressSection(app));

  const endYear = START_YEAR + Math.floor(s.settings.maxTurns / 2);
  root.append(
    section(
      'Siegbedingungen',
      h(
        'ul',
        { class: 'hints' },
        h('li', null, h('b', null, 'Vorherrschaft: '), `Kontrolliere mindestens die Hälfte aller Provinzen (${Math.ceil(totalProv / 2)} von ${totalProv}).`),
        h('li', null, h('b', null, 'Eroberung: '), 'Erobere die Hauptstädte aller Rivalen. Eine Nation kapituliert, sobald ihre Hauptstadt fällt.'),
        congressEnabled(s) ? h('li', null, h('b', null, 'Kongress: '), 'Eine Zweidrittelmehrheit im Kongress der Nationen (ab 1860 alle zehn Jahre).') : null,
        congressEnabled(s)
          ? h('li', null, h('b', null, 'Schlusskongress: '), `Zum Ende der Epoche (${seasonName(s.settings.maxTurns)}) stimmt der Kongress ein letztes Mal ab. Dann genügen die meisten Stimmen. Zur Wahl stehen die beiden Mächte mit dem höchsten Prestige.`)
          : h('li', null, h('b', null, 'Prestige: '), `Wer zum Ende der Epoche (${seasonName(s.settings.maxTurns)}) das höchste Prestige hat, gewinnt.`),
        h('li', null, h('b', null, 'Niederlage: '), 'Fällt deine Hauptstadt, ist das Spiel verloren.'),
      ),
      h('p', { class: 'muted small' }, 'Prestige entsteht durch Provinzen, Industrie, Erfindungen, Arbeiterschaft, Bahnstrecken, Ausbauten, Heer, Flotte, Siege und Staatsschatz.'),
    ),
  );

  root.append(
    section(
      'Spiel',
      row('Karte', `${s.settings.size} (${s.width}×${s.height}), Startwert ${s.settings.seed}`),
      row('Szenario', scenarioOf(s).name),
      row('Schwierigkeit', DIFFICULTY_NAMES[s.settings.difficulty]),
      row('Weltmarkt', s.settings.market === 'begrenzt' ? 'begrenzt' : 'frei'),
      row('Dauer', `${s.settings.maxTurns} Runden (bis ${endYear})`),
    ),
  );
  return root;
}

/** Kongress der Nationen: nächster Termin, Prognose, eigene Stimme, letztes Ergebnis. */
export function congressSection(app: App): HTMLElement {
  const s = app.state!;
  const me = s.player;
  const sec = section('Kongress der Nationen');
  if (!congressEnabled(s)) {
    sec.append(h('p', { class: 'muted' }, 'In diesem Spiel gibt es keinen Abstimmungssieg.'));
    return sec;
  }
  const next = nextCongressTurn(s);
  const t = tallyCongress(s);
  const final = next === s.settings.maxTurns;
  sec.append(
    row(final ? 'Schlusskongress' : 'Nächste Sitzung', next !== null ? `${seasonName(next)} (in ${next - s.turn} ${next - s.turn === 1 ? 'Runde' : 'Runden'})` : 'keine mehr in dieser Epoche'),
    row('Kandidaten', h('span', null, ...t.candidates.map((c, i) => h('span', null, i ? ' · ' : '', flag(s.nations[c].color, 12), ` ${s.nations[c].name}`)))),
  );
  // Prognose als Balken
  const bar = h('div', { class: 'vote-bar' });
  for (const c of t.candidates) bar.append(h('span', { style: `width:${(t.votes[c] / t.total) * 100}%;background:${s.nations[c].color}`, title: `${s.nations[c].name}: ${t.votes[c]}` }));
  if (!final) bar.append(h('i', { style: `left:${(t.needed / t.total) * 100}%` }));
  sec.append(
    h('div', { class: 'vote-legend small' }, ...t.candidates.map((c) => h('span', null, flag(s.nations[c].color, 10), ` ${t.votes[c]}`)), h('span', { class: 'muted' }, ` · Enthaltung ${t.abstain} · ${final ? `die meisten von ${t.total} Stimmen entscheiden` : `nötig ${t.needed} von ${t.total}`}`)),
    bar,
    h('p', { class: 'muted small' }, 'Prognose, wenn heute abgestimmt würde. Großmächte: eine Stimme je Provinz (Hauptstadt dreifach); Kleinstaaten folgen dem größten Einfluss.'),
  );
  if (!t.candidates.includes(me)) {
    const sel = h(
      'select',
      {
        class: 'select',
        onchange: (e: Event) => {
          const v = (e.target as HTMLSelectElement).value;
          s.playerVote = v === 'auto' ? undefined : v === 'none' ? null : Number(v);
          app.refresh();
        },
      },
      h('option', { value: 'auto', selected: s.playerVote === undefined }, 'Nach Beziehungen (automatisch)'),
      ...t.candidates.map((c) => h('option', { value: String(c), selected: s.playerVote === c }, `Für ${s.nations[c].name}`)),
      h('option', { value: 'none', selected: s.playerVote === null }, 'Enthaltung'),
    );
    sec.append(h('div', { class: 'form-row' }, h('label', null, 'Deine Stimme'), sel));
  } else {
    sec.append(h('p', { class: 'small' }, 'Du stehst selbst zur Wahl – deine Stimmen gehen an dich.'));
  }
  if (s.congress) {
    const c = s.congress;
    sec.append(
      h('h4', { class: 'sub' }, `Letzte Sitzung (${seasonName(c.turn)})`),
      h('div', { class: 'small' }, c.candidates.map((x) => `${s.nations[x].name} ${c.votes[x]}`).join(' · '), ` · Enthaltung ${c.abstain}${c.final ? '' : ` · nötig ${c.needed}`}`),
    );
  }
  return sec;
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
