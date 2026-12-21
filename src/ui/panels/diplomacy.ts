import {
  canDeclareWar,
  cancelTreaty,
  declareWar,
  proposalAllowed,
  proposeToAi,
  PROPOSAL_NAMES,
  respondProposal,
  sendGift,
  TREATY_NAMES,
} from '../../engine/diplomacy';
import { LEGATION_COST } from '../../engine/data';
import { legationCheck, openLegation, setEmbargo, setSubsidy } from '../../engine/diplomacy';
import { Rng } from '../../engine/rng';
import { prestige } from '../../engine/score';
import type { ProposalType, TreatyType } from '../../engine/types';
import { hasTreaty, influenceOf, militaryStrength, areNeighbors } from '../../engine/world';
import type { App } from '../app';
import { fmt, h } from '../dom';
import { confirmDialog } from '../modal';
import { flag, note, relationBar, section } from './common';

export function renderDiplomacy(app: App): HTMLElement {
  const s = app.state!;
  const me = s.player;
  const n = s.nations[me];
  const root = h('div', { class: 'panel' });

  // ---------- Vorschläge ----------
  const incoming = s.proposals.filter((p) => p.to === me);
  if (incoming.length) {
    root.append(
      section(
        'Angebote an dich',
        ...incoming.map((p) =>
          h(
            'div',
            { class: 'proposal' },
            flag(s.nations[p.from].color),
            h('span', null, `${s.nations[p.from].title} bietet ${p.type === 'frieden' ? 'einen' : 'ein'} ${PROPOSAL_NAMES[p.type]} an.`),
            h(
              'div',
              { class: 'actions two' },
              h('button', { class: 'btn small primary', onclick: () => app.act(respondProposal(s, p.id, true)) }, 'Annehmen'),
              h('button', { class: 'btn small', onclick: () => app.act(respondProposal(s, p.id, false), false) }, 'Ablehnen'),
            ),
          ),
        ),
      ),
    );
  }

  root.append(
    section(
      'Großmächte',
      h('p', { class: 'muted small' }, 'Je Nation ist pro Runde eine Verhandlung möglich (Geschenk oder Vertragsangebot). Gute Beziehungen erleichtern Verträge; Grenznachbarn ohne Pakt geraten leicht in Streit.'),
    ),
  );

  const myStrength = militaryStrength(s, me) + 1;
  for (const o of s.nations) {
    if (o.id === me || !o.alive) continue;
    const rel = s.relations[me][o.id];
    const atWar = s.war[me][o.id];
    const truce = s.truce[me][o.id] > s.turn;
    const done = n.diploDone.includes(o.id);
    const strength = militaryStrength(s, o.id);
    const ratio = strength / myStrength;
    const treaties = (['handel', 'pakt', 'buendnis'] as TreatyType[]).filter((t) => hasTreaty(s, me, o.id, t));
    const status = atWar
      ? h('span', { class: 'tag attack' }, 'Krieg')
      : truce
        ? h('span', { class: 'tag' }, `Waffenstillstand bis Runde ${s.truce[me][o.id] + 1}`)
        : h('span', { class: 'tag move' }, 'Frieden');
    const card = h(
      'div',
      { class: `nation-card ${atWar ? 'war' : ''}` },
      h('div', { class: 'nation-head' }, flag(o.color, 18), h('b', null, o.title), status),
      relationBar(rel),
      h(
        'div',
        { class: 'small muted' },
        `Provinzen ${s.provinces.filter((p) => p.owner === o.id).length} · Heer ${fmt(strength)} (${ratio > 1.3 ? 'stärker als du' : ratio < 0.75 ? 'schwächer als du' : 'ebenbürtig'}) · Prestige ${fmt(prestige(s, o.id))}${areNeighbors(s, me, o.id) ? ' · Nachbar' : ''}`,
      ),
      treaties.length
        ? h(
            'div',
            { class: 'treaties' },
            ...treaties.map((t) =>
              h(
                'span',
                { class: 'chip treaty' },
                TREATY_NAMES[t],
                h(
                  'button',
                  {
                    class: 'x',
                    title: 'Vertrag kündigen',
                    onclick: () => confirmDialog('Vertrag kündigen', `Das ${TREATY_NAMES[t]} mit ${o.name} kündigen? Die Beziehung verschlechtert sich.`, 'Kündigen', () => app.act(cancelTreaty(s, me, o.id, t))),
                  },
                  '×',
                ),
              ),
            ),
          )
        : null,
    );
    const actions = h('div', { class: 'diplo-actions' });
    const rng = () => new Rng(s.rngState ^ (s.turn * 7919 + o.id));
    const propose = (type: ProposalType) => app.act(proposeToAi(s, me, o.id, type, rng()), true);
    if (atWar) {
      actions.append(
        h('button', { class: 'btn small primary', disabled: done, onclick: () => propose('frieden') }, 'Frieden anbieten'),
      );
    } else {
      actions.append(
        h('button', { class: 'btn small', disabled: done || n.treasury < 100, onclick: () => app.act(sendGift(s, me, o.id, 100), false) }, 'Geschenk 100'),
        h('button', { class: 'btn small', disabled: done || n.treasury < 300, onclick: () => app.act(sendGift(s, me, o.id, 300), false) }, 'Geschenk 300'),
      );
      for (const t of ['handel', 'pakt', 'buendnis'] as TreatyType[]) {
        if (hasTreaty(s, me, o.id, t)) continue;
        const allowed = proposalAllowed(s, me, o.id, t);
        actions.append(h('button', { class: 'btn small', disabled: done || !allowed.ok, title: allowed.msg, onclick: () => propose(t) }, TREATY_NAMES[t]));
      }
      const warCheck = canDeclareWar(s, me, o.id);
      actions.append(
        h(
          'button',
          {
            class: 'btn small danger',
            disabled: !warCheck.ok,
            title: warCheck.msg,
            onclick: () => {
              const pact = hasTreaty(s, me, o.id, 'pakt') || hasTreaty(s, me, o.id, 'buendnis');
              confirmDialog(
                'Krieg erklären',
                `Willst du ${o.title} wirklich den Krieg erklären?${pact ? ' Dabei brichst du einen Vertrag – alle Nationen werden dir misstrauen.' : ''} Verbündete von ${o.name} könnten eingreifen.`,
                'Krieg erklären',
                () => app.act(declareWar(s, me, o.id)),
                true,
              );
            },
          },
          'Krieg erklären',
        ),
      );
    }
    if (done) actions.append(h('div', { class: 'muted small' }, 'In dieser Runde wurde bereits verhandelt.'));
    // Gesandtschaft, Embargo, Subvention
    const level = n.legations[o.id] ?? 0;
    const theirs = o.legations[me] ?? 0;
    const lcheck = legationCheck(s, me, o.id);
    const extra = h(
      'div',
      { class: 'diplo-extra' },
      h('span', { class: 'small' }, `Vertretung: ${['keine', 'Gesandtschaft', 'Botschaft'][level]}${theirs ? ` · ${o.name} hat eine ${theirs === 2 ? 'Botschaft' : 'Gesandtschaft'} bei dir` : ''}`),
      level < 2
        ? h(
            'button',
            { class: 'btn small', disabled: !lcheck.ok, title: lcheck.msg, onclick: () => app.act(openLegation(s, me, o.id), false) },
            `${level === 0 ? 'Gesandtschaft' : 'Botschaft'} eröffnen (${LEGATION_COST[level + 1]} Taler)`,
          )
        : null,
      h(
        'label',
        { class: 'check small' },
        h('input', {
          type: 'checkbox',
          checked: n.embargo.includes(o.id),
          onchange: (e: Event) => app.act(setEmbargo(s, me, o.id, (e.target as HTMLInputElement).checked), false),
        }),
        ' Embargo',
      ),
      h(
        'label',
        { class: 'small' },
        'Subvention ',
        (() => {
          const sel = h(
            'select',
            {
              class: 'select small',
              onchange: () => app.act(setSubsidy(s, me, o.id, Number(sel.value) as 0 | 10 | 20), false),
            },
            ...[0, 10, 20].map((v) => h('option', { value: v, selected: (n.subsidy[o.id] ?? 0) === v }, v ? `${v} % Nachlass` : 'keine')),
          ) as HTMLSelectElement;
          return sel;
        })(),
      ),
    );
    actions.append(extra);
    card.append(actions);
    root.append(card);
  }

  // Kleinstaaten
  const minors = s.provinces.filter((p) => p.owner === -1);
  if (minors.length) {
    root.append(
      section(
        'Unabhängige Kleinstaaten',
        h('p', { class: 'muted small' }, 'Gesandtschaften lassen den Einfluss jede Runde wachsen; ab 50 ist ein Anschlussvertrag möglich, bei 100 schließt sich der Kleinstaat freiwillig an. Wähle einen Kleinstaat auf der Karte für Aktionen.'),
        h(
          'table',
          { class: 'table compact clickable' },
          h('thead', null, h('tr', null, h('th', null, 'Kleinstaat'), h('th', { class: 'num' }, 'Dein Einfluss'), h('th', null, 'Stärkster Rivale'))),
          h(
            'tbody',
            null,
            ...minors
              .sort((a, b) => influenceOf(b, me) - influenceOf(a, me))
              .map((p) => {
                const rival = s.nations.filter((o) => o.alive && o.id !== me).sort((a, b) => influenceOf(p, b.id) - influenceOf(p, a.id))[0];
                const rv = rival ? influenceOf(p, rival.id) : 0;
                return h(
                  'tr',
                  { onclick: () => app.selectProvince(p.id) },
                  h('td', null, p.name, n.minorLegations.includes(p.id) ? ' ✉' : ''),
                  h('td', { class: 'num' }, String(Math.round(influenceOf(p, me)))),
                  h('td', { class: 'small' }, rival && rv > 0 ? `${rival.name} ${Math.round(rv)}` : '–'),
                );
              }),
          ),
        ),
      ),
    );
  }

  const fallen = s.nations.filter((o) => !o.alive);
  if (fallen.length) {
    root.append(note(`Untergegangen: ${fallen.map((f) => f.title).join(', ')}`, 'info'));
  }
  return root;
}
