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
import { Rng } from '../../engine/rng';
import { prestige } from '../../engine/score';
import type { ProposalType, TreatyType } from '../../engine/types';
import { hasTreaty, militaryStrength, areNeighbors } from '../../engine/world';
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
    card.append(actions);
    root.append(card);
  }

  const fallen = s.nations.filter((o) => !o.alive);
  if (fallen.length) {
    root.append(note(`Untergegangen: ${fallen.map((f) => f.title).join(', ')}`, 'info'));
  }
  return root;
}
