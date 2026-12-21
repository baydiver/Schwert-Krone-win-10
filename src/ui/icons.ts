import type { CivType, GoodId, UnitType } from '../engine/types';

/** Eigene, einfache SVG-Symbole (24×24). */
const GOOD_SVG: Record<GoodId | 'gold', string> = {
  obst:
    '<path d="M12 6c-1-2-2-3-4-3" stroke="#5a3a18" stroke-width="1.3" fill="none"/><path d="M12.5 5.5c1.5-2 4-2.5 5.5-1.5-1 2-3.5 2.5-5.5 1.5z" fill="#4f8a3e" stroke="#2c5222" stroke-width=".7"/><path d="M12 7c-2-1.5-7-1.5-7 4.5 0 4 2.6 8.5 5 8.5 1 0 1.4-.5 2-.5s1 .5 2 .5c2.4 0 5-4.5 5-8.5C19 5.5 14 5.5 12 7z" fill="#c8483a" stroke="#6a1e16" stroke-width=".9"/><path d="M8 10c.5-1.5 1.5-2 2.5-2" stroke="#f3b0a4" stroke-width="1.2" fill="none" stroke-linecap="round"/>',
  baumwolle:
    '<path d="M12 22v-7" stroke="#5a3a18" stroke-width="1.5"/><path d="M6 15c2 2 4 2 6 0 2 2 4 2 6 0l-2 3H8z" fill="#7a5530" stroke="#3e2a14" stroke-width=".8"/><g fill="#fbfaf4" stroke="#9a9080" stroke-width=".8"><circle cx="9" cy="11" r="3.4"/><circle cx="15" cy="11" r="3.4"/><circle cx="12" cy="7.5" r="3.6"/><circle cx="12" cy="12.5" r="3"/></g>',
  fisch:
    '<path d="M3 12c3-5 9-6 13-2l5-4v12l-5-4c-4 4-10 3-13-2z" fill="#5f87a8" stroke="#24405a" stroke-width=".9"/><path d="M8 9c1 1.5 1 4.5 0 6" stroke="#9fc0d8" stroke-width=".9" fill="none"/><circle cx="6" cy="11" r="1" fill="#10202c"/><path d="M11 9.5l2-1M11 14.5l2 1" stroke="#9fc0d8" stroke-width=".8"/>',
  edelsteine:
    '<path d="M6 4h12l4 6-10 11L2 10z" fill="#3aa0a0" stroke="#104848" stroke-width=".9"/><path d="M2 10h20M6 4l3 6 3 11 3-11 3-6M9 10l3-6 3 6" stroke="#0f5a5a" stroke-width=".7" fill="none"/><path d="M7 6l2 3" stroke="#bff0ec" stroke-width="1.2" stroke-linecap="round"/>',
  papier:
    '<path d="M5 3h10l4 4v14H5z" fill="#f6efdc" stroke="#7a6a48" stroke-width=".9"/><path d="M15 3v4h4" fill="#e2d6b8" stroke="#7a6a48" stroke-width=".9"/><path d="M8 10h8M8 13h8M8 16h6" stroke="#a89670" stroke-width=".9"/>',
  brennstoff:
    '<rect x="5" y="6" width="12" height="15" rx="2" fill="#b07a2a" stroke="#4a2e08" stroke-width=".9"/><path d="M5 10h12M5 17h12" stroke="#e0b060" stroke-width="1.2"/><path d="M17 8h2l1 2v3" stroke="#4a2e08" stroke-width="1.2" fill="none"/><path d="M11 2c2 2 2.6 3 1.6 4.3-.3-.9-1-1.3-1.6-1.3-.4 1.1-1.6 1.6-1.6 2.6C8 6.4 9 4 11 2z" fill="#e8642a" stroke="#8a2a08" stroke-width=".6"/>',
  kleidung:
    '<path d="M8 3l4 2 4-2 5 4-3 4-2-1v11H8V10l-2 1-3-4z" fill="#3f5f8f" stroke="#1c2c48" stroke-width=".9"/><path d="M12 5v16" stroke="#1c2c48" stroke-width=".7"/><g fill="#d9b44a"><circle cx="12" cy="10" r=".9"/><circle cx="12" cy="13.5" r=".9"/><circle cx="12" cy="17" r=".9"/></g>',
  moebel:
    '<path d="M7 3h10v9H7z" fill="#a06a3a" stroke="#4a2e14" stroke-width=".9"/><path d="M5 12h14v3H5z" fill="#8a5a32" stroke="#4a2e14" stroke-width=".9"/><path d="M6 15v6M18 15v6M8 15v4M16 15v4" stroke="#4a2e14" stroke-width="1.6" stroke-linecap="round"/><path d="M9 5h6v5H9z" fill="none" stroke="#d6a36a" stroke-width=".8"/>',
  getreide:
    '<path d="M12 22V6" stroke="#8a6a1c" stroke-width="1.6"/><g fill="#e2bb45" stroke="#8a6a1c" stroke-width=".8"><ellipse cx="9.5" cy="8" rx="2" ry="3.2" transform="rotate(-25 9.5 8)"/><ellipse cx="14.5" cy="8" rx="2" ry="3.2" transform="rotate(25 14.5 8)"/><ellipse cx="9.5" cy="13" rx="2" ry="3.2" transform="rotate(-25 9.5 13)"/><ellipse cx="14.5" cy="13" rx="2" ry="3.2" transform="rotate(25 14.5 13)"/><ellipse cx="12" cy="4" rx="1.8" ry="2.8"/></g>',
  vieh:
    '<path d="M5 6c-2 0-3-2-3-3 1 1 3 1 4 2M19 6c2 0 3-2 3-3-1 1-3 1-4 2" stroke="#e8dcc0" stroke-width="1.5" fill="none"/><path d="M6 7c0-1 2-2 6-2s6 1 6 2v6c0 4-3 8-6 8s-6-4-6-8z" fill="#a0603a" stroke="#5a3218" stroke-width="1"/><ellipse cx="12" cy="17" rx="3.5" ry="2.8" fill="#e3b49a" stroke="#5a3218" stroke-width=".8"/><circle cx="9" cy="10" r="1" fill="#2a1a0e"/><circle cx="15" cy="10" r="1" fill="#2a1a0e"/>',
  holz:
    '<rect x="3" y="8" width="16" height="9" rx="1" fill="#8b5a2b" stroke="#4a2e12"/><ellipse cx="19" cy="12.5" rx="2.6" ry="4.5" fill="#d9a865" stroke="#4a2e12"/><ellipse cx="19" cy="12.5" rx="1.2" ry="2.2" fill="none" stroke="#8b5a2b" stroke-width=".8"/><path d="M5 11h9M7 14h8" stroke="#5e3a17" stroke-width=".8"/>',
  kohle:
    '<g fill="#2b2b2b" stroke="#000" stroke-width=".8"><path d="M3 19l3-7 5 1 2 6z"/><path d="M10 19l3-9 6 2 2 7z"/><path d="M7 12l2-6 5 1 1 4-5 2z"/></g><path d="M14 12l2 1M9 8l2 0" stroke="#777" stroke-width=".8"/>',
  erz:
    '<path d="M3 18l3-9 7-4 7 5 1 8z" fill="#8c6a5c" stroke="#3e2a22"/><g fill="#c4612f"><circle cx="9" cy="12" r="1.6"/><circle cx="14" cy="10" r="1.2"/><circle cx="16" cy="15" r="1.5"/><circle cx="10" cy="16" r="1"/></g>',
  wolle:
    '<g fill="#f2ecdc" stroke="#8c8270" stroke-width=".9"><circle cx="8" cy="13" r="4.5"/><circle cx="15" cy="12" r="5"/><circle cx="11.5" cy="8" r="4"/><circle cx="12" cy="16" r="4"/></g><path d="M9 12c1 1 3 1 4 0M12 15c1 1 2 1 3 0" stroke="#b5ab95" fill="none" stroke-width=".8"/>',
  bauholz:
    '<g fill="#d0a060" stroke="#6b4520" stroke-width=".9"><rect x="2" y="15" width="20" height="4"/><rect x="3" y="10" width="18" height="4"/><rect x="5" y="5" width="15" height="4"/></g><path d="M6 17h4M12 12h5M8 7h4" stroke="#8b5f2e" stroke-width=".7"/>',
  stahl:
    '<path d="M2 17l3-7h14l3 7z" fill="#9aa7b3" stroke="#3c4752"/><path d="M5 10l2-4h10l2 4z" fill="#c2ccd5" stroke="#3c4752"/><path d="M4 17h16" stroke="#5f6c78"/>',
  tuch:
    '<rect x="3" y="6" width="14" height="13" fill="#8c5aa8" stroke="#3f1f52"/><ellipse cx="17" cy="12.5" rx="3.5" ry="6.5" fill="#a978c4" stroke="#3f1f52"/><ellipse cx="17" cy="12.5" rx="1.3" ry="2.6" fill="#3f1f52"/><path d="M3 10h14M3 14h14" stroke="#b58ccc" stroke-width=".7"/>',
  maschinen:
    '<g fill="#5b7186" stroke="#1f2b36" stroke-width=".9"><path d="M12 2l1.6 2.6 3-.7.6 3 2.9 1.2-1.2 2.9 1.9 2.4-2.6 1.6.7 3-3 .6-1.2 2.9-2.9-1.2L12 22l-1.6-2.6-3 .7-.6-3-2.9-1.2 1.2-2.9L3.2 10.6l2.6-1.6-.7-3 3-.6L9.3 2.5l2.9 1.2z"/></g><circle cx="12" cy="12" r="3.2" fill="#d6dee6" stroke="#1f2b36"/>',
  waren:
    '<path d="M3 8l9-4 9 4v10l-9 4-9-4z" fill="#c9773f" stroke="#5a2e10"/><path d="M3 8l9 4 9-4M12 12v10" stroke="#5a2e10" fill="none"/><path d="M7.5 6l9 4" stroke="#f0d6a0" stroke-width="1.6"/>',
  gold:
    '<circle cx="12" cy="12" r="9" fill="#e2b63c" stroke="#7a5a10" stroke-width="1.2"/><circle cx="12" cy="12" r="6.5" fill="none" stroke="#a8841e"/><path d="M9 9h6M12 9v7" stroke="#7a5a10" stroke-width="1.6"/>',
  erdoel:
    '<rect x="5" y="4" width="14" height="17" rx="2.5" fill="#3a3530" stroke="#111"/><path d="M5 9h14M5 16h14" stroke="#8a7a5a" stroke-width="1.4"/><path d="M12 10.5c-1.6 2-2.2 3-2.2 3.8a2.2 2.2 0 0 0 4.4 0c0-.8-.6-1.8-2.2-3.8z" fill="#d9c07a"/>',
  konserven:
    '<ellipse cx="12" cy="6" rx="7" ry="2.4" fill="#c9ccd0" stroke="#4a4f55"/><path d="M5 6v12c0 1.3 3.1 2.4 7 2.4s7-1.1 7-2.4V6" fill="#b8bcc2" stroke="#4a4f55"/><rect x="5" y="9" width="14" height="6" fill="#9aa04a"/><path d="M8 12h8" stroke="#f0ead0" stroke-width="1.2"/>',
  ruestung:
    '<path d="M3 19L19 5" stroke="#5a3a1e" stroke-width="2.6" stroke-linecap="round"/><path d="M15 9l5-5" stroke="#9aa3ab" stroke-width="1.6"/><path d="M5 14c2-4 5-6 9-6 1 3 0 7-4 9-2 1-4 0-5-3z" fill="#5a5f4a" stroke="#22241c"/><circle cx="9.5" cy="12.5" r="1.4" fill="#c9a84a"/>',
};

