/**
 * Oberfläche der Seestreitkräfte: Seegebiete, Flottenbefehle, Schiffbau.
 */
import { SHIPS, SHIP_TYPES, TRANSPORT_CAPACITY, unitCount } from '../../engine/data';
import { LANDING_FACTOR, provinceDefensePower } from '../../engine/military';
import {
  buildWarship,
  buildWarshipCheck,
  fleetCapacity,
  fleetSpeed,
  fleetsIn,
  landingTargets,
  loadCheck,
  loadTroops,
  ownCoast,
  setCourse,
  setLanding,
  shipCost,
  unloadTroops,
  zonePath,
} from '../../engine/naval';
import type { Fleet, GameState, NavalReport, ShipType } from '../../engine/types';
import {
  armyAttack,
  availableUnits,
  blockadedZones,
  fleetsOf,
  homePortStatus,
  nationName,
  shipAttack,
  shipDefense,
  shipName,
} from '../../engine/world';
import type { App } from '../app';
import { fmt, h } from '../dom';
import { actionButton, flag, note, row, section, unitsLine } from './common';

function shipsText(s: GameState, f: { owner: number; ships: Record<ShipType, number> }): string {
  const n = s.nations[f.owner];
  const parts: string[] = [];
  if (f.ships.kriegsschiff) parts.push(`${f.ships.kriegsschiff} × ${shipName(n, 'kriegsschiff')}`);
  if (f.ships.transporter) parts.push(`${f.ships.transporter} × ${shipName(n, 'transporter')}`);
  return parts.join(', ') || 'keine Schiffe';
}

function turnsTo(s: GameState, f: Fleet): number {
  if (f.dest === null) return 0;
  return Math.ceil(zonePath(s, f.zone, f.dest).length / fleetSpeed(s, f));
}

/** Befehle für eine eigene Flotte. */
export function fleetControls(app: App, f: Fleet): HTMLElement {
  const s = app.state!;
  const me = s.player;
  const n = s.nations[me];
  const box = h('div', { class: 'fleet-box' });
  const cargo = unitCount(f.cargo);
  const cap = fleetCapacity(f);
  box.append(h('div', { class: 'fleet-head' }, flag(n.color, 12), h('b', null, ` ${shipsText(s, f)}`)), row('Standort', s.seaZones[f.zone].name));
  if (f.dest !== null) box.append(row('Kurs', `${s.seaZones[f.dest].name} (${turnsTo(s, f)} ${turnsTo(s, f) === 1 ? 'Runde' : 'Runden'})`));
  if (cap) box.append(row('Laderaum', `${cargo} von ${cap} Einheiten`));
  if (cargo) box.append(row('An Bord', unitsLine(f.cargo)));
  if (f.landing !== null) box.append(row('Landung', `in ${s.provinces[f.landing].name} am Rundenende${f.dest !== null ? ' nach der Ankunft' : ''}`, 'bad'));
  const actions = h('div', { class: 'fleet-actions' });
  actions.append(
    h(
      'button',
      {
        class: `btn small ${app.renderer.fleetMode === f.id ? 'active' : ''}`,
        title: 'Danach ein Seegebiet auf der Karte anklicken',
        onclick: () => app.startFleetCourse(f.id),
      },
      'Kurs setzen …',
    ),
  );
  if (f.dest !== null) actions.append(h('button', { class: 'btn small', onclick: () => app.act(setCourse(s, me, f.id, null), false) }, 'Auf Position bleiben'));
  box.append(actions);

  // Ein- und Ausschiffen
  if (f.ships.transporter > 0 && f.dest === null) {
    for (const p of ownCoast(s, f)) {
      const avail = unitCount(availableUnits(s, p.id));
      if (avail > 0 && cargo < cap) {
        box.append(
          actionButton(`Truppen aus ${p.name} einschiffen (${Math.min(avail, cap - cargo)})`, loadCheck(s, me, f.id, p.id), () => app.act(loadTroops(s, me, f.id, p.id), false), {
            small: true,
          }),
        );
      }
      if (cargo > 0) {
        box.append(actionButton(`In ${p.name} ausschiffen`, { ok: true, msg: '' }, () => app.act(unloadTroops(s, me, f.id, p.id), false), { small: true }));
      }
    }
  }
  // Landung
  if (cargo > 0) {
    if (f.landing !== null) {
      box.append(h('button', { class: 'btn small', onclick: () => app.act(setLanding(s, me, f.id, null), false) }, 'Landung absagen'));
    } else {
      const targets = landingTargets(s, f);
      for (const p of targets) {
        const att = armyAttack(n, f.cargo) * LANDING_FACTOR;
        const def = provinceDefensePower(s, p.id, f.cargo.art);
        const ratio = def > 0 ? att / def : 99;
        const verdict = ratio >= 1.6 ? 'gute Aussichten' : ratio >= 1.1 ? 'ausgeglichen' : 'riskant';
        box.append(
          actionButton(`Landung in ${p.name} (${nationName(s, p.owner)})`, { ok: true, msg: '' }, () => app.act(setLanding(s, me, f.id, p.id), false), {
            small: true,
            danger: true,
          }),
          h('div', { class: 'muted small' }, `Kraft ${fmt(att)} gegen ${fmt(def)} – ${verdict}`),
        );
      }
      if (!targets.length && f.dest === null) box.append(h('p', { class: 'muted small' }, 'Keine feindliche Küste an diesem Seegebiet – setze Kurs auf ein Gebiet vor der Zielprovinz.'));
    }
  }
  return box;
}

