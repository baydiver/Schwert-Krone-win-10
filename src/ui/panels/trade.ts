import { setTradeOrder } from '../../engine/actions';
import { GOODS, GOOD_IDS } from '../../engine/data';
import type { GoodId } from '../../engine/types';
import { buyPrice, sellPrice, tradeTreatyCount } from '../../engine/world';
import type { App } from '../app';
import { fmt, fmt1, h, signed } from '../dom';
import { goodName, note, section, sparkline, stepper } from './common';

export function renderTrade(app: App): HTMLElement {
  const s = app.state!;
  const me = s.player;
  const n = s.nations[me];
  const root = h('div', { class: 'panel' });
  const treaties = tradeTreatyCount(s, me);
  root.append(
    section(
      'Weltmarkt',
      h(
        'p',
        { class: 'muted' },
        `Aufträge werden am Ende jeder Runde ausgeführt und gelten weiter, bis du sie änderst. Du erhältst ${90 + Math.min(3, treaties) * 2} % des Marktpreises beim Verkauf (+2 % je Handelsabkommen, höchstens +6 %) und zahlst 110 % beim Einkauf. Große Mengen drücken bzw. treiben den Preis.`,
      ),
    ),
  );

  let expectIn = 0;
  let expectOut = 0;
  const rows = GOOD_IDS.map((g) => {
    const price = s.market.price[g];
    const hist = s.market.history[g];
    const prev = hist.length >= 2 ? hist[hist.length - 2] : price;
    const trend = price > prev * 1.02 ? '▲' : price < prev * 0.98 ? '▼' : '•';
    const trendCls = price > prev * 1.02 ? 'pos' : price < prev * 0.98 ? 'neg' : 'muted';
    const sellAmt = n.sell[g] ?? 0;
    const buyAmt = n.buy[g] ?? 0;
    const side: 'none' | 'buy' | 'sell' = sellAmt > 0 ? 'sell' : buyAmt > 0 ? 'buy' : 'none';
    const amount = side === 'sell' ? sellAmt : side === 'buy' ? buyAmt : 0;
    if (side === 'sell') expectIn += Math.min(amount, n.stock[g]) * sellPrice(s, me, g);
    if (side === 'buy') expectOut += amount * buyPrice(s, g);
    const sideSelect = h(
      'select',
      {
        class: 'select small',
        onchange: () => {
          const v = sideSelect.value as 'none' | 'buy' | 'sell';
          if (v === 'none') {
            setTradeOrder(s, me, g, 'buy', 0);
            setTradeOrder(s, me, g, 'sell', 0);
          } else {
            setTradeOrder(s, me, g, v, Math.max(1, amount || (v === 'sell' ? Math.max(1, Math.floor(n.stock[g] / 2)) : 2)));
          }
          app.refresh();
        },
      },
      h('option', { value: 'none', selected: side === 'none' }, '–'),
      h('option', { value: 'sell', selected: side === 'sell' }, 'Verkaufen'),
      h('option', { value: 'buy', selected: side === 'buy' }, 'Kaufen'),
    ) as HTMLSelectElement;
    const amountCtl =
      side === 'none'
        ? h('span', { class: 'muted' }, '')
        : stepper(amount, 0, 999, (v) => {
            setTradeOrder(s, me, g, side, v);
            app.refresh();
          });
    const sum =
      side === 'sell'
        ? h('span', { class: 'pos' }, `+${fmt(Math.min(amount, n.stock[g]) * sellPrice(s, me, g))}`)
        : side === 'buy'
          ? h('span', { class: 'neg' }, `−${fmt(amount * buyPrice(s, g))}`)
          : h('span', { class: 'muted' }, '');
    return h(
      'tr',
      null,
      h('td', null, goodName(g), h('div', { class: 'muted small' }, `Lager: ${fmt(n.stock[g])}`)),
      h(
        'td',
        { class: 'num', title: `Basispreis ${GOODS[g].basePrice} · Verkauf ${sellPrice(s, me, g)} / Kauf ${buyPrice(s, g)}` },
        h('span', { class: trendCls }, trend),
        h('b', null, ` ${fmt1(price)}`),
        h('div', { class: 'muted small' }, `V ${sellPrice(s, me, g)} / K ${buyPrice(s, g)}`),
        sparkline(hist.slice(-20), 64, 14),
      ),
      h('td', null, h('div', { class: 'trade-ctl' }, sideSelect, amountCtl, sum)),
    );
  });

  root.append(
    section(
      'Lager und Aufträge',
      h(
        'table',
        { class: 'table trade' },
        h(
          'thead',
          null,
          h('tr', null, h('th', null, 'Gut'), h('th', { class: 'num' }, 'Preis'), h('th', null, 'Auftrag je Runde')),
        ),
        h('tbody', null, ...rows),
      ),
      h(
        'div',
        { class: 'trade-sum' },
        h('span', null, `Erwartete Erlöse: `, h('b', { class: 'pos' }, `+${fmt(expectIn)}`)),
        h('span', null, ` · Ausgaben: `, h('b', { class: 'neg' }, `−${fmt(expectOut)}`)),
        h('span', null, ` · Saldo: `, h('b', null, signed(expectIn - expectOut))),
      ),
      expectOut > n.treasury + expectIn ? note('Die Staatskasse reicht nicht für alle Käufe – es wird nur gekauft, was bezahlbar ist.', 'warn') : null,
      h(
        'div',
        { class: 'actions two' },
        h(
          'button',
          {
            class: 'btn small',
            onclick: () => {
              for (const g of GOOD_IDS) {
                setTradeOrder(s, me, g, 'buy', 0);
                setTradeOrder(s, me, g, 'sell', 0);
              }
              app.refresh();
            },
          },
          'Alle Aufträge löschen',
        ),
        h(
          'button',
          {
            class: 'btn small',
            title: 'Verkauft alle Rohstoffe, die deine Betriebe nicht verarbeiten können',
            onclick: () => {
              suggestSales(app);
              app.refresh();
            },
          },
          'Überschüsse verkaufen',
        ),
      ),
    ),
  );
  return root;
}

/** Schlägt Verkaufsaufträge für offensichtliche Überschüsse vor. */
function suggestSales(app: App): void {
  const s = app.state!;
  const me = s.player;
  const n = s.nations[me];
  const keep: Partial<Record<GoodId, number>> = {
    getreide: (n.workers + n.skilled) * 2,
    vieh: 6,
    holz: 3 * n.buildings.saegewerk,
    kohle: 3 * n.buildings.stahlwerk,
    erz: 3 * n.buildings.stahlwerk,
    wolle: 3 * n.buildings.weberei,
    bauholz: 10,
    stahl: 10,
    tuch: 6,
    maschinen: 4,
    waren: 6,
  };
  for (const g of GOOD_IDS) {
    const surplus = n.stock[g] - (keep[g] ?? 0);
    if (surplus > 0 && !(n.buy[g] ?? 0)) setTradeOrder(s, me, g, 'sell', surplus);
  }
}