const CIV_SVG: Record<CivType, string> = {
  erschliesser:
    '<path d="M5 3h10l4 4v14H5z" fill="#f6efdc" stroke="#5a4a30" stroke-width=".9"/><path d="M8 9h8M8 12h8M8 15h4" stroke="#8a7a58" stroke-width=".9"/><circle cx="16" cy="17" r="3" fill="#b8342e" stroke="#5a1410" stroke-width=".8"/><path d="M15 20l-1 3 2-1 2 1-1-3" fill="#b8342e"/>',
  vermesser:
    '<path d="M12 4v4M7 21l5-13 5 13M12 8l0 13" stroke="#3a2f25" stroke-width="1.6" fill="none"/><rect x="8" y="2" width="8" height="4" rx="1" fill="#c9a84a" stroke="#3a2f25"/><circle cx="16" cy="4" r="1.3" fill="#2f5fa8"/>',
  pioniere:
    '<path d="M4 20L16 8" stroke="#6b4a2a" stroke-width="2.4" stroke-linecap="round"/><path d="M11 5c4-1 8 1 9 4-3-1-6-1-8 1z" fill="#7d8b99" stroke="#2c3440"/><path d="M3 22h18" stroke="#2a2420" stroke-width="1.6"/><path d="M6 20v3M10 20v3M14 20v3M18 20v3" stroke="#6b4a2a" stroke-width="1.2"/>',
  agrar:
    '<path d="M12 21V9" stroke="#8a6a1c" stroke-width="1.6"/><g fill="#e2bb45" stroke="#8a6a1c" stroke-width=".7"><ellipse cx="10" cy="10" rx="1.8" ry="3" transform="rotate(-25 10 10)"/><ellipse cx="14" cy="10" rx="1.8" ry="3" transform="rotate(25 14 10)"/><ellipse cx="12" cy="6" rx="1.6" ry="2.6"/></g><path d="M4 18c3-6 8-7 12-5" stroke="#6b4a2a" stroke-width="1.8" fill="none"/>',
  forst:
    '<path d="M6 21L15 8" stroke="#6b4a2a" stroke-width="2.4" stroke-linecap="round"/><path d="M13 4l6 3-3 6-5-3z" fill="#9aa3ab" stroke="#2c3440"/><path d="M18 21l-3-8h6z" fill="#3a6a32" stroke="#1e3a18"/>',
  bergbau:
    '<path d="M5 21L17 9" stroke="#6b4a2a" stroke-width="2.4" stroke-linecap="round"/><path d="M9 4c5-1 10 3 11 8-2-3-6-5-10-4z" fill="#7d8b99" stroke="#2c3440"/><circle cx="7" cy="8" r="2.5" fill="#2b2b2b"/>',
};