/** Panel für ein ausgewähltes Seegebiet. */
export function renderSeaZone(app: App, zoneId: number): HTMLElement {
  const s = app.state!;
  const me = s.player;
  const zone = s.seaZones[zoneId];
  const root = h('div', { class: 'panel' });
  const coast = zone.coast.map((p) => s.provinces[p]);
  const sec = section(
    zone.name,
    row('Seegebiet', `${zone.tiles.length} Felder · ${zone.neighbors.length} Nachbargebiete`),
    coast.length
      ? row(
          'Küste',
          h(
            'span',
            null,
            ...coast.map((p, i) =>
              h('span', { class: 'coast-link', onclick: () => app.selectProvince(p.id) }, i ? ', ' : '', p.owner >= 0 ? flag(s.nations[p.owner].color, 10) : null, ` ${p.name}`),
            ),
          ),
        )
      : row('Küste', 'offene See'),
  );
  if (blockadedZones(s, me).has(zoneId)) sec.append(note('Feindliche Kriegsschiffe kontrollieren dieses Gebiet.', 'bad'));
  root.append(sec);

  const here = fleetsIn(s, zoneId);
  const foreign = here.filter((f) => f.owner !== me);
  if (foreign.length) {
    const owners = [...new Set(foreign.map((f) => f.owner))];
    root.append(
      section(
        'Fremde Flotten',
        ...owners.map((o) => {
          const ships = { kriegsschiff: 0, transporter: 0 };
          for (const f of foreign) if (f.owner === o) for (const t of SHIP_TYPES) ships[t] += f.ships[t];
          return h(
            'div',
            { class: 'fleet-head' },
            flag(s.nations[o].color, 12),
            ` ${s.nations[o].name}: ${shipsText(s, { owner: o, ships })}`,
            s.war[me][o] ? h('span', { class: 'tag attack' }, 'Feind') : null,
          );
        }),
      ),
    );
  }
  const mine = here.filter((f) => f.owner === me);
  const fs = section('Eigene Flotten');
  if (mine.length) for (const f of mine) fs.append(fleetControls(app, f));
  else fs.append(h('p', { class: 'muted' }, 'Keine eigenen Schiffe in diesem Gebiet.'));
  root.append(fs);
  return root;
}

