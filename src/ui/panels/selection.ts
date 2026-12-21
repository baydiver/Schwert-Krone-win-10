import { acquireCheck, acquireProvince, buildFort, cancelOrder, fortCheck, fortCost, orderCheck, orderMove } from '../../engine/actions';
import { cancelJob, civiliansAt, civiliansOf, jobLabel, jobOptions, orderJob, type JobOption } from '../../engine/civilians';
import { AID_COST, CIVILIANS, MINOR_LEGATION_COST, TERRAINS, UNIT_TYPES, unitCount, FORT_MAX } from '../../engine/data';
import { aidCheck, minorLegationCheck, openMinorLegation, sendAid } from '../../engine/diplomacy';
import { hexDistance } from '../../engine/hex';
import { provinceDefensePower } from '../../engine/military';
import type { Civilian, GameState, GoodId, JobKind } from '../../engine/types';
import {
  armyAttack,
  availableUnits,
  connectedTiles,
  hasHomePort,
  influenceOf,
  maxTileLevel,
  nationName,
  provinceDefenseBonus,
  provincePrice,
  tileCategory,
  tileOwner,
  tileTerrainName,
  tileYield,
  unitName,
} from '../../engine/world';
import type { App } from '../app';
import { fmt, h, raw } from '../dom';
import { civIcon, unitIcon } from '../icons';
import { renderSeaZone } from './naval';
import { concessionDelivery, concessionLimit, minorDemand, minorOffer } from '../../engine/minors';
import { confirmDialog } from '../modal';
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
          h('li', null, 'Kolonnen (Kreis-Symbole auf der Karte) erschließen das Land. Wähle ein Feld, um ihnen Aufträge zu geben; N springt zur nächsten freien Kolonne.'),
          h('li', null, 'Nur Felder an Hauptstadt, Depots oder Häfen liefern Rohstoffe. „Bahnbau“ (Taste B) schickt Pioniere los.'),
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
    if (t.sea !== undefined) return renderSeaZone(app, t.sea);
    root.append(section('Binnensee', h('p', { class: 'muted' }, 'Ein See ohne Verbindung zum offenen Meer.')));
    return root;
  }
  const owner = tileOwner(s, tile);
  const p = s.provinces[t.province];
  const own = owner === me;
  const isCapital = owner >= 0 && s.nations[owner].capitalTile === tile;

  // ---------- Feld ----------
  const fieldSection = section(isCapital ? `${s.nations[owner].capitalName} – Hauptstadt` : tileTerrainName(s, tile));
  const y = tileYield(s, tile);
  if (isCapital) {
    fieldSection.append(h('p', { class: 'muted' }, 'Die Hauptstadt ist Sitz der Industrie und Knotenpunkt des Schienennetzes. Ihr direktes Umland ist immer angebunden.'));
  } else if (y) {
    const cat = tileCategory(s, tile);
    const maxLvl = owner >= 0 ? maxTileLevel(s.nations[owner], cat) : 1;
    fieldSection.append(
      row('Rohstoff', h('span', null, goodChip(y.good, y.amount), ' je Runde')),
      t.well ? row('Bohrturm', 'in Betrieb') : row('Ausbaustufe', `${t.level} von ${maxLvl}${maxLvl < 3 ? ' (mehr mit Erfindungen)' : ''}`),
    );
    if (t.gold) fieldSection.append(note(`Goldvorkommen: jede Einheit bringt 45 Taler direkt in die Staatskasse.`, 'good'));
    if (t.rich) fieldSection.append(note('Reiche Ader: +1 Ertrag.', 'good'));
    if (t.oil && !t.well) fieldSection.append(note('Erkundetes Ölfeld: Mit der Erfindung „Ölbohrung“ kann eine Bergbaukolonne einen Bohrturm errichten.', 'good'));
  } else {
    fieldSection.append(
      h('p', { class: 'muted' }, t.terrain === 'sumpf' ? 'Sumpfland liefert keine Rohstoffe. Mit „Melioration“ kann es trockengelegt werden.' : 'Dieses Feld liefert keine Rohstoffe.'),
    );
  }
  if (t.concession !== undefined) {
    const holder = s.nations[t.concession];
    fieldSection.append(row('Konzession', h('span', null, flag(holder.color, 12), ` ${holder.name}`)));
    if (t.concession === me) {
      const mode = concessionDelivery(s, me, tile, connectedTiles(s, me), hasHomePort(s, me));
      fieldSection.append(
        row(
          'Anbindung',
          mode === 1
            ? h('span', { class: 'ok' }, '✔ über die Grenze ins Reich')
            : mode === 2
              ? h('span', { class: 'ok' }, '✔ per Schiff ins Reich')
              : h('span', { class: 'bad' }, '✖ nicht angebunden – Grenze mit Bahnanschluss oder Heimathafen nötig'),
        ),
      );
    }
  }
  if (own && !isCapital) {
    const conn = connectedTiles(s, me);
    fieldSection.append(
      row(
        'Anbindung',
        conn[tile] === 1
          ? h('span', { class: 'ok' }, '✔ per Bahn angebunden')
          : conn[tile] === 2
            ? h('span', { class: 'ok' }, '✔ per Schiff angebunden')
            : h('span', { class: 'bad' }, '✖ nicht angebunden – Depot oder Hafen in der Nähe nötig'),
      ),
    );
  }
  if (['huegel', 'gebirge', 'steppe', 'sumpf'].includes(t.terrain) && !isCapital) {
    fieldSection.append(row('Bodenschätze', t.surveyed ? (t.gold || t.oil || t.rich ? 'erkundet – fündig' : 'erkundet – nichts gefunden') : 'unerkundet (Landvermesser)'));
  }
  if (t.structure) fieldSection.append(row('Bauwerk', t.structure === 'depot' ? 'Depot (sammelt das Umland ein)' : 'Hafen (sammelt das Umland per Schiff ein)'));
  if (t.river) {
    fieldSection.append(
      row('Fluss', TERRAINS[t.terrain].category === 'agrar' ? h('span', { class: 'ok' }, 'Flussaue: +1 Ertrag') : 'am Fluss gelegen'),
    );
  }
  fieldSection.append(row('Eisenbahn', t.rail ? 'Strecke vorhanden' : isCapital ? 'Knotenpunkt' : 'keine'));

  root.append(fieldSection);
  const civSection = civilianSection(app, tile);
  if (civSection) root.append(civSection);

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
    const price = provincePrice(s, p, me);
    const infl = influenceOf(p, me);
    const rivals = s.nations
      .filter((o) => o.alive && o.id !== me && influenceOf(p, o.id) > 0)
      .sort((a, b) => influenceOf(p, b.id) - influenceOf(p, a.id))
      .slice(0, 2);
    provSection.append(
      row('Dein Einfluss', h('span', null, h('b', null, `${Math.round(infl)} / 100`), n.minorLegations.includes(p.id) ? ' · Gesandtschaft vor Ort' : '')),
      ...(rivals.length ? [row('Konkurrenz', rivals.map((o) => `${o.name} ${Math.round(influenceOf(p, o.id))}`).join(', '))] : []),
      note('Mit einer Gesandtschaft wächst dein Einfluss jede Runde, und du kannst mit dem Kleinstaat handeln und Konzessionen erwerben. Handel und Konzessionen stärken den Einfluss zusätzlich. Ab 50 ist ein Anschlussvertrag möglich, bei 100 schließt sich der Kleinstaat von selbst an. Alternativ kann er von einer angrenzenden Provinz aus besetzt werden.'),
      row('Bietet an', h('span', { class: 'chips' }, ...Object.entries(minorOffer(s, p.id)).map(([g, a]) => goodChip(g as GoodId, a as number)))),
      row('Fragt nach', h('span', { class: 'chips' }, ...Object.entries(minorDemand(s, p.id)).map(([g, a]) => goodChip(g as GoodId, a as number)))),
      row('Konzessionen', (() => {
        const holders = new Map<number, number>();
        for (const ti of p.tiles) if (s.tiles[ti].concession !== undefined) holders.set(s.tiles[ti].concession!, (holders.get(s.tiles[ti].concession!) ?? 0) + 1);
        return holders.size ? [...holders].map(([id, c]) => `${s.nations[id].name} ${c}`).join(', ') : `keine (höchstens ${concessionLimit(s, p.id)} je Großmacht)`;
      })()),
      ...(n.report?.minorPartners[p.id] ? [row('Dein Handel', `${n.report.minorPartners[p.id]} Einheiten in der letzten Runde`)] : []),
      h(
        'div',
        { class: 'actions' },
        actionButton(`Gesandtschaft eröffnen (${MINOR_LEGATION_COST} Taler)`, minorLegationCheck(s, me, p.id), () => app.act(openMinorLegation(s, me, p.id), false)),
        actionButton(`Entwicklungshilfe (${AID_COST} Taler, Einfluss +10)`, aidCheck(s, me, p.id), () => app.act(sendAid(s, me, p.id), false)),
        actionButton(`Anschluss per Vertrag (${fmt(price)} Taler)`, acquireCheck(s, me, p.id), () => app.act(acquireProvince(s, me, p.id)), { primary: true }),
      ),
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
        h('label', null, raw(unitIcon(t, 16), 'ico'), ` ${unitName(n, t)}`),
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

const JOB_ORDER: JobKind[] = ['ausbau', 'erkunden', 'konzession', 'bahn', 'depot', 'hafen', 'trockenlegen'];

/** Kolonnen auf dem Feld und mögliche Aufträge für dieses Feld. */
function civilianSection(app: App, tile: number): HTMLElement | null {
  const s = app.state!;
  const me = s.player;
  const n = s.nations[me];
  const here = civiliansAt(s, tile).filter((c) => c.owner === me);
  const mine = civiliansOf(s, me);
  // Für jede Arbeitsart die passendste Kolonne: frei vor beschäftigt, dann die nächste
  const best = new Map<JobKind, { civ: Civilian; opt: JobOption }>();
  for (const civ of mine) {
    for (const opt of jobOptions(s, civ, tile)) {
      const cur = best.get(opt.kind);
      const score = (c: Civilian, o: JobOption) => (o.check.ok ? 0 : 1000) + (c.job ? 100 : 0) + hexDistance(s.width, c.tile, tile);
      if (!cur || score(civ, opt) < score(cur.civ, cur.opt)) best.set(opt.kind, { civ, opt });
    }
  }
  if (here.length === 0 && best.size === 0) return null;
  const sec = section(h('span', null, raw(civIcon('pioniere', 18), 'ico'), ' Kolonnen'));
  for (const c of here) {
    sec.append(
      h(
        'div',
        { class: 'civ-row' },
        raw(civIcon(c.type, 20), 'ico'),
        h('b', null, CIVILIANS[c.type].name),
        h('span', { class: 'muted small' }, civStatus(s, c)),
        c.job ? h('button', { class: 'btn small', onclick: () => { cancelJob(s, me, c.id); app.refresh(true); } }, 'Auftrag aufheben') : null,
      ),
    );
  }
  const kinds = JOB_ORDER.filter((k) => best.has(k));
  if (kinds.length) {
    sec.append(h('div', { class: 'small muted' }, 'Aufträge für dieses Feld:'));
    const actions = h('div', { class: 'actions' });
    for (const k of kinds) {
      const { civ, opt } = best.get(k)!;
      const dist = hexDistance(s.width, civ.tile, tile);
      const who = `${CIVILIANS[civ.type].short}${civ.job ? ', noch beschäftigt' : ''}${dist > 0 ? `, ${dist} ${dist === 1 ? 'Feld' : 'Felder'} entfernt` : ''}`;
      actions.append(
        actionButton(
          `${opt.label} (${who})`,
          opt.check,
          () => {
            const run = () => app.act(orderJob(s, me, civ.id, tile, k), true);
            if (civ.job) confirmDialog('Auftrag ersetzen?', `${CIVILIANS[civ.type].name} ist beschäftigt (${jobLabel(civ.job.kind)}). Den laufenden Auftrag ersetzen?`, 'Ersetzen', run);
            else run();
          },
          { cost: opt.cost, nation: n, primary: !civ.job },
        ),
      );
      if (opt.turns > 1) actions.append(h('div', { class: 'small muted' }, `Dauer: ${opt.turns} Runden${k === 'bahn' ? ' (Material wird je Abschnitt bezahlt)' : ''}`));
    }
    sec.append(actions);
  }
  return sec;
}

export function civStatus(s: GameState, c: Civilian): string {
  if (!c.job) return c.status ?? 'bereit – wartet auf einen Auftrag';
  const target = c.job.kind === 'bahn' ? c.job.path![c.job.path!.length - 1] ?? c.job.target : c.job.target;
  const where = s.provinces[s.tiles[target].province]?.name ?? '';
  let text = `${jobLabel(c.job.kind)} in ${where}`;
  if (c.job.kind === 'bahn') text += ` (noch ${c.job.path!.length} ${c.job.path!.length === 1 ? 'Feld' : 'Felder'})`;
  else if (c.job.paid) text += ` (noch ${c.job.left} Runde${c.job.left > 1 ? 'n' : ''})`;
  if (c.status) text += ` – ${c.status}`;
  return text;
}
