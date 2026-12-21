import { cancelOrder, recruitUnit, recruitUnitCheck, unitCost } from '../../engine/actions';
import { UNITS, UNIT_TYPES, unitCount } from '../../engine/data';
import { armyUpkeep, rationNeed } from '../../engine/economy';
import { militaryStrength, nationName, totalUnits, unitAttack, unitDefense, unitName } from '../../engine/world';
import type { App } from '../app';
import { fmt, h, raw } from '../dom';
import { unitIcon } from '../icons';
import { actionButton, flag, note, row, section, unitsLine } from './common';
import { fleetSection, navalBattleRows } from './naval';

export function renderMilitary(app: App): HTMLElement {
  const s = app.state!;
  const me = s.player;
  const n = s.nations[me];
  const root = h('div', { class: 'panel' });

  const wars = s.nations.filter((o) => o.alive && s.war[me][o.id]);
  if (wars.length) {
    root.append(
      note(
        h('span', null, 'Im Krieg mit: ', ...wars.map((w, i) => h('span', null, i ? ', ' : '', flag(w.color, 12), ` ${w.name}`))),
        'bad',
      ),
    );
  }

  // ---------- Rekrutierung ----------
  const rec = section(
    'Truppen aufstellen',
    h('p', { class: 'muted small' }, `Neue Einheiten erscheinen sofort in ${n.capitalName}. Jede Einheit benötigt einen Rekruten aus der Landbevölkerung (${n.rural}).`),
  );
  for (const t of UNIT_TYPES) {
    const def = UNITS[t];
    rec.append(
      h(
        'div',
        { class: 'unit-card' },
        raw(unitIcon(t, 30), 'unit-ico'),
        h(
          'div',
          { class: 'unit-info' },
          h('b', null, unitName(n, t)),
          h('span', { class: 'muted small' }, ` · ${def.name}`),
          h('div', { class: 'muted small' }, `Angriff ${unitAttack(n, t)} · Verteidigung ${unitDefense(n, t)} · Unterhalt ${def.upkeep} Taler/Runde`),
          actionButton('Aufstellen', recruitUnitCheck(s, me, t), () => app.act(recruitUnit(s, me, t)), {
            cost: unitCost(t),
            nation: n,
            small: true,
          }),
        ),
      ),
    );
  }
  root.append(rec);

  // ---------- Armee ----------
  const total = totalUnits(s, me);
  const army = section(
    'Armee',
    row('Einheiten', unitsLine(total)),
    row('Kampfkraft', fmt(militaryStrength(s, me))),
    row('Unterhalt', `${fmt(armyUpkeep(s, me))} Taler je Runde (inkl. Festungen und Kolonnen)`),
    row('Proviant', `${rationNeed(s, me)} Konserven je Runde · Lager ${n.stock.konserven}`),
    n.unsupplied ? note('Das Heer war in der letzten Runde unzureichend versorgt und kämpft mit 80 % seiner Kraft.', 'bad') : null,
  );
  const garrisons = s.provinces.filter((p) => p.owner === me && unitCount(p.garrison) > 0);
  if (garrisons.length) {
    army.append(
      h(
        'table',
        { class: 'table compact clickable' },
        h('thead', null, h('tr', null, h('th', null, 'Provinz'), h('th', null, 'Truppen'), h('th', null, 'Grenze zu'))),
        h(
          'tbody',
          null,
          ...garrisons.map((p) => {
            const borders = new Set<string>();
            for (const q of p.neighbors) {
              const o = s.provinces[q].owner;
              if (o !== me) borders.add(nationName(s, o));
            }
            const threatened = p.neighbors.some((q) => {
              const o = s.provinces[q].owner;
              return o >= 0 && s.war[me][o];
            });
            return h(
              'tr',
              { onclick: () => app.selectProvince(p.id), class: threatened ? 'threat' : '' },
              h('td', null, p.name, p.fort ? ` (Festung ${p.fort})` : ''),
              h('td', null, unitsLine(p.garrison)),
              h('td', { class: 'small' }, [...borders].join(', ') || '–'),
            );
          }),
        ),
      ),
      h('p', { class: 'muted small' }, 'Klicke auf eine Provinz, um Truppen zu verlegen oder anzugreifen.'),
    );
  } else {
    army.append(h('p', { class: 'muted' }, 'Du hast keine Truppen.'));
  }
  root.append(army);

  // ---------- Kriegsmarine ----------
  root.append(fleetSection(app));

  // ---------- Befehle ----------
  const myOrders = s.orders.filter((o) => o.owner === me);
  root.append(
    section(
      'Befehle dieser Runde',
      myOrders.length
        ? h(
            'div',
            null,
            ...myOrders.map((o) =>
              h(
                'div',
                { class: 'order-row' },
                h('span', null, `${s.provinces[o.from].name} → ${s.provinces[o.to].name}`),
                unitsLine(o.units),
                h('span', { class: s.provinces[o.to].owner === me ? 'tag move' : 'tag attack' }, s.provinces[o.to].owner === me ? 'Verlegung' : 'Angriff'),
                h('button', { class: 'btn small', onclick: () => { cancelOrder(s, me, o.id); app.refresh(); } }, 'Aufheben'),
              ),
            ),
          )
        : h('p', { class: 'muted' }, 'Keine Befehle erteilt.'),
    ),
  );

  // ---------- Schlachten ----------
  const battles = s.battles.filter((b) => b.attacker === me || b.defender === me);
  const naval = (s.navalBattles ?? []).filter((b) => b.attacker === me || b.defender === me);
  if (naval.length) root.append(section('Seeschlachten der letzten Runde', ...navalBattleRows(s, naval)));
  if (battles.length) {
    root.append(
      section(
        'Schlachten der letzten Runde',
        ...battles.map((b) => {
          const won = (b.attacker === me && b.captured) || (b.defender === me && !b.captured);
          return h(
            'div',
            { class: `battle ${won ? 'won' : 'lost'}` },
            h('b', null, `${b.provinceName}: ${won ? 'Sieg' : 'Niederlage'}`),
            h('div', { class: 'small' }, `${nationName(s, b.attacker)} ${b.landing ? 'landet bei' : 'greift'} ${nationName(s, b.defender)}${b.landing ? '' : ' an'}.`),
            h('div', { class: 'small' }, 'Angreifer: ', unitsLine(b.attackerBefore), ' Verluste: ', unitsLine(b.attackerLost, '0')),
            h('div', { class: 'small' }, 'Verteidiger: ', unitsLine(b.defenderBefore), ' Verluste: ', unitsLine(b.defenderLost, '0')),
          );
        }),
      ),
    );
  }
  return root;
}
