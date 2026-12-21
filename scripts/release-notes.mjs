#!/usr/bin/env node
/**
 * Gibt die Versionshinweise für eine Version aus CHANGELOG.md aus (für den automatischen Release).
 * Aufruf: node scripts/release-notes.mjs 1.0.0
 * Gesucht wird ein Abschnitt, dessen Überschrift mit "## 1.0.0" beginnt, bis zur nächsten "## "-Überschrift.
 */
import { readFileSync } from 'node:fs';

const version = process.argv[2];
if (!version) {
  console.error('Bitte eine Version angeben, z. B. node scripts/release-notes.mjs 1.0.0');
  process.exit(1);
}

const DOWNLOAD = `
### Download

- **DampfUndKrone-Setup-${version}.exe** – Installation ohne Adminrechte, mit Startmenü-Eintrag
- **DampfUndKrone-${version}-portable.exe** – startet ohne Installation

Die Dateien sind nicht signiert: Windows SmartScreen warnt beim ersten Start – „Weitere Informationen“ → „Trotzdem ausführen“.
`;

let section = '';
try {
  const lines = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8').split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith(`## ${version}`) || l.startsWith(`## [${version}]`));
  if (start >= 0) {
    let end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
    if (end < 0) end = lines.length;
    section = lines.slice(start + 1, end).join('\n').trim();
  }
} catch {
  /* ohne CHANGELOG.md nur der Download-Hinweis */
}

process.stdout.write(`${section || `Dampf & Krone ${version}.`}\n${DOWNLOAD}`);