/** Abschnitt „Flotte“ im Militär-Reiter. */
export function fleetSection(app: App): HTMLElement {
  const s = app.state!;
  const me = s.player;
  const n = s.nations[me];
  const sec = section('Kriegsmarine');
  const status = homePortStatus(s, me);
  if (status === 'none') {
    sec.append(note('Ohne Küstenhauptstadt oder Hafen am Schienennetz gibt es keine Werft. Pioniere bauen Häfen an der Küste.', 'info'));
  } else if (status === 'blockaded') {
    sec.append(note('Alle Heimathäfen sind blockiert: kein Schiffbau, kein Seehandel, keine Verschiffung von Rohstoffen.', 'bad'));
  }
  for (const t of SHIP_TYPES) {
    const def = SHIPS[t];
    sec.append(
      h(
        'div',
        { class: 'unit-card' },
        h('div', { class: 'unit-info' }, h('b', null, shipName(n, t)), h('span', { class: 'muted small' }, ` · ${def.name}`),
          h(
            'div',
            { class: 'muted small' },
            t === 'kriegsschiff'
              ? `Angriff ${shipAttack(n, t)} · Verteidigung ${shipDefense(n, t)} · Unterhalt ${def.upkeep} Taler/Runde`
              : `Trägt ${TRANSPORT_CAPACITY} Einheiten · Verteidigung ${shipDefense(n, t)} · Unterhalt ${def.upkeep} Taler/Runde`,
          ),
          actionButton('Bauen', buildWarshipCheck(s, me, t), () => app.act(buildWarship(s, me, t)), { cost: shipCost(t), nation: n, small: true }),
        ),
      ),
    );
  }
  const fleets = fleetsOf(s, me);
  if (fleets.length) {
    sec.append(
      h(
        'table',
        { class: 'table compact clickable' },
        h('thead', null, h('tr', null, h('th', null, 'Seegebiet'), h('th', null, 'Schiffe'), h('th', null, 'Auftrag'))),
        h(
          'tbody',
          null,
          ...fleets.map((f) =>
            h(
              'tr',
              { onclick: () => app.select(s.seaZones[f.zone].center, true) },
              h('td', null, s.seaZones[f.zone].name),
              h('td', { class: 'small' }, shipsText(s, f), unitCount(f.cargo) ? ` · ${unitCount(f.cargo)} Einheiten an Bord` : ''),
              h(
                'td',
                { class: 'small' },
                f.landing !== null ? `Landung ${s.provinces[f.landing].name}` : f.dest !== null ? `→ ${s.seaZones[f.dest].name}` : '–',
              ),
            ),
          ),
        ),
      ),
      h('p', { class: 'muted small' }, 'Klicke auf eine Flotte oder auf ein Seegebiet, um Befehle zu erteilen. Taste F springt zur nächsten Flotte.'),
    );
  } else {
    sec.append(h('p', { class: 'muted' }, 'Du hast keine Kriegsschiffe oder Transporter.'));
  }
  return sec;
}

/** Seeschlachten für Berichte. */
export function navalBattleRows(s: GameState, list: NavalReport[]): HTMLElement[] {
  const me = s.player;
  return list.map((b) => {
    const lostMine = b.attacker === me ? b.attackerLost : b.defenderLost;
    const lostTheirs = b.attacker === me ? b.defenderLost : b.attackerLost;
    const sum = (x: Record<ShipType, number>) => x.kriegsschiff + x.transporter;
    const won = sum(lostTheirs) > sum(lostMine);
    return h(
      'div',
      { class: `battle ${won ? 'won' : 'lost'}` },
      h('b', null, `Seeschlacht in der ${b.zoneName}`),
      h(
        'span',
        { class: 'small' },
        ` – ${nationName(s, b.attacker)} gegen ${nationName(s, b.defender)}. Versenkt: ${sum(b.attackerLost)} zu ${sum(b.defenderLost)} Schiffe${b.troopsLost ? `, ${b.troopsLost} Einheiten ertrunken` : ''}.`,
      ),
    );
  });
}
