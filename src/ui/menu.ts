import type { App } from './app';
import { h } from './dom';
import { closeAllModals, confirmDialog, showModal, toast } from './modal';
import { exportToFile, getSetting, importFromFile, loadSlot, saveToSlot, setSetting, slotLabel, slotMeta, SLOTS, type Slot } from './storage';

export function toggleFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen().catch(() => toast('Vollbild wird nicht unterstützt.', 'error'));
}

export function showMenu(app: App): void {
  const s = app.state!;
  const body = h('div', { class: 'menu' });

  const saveBox = h('div', { class: 'menu-group' }, h('h4', null, 'Speichern'));
  for (const slot of SLOTS.filter((x) => x !== 'auto')) {
    const meta = slotMeta(slot);
    saveBox.append(
      h(
        'div',
        { class: 'slot' },
        h('div', null, h('b', null, slotLabel(slot)), h('div', { class: 'muted small' }, meta ? `${meta.nation} · ${meta.season} · ${meta.savedAt}` : 'leer')),
        h(
          'button',
          {
            class: 'btn small primary',
            onclick: () => {
              const doSave = () => {
                try {
                  saveToSlot(slot, s);
                  toast(`Gespeichert in ${slotLabel(slot)}.`, 'ok');
                  closeAllModals();
                } catch {
                  toast('Speichern fehlgeschlagen (Speicher voll?).', 'error');
                }
              };
              if (meta) confirmDialog('Überschreiben?', `${slotLabel(slot)} enthält bereits einen Spielstand. Überschreiben?`, 'Überschreiben', doSave);
              else doSave();
            },
          },
          'Speichern',
        ),
      ),
    );
  }
  body.append(saveBox);

  const loadBox = h('div', { class: 'menu-group' }, h('h4', null, 'Laden'));
  for (const slot of SLOTS) {
    const meta = slotMeta(slot);
    if (!meta) continue;
    loadBox.append(
      h(
        'div',
        { class: 'slot' },
        h('div', null, h('b', null, slotLabel(slot)), h('div', { class: 'muted small' }, `${meta.nation} · ${meta.season} · ${meta.savedAt}`)),
        h(
          'button',
          {
            class: 'btn small',
            onclick: () =>
              confirmDialog('Spielstand laden', 'Ungespeicherter Fortschritt geht verloren. Fortfahren?', 'Laden', () => {
                loadInto(app, slot);
              }),
          },
          'Laden',
        ),
      ),
    );
  }
  if (loadBox.children.length === 1) loadBox.append(h('p', { class: 'muted small' }, 'Noch keine Spielstände vorhanden.'));
  body.append(loadBox);

  const fileBox = h(
    'div',
    { class: 'menu-group' },
    h('h4', null, 'Datei'),
    h(
      'div',
      { class: 'actions two' },
      h('button', { class: 'btn', onclick: () => exportToFile(s) }, 'Als Datei exportieren'),
      h(
        'button',
        {
          class: 'btn',
          onclick: () => {
            importFromFile()
              .then((st) => {
                app.start(st);
                toast('Spielstand importiert.', 'ok');
              })
              .catch((e: Error) => toast(e.message, 'error'));
          },
        },
        'Datei importieren',
      ),
    ),
  );
  body.append(fileBox);

  const settings = h(
    'div',
    { class: 'menu-group' },
    h('h4', null, 'Einstellungen'),
    h(
      'label',
      { class: 'check' },
      h('input', {
        type: 'checkbox',
        checked: getSetting('turnReport', true),
        onchange: (e: Event) => setSetting('turnReport', (e.target as HTMLInputElement).checked),
      }),
      ' Rundenbericht nach jeder Runde anzeigen',
    ),
    h('div', { class: 'actions two' }, h('button', { class: 'btn', onclick: () => toggleFullscreen() }, 'Vollbild umschalten (F11)'), h('button', { class: 'btn', onclick: () => showHelp() }, 'Spielanleitung')),
  );
  body.append(settings);

  showModal('Menü', body, [
    {
      label: 'Hauptmenü',
      danger: true,
      onClick: () => {
        confirmDialog('Zum Hauptmenü', 'Das laufende Spiel wurde automatisch zum Rundenbeginn gespeichert. Zum Hauptmenü wechseln?', 'Hauptmenü', () => {
          try {
            saveToSlot('auto', s);
          } catch {
            /* ignorieren */
          }
          app.onQuitToMenu();
        });
      },
    },
    { label: 'Zurück zum Spiel', primary: true },
  ]);
}

function loadInto(app: App, slot: Slot): void {
  try {
    const st = loadSlot(slot);
    if (!st) {
      toast('Spielstand nicht gefunden.', 'error');
      return;
    }
    app.start(st);
    toast(`${slotLabel(slot)} geladen.`, 'ok');
  } catch (e) {
    toast(e instanceof Error ? e.message : 'Laden fehlgeschlagen.', 'error');
  }
}

