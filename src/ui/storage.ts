import { deserialize, serialize } from '../engine/game';
import { seasonName } from '../engine/data';
import type { GameState } from '../engine/types';

const PREFIX = 'dampfundkrone.';
export const SLOTS = ['auto', '1', '2', '3'] as const;
export type Slot = (typeof SLOTS)[number];

export interface SlotMeta {
  slot: Slot;
  nation: string;
  season: string;
  turn: number;
  savedAt: string;
}

/** localStorage kann fehlen oder Zugriffe verweigern (z. B. in eingebetteten Frames). */
function lsGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function lsSet(key: string, value: string): void {
  localStorage.setItem(key, value);
}

function lsRemove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignorieren */
  }
}

export function storageAvailable(): boolean {
  try {
    const k = PREFIX + 'probe';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return true;
  } catch {
    return false;
  }
}

export function slotLabel(slot: Slot): string {
  return slot === 'auto' ? 'Automatisch' : `Spielstand ${slot}`;
}

export function saveToSlot(slot: Slot, s: GameState): void {
  const meta: SlotMeta = {
    slot,
    nation: s.nations[s.player].title,
    season: seasonName(s.turn),
    turn: s.turn,
    savedAt: new Date().toLocaleString('de-DE'),
  };
  lsSet(PREFIX + 'save.' + slot, serialize(s));
  lsSet(PREFIX + 'meta.' + slot, JSON.stringify(meta));
}

export function loadSlot(slot: Slot): GameState | null {
  const text = lsGet(PREFIX + 'save.' + slot);
  if (!text) return null;
  return deserialize(text);
}

export function slotMeta(slot: Slot): SlotMeta | null {
  const text = lsGet(PREFIX + 'meta.' + slot);
  if (!text) return null;
  try {
    return JSON.parse(text) as SlotMeta;
  } catch {
    return null;
  }
}

export function deleteSlot(slot: Slot): void {
  lsRemove(PREFIX + 'save.' + slot);
  lsRemove(PREFIX + 'meta.' + slot);
}

export function getSetting<T>(key: string, fallback: T): T {
  const v = lsGet(PREFIX + 'setting.' + key);
  if (v === null) return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
}

export function setSetting<T>(key: string, value: T): void {
  try {
    lsSet(PREFIX + 'setting.' + key, JSON.stringify(value));
  } catch {
    /* Einstellung gilt dann nur für diese Sitzung */
  }
}

/** Spielstand als Datei herunterladen (in Electron öffnet sich ein Speichern-Dialog). */
export function exportToFile(s: GameState): void {
  const blob = new Blob([serialize(s)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `dampf-und-krone-${s.nations[s.player].name}-${seasonName(s.turn).replace(' ', '-')}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function importFromFile(): Promise<GameState> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) {
        reject(new Error('Keine Datei gewählt.'));
        return;
      }
      file
        .text()
        .then((text) => resolve(deserialize(text)))
        .catch((e: unknown) => reject(e instanceof Error ? e : new Error(String(e))));
    });
    input.click();
  });
}