const UNIT_SVG: Record<UnitType, string> = {
  inf:
    '<path d="M6 21l6-13 6 13" fill="none" stroke="#2c2418" stroke-width="1.6"/><circle cx="12" cy="5" r="2.6" fill="#2c2418"/><path d="M12 8v6M8 11h8" stroke="#2c2418" stroke-width="1.8"/><path d="M17 2l-1 12" stroke="#6b4a2a" stroke-width="1.4"/>',
  kav:
    '<path d="M5 20c0-6 2-10 6-12l1-4 2 3c3 1 5 3 6 6l-2 1-3-2-1 3 1 5h-2l-1-4-3 1v3z" fill="#2c2418"/><circle cx="15.5" cy="8.5" r=".8" fill="#efe4cc"/>',
  art:
    '<circle cx="8" cy="17" r="4" fill="none" stroke="#2c2418" stroke-width="1.8"/><circle cx="8" cy="17" r="1" fill="#2c2418"/><path d="M8 15L21 7" stroke="#2c2418" stroke-width="3.4" stroke-linecap="round"/><path d="M3 21h12" stroke="#2c2418" stroke-width="1.4"/>',
};

const MISC_SVG = {
  coin: GOOD_SVG.gold,
  crown:
    '<path d="M3 18l1-10 5 5 3-8 3 8 5-5 1 10z" fill="#d4a83a" stroke="#6b4e12" stroke-width="1"/><rect x="3" y="18" width="18" height="3" fill="#b8892a" stroke="#6b4e12"/>',
  rail:
    '<path d="M7 2L4 22M17 2l3 20" stroke="#3a2f25" stroke-width="1.8"/><path d="M5 6h14M4.5 11h15M4 16h16M3.5 21h17" stroke="#7a5a3a" stroke-width="1.6"/>',
  train:
    '<rect x="3" y="8" width="11" height="8" fill="#3b4a58" stroke="#111"/><rect x="14" y="5" width="6" height="11" fill="#55687a" stroke="#111"/><rect x="5" y="4" width="3" height="4" fill="#3b4a58" stroke="#111"/><circle cx="7" cy="18" r="2.2" fill="#222"/><circle cx="16" cy="18" r="2.2" fill="#222"/>',
  worker:
    '<circle cx="12" cy="6" r="3.5" fill="#6b4a2a"/><path d="M5 21c0-6 3-9 7-9s7 3 7 9z" fill="#6b4a2a"/><path d="M8 4.5h8" stroke="#2c2418" stroke-width="2"/>',
  skilled:
    '<circle cx="12" cy="6" r="3.5" fill="#3d5f80"/><path d="M5 21c0-6 3-9 7-9s7 3 7 9z" fill="#3d5f80"/><path d="M15 14l4 4-2 2-4-4z" fill="#c9a84a"/>',
  fort:
    '<path d="M3 21V9h3v3h3V9h2v3h2V9h2v3h3V9h3v12z" fill="#8d857c" stroke="#3a342e"/><rect x="10" y="15" width="4" height="6" fill="#3a342e"/>',
  swords:
    '<path d="M4 4l12 12M20 4L8 16" stroke="#e8e2cf" stroke-width="2.4" stroke-linecap="round"/><path d="M4 4l12 12M20 4L8 16" stroke="#2c2418" stroke-width="1.2" stroke-linecap="round"/><path d="M14 18l4-4M10 18l-4-4" stroke="#8f2d24" stroke-width="2.2"/>',
  flask:
    '<path d="M9 3h6M10 3v6l-5 10c-.5 1 .3 2 1.4 2h11.2c1.1 0 1.9-1 1.4-2l-5-10V3" fill="#d8e6ee" stroke="#2c2418" stroke-width="1.2"/><path d="M7 16h10l1.6 3.3c.3.6-.1 1.2-.8 1.2H6.2c-.7 0-1.1-.6-.8-1.2z" fill="#5c9a6a"/>',
  scroll:
    '<path d="M6 4h11c1.5 0 2.5 1 2.5 2.5S18.5 9 17 9H8v10c0 1.5-1 2.5-2.5 2.5S3 20.5 3 19V7c0-1.7 1.3-3 3-3z" fill="#efe0bd" stroke="#6b4e2a"/><path d="M10 12h7M10 15h7M10 18h5" stroke="#6b4e2a"/>',
  handshake:
    '<path d="M2 11l4-4 4 2 3-2 5 1 4 4-3 3-1-1-5 5c-1 1-2 1-3 0l-5-5-1 1z" fill="#d9b58a" stroke="#5a3a1a"/><path d="M10 9l-2 3 2 1 3-3" fill="none" stroke="#5a3a1a"/>',
  depot:
    '<path d="M3 20V10l9-5 9 5v10z" fill="#b8873f" stroke="#3a2f25"/><rect x="8" y="13" width="8" height="7" fill="#5a3a1e"/><path d="M2 22h20" stroke="#2a2420" stroke-width="1.6"/>',
  anchor:
    '<circle cx="12" cy="5" r="2.4" fill="none" stroke="#2c3a48" stroke-width="1.8"/><path d="M12 7.5V21M7 11h10M4 15c1 4 4 6 8 6s7-2 8-6" stroke="#2c3a48" stroke-width="1.8" fill="none" stroke-linecap="round"/>',
  ship:
    '<path d="M2 15h20l-3 5H5z" fill="#6b4a2a" stroke="#2c2418"/><path d="M8 15V5M14 15V4" stroke="#2c2418" stroke-width="1.4"/><path d="M8 6l5 3-5 3z M14 5l5 3-5 3z" fill="#efe4cc" stroke="#5a4630" stroke-width=".8"/><path d="M1 21c2 1 4 1 6 0s4-1 6 0 4 1 6 0" stroke="#5f8fb0" stroke-width="1.2" fill="none"/>',
  factory:
    '<path d="M2 21V11l5 3v-3l5 3v-3l5 3V4h4v17z" fill="#7a5a4a" stroke="#2c2418"/><rect x="5" y="16" width="2.5" height="2.5" fill="#f0d070"/><rect x="10" y="16" width="2.5" height="2.5" fill="#f0d070"/><rect x="15" y="16" width="2.5" height="2.5" fill="#f0d070"/>',
};