export function showHelp(): void {
  const sec = (title: string, ...paras: Array<string | HTMLElement>) =>
    h('div', { class: 'help-sec' }, h('h4', null, title), ...paras.map((p) => (typeof p === 'string' ? h('p', null, p) : p)));
  const body = h(
    'div',
    { class: 'help' },
    sec(
      'Ziel des Spiels',
      'Du lenkst eine Großmacht im Zeitalter der Industrialisierung (ab 1850). Jede Runde ist ein halbes Jahr. Gewinne durch Vorherrschaft (die Hälfte aller Provinzen), durch Eroberung aller rivalisierenden Hauptstädte oder durch das höchste Prestige am Ende der Epoche.',
    ),
    sec(
      'Rohstoffe und Erschließung',
      'Jedes Feld liefert einen Rohstoff: Ackerland → Getreide, Steppe → Vieh, Weideland → Wolle, Wald → Holz, Hügel → Kohle, Gebirge → Eisenerz, manche Berge auch Gold. Ein Feld liefert nur, wenn es angebunden ist: direkt an der Hauptstadt, auf einer Bahnstrecke oder neben einer Bahnstrecke, die mit der Hauptstadt verbunden ist.',
      'Ausbauten erhöhen den Ertrag eines Feldes (Stufe 0 → 1 Einheit, Stufe 3 → 4 Einheiten). Höhere Stufen erfordern Erfindungen. Bahnbau und Ausbauten kosten Baupunkte, die sich jede Runde erneuern.',
    ),
    sec(
      'Transport',
      'Fuhrwerke und Güterzüge bringen die Rohstoffe in die Hauptstadt. Übersteigt die Förderung die Transportkapazität, wird gerecht auf alle Rohstoffe verteilt – der Rest bleibt liegen. Baue Güterzüge in der Industrieansicht.',
    ),
    sec(
      'Industrie und Arbeitskräfte',
      'In der Hauptstadt verarbeiten Betriebe Rohstoffe: Sägewerk (Holz → Bauholz), Stahlwerk (Kohle + Erz → Stahl), Weberei (Wolle → Tuch), Maschinenfabrik (Stahl + Bauholz → Maschinen) und Warenmanufaktur (Tuch + Bauholz → 2 Waren). Jede Einheit braucht Arbeitskraft.',
      'Arbeiter werden mit Waren, Nahrung und Talern aus der Landbevölkerung angeworben; Facharbeiter leisten doppelt so viel. Jeder Arbeiter isst pro Runde eine Einheit Getreide oder Vieh – fehlt Nahrung, verlassen Arbeiter die Stadt.',
    ),
    sec(
      'Handel',
      'Auf dem Weltmarkt kannst du jedes Gut kaufen und verkaufen. Aufträge gelten jede Runde, bis du sie änderst. Die Preise reagieren auf Angebot und Nachfrage aller Nationen. Handelsabkommen verbessern deine Verkaufserlöse und Steuereinnahmen.',
    ),
    sec(
      'Militär',
      'Infanterie, Kavallerie und Artillerie werden in der Hauptstadt aufgestellt und kosten Stahl, Tuch und mehr. Wähle eine eigene Provinz mit Truppen, um sie in eine Nachbarprovinz zu verlegen oder anzugreifen. Angriffe sind auf Kriegsgegner und unabhängige Kleinstaaten möglich. Gelände und Festungen stärken die Verteidiger, Artillerie schwächt Festungen.',
      'Fällt die Hauptstadt einer Nation, kapituliert sie und alle ihre Provinzen gehen an den Eroberer.',
    ),
    sec(
      'Diplomatie',
      'Pflege Beziehungen durch Geschenke und Verträge: Handelsabkommen, Nichtangriffspakt und Verteidigungsbündnis (Verbündete treten bei, wenn du angegriffen wirst). Wer einen Pakt bricht, verliert überall an Ansehen. Unabhängige Kleinstaaten lassen sich auch per Anschlussvertrag erwerben.',
    ),
    sec(
      'Steuerung',
      h(
        'ul',
        { class: 'hints' },
        h('li', null, 'Linksklick: Feld wählen · Ziehen: Karte verschieben · Mausrad: zoomen · Rechtsklick/Esc: Modus beenden'),
        h('li', null, 'B: Bahnbau-Modus · H: zur Hauptstadt · WASD/Pfeiltasten: Karte bewegen · +/−: Zoom'),
        h('li', null, '1–8: Reiter wechseln · Enter: Runde beenden · F1: Hilfe · F11: Vollbild'),
      ),
    ),
  );
  showModal('Spielanleitung', body, [{ label: 'Verstanden', primary: true }], { wide: true });
}
