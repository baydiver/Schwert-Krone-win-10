import { GOOD_IDS, seasonName } from '../../engine/data';
import type { GoodId, LogKind, TurnReport } from '../../engine/types';
import type { App } from '../app';
import { fmt, h, signed } from '../dom';
import { goodChip, row, section } from './common';

const KIND_LABEL: Record<LogKind, string> = {
  info: 'Info',
  econ: 'Wirtschaft',
  diplo: 'Diplomatie',
  war: 'Krieg',
  battle: 'Schlacht',
  tech: 'Erfindung',
};

export function financeSection(r: TurnReport): HTMLElement {
  const total = r.taxes + r.goldIncome + r.tradeIncome - r.tradeCost - r.upkeep;
  return section(
    'Finanzen der letzten Runde',
    row('Steuern', signed(r.taxes)),
    r.goldIncome ? row('Goldminen', signed(r.goldIncome)) : null,
    row('Verkäufe', signed(r.tradeIncome)),
    row('Einkäufe', signed(-r.tradeCost)),
    row('Unterhalt Armee & Festungen', signed(-r.upkeep)),
    row('Saldo', h('b', { class: total >= 0 ? 'pos' : 'neg' }, signed(total)), 'total'),
  );
}

function goodsList(rec: Partial<Record<GoodId, number>>): HTMLElement {
  const items = GOOD_IDS.filter((g) => (rec[g] ?? 0) > 0).map((g) => goodChip(g, rec[g]));
  return h('span', { class: 'chips' }, ...(items.length ? items : [h('span', { class: 'muted' }, '–')]));
}

export function productionSection(r: TurnReport): HTMLElement {
  return section(
    'Wirtschaft der letzten Runde',
    row('Angeliefert', goodsList(r.delivered)),
    row('Hergestellt', goodsList(r.produced)),
    row('Verkauft', goodsList(r.sold)),
    row('Gekauft', goodsList(r.bought)),
    row('Arbeitskraft', `${fmt(r.laborUsed)} von ${fmt(r.laborTotal)} genutzt`),
    row('Nahrung', `${r.foodEaten} von ${r.foodNeed} gedeckt${r.starving ? ` – ${r.starving} hungern!` : ''}`),
    r.lostTransport ? row('Liegengeblieben', `${r.lostTransport} Einheiten (Bahn-Transportengpass)`) : null,
    r.seaDelivered || r.seaLost ? row('Küstentransport', `${r.seaDelivered} verschifft${r.seaLost ? `, ${r.seaLost} blieben in Häfen liegen` : ''}`) : null,
    row('Außenhandel', `${r.tradeVolume} von ${r.tradeCapacity} Einheiten Laderaum`),
    r.rations ? row('Heeresproviant', `${r.rations - r.rationsMissing} von ${r.rations} Konserven${r.rationsMissing ? ' – Heer unversorgt!' : ''}`) : null,
    r.disbanded ? row('Entlassen', `${r.disbanded} Einheit (leere Kasse)`) : null,
  );
}

export function renderChronicle(app: App): HTMLElement {
  const s = app.state!;
  const me = s.player;
  const n = s.nations[me];
  const root = h('div', { class: 'panel' });
  if (n.report) {
    root.append(financeSection(n.report), productionSection(n.report));
  }
  const filter = h('label', { class: 'check' }, h('input', {
    type: 'checkbox',
    checked: app.logOnlyMine,
    onchange: (e: Event) => {
      app.logOnlyMine = (e.target as HTMLInputElement).checked;
      app.refresh();
    },
  }), ' nur Ereignisse, die mein Reich betreffen (und Kriege)');
  const entries = s.log
    .filter((l) => !app.logOnlyMine || l.nations.length === 0 || l.nations.includes(me) || l.kind === 'war')
    .slice(-150)
    .reverse();
  const list = h('div', { class: 'log' });
  let lastTurn = -1;
  for (const e of entries) {
    if (e.turn !== lastTurn) {
      list.append(h('div', { class: 'log-turn' }, seasonName(e.turn)));
      lastTurn = e.turn;
    }
    list.append(h('div', { class: `log-entry ${e.kind}` }, h('span', { class: 'log-kind' }, KIND_LABEL[e.kind]), h('span', null, e.text)));
  }
  root.append(section('Chronik', filter, list));
  return root;
}