export type MiscIcon = keyof typeof MISC_SVG;

function wrap(inner: string, size: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${inner}</svg>`;
}

export function goodIcon(g: GoodId | 'gold', size = 18): string {
  return wrap(GOOD_SVG[g], size);
}

export function unitIcon(t: UnitType, size = 18): string {
  return wrap(UNIT_SVG[t], size);
}

export function civIcon(t: CivType, size = 18): string {
  return wrap(CIV_SVG[t], size);
}

export function civImage(t: CivType): HTMLImageElement {
  return iconImage(`civ-${t}`, CIV_SVG[t]);
}

export function miscIcon(name: MiscIcon, size = 18): string {
  return wrap(MISC_SVG[name], size);
}

const imageCache = new Map<string, HTMLImageElement>();

/** Symbol als Bild für das Zeichnen auf dem Canvas. */
export function iconImage(key: string, svgInner: string): HTMLImageElement {
  let img = imageCache.get(key);
  if (!img) {
    img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(wrap(svgInner, 48));
    imageCache.set(key, img);
  }
  return img;
}

export function goodImage(g: GoodId | 'gold'): HTMLImageElement {
  return iconImage(`good-${g}`, GOOD_SVG[g]);
}

export function miscImage(name: MiscIcon): HTMLImageElement {
  return iconImage(`misc-${name}`, MISC_SVG[name]);
}
