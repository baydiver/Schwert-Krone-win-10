import type { Cost } from '../../engine/actions';
import type { Result } from '../../engine/diplomacy';
import { GOODS, UNITS, UNIT_TYPES } from '../../engine/data';
import type { GoodId, Nation, Units } from '../../engine/types';
import { fmt, h, raw } from '../dom';
import { goodIcon, miscIcon, unitIcon, type MiscIcon } from '../icons';

export function section(title: string | Node, ...children: Array<Node | string | null | false | undefined>): HTMLElement {
  return h('section', { class: 'panel-section' }, h('h3', null, title), ...children);
}

export function row(label: string | Node, value: string | Node, cls = ''): HTMLElement {
  return h('div', { class: `kv ${cls}` }, h('span', { class: 'k' }, label), h('span', { class: 'v' }, value));
}

export function flag(color: string, size = 14): HTMLElement {
  return h('span', { class: 'flag', style: `background:${color};width:${size}px;height:${Math.round(size * 0.7)}px` });
}

export function icon(name: MiscIcon, size = 16): HTMLElement {
  return raw(miscIcon(name, size), 'ico');
}

export function goodChip(g: GoodId | 'gold', amount?: number | string, missing = false): HTMLElement {
  const name = g === 'gold' ? 'Gold' : GOODS[g].name;
  return h(
    'span',
    { class: `chip ${missing ? 'missing' : ''}`, title: name },
    raw(goodIcon(g, 16), 'ico'),
    amount !== undefined ? h('span', null, typeof amount === 'number' ? fmt(amount) : amount) : name,
  );
}

export function goodName(g: GoodId): HTMLElement {
  return h('span', { class: 'good-name' }, raw(goodIcon(g, 18), 'ico'), GOODS[g].name);
}

export function unitsLine(u: Units, emptyText = 'keine'): HTMLElement {
  const parts = UNIT_TYPES.filter((t) => u[t] > 0).map((t) =>
    h('span', { class: 'chip', title: UNITS[t].name }, raw(unitIcon(t, 16), 'ico'), String(u[t])),
  );
  return h('span', { class: 'units-line' }, ...(parts.length ? parts : [h('span', { class: 'muted' }, emptyText)]));
}

/** Kostenanzeige; fehlende Posten werden rot markiert. */
export function costLine(c: Cost, n?: Nation): HTMLElement {
  const parts: HTMLElement[] = [];
  for (const [g, q] of Object.entries(c.goods) as Array<[GoodId, number]>) {
    if (!q) continue;
    parts.push(goodChip(g, q, n ? n.stock[g] < q : false));
  }
  if (c.money > 0) {
    parts.push(h('span', { class: `chip ${n && n.treasury < c.money ? 'missing' : ''}`, title: 'Taler' }, icon('coin'), fmt(c.money)));
  }
  if (c.points) {
    parts.push(h('span', { class: `chip ${n && n.buildPoints < c.points ? 'missing' : ''}`, title: 'Baupunkte' }, `${c.points} BP`));
  }
  return h('span', { class: 'cost' }, ...parts);
}

/** Aktionsknopf mit Prüfung, Kosten und Begründung bei Nichtverfügbarkeit. */
export function actionButton(
  label: string,
  check: Result,
  onClick: () => void,
  opts: { cost?: Cost; nation?: Nation; primary?: boolean; danger?: boolean; small?: boolean } = {},
): HTMLElement {
  const btn = h(
    'button',
    {
      class: `btn ${opts.primary ? 'primary' : ''} ${opts.danger ? 'danger' : ''} ${opts.small ? 'small' : ''}`,
      disabled: !check.ok,
      title: check.ok ? '' : check.msg,
      onclick: onClick,
    },
    label,
  );
  const wrap = h('div', { class: 'action' }, btn);
  if (opts.cost) wrap.appendChild(costLine(opts.cost, opts.nation));
  if (!check.ok && check.msg) wrap.appendChild(h('div', { class: 'reason' }, check.msg));
  return wrap;
}

export function stepper(value: number, min: number, max: number, onChange: (v: number) => void, step = 1): HTMLElement {
  const input = h('input', {
    type: 'number',
    min,
    max,
    step,
    value,
    class: 'num',
    onchange: () => {
      const v = Math.max(min, Math.min(max, Math.floor(Number(input.value) || 0)));
      onChange(v);
    },
  }) as HTMLInputElement;
  return h(
    'span',
    { class: 'stepper' },
    h('button', { class: 'btn small', disabled: value <= min, onclick: () => onChange(Math.max(min, value - step)) }, '−'),
    input,
    h('button', { class: 'btn small', disabled: value >= max, onclick: () => onChange(Math.min(max, value + step)) }, '+'),
  );
}

export function relationBar(value: number): HTMLElement {
  const v = Math.round(value);
  const pct = (v + 100) / 2;
  const color = v >= 40 ? '#3d7a3a' : v >= 10 ? '#7a9a3a' : v > -10 ? '#a8913a' : v > -40 ? '#b8692e' : '#a8342a';
  const label = v >= 60 ? 'Freundschaft' : v >= 25 ? 'gut' : v > -10 ? 'neutral' : v > -40 ? 'angespannt' : 'feindselig';
  return h(
    'div',
    { class: 'relbar', title: `Beziehung ${v}` },
    h('div', { class: 'relbar-track' }, h('div', { class: 'relbar-fill', style: `width:${pct}%;background:${color}` }), h('div', { class: 'relbar-mid' })),
    h('span', { class: 'relbar-label' }, `${v > 0 ? '+' : ''}${v} · ${label}`),
  );
}

export function sparkline(values: number[], width = 70, height = 18, color = '#6b4a2a'): HTMLElement {
  if (values.length < 2) return h('span');
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values
    .map((v, i) => `${((i / (values.length - 1)) * width).toFixed(1)},${(height - 2 - ((v - min) / span) * (height - 4)).toFixed(1)}`)
    .join(' ');
  return raw(
    `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.4"/></svg>`,
    'spark',
  );
}

export function note(text: string | Node, kind: 'info' | 'warn' | 'bad' | 'good' = 'info'): HTMLElement {
  return h('div', { class: `note ${kind}` }, text);
}
