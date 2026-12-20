import {
  acquireCheck,
  acquireProvince,
  buildFort,
  buildRail,
  cancelOrder,
  developCheck,
  developCost,
  developTile,
  DRAIN_COST,
  drainCheck,
  drainSwamp,
  fortCheck,
  fortCost,
  orderCheck,
  orderMove,
  railCheck,
  railCost,
} from '../../engine/actions';
import { TERRAINS, UNITS, UNIT_TYPES, unitCount, FORT_MAX } from '../../engine/data';
import { provinceDefensePower } from '../../engine/military';
import type { GoodId } from '../../engine/types';
import {
  armyAttack,
  availableUnits,
  connectedTiles,
  maxTileLevel,
  nationName,
  provinceDefenseBonus,
  provincePrice,
  tileOwner,
  tileYield,
} from '../../engine/world';
import type { App } from '../app';
import { fmt, h, raw } from '../dom';
import { unitIcon } from '../icons';
import { actionButton, flag, goodChip, note, row, section, stepper, unitsLine } from './common';

export function renderSelection(app: App): HTMLElement {
  const s = app.state!;
  const me = s.player;
  const n = s.nations[me];
  const root = h('div', { class: 'panel' });
  if (app.selectedTile < 0) {
    root.append(
      section(
        'Willkommen, Regent!',
        h('p', null, `Du führst ${n.title}. Baue Bahnen, erschließe Rohstoffe, stärke deine Industrie und behaupte dich gegen die anderen Großmächte.`),
        h(
          'ul',
          { class: 'hints' },
          h('li', null, 'Klicke auf ein Feld, um es auszuwählen.'),
          h('li', null, 'Ziehen mit der Maus verschiebt die Karte, das Mausrad zoomt.'),
          h('li', null, 'Mit „Bahnbau“ (Taste B) verlegst du Schienen. Nur angebundene Felder liefern Rohstoffe.'),
          h('li', null, 'In „Industrie“ verarbeitest du Rohstoffe, in „Handel“ kaufst und verkaufst du auf dem Weltmarkt.'),
          h('li', null, '„Runde beenden“ (Enter) lässt ein halbes Jahr vergehen.'),
        ),
        h('button', { class: 'btn', onclick: () => app.select(n.capitalTile, true) }, `Hauptstadt ${n.capitalName} anzeigen`),
      ),
    );
    return root;
  }

  const tile = app.selectedTile;
  const t = s.tiles[tile];
  if (t.terrain === 'wasser') {
    root.append(section('Meer', h('p', { class: 'muted' }, 'Offenes Meer. Hier gibt es nichts zu bauen.')));
    return root;
  }
  const owner = tileOwner(s, tile);
  const p = s.provinces[t.province];
  const own = owner === me;
  const isCapital = owner >= 0 && s.nations[owner].capitalTile === tile;

  // ---------- Feld ----------
  const fieldSection = section(isCapital ? `${s.nations[owner].capitalName} – Hauptstadt` : TERRAINS[t.terrain].name);
  const y = tileYield(s, tile);
  if (isCapital) {
    fieldSection.append(h('p', { class: 'muted' }, 'Die Hauptstadt ist Sitz der Industrie und Knotenpunkt des Schienennetzes. Ihr direktes Umland ist immer angebunden.'));
  } else if (y) {
    const cat = t.gold ? 'bergbau' : TERRAINS[t.terrain].category;
    const maxLvl = owner >= 0 ? maxTileLevel(s.nations[owner], cat) : 1;
    fieldSection.append(
      row('Rohstoff', h('span', null, goodChip(y.good, y.amount), ' je Runde')),
      row('Ausbaustufe', `${t.level} von ${maxLvl}${maxLvl < 3 ? ' (mehr mit Erfindungen)' : ''}`),
    );
    if (t.gold) fieldSection.append(note(`Goldvorkommen: jede Einheit bringt 45 Taler direkt in die Staatskasse.`, 'good'));
  } else {
    fieldSection.append(
      h('p', { class: 'muted' }, t.terrain === 'sumpf' ? 'Sumpfland liefert keine Rohstoffe. Mit „Melioration“ kann es trockengelegt werden.' : 'Dieses Feld liefert keine Rohstoffe.'),
    );
  }
  if (own && !isCapital) {
    const conn = connectedTiles(s, me);
    fieldSection.append(
      row(
        'Anbindung',
        conn[tile]
          ? h('span', { class: 'ok' }, '✔ angebunden')
          : h('span', { class: 'bad' }, '✖ nicht angebunden – Bahn bis an dieses Feld bauen'),
      ),
    );
  }
  if (t.river) {
    fieldSection.append(
      row('Fluss', TERRAINS[t.terrain].category === 'agrar' ? h('span', { class: 'ok' }, 'Flussaue: +1 Ertrag') : 'am Fluss gelegen'),
    );
  }
  fieldSection.append(row('Eisenbahn', t.rail ? 'Strecke vorhanden' : isCapital ? 'Knotenpunkt' : 'keine'));

  if (own && !isCapital) {
    const actions = h('div', { class: 'actions' });
    if (y) {
      actions.append(
        actionButton(
          `Ausbauen auf Stufe ${t.level + 1}`,
          developCheck(s, me, tile),
          () => app.act(developTile(s, me, tile)),
          { cost: t.level < 3 ? developCost(s, tile) : undefined, nation: n, primary: true },
        ),
      );
    }
    if (t.terrain === 'sumpf') {
      actions.append(actionButton('Trockenlegen', drainCheck(s, me, tile), () => app.act(drainSwamp(s, me, tile)), { cost: DRAIN_COST, nation: n }));
    }
    if (!t.rail) {
      actions.append(actionButton('Bahnstrecke bauen', railCheck(s, me, tile), () => app.act(buildRail(s, me, tile)), { cost: railCost(s, tile), nation: n }));
    }
    fieldSection.append(actions);
  }
  root.append(fieldSection);

  // ---------- Provinz ----------
  const ownerName = owner >= 0 ? s.nations[owner].title : 'Unabhängiger Kleinstaat';
  const provSection = section(
    h('span', null, `Provinz ${p.name}`),
    h('div', { class: 'owner-line' }, flag(owner >= 0 ? s.nations[owner].color : '#9a9284'), ownerName),
  );
  const resources = new Map<GoodId | 'gold', number>();
  for (const ti of p.tiles) {
    const yy = tileYield(s, ti);
    if (yy) resources.set(yy.good, (resources.get(yy.good) ?? 0) + yy.amount);
  }
  provSection.append(
    row('Felder', String(p.tiles.length)),
    row('Rohstoffe', h('span', { class: 'chips' }, ...[...resources.entries()].map(([g, a]) => goodChip(g, a)))),
    row('Verteidigung', `Festung ${p.fort}/${FORT_MAX} · Gelände +${Math.round(TERRAINS[s.tiles[p.center].terrain].defense * 100)} % · gesamt +${Math.round(provinceDefenseBonus(s, p) * 100)} %`),
    row('Truppen', unitsLine(p.garrison)),
  );

  if (owner === -1) {
    const price = provincePrice(s, p);
    provSection.append(
      note('Unabhängige Kleinstaaten können per Anschlussvertrag erworben oder von einer angrenzenden eigenen Provinz aus besetzt werden.'),
      actionButton(`Anschluss per Vertrag (${fmt(price)} Taler)`, acquireCheck(s, me, p.id), () => app.act(acquireProvince(s, me, p.id)), {
        primary: true,
      }),
    );
  } else if (!own) {
    const rel = Math.round(s.relations[me][owner]);
    const atWar = s.war[me][owner];
    provSection.append(
      row('Beziehung', `${rel > 0 ? '+' : ''}${rel}${atWar ? ' · IM KRIEG' : ''}`),
      h('button', { class: 'btn small', onclick: () => app.setTab('diplomatie') }, 'Zur Diplomatie'),
    );
  } else {
    provSection.append(
      actionButton(`Festung ausbauen (Stufe ${p.fort + 1})`, fortCheck(s, me, p.id), () => app.act(buildFort(s, me, p.id)), {
        cost: p.fort < FORT_MAX ? fortCost(p.fort) : undefined,
        nation: n,
      }),
    );
  }
  root.append(provSection);

  // ---------- Truppenbefehle ----------
  if (own && unitCount(p.garrison) > 0) root.append(orderSection(app, p.id));

  // Befehle, die in diese Provinz zielen
  const incoming = s.orders.filter((o) => o.owner === me && (o.to === p.id || o.from === p.id));
  if (incoming.length) {
    root.append(
      section(
        'Befehle dieser Runde',
        ...incoming.map((o) =>
          h(
            'div',
            { class: 'order-row' },
            h('span', null, `${s.provinces[o.from].name} → ${s.provinces[o.to].name}`),
            unitsLine(o.units),
            h('span', { class: s.provinces[o.to].owner === me ? 'tag move' : 'tag attack' }, s.provinces[o.to].owner === me ? 'Verlegung' : 'Angriff'),
            h('button', { class: 'btn small', onclick: () => { cancelOrder(s, me, o.id); app.refresh(); } }, 'Aufheben'),
          ),
        ),
      ),
    );
  }
  return root;
}

