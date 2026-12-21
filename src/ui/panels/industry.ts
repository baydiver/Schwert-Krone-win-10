import {
  buildShip,
  buildShipCheck,
  SHIP,
  trainExpert,
  trainExpertCheck,
  TRAIN_EXPERT,
  buildTrain,
  recruitWorker,
  recruitWorkerCheck,
  RECRUIT_WORKER,
  setProduction,
  TRAIN,
  trainSkilled,
  trainSkilledCheck,
  TRAIN_SKILLED,
  upgradeBuilding,
  upgradeCheck,
  upgradeCost,
  canAfford,
  missingText,
  setTransportPlan,
} from '../../engine/actions';
import { BASE_TRADE, BASE_TRANSPORT, BUILDINGS, BUILDING_IDS, CIVILIANS, CIV_TYPES, CIV_UPKEEP, FRESH_FOOD, GOODS, MAX_BUILDING_LEVEL } from '../../engine/data';
import { civiliansOf, civilianCost, recruitCivilian, recruitCivilianCheck } from '../../engine/civilians';
import { foodNeed, plannedProduction, rationNeed, rawProduction, tradeCapacity, TRANSPORT_PRIORITY, type ProductionLimit } from '../../engine/economy';
import type { GoodId } from '../../engine/types';
import { buildingCapacity, buildingOutputMult, hasHomePort, hasTech, landTileCount, laborTotal, shipCapacity } from '../../engine/world';
import type { App } from '../app';
import { fmt, h, raw } from '../dom';
import { civIcon, miscIcon } from '../icons';
import { civStatus } from './selection';
import { actionButton, goodChip, note, row, section, stepper } from './common';

const LIMIT_TEXT: Record<ProductionLimit, string> = {
  kapazitaet: 'voll ausgelastet',
  rohstoffe: 'Rohstoffe fehlen',
  arbeit: 'Arbeitskräfte fehlen',
  vorgabe: 'gedrosselt',
  keine: 'nicht vorhanden',
};

