import { buyTech, techCheck } from '../../engine/actions';
import { TECHS, yearOf } from '../../engine/data';
import type { App } from '../app';
import { fmt, h } from '../dom';
import { section } from './common';

export function renderResearch(app: App): HTMLElement {
  const s = app.state!;
  const me = s.player;
  const n = s.nations[me];
  const year = yearOf(s.turn);
  const root = h('div', { class: 'panel' });
  root.append(
    section(
      'Erfindungen und Patente',
      h('p', { class: 'muted small' }, 'Neue Verfahren werden im Laufe der Zeit verfügbar. Ihre Patente kannst du sofort mit Talern erwerben.'),
    ),
  );
  const list = h('div', { class: 'tech-list' });
  for (const t of TECHS) {
    const owned = n.techs.includes(t.id);
    const available = year >= t.year;
    const check = techCheck(s, me, t.id);
    const others = s.nations.filter((o) => o.id !== me && o.alive && o.techs.includes(t.id)).length;
    list.append(
      h(
        'div',
        { class: `tech ${owned ? 'owned' : available ? 'available' : 'future'}` },
        h('div', { class: 'tech-head' }, h('b', null, t.name), h('span', { class: 'muted small' }, `ab ${t.year}`)),
        h('div', { class: 'small' }, t.description),
        h(
          'div',
          { class: 'tech-foot' },
          owned
            ? h('span', { class: 'ok' }, '✔ erworben')
            : h(
                'button',
                {
                  class: 'btn small primary',
                  disabled: !check.ok,
                  title: check.msg,
                  onclick: () => app.act(buyTech(s, me, t.id)),
                },
                `Erwerben (${fmt(t.cost)} Taler)`,
              ),
          others > 0 ? h('span', { class: 'muted small' }, `${others} Rivale${others > 1 ? 'n' : ''} besitz${others > 1 ? 'en' : 't'} es`) : null,
        ),
      ),
    );
  }
  root.append(list);
  return root;
}
