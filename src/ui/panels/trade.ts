import { setTradeOrder, togglePreferred } from '../../engine/actions';
import { GOODS, GOOD_IDS } from '../../engine/data';
import type { GoodId } from '../../engine/types';
import { rationNeed, tradeCapacity } from '../../engine/economy';
import { buyPrice, sellPrice, tradePrice, tradeTreatyCount, worldMarketQuota } from '../../engine/world';
import type { App } from '../app';
import { fmt, fmt1, h, signed } from '../dom';
import { flag, goodChip, goodName, note, section, sparkline, stepper } from './common';

export function renderTrade(app: App): HTMLElement {
  const s = app.state!;
  const me = s.player;
  const n = s.nations[me];
  const root = h('div', { class: 'panel' });
  const treaties = tradeTreatyCount(s, me);
  const cap = tradeCapacity(s, me);
  const quota = worldMarketQuota(s);
  let ordered = 0;
  for (const g of GOOD_IDS) ordered += (n.sell[g] ?? 0) + (n.buy[g] ?? 0);
  const r = n.report;
  const partners = r ? Object.entries(r.partners).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]) : [];
  const minors = r ? Object.entries(r.minorPartners ?? {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]) : [];
  root.append(
    section(
      'Handel',
      h(
        'p',
        { class: 'muted' },
        `Aufträge gelten jede Runde, bis du sie änderst. Zuerst handeln Kleinstaaten, in denen du eine Gesandtschaft hast: Sie kaufen Fertigwaren für 105 % und verkaufen ihre Rohstoffe für 95 % des Handelspreises – das stärkt deinen Einfluss. Danach wird mit anderen Großmächten gehandelt (Embargos ausgenommen, Handelspartner bevorzugt). Was übrig bleibt, verkauft der Weltmarkt für ${85 + Math.min(3, treaties) * 2} % bzw. liefert für 115 % des Preises${Number.isFinite(quota) ? ` – aber höchstens ${quota} Einheiten je Ware und Runde. Für größere Mengen brauchst du Partner; Unverkauftes bleibt im Lager` : ''}.`,
      ),
      h(
        'div',
        { class: `kv ${ordered > cap ? 'warn' : ''}` },
        h('span', { class: 'k' }, 'Laderaum je Runde'),
        h('span', { class: 'v' }, `${cap} Einheiten · beauftragt ${ordered}${r ? ` · zuletzt gehandelt ${r.tradeVolume}` : ''}`),
      ),
      ordered > cap ? note('Mehr beauftragt als Laderaum vorhanden – alle Aufträge werden anteilig gekürzt. Mehr Handelsschiffe bauen (Industrie).', 'warn') : null,
      partners.length
        ? h('div', { class: 'small' }, 'Handelspartner der letzten Runde: ', partners.map(([id, v]) => `${s.nations[Number(id)].name} (${v})`).join(', '))
        : null,
      minors.length
        ? h('div', { class: 'small' }, 'Kleinstaaten der letzten Runde: ', minors.map(([id, v]) => `${s.provinces[Number(id)].name} (${v})`).join(', '))
        : null,
    ),
  );

  root.append(offersSection(app));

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
    if (side === 'sell') expectIn += Math.min(amount, n.stock[g], quota) * sellPrice(s, me, g);
    if (side === 'buy') expectOut += amount * tradePrice(s, g);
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
        ? h('span', { class: 'pos' }, `+${fmt(Math.min(amount, n.stock[g], quota) * sellPrice(s, me, g))}`)
        : side === 'buy'
          ? h('span', { class: 'neg' }, `−${fmt(amount * tradePrice(s, g))}`)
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
        h('div', { class: 'muted small', title: 'Handelspreis zwischen Nationen / Weltmarkt Verkauf / Weltmarkt Kauf' }, `H ${tradePrice(s, g)} · W ${sellPrice(s, me, g)}/${buyPrice(s, g)}`),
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
        h('span', null, `Mindesterlös: `, h('b', { class: 'pos' }, `+${fmt(expectIn)}`)),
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
    getreide: (n.workers + n.skilled + n.experts) * 2 + 2 * n.buildings.konservenfabrik,
    vieh: 6 + 2 * n.buildings.konservenfabrik,
    konserven: rationNeed(s, me) * 3 + 4,
    ruestung: 6,
    holz: 3 * n.buildings.saegewerk + 2 * n.buildings.papiermuehle,
    kohle: 3 * n.buildings.stahlwerk,
    erz: 3 * n.buildings.stahlwerk,
    wolle: 3 * n.buildings.weberei,
    baumwolle: 3 * n.buildings.spinnerei,
    erdoel: 2 * n.buildings.raffinerie,
    obst: 2,
    fisch: 2,
    bauholz: 10,
    stahl: 10,
    tuch: 6,
    papier: 6,
    brennstoff: 4 * n.buildings.kraftwerk,
    maschinen: 4,
    waren: 6,
    kleidung: 5,
    moebel: 5,
  };
  for (const g of GOOD_IDS) {
    const surplus = n.stock[g] - (keep[g] ?? 0);
    if (surplus > 0 && !(n.buy[g] ?? 0)) setTradeOrder(s, me, g, 'sell', surplus);
  }
}

/** Angebote und Gesuche der anderen Großmächte, bevorzugte Handelspartner. */
function offersSection(app: App): HTMLElement {
  const s = app.state!;
  const me = s.player;
  const n = s.nations[me];
  const others = s.nations.filter((o) => o.alive && o.id !== me);
  const chips = (rec: Partial<Record<GoodId, number>>) => {
    const list = (Object.entries(rec) as Array<[GoodId, number]>).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    return list.length ? h('span', { class: 'chips' }, ...list.slice(0, 6).map(([g, v]) => goodChip(g, v))) : h('span', { class: 'muted' }, '–');
  };
  return section(
    'Angebote der Großmächte',
    h('p', { class: 'muted small' }, 'Was die anderen Mächte zuletzt angeboten und gesucht haben. Bevorzugte Partner werden bei deinen Einkäufen zuerst bedient (vor Partnern mit Handelsabkommen).'),
    h(
      'table',
      { class: 'table compact' },
      h('thead', null, h('tr', null, h('th', null, 'Nation'), h('th', null, 'bietet an'), h('th', null, 'sucht'), h('th', null, ''))),
      h(
        'tbody',
        null,
        ...others.map((o) => {
          const blocked = s.war[me][o.id] || n.embargo.includes(o.id) || o.embargo.includes(me);
          const pref = n.preferred?.includes(o.id) ?? false;
          return h(
            'tr',
            null,
            h('td', null, flag(o.color, 12), ` ${o.name}`),
            h('td', null, blocked ? h('span', { class: 'bad small' }, s.war[me][o.id] ? 'Krieg' : 'Embargo') : chips(o.sell)),
            h('td', null, blocked ? '' : chips(o.buy)),
            h(
              'td',
              null,
              h(
                'button',
                {
                  class: `btn small ${pref ? 'active' : ''}`,
                  disabled: blocked,
                  title: pref ? 'Nicht mehr bevorzugen' : 'Beim Einkauf zuerst bei dieser Nation kaufen',
                  onclick: () => app.act(togglePreferred(s, me, o.id), false),
                },
                pref ? 'Bevorzugt ✓' : 'Bevorzugen',
              ),
            ),
          );
        }),
      ),
    ),
  );
}