function orderSection(app: App, from: number): HTMLElement {
  const s = app.state!;
  const me = s.player;
  const n = s.nations[me];
  const p = s.provinces[from];
  const avail = availableUnits(s, from);
  const targets = p.neighbors.filter((q) => {
    const o = s.provinces[q].owner;
    return o === me || o === -1 || s.war[me][o];
  });
  const sec = section('Truppen bewegen / angreifen');
  if (unitCount(avail) === 0) {
    sec.append(h('p', { class: 'muted' }, 'Alle Einheiten dieser Provinz haben bereits Befehle.'));
    return sec;
  }
  if (targets.length === 0) {
    sec.append(h('p', { class: 'muted' }, 'Keine erreichbaren Ziele. Angriffe sind nur auf Kleinstaaten und Kriegsgegner möglich.'));
    return sec;
  }
  if (!app.orderDraft || app.orderDraft.from !== from || !targets.includes(app.orderDraft.to)) {
    app.orderDraft = { from, to: targets[0], units: { ...avail } };
  }
  const d = app.orderDraft;
  for (const t of UNIT_TYPES) d.units[t] = Math.min(d.units[t], avail[t]);
  const select = h(
    'select',
    {
      class: 'select',
      onchange: () => {
        d.to = Number(select.value);
        app.refresh();
      },
    },
    ...targets.map((q) => {
      const tp = s.provinces[q];
      const label = tp.owner === me ? `${tp.name} (eigene Provinz)` : `${tp.name} – Angriff (${nationName(s, tp.owner)})`;
      return h('option', { value: q, selected: q === d.to }, label);
    }),
  ) as HTMLSelectElement;
  sec.append(h('div', { class: 'form-row' }, h('label', null, 'Ziel'), select));
  for (const t of UNIT_TYPES) {
    if (avail[t] === 0) continue;
    sec.append(
      h(
        'div',
        { class: 'form-row' },
        h('label', null, raw(unitIcon(t, 16), 'ico'), ` ${UNITS[t].name}`),
        stepper(d.units[t], 0, avail[t], (v) => {
          d.units[t] = v;
          app.refresh();
        }),
        h('span', { class: 'muted' }, `von ${avail[t]}`),
      ),
    );
  }
  const target = s.provinces[d.to];
  const attack = target.owner !== me;
  if (attack) {
    const att = armyAttack(n, d.units);
    const def = provinceDefensePower(s, d.to, d.units.art);
    const ratio = def > 0 ? att / def : 99;
    const verdict = ratio >= 1.6 ? 'gute Aussichten' : ratio >= 1.1 ? 'ausgeglichen' : 'riskant';
    sec.append(
      note(
        `Angriffskraft ${fmt(att)} gegen Verteidigung ${fmt(def)} (${unitCount(target.garrison)} Einheiten, Festung ${target.fort}) – ${verdict}.`,
        ratio >= 1.6 ? 'good' : ratio >= 1.1 ? 'info' : 'warn',
      ),
    );
  }
  sec.append(
    actionButton(
      attack ? 'Angriff befehlen' : 'Verlegung befehlen',
      orderCheck(s, me, from, d.to, d.units),
      () => {
        const r = orderMove(s, me, from, d.to, { ...d.units });
        app.orderDraft = null;
        app.act(r, false);
      },
      { primary: true, danger: attack },
    ),
    h('p', { class: 'muted small' }, 'Bewegungen und Schlachten werden am Rundenende ausgeführt.'),
  );
  return sec;
}
