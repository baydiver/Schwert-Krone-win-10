import { h } from './dom';

export interface ModalButton {
  label: string;
  primary?: boolean;
  danger?: boolean;
  onClick?: () => void | boolean;
}

let root: HTMLElement | null = null;

function getRoot(): HTMLElement {
  if (!root) {
    root = document.getElementById('modal-root') ?? document.body.appendChild(h('div', { id: 'modal-root' }));
  }
  return root;
}

export function closeAllModals(): void {
  const r = getRoot();
  while (r.firstChild) r.removeChild(r.firstChild);
}

/** Zeigt einen Dialog. Gibt eine Funktion zum Schließen zurück. */
export function showModal(
  title: string,
  body: HTMLElement | string,
  buttons: ModalButton[] = [{ label: 'Schließen', primary: true }],
  opts: { wide?: boolean; dismissable?: boolean; className?: string } = {},
): () => void {
  const r = getRoot();
  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && opts.dismissable !== false) {
      e.stopPropagation();
      close();
    }
  };
  const footer = h(
    'div',
    { class: 'modal-footer' },
    ...buttons.map((b) =>
      h(
        'button',
        {
          class: `btn ${b.primary ? 'primary' : ''} ${b.danger ? 'danger' : ''}`,
          onclick: () => {
            const keep = b.onClick?.() === false;
            if (!keep) close();
          },
        },
        b.label,
      ),
    ),
  );
  const dialog = h(
    'div',
    { class: `modal ${opts.wide ? 'wide' : ''} ${opts.className ?? ''}`, role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'modal-header' }, h('h2', null, title)),
    h('div', { class: 'modal-body' }, typeof body === 'string' ? h('p', null, body) : body),
    footer,
  );
  const overlay = h('div', {
    class: 'modal-overlay',
    onclick: (e: Event) => {
      if (e.target === overlay && opts.dismissable !== false) close();
    },
  });
  overlay.appendChild(dialog);
  r.appendChild(overlay);
  document.addEventListener('keydown', onKey);
  const primary = footer.querySelector<HTMLButtonElement>('.btn.primary');
  primary?.focus();
  return close;
}

export function confirmDialog(title: string, text: string, okLabel: string, onOk: () => void, danger = false): void {
  showModal(title, text, [
    { label: 'Abbrechen' },
    { label: okLabel, primary: !danger, danger, onClick: onOk },
  ]);
}

let toastRoot: HTMLElement | null = null;

export function toast(text: string, kind: 'ok' | 'error' | 'info' = 'info'): void {
  if (!text) return;
  if (!toastRoot) toastRoot = document.getElementById('toasts') ?? document.body.appendChild(h('div', { id: 'toasts' }));
  const el = h('div', { class: `toast ${kind}` }, text);
  toastRoot.appendChild(el);
  while (toastRoot.children.length > 4) toastRoot.firstElementChild?.remove();
  setTimeout(() => el.classList.add('hide'), 3200);
  setTimeout(() => el.remove(), 3800);
}