export function renderIndustry(app: App): HTMLElement {
  const s = app.state!;
  const me = s.player;
  const n = s.nations[me];
  const root = h('div', { class: 'panel' });
  const raw0 = rawProduction(s, me);
  const projected = { ...n.stock };
  for (const [g, v] of Object.entries(raw0.delivered) as Array<[GoodId, number]>) projected[g] += v;
  const plan = plannedProduction(n, projected);

  // ---------- Arbeitskräfte ----------
  const labor = laborTotal(n);
  const food = foodNeed(n);
  const foodIn = FRESH_FOOD.reduce((a, g) => a + (raw0.delivered[g] ?? 0), 0);
  const foodStock = FRESH_FOOD.reduce((a, g) => a + n.stock[g], 0);
  const ruralCap = Math.round(landTileCount(s, me) * 1.5) + 10;
  const work = section(
    h('span', null, raw(miscIcon('worker', 18), 'ico'), ' Arbeitskräfte'),
    row('Arbeiter', `${n.workers} (je 1 Arbeitskraft)`),
    row('Facharbeiter', `${n.skilled} (je 2 Arbeitskraft)`),
    row('Meister', `${n.experts} (je 4 Arbeitskraft)`),
    row('Arbeitskraft', `${fmt(labor)} – davon verplant ${fmt(plan.laborUsed)}`),
    row('Landbevölkerung', `${n.rural} (höchstens ${ruralCap}) – Quelle für Arbeiter und Rekruten`),
    row('Nahrungsbedarf', `${food} je Runde · Lieferung ${foodIn} · Lager ${foodStock}`),
  );
  if (foodIn + foodStock < food) {
    work.append(note('Hungersnot droht! Hungernde Arbeiter kehren aufs Land zurück. Baue Felder aus, befische die Küste oder kaufe Nahrung.', 'bad'));
  } else if (foodIn < food) {
    work.append(note('Die Nahrungslieferung deckt den Bedarf nicht – die Vorräte schrumpfen.', 'warn'));
  }
  work.append(
    h(
      'div',
      { class: 'actions two' },
      actionButton('Arbeiter anwerben (+1 Nahrung)', recruitWorkerCheck(n), () => app.act(recruitWorker(s, me), false), {
        cost: RECRUIT_WORKER,
        nation: n,
      }),
      actionButton('Facharbeiter ausbilden', trainSkilledCheck(n), () => app.act(trainSkilled(s, me), false), {
        cost: TRAIN_SKILLED,
        nation: n,
      }),
      actionButton('Meister ausbilden', trainExpertCheck(n), () => app.act(trainExpert(s, me), false), {
        cost: TRAIN_EXPERT,
        nation: n,
      }),
    ),
  );
  const rations = rationNeed(s, me);
  if (rations > 0) {
    work.append(row('Heeresproviant', `${rations} Konserven je Runde · Lager ${n.stock.konserven}`));
    if (n.stock.konserven < rations) {
      work.append(note('Zu wenig Konserven: Das Heer kämpft unversorgt mit 80 % seiner Kraft. Konservenfabrik ausbauen oder Konserven kaufen.', 'warn'));
    }
  }
  root.append(work);

  // ---------- Kolonnen ----------
  const civs = civiliansOf(s, me);
  const civSec = section(
    h('span', null, raw(civIcon('pioniere', 18), 'ico'), ' Kolonnen'),
    h('p', { class: 'muted small' }, `Kolonnen erschließen das Land: Wähle ein Feld auf der Karte, um ihnen Aufträge zu geben (Taste N springt zur nächsten freien Kolonne). Unterhalt: ${CIV_UPKEEP} Taler je Kolonne und Runde.`),
  );
  for (const c of civs) {
    civSec.append(
      h(
        'div',
        { class: 'civ-row clickable', onclick: () => app.select(c.tile, true), title: 'Auf der Karte anzeigen' },
        raw(civIcon(c.type, 20), 'ico'),
        h('b', null, CIVILIANS[c.type].name),
        h('span', { class: `small ${c.job ? 'muted' : 'warn'}` }, civStatus(s, c)),
      ),
    );
  }
  const recruit = h('div', { class: 'actions' });
  for (const t of CIV_TYPES) {
    recruit.append(
      actionButton(`${CIVILIANS[t].name} aufstellen`, recruitCivilianCheck(s, me, t), () => app.act(recruitCivilian(s, me, t), true), {
        cost: civilianCost(t),
        nation: n,
        small: true,
      }),
      h('div', { class: 'small muted' }, CIVILIANS[t].description),
    );
  }
  civSec.append(h('h4', { class: 'sub' }, 'Neue Kolonne (benötigt zusätzlich einen Arbeiter)'), recruit);
  root.append(civSec);

  // ---------- Betriebe ----------
  const plants = section(h('span', null, raw(miscIcon('factory', 18), 'ico'), ' Betriebe in ', n.capitalName));
  const unbuilt: HTMLElement[] = [];
  for (const b of BUILDING_IDS) {
    const def = BUILDINGS[b];
    if (n.buildings[b] === 0) {
      // Noch nicht gebaute Betriebe kompakt am Ende
      const inputs = (Object.entries(def.inputs) as Array<[GoodId, number]>).map(([g, q]) => goodChip(g, q));
      const outs: Array<HTMLElement | string> = (Object.entries(def.outputs) as Array<[GoodId, number]>).map(([g, q]) => goodChip(g, q));
      if (def.laborBonus) outs.push(h('span', { class: 'chip' }, `+${def.laborBonus} Arbeitskraft`));
      unbuilt.push(
        h(
          'div',
          { class: 'plant unbuilt' },
          h('div', { class: 'plant-head' }, h('b', null, def.name), h('span', { class: 'muted' }, 'noch nicht gebaut')),
          h('div', { class: 'recipe' }, ...inputs, h('span', { class: 'arrow' }, '→'), ...outs),
          h('p', { class: 'muted small' }, def.description),
          actionButton('Bauen', upgradeCheck(n, b), () => app.act(upgradeBuilding(s, me, b), false), { cost: upgradeCost(n, b), nation: n, small: true }),
        ),
      );
      continue;
    }
    const cap = buildingCapacity(n, b);
    const mult = buildingOutputMult(n, b);
    const target = n.production[b] < 0 ? cap : Math.min(cap, n.production[b]);
    const amount = plan.amounts[b];
    const limit = plan.limits[b];
    const inputs = (Object.entries(def.inputs) as Array<[GoodId, number]>).map(([g, q]) => goodChip(g, q));
    const outputs: Array<HTMLElement | string> = (Object.entries(def.outputs) as Array<[GoodId, number]>).map(([g, q]) => goodChip(g, q * mult));
    if (def.laborBonus) outputs.push(h('span', { class: 'chip' }, `+${def.laborBonus} Arbeitskraft`));
    const firstOut = Object.keys(def.outputs)[0] as GoodId | undefined;
    const resultText = firstOut ? `${amount * mult} ${GOODS[firstOut].name}` : `+${amount * (def.laborBonus ?? 0)} Arbeitskraft`;
    const card = h(
      'div',
      { class: 'plant' },
      h(
        'div',
        { class: 'plant-head' },
        h('b', null, def.name),
        h('span', { class: 'muted' }, n.buildings[b] > 0 ? `Stufe ${n.buildings[b]} · Kapazität ${cap}/Runde` : 'noch nicht gebaut'),
      ),
      h('div', { class: 'recipe' }, ...inputs, h('span', { class: 'arrow' }, '→'), ...outputs, h('span', { class: 'muted' }, def.labor ? ` · ${def.labor} Arbeit je Einheit` : ' · ohne Arbeitskräfte')),
      h(
        'div',
        { class: 'plant-prod' },
        h('span', null, 'Vorgabe '),
        stepper(target, 0, cap, (v) => {
          setProduction(s, me, b, v >= cap ? -1 : v);
          app.refresh();
        }),
        h(
          'button',
          {
            class: `btn small ${n.production[b] < 0 ? 'active' : ''}`,
            title: 'Immer so viel wie möglich herstellen',
            onclick: () => {
              setProduction(s, me, b, -1);
              app.refresh();
            },
          },
          'Max',
        ),
        h(
          'span',
          { class: `prod-result ${limit === 'kapazitaet' ? 'ok' : limit === 'vorgabe' ? '' : 'warn'}` },
          `→ ${resultText} (${LIMIT_TEXT[limit]})`,
        ),
      ),
      h('p', { class: 'muted small' }, def.description),
    );
    if (n.buildings[b] < MAX_BUILDING_LEVEL) {
      card.append(
        actionButton(n.buildings[b] === 0 ? 'Bauen' : `Erweitern auf Stufe ${n.buildings[b] + 1}`, upgradeCheck(n, b), () => app.act(upgradeBuilding(s, me, b), false), {
          cost: upgradeCost(n, b),
          nation: n,
          small: true,
        }),
      );
    } else {
      card.append(h('div', { class: 'muted small' }, 'Höchste Ausbaustufe erreicht.'));
    }
    plants.append(card);
  }
  plants.append(h('p', { class: 'muted small' }, `Die Betriebe arbeiten von oben nach unten; Erzeugnisse stehen den späteren Betrieben in derselben Runde zur Verfügung. Das Elektrizitätswerk verbrennt Brennstoff aus dem Lager und erhöht die Arbeitskraft für alle übrigen Betriebe.`));
  if (unbuilt.length) plants.append(h('h4', { class: 'sub' }, 'Neue Betriebe'), ...unbuilt);
  root.append(plants);

  // ---------- Transport ----------
  const perTrain = hasTech(n, 'lokomotive') ? 5 : 3;
  const trans = section(
    h('span', null, raw(miscIcon('train', 18), 'ico'), ' Transport'),
    row('Kapazität', `${raw0.capacity} Einheiten je Runde (${BASE_TRANSPORT} Fuhrwerke + ${n.trains} Güterzüge × ${perTrain})`),
    row('Förderung', `${raw0.total} angebunden · ${raw0.unconnected} ohne Anbindung`),
  );
  if (raw0.total > raw0.capacity) {
    trans.append(note(`Engpass: ${raw0.total - raw0.capacity} Einheiten Rohstoffe bleiben liegen. Baue weitere Güterzüge.`, 'warn'));
  }
  if (raw0.unconnected > 0) {
    trans.append(note(`${raw0.unconnected} Einheiten werden auf nicht angebundenen Feldern gefördert. Verlängere dein Schienennetz (Kartenmodus „Erschließung“).`, 'info'));
  }
  const goods = Object.keys(raw0.raw) as GoodId[];
  if (goods.length) {
    trans.append(
      h(
        'table',
        { class: 'table compact' },
        h('thead', null, h('tr', null, h('th', null, 'Rohstoff'), h('th', null, 'gefördert'), h('th', null, 'geliefert'), h('th', null, 'Plan'))),
        h(
          'tbody',
          null,
          ...goods.map((g) =>
            h(
              'tr',
              null,
              h('td', null, goodChip(g, GOODS[g].name)),
              h('td', null, String(raw0.raw[g] ?? 0)),
              h('td', { class: (raw0.delivered[g] ?? 0) < (raw0.raw[g] ?? 0) ? 'warn' : '' }, String(raw0.delivered[g] ?? 0)),
              h('td', null, transportSelect(app, g)),
            ),
          ),
          raw0.gold > 0 ? h('tr', null, h('td', null, goodChip('gold', 'Gold')), h('td', null, String(raw0.gold)), h('td', null, `${raw0.gold * 45} Taler`)) : null,
        ),
      ),
    );
  }
  if (goods.length) trans.append(h('p', { class: 'muted small' }, '„Vorrang“-Güter werden zuerst befördert, „Höchstens“ begrenzt die Menge; der Rest der Kapazität wird gleichmäßig verteilt.'));
  const trainCheck = canAfford(n, TRAIN) ? { ok: true, msg: '' } : { ok: false, msg: missingText(n, TRAIN) };
  trans.append(actionButton('Güterzug bauen', trainCheck, () => app.act(buildTrain(s, me), false), { cost: TRAIN, nation: n }));
  root.append(trans);

  // ---------- Handelsflotte ----------
  const fleet = section(
    h('span', null, raw(miscIcon('ship', 18), 'ico'), ' Handelsflotte'),
    row('Schiffe', `${n.merchantShips} · Laderaum ${shipCapacity(n)} Einheiten (${hasTech(n, 'dampfschiff') ? '6' : '4'} je Schiff)`),
    row('Küstentransport', `${raw0.seaUsed} von ${raw0.seaRaw} Einheiten aus Häfen verschifft`),
    row('Außenhandel', `${tradeCapacity(s, me, raw0)} Einheiten je Runde (${BASE_TRADE} über fremde Frachter + freier Laderaum)`),
    hasHomePort(s, me)
      ? null
      : note('Ohne Heimathafen (Küstenhauptstadt oder Hafen am Schienennetz) können keine Schiffe gebaut und Häfen nicht per Schiff angebunden werden.', 'warn'),
  );
  if (raw0.seaRaw > raw0.seaUsed) fleet.append(note(`${raw0.seaRaw - raw0.seaUsed} Einheiten bleiben in Häfen liegen – mehr Schiffe bauen.`, 'warn'));
  fleet.append(actionButton('Handelsschiff bauen', buildShipCheck(s, me), () => app.act(buildShip(s, me), false), { cost: SHIP, nation: n }));
  root.append(fleet);
  return root;
}

/** Auswahl des Transportplans für einen Rohstoff. */
function transportSelect(app: App, g: GoodId): HTMLElement {
  const s = app.state!;
  const me = s.player;
  const cur = s.nations[me].transportPlan?.[g];
  const value = cur === undefined ? 'auto' : cur === TRANSPORT_PRIORITY ? 'prio' : String(cur);
  const options: Array<[string, string]> = [
    ['auto', 'Automatisch'],
    ['prio', 'Vorrang'],
    ...[0, 2, 4, 6, 8, 12, 16].map((v) => [String(v), `Höchstens ${v}`] as [string, string]),
  ];
  return h(
    'select',
    {
      class: 'select small',
      onchange: (e: Event) => {
        const v = (e.target as HTMLSelectElement).value;
        setTransportPlan(s, me, g, v === 'auto' ? undefined : v === 'prio' ? TRANSPORT_PRIORITY : Number(v));
        app.refresh();
      },
    },
    ...options.map(([v, label]) => h('option', { value: v, selected: v === value }, label)),
  );
}
