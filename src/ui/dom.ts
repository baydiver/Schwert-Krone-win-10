type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown> & {
  class?: string;
  style?: string;
  title?: string;
};

/** Kleiner Helfer zum Erzeugen von DOM-Elementen. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props | null = null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class') el.className = String(value);
      else if (key === 'style') el.setAttribute('style', String(value));
      else if (key === 'html') el.innerHTML = String(value);
      else if (key.startsWith('on') && typeof value === 'function') {
        el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
      } else if (key === 'disabled' || key === 'checked' || key === 'selected') {
        (el as unknown as Record<string, unknown>)[key] = Boolean(value);
      } else if (key === 'value') {
        (el as unknown as { value: string }).value = String(value);
      } else {
        el.setAttribute(key, String(value));
      }
    }
  }
  appendChildren(el, children);
  return el;
}

function appendChildren(el: HTMLElement, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) appendChildren(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

/** Element aus einem HTML-Schnipsel (nur für eigene, vertrauenswürdige Inhalte wie Icons). */
export function raw(html: string, cls = ''): HTMLSpanElement {
  const span = document.createElement('span');
  if (cls) span.className = cls;
  span.innerHTML = html;
  return span;
}

const numberFmt = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const decimalFmt = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });

export function fmt(n: number): string {
  return numberFmt.format(Math.round(n));
}

export function fmt1(n: number): string {
  return decimalFmt.format(n);
}

export function signed(n: number): string {
  const r = Math.round(n);
  if (r === 0) return '0';
  return r > 0 ? `+${fmt(r)}` : `−${fmt(-r)}`;
}

export function clear(el: HTMLElement): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}
