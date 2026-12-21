import type { App } from './app';
import { h } from './dom';
import { closeAllModals, confirmDialog, showModal, toast } from './modal';
import { audio } from './audio';
import { BATTLE_MODES, battleMode } from './battleflow';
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
    audioControls(),
    h(
      'label',
      { class: 'select-row' },
      'Eigene Schlachten: ',
      h(
        'select',
        {
          onchange: (e: Event) => setSetting('battleMode', (e.target as HTMLSelectElement).value),
        },
        ...BATTLE_MODES.map((m) => h('option', { value: m.id, selected: battleMode() === m.id }, m.label)),
      ),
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
      'Du lenkst eine Großmacht im Zeitalter der Industrialisierung – ab 1850 oder in einem späteren Szenario (1865, 1880), in dem die Welt schon vorentwickelt ist. Jede Runde ist ein halbes Jahr. Gewinne durch Vorherrschaft (die Hälfte aller Provinzen), durch Eroberung aller rivalisierenden Hauptstädte, durch eine Zweidrittelmehrheit im Kongress der Nationen (ab 1860 alle zehn Jahre, abschaltbar) oder im Schlusskongress am Ende der Epoche, bei dem die meisten Stimmen genügen. Ohne Kongress entscheidet dann das Prestige.',
    ),
    sec(
      'Rohstoffe und Bodenschätze',
      'Jedes Feld liefert einen Rohstoff: Ackerland → Getreide (Obstgärten → Obst), Steppe → Vieh (Baumwollfelder → Baumwolle), Weideland → Wolle, Wald → Holz, Hügel → Kohle, Gebirge → Eisenerz. Fischgründe vor der Küste liefern Fisch an einen angrenzenden Hafen oder eine Küstenhauptstadt. Flussauen bringen +1 Ertrag in der Landwirtschaft. Hügel, Gebirge, Steppen und Sümpfe können verborgene Schätze enthalten – Gold, Edelsteine, Erdöl oder reiche Adern –, die erst ein Landvermesser findet.',
    ),
    sec(
      'Kolonnen',
      'Fachkolonnen erschließen das Land: Landvermesser erkunden, Pioniere bauen Bahnstrecken, Depots und Häfen, Agrar-, Forst- und Bergbaukolonnen bauen Felder aus (Stufe 3 bringt 4 Einheiten; höhere Stufen erfordern Erfindungen). Wähle ein Feld auf der Karte – die Auswahl zeigt, welche Kolonne dort was tun kann. Kolonnen reisen bis zu 6 Felder pro Runde; Material wird zu Arbeitsbeginn bezahlt. Taste N springt zur nächsten freien Kolonne.',
    ),
    sec(
      'Anbindung und Transport',
      'Rohstoffe werden an Sammelstellen eingesammelt: an der Hauptstadt, an Depots auf dem Schienennetz und an Häfen – jeweils im Umkreis von einem Feld. Häfen außerhalb des Netzes verschiffen ihre Güter mit der Handelsflotte, sofern es einen Heimathafen gibt (Küstenhauptstadt oder Hafen am Netz). Güterzüge begrenzen, wie viel per Bahn ankommt. Im Transportplan (Industrie) legst du je Rohstoff „Vorrang“ oder eine Höchstmenge fest; der Rest wird gleichmäßig verteilt.',
    ),
    sec(
      'Industrie und Arbeitskräfte',
      'Betriebe in der Hauptstadt: Sägewerk (Holz → Bauholz), Stahlwerk (Kohle + Erz → Stahl), Weberei (Wolle → Tuch), Baumwollspinnerei (Baumwolle → Tuch), Papiermühle (Holz → Papier), Raffinerie (Erdöl → 2 Brennstoff, ab „Ölbohrung“), Konservenfabrik (Getreide + Vieh → 3 Konserven), Maschinenfabrik (Stahl + Bauholz → Maschinen), Warenmanufaktur (Tuch + Bauholz → 2 Waren), Kleiderfabrik (Tuch → Kleidung), Möbeltischlerei (Bauholz → Möbel) und Waffenfabrik (Stahl + Tuch → Rüstungsgüter). Das Elektrizitätswerk (ab „Elektrizität“) verbrennt Brennstoff und liefert je Einheit 3 Arbeitskraft.',
      'Neue Arbeiter brauchen Kleidung, Möbel, Nahrung und Taler; Facharbeiter (doppelte Leistung) und Meister (ab „Polytechnikum“, vierfache Leistung) werden mit Papier und Waren ausgebildet. Landvermesser und Pioniere brauchen Papier. Arbeiter essen Getreide, Vieh, Obst, Fisch oder Konserven – fehlt Nahrung, verlassen sie die Stadt.',
    ),
    sec(
      'Handel',
      'Aufträge gelten jede Runde, bis du sie änderst. Zuerst handeln die Großmächte untereinander zum Handelspreis; was übrig bleibt, geht an den Weltmarkt (Verkauf 85 %, Kauf 115 %). Der begrenzte Weltmarkt nimmt und liefert höchstens vier Einheiten je Ware und Runde – wer mehr absetzen will, braucht Gesandtschaften, Verträge und gute Beziehungen (beim Spielstart umstellbar). Wie viel du handeln kannst, begrenzt der Laderaum: fremde Frachter plus deine eigene Handelsflotte. Mit Embargos sperrst du den Handel mit einer Nation, mit Subventionen gewährst du ihr Preisnachlass. Unter „Angebote der Großmächte“ siehst du, was die anderen anbieten und suchen, und kannst bevorzugte Partner festlegen, bei denen du zuerst einkaufst.',
    ),
    sec(
      'Militär',
      'Infanterie, Kavallerie und Artillerie werden in der Hauptstadt mit Rüstungsgütern aufgestellt und mit Erfindungen modernisiert (z. B. Linieninfanterie → Jäger → Schützen). Je drei Einheiten brauchen pro Runde eine Konserve Proviant – sonst kämpft das Heer mit 80 % seiner Kraft. Wähle eine eigene Provinz mit Truppen, um sie in eine Nachbarprovinz zu verlegen oder anzugreifen. Angriffe sind auf Kriegsgegner und unabhängige Kleinstaaten möglich. Gelände und Festungen stärken die Verteidiger, Artillerie schwächt Festungen.',
      'Fällt die Hauptstadt einer Nation, kapituliert sie und alle ihre Provinzen gehen an den Eroberer.',
    ),
    sec(
      'Schlachten',
      'Greifst du an oder wirst du angegriffen, kannst du die Schlacht selbst befehligen oder automatisch berechnen lassen (Voreinstellung im Menü). Das Schlachtfeld entsteht aus dem Gelände der Provinz: Wälder, Anhöhen und Ortschaften geben Deckung, Flüsse sind nur an Brücken und Furten passierbar, jede Festungsstufe bringt drei Schanzen.',
      'Wähle eine Einheit, ziehe sie auf ein hell markiertes Feld und greife rot markierte Gegner an. Infanterie feuert zwei Felder weit und stürmt im Nahkampf, Kavallerie greift nach einem Anritt mit Wucht an, Artillerie schießt weit, mindert die Deckung des Ziels, kann aber nicht in derselben Runde ziehen und feuern. Wer neben einem Gegner steht, wird gebunden; Flankenangriffe von mehreren Seiten verstärken den Schaden. Der Angreifer muss alle Verteidiger schlagen, bevor nach zwölf Runden die Dämmerung hereinbricht.',
    ),
    sec(
      'Kongress der Nationen',
      'Ab 1860 tritt alle zehn Jahre der Kongress zusammen. Zur Wahl stehen die beiden Mächte mit dem höchsten Prestige. Jede Großmacht hat eine Stimme je Provinz (die Hauptstadt zählt dreifach) und wählt nach Beziehungen, Verträgen und militärischer Stärke; jeder Kleinstaat stimmt für die Kandidatin mit dem größten Einfluss. Wer zwei Drittel aller Stimmen erhält, wird zur führenden Macht gewählt und gewinnt. Am Ende der Epoche tagt der Schlusskongress: Dann genügen die meisten Stimmen. Deine eigene Stimme legst du in der Übersicht fest.',
    ),
    sec(
      'Seestreitkräfte',
      'Das Meer ist in Seegebiete eingeteilt (gestrichelte Linien). Kriegsschiffe und Transporter entstehen in einem Heimathafen – einer Küstenhauptstadt oder einem Hafen am Schienennetz – und werden mit Erfindungen modernisiert (Fregatte → Panzerfregatte → Schlachtschiff). Wähle ein Seegebiet, um einer Flotte Kurs zu setzen (danach Zielgebiet anklicken), Truppen aus angrenzenden eigenen Provinzen einzuschiffen oder sie wieder abzusetzen.',
      'Treffen Flotten verfeindeter Mächte im selben Gebiet aufeinander, kommt es zur Seeschlacht; Transporter werden von Kriegsschiffen gedeckt, versenkte Transporter reißen ihre Truppen mit. Kreuzen feindliche Kriegsschiffe vor allen deinen Heimathäfen, sind sie blockiert: kein Seehandel, keine Verschiffung, kein Schiffbau – eigene Kriegsschiffe brechen die Blockade. Mit Truppen an Bord kannst du in feindlichen oder unabhängigen Küstenprovinzen landen; gelandet wird am Rundenende, die Schlacht beginnt am Strand.',
    ),
    sec(
      'Diplomatie',
      'Pflege Beziehungen durch Geschenke, Gesandtschaften, Botschaften und Verträge: Handelsabkommen, Nichtangriffspakt und Verteidigungsbündnis (Pakt und Bündnis setzen eine Gesandtschaft voraus; Verbündete treten bei, wenn du angegriffen wirst). Wer einen Pakt bricht, verliert überall an Ansehen.',
      'Unabhängige Kleinstaaten gewinnst du mit Einfluss: Eine Gesandtschaft lässt ihn jede Runde wachsen, Entwicklungshilfe gibt einen Schub. Ab 50 Einfluss ist ein Anschlussvertrag möglich, bei 100 schließt sich der Kleinstaat von selbst an – auch fern deiner Grenzen. Alternativ kann er besetzt werden.',
      'Mit Gesandtschaft wird der Kleinstaat zum Handelspartner: Er kauft deine Fertigwaren (Waren, Kleidung, Möbel, Papier, Maschinen, Konserven) zu guten Preisen und verkauft dir seine Rohstoffe, wenn du sie beauftragst. Ein Erschließer erwirbt Konzessionen auf einzelnen Feldern – deren Erträge fließen über die Grenze (eigenes angebundenes Feld nebenan) oder per Schiff (Heimathafen) in dein Reich, und deine Agrar-, Forst- und Bergbaukolonnen dürfen sie ausbauen. Handel und Konzessionen stärken den Einfluss; geht der Kleinstaat an eine andere Macht, erlöschen die Konzessionen.',
    ),
    sec(
      'Steuerung',
      h(
        'ul',
        { class: 'hints' },
        h('li', null, 'Linksklick: Feld wählen · Ziehen: Karte verschieben · Mausrad: zoomen · Rechtsklick/Esc: Modus beenden'),
        h('li', null, 'B: Bahnbau-Modus (Pioniere bauen bis zum angeklickten Feld) · N: nächste freie Kolonne · F: nächste Flotte · H: zur Hauptstadt · WASD/Pfeiltasten: Karte bewegen · +/−: Zoom'),
        h('li', null, '1–8: Reiter wechseln · Enter: Runde beenden · F1: Hilfe · F11: Vollbild'),
        h('li', null, 'In der Schlacht: Linksklick wählen/ziehen/angreifen · Rechtsklick/Esc abwählen · Tab: nächste Einheit · Enter: Zug beenden'),
      ),
    ),
  );
  showModal('Spielanleitung', body, [{ label: 'Verstanden', primary: true }], { wide: true });
}

/** Schalter und Regler für Musik und Geräusche. */
function audioControls(): HTMLElement {
  const c = audio.config;
  const slider = (value: number, onInput: (v: number) => void) =>
    h('input', {
      type: 'range',
      min: '0',
      max: '100',
      value: String(Math.round(value * 100)),
      class: 'volume',
      oninput: (e: Event) => onInput(Number((e.target as HTMLInputElement).value) / 100),
    });
  return h(
    'div',
    { class: 'audio-controls' },
    h(
      'label',
      { class: 'check' },
      h('input', { type: 'checkbox', checked: c.music, onchange: (e: Event) => audio.configure({ music: (e.target as HTMLInputElement).checked }) }),
      ' Musik',
    ),
    slider(c.musicVolume, (v) => audio.configure({ musicVolume: v })),
    h(
      'label',
      { class: 'check' },
      h('input', {
        type: 'checkbox',
        checked: c.sfx,
        onchange: (e: Event) => {
          audio.configure({ sfx: (e.target as HTMLInputElement).checked });
          audio.play('click');
        },
      }),
      ' Geräusche',
    ),
    slider(c.sfxVolume, (v) => {
      audio.configure({ sfxVolume: v });
      audio.play('click');
    }),
  );
}
