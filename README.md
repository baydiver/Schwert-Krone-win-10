# Dampf & Krone

**Rundenbasiertes Wirtschafts- und Strategiespiel im Zeitalter der Industrialisierung (1850–1920)** –
entwickelt für moderne Laufzeitumgebungen und lauffähig als native Anwendung unter **Windows 10 und Windows 11**
(sowie in jedem aktuellen Browser).

Du führst eine von bis zu sechs fiktiven Großmächten auf einem zufällig erzeugten Kontinent. Erschließe Rohstoffe
mit der Eisenbahn, baue eine Industrie auf, handle auf dem Weltmarkt, schmiede Bündnisse – und setze dich notfalls
mit Infanterie, Kavallerie und Artillerie durch.

> Dampf & Krone ist ein **eigenständiges Spiel** im Genre der klassischen Wirtschafts- und Eroberungsstrategie.
> Name, Regeln, Grafiken, Nationen und Karten sind eigene Entwicklungen; es werden keine Inhalte oder Daten
> anderer Spiele verwendet.

---

## Spielen unter Windows 10/11

### Fertige Version herunterladen

Jeder Push baut über GitHub Actions automatisch zwei Windows-Dateien (Reiter **Actions → Build → Artefakt
`dampf-und-krone-windows`**; bei Versions-Tags `v*` zusätzlich unter **Releases**):

| Datei | Beschreibung |
| --- | --- |
| `DampfUndKrone-Setup-1.0.0.exe` | Installer mit Startmenü- und Desktop-Verknüpfung (Installation ohne Administratorrechte) |
| `DampfUndKrone-1.0.0-portable.exe` | Portable Version – einfach starten, keine Installation |

Die Dateien sind nicht signiert. Windows SmartScreen zeigt daher beim ersten Start eventuell
„Der Computer wurde durch Windows geschützt“ – über **Weitere Informationen → Trotzdem ausführen** lässt sich das Spiel starten.

### Selbst bauen (unter Windows)

Voraussetzung: [Node.js](https://nodejs.org/) 20.19 oder neuer (empfohlen: 22 LTS).

```bat
git clone https://github.com/baydiver/Schwert-Krone-win-10.git
cd Schwert-Krone-win-10
npm install
npm run dist:win
```

Die fertigen `.exe`-Dateien liegen danach im Ordner `release\`. Zum direkten Starten ohne Paket: `npm start`.

### Technische Basis

- **Electron 45** (Chromium + Node.js), offiziell unterstützt unter Windows 10 und 11 (x64)
- Darstellung per HTML5-Canvas mit Hardwarebeschleunigung (DirectX über Chromium/ANGLE), HiDPI-fähig:
  gemalte Karte wahlweise mit Sechseckraster oder geschwungenen Grenzen, Relief, Jahreszeiten (Frühjahr/Herbst), Flüssen, Küsten und Brandung, sichtbaren Ausbauten,
  wachsenden Industriestädten, Truppenfiguren, Minikarte, selbst erzeugter Musik und Geräuschen (Web Audio, abschaltbar) und Animationen (Züge, Rauch, Wasser, Wolken, Schlachten –
  über „Animation“ abschaltbar)
- Keine Abhängigkeit von DirectDraw, 16-Bit-Komponenten, veralteten Laufzeitbibliotheken oder Kompatibilitätsmodi
- Spielstände werden im Benutzerprofil gespeichert (`%APPDATA%\Dampf und Krone`) und lassen sich als Datei exportieren/importieren
- Fenster- und Vollbildmodus (F11), läuft auch auf Mehrmonitor- und 4K-Systemen

---

## Spielprinzip

| Bereich | Was du tust |
| --- | --- |
| **Rohstoffe** | Ackerland → Getreide (Obstgärten → Obst), Steppe → Vieh (Baumwollfelder → Baumwolle), Weide → Wolle, Wald → Holz, Hügel → Kohle, Gebirge → Eisenerz, Fischgründe → Fisch. Landvermesser finden verborgene Schätze (Gold, Edelsteine, Erdöl, reiche Adern). Flussauen bringen +1 Ertrag bei Landwirtschaft. |
| **Kolonnen** | Pioniere bauen Bahnstrecken, Depots und Häfen; Agrar-, Forst- und Bergbaukolonnen bauen Felder aus, legen Sümpfe trocken und bohren nach Öl. |
| **Anbindung** | Nur Felder an Hauptstadt, Depots (am Bahnnetz) oder Häfen liefern Rohstoffe; Transportkapazität und Schiffsraum begrenzen die Menge. |
| **Industrie** | 13 Betriebe: Sägewerk, Stahlwerk, Weberei, Baumwollspinnerei, Papiermühle, Raffinerie, Konservenfabrik, Maschinenfabrik, Kleiderfabrik, Warenmanufaktur, Möbeltischlerei, Waffenfabrik und Elektrizitätswerk. Neue Arbeiter brauchen Kleidung und Möbel, Ausbildung braucht Papier; Arbeiter, Facharbeiter und Meister müssen ernährt werden. |
| **Handel** | Erst mit den anderen Großmächten (Handelspartner bevorzugt, Embargos, Subventionen), dann mit dem Weltmarkt, der je Ware und Runde nur begrenzte Mengen aufnimmt (abschaltbar) – für größere Geschäfte braucht es Partner. Die eigene Handelsflotte erweitert den Laderaum. |
| **Erfindungen** | 22 Patente vom Fruchtwechsel bis zum Schlachtschiff, die Ausbaustufen, Betriebe sowie Einheiten- und Schiffsgenerationen freischalten. |
| **Diplomatie** | Geschenke, Gesandtschaften und Botschaften, Handelsabkommen, Nichtangriffspakte, Bündnisse, Krieg und Frieden; Einfluss auf Kleinstaaten bis zum Anschluss; Handel mit Kleinstaaten und Konzessionen durch Erschließer. |
| **Militär** | Infanterie, Kavallerie und Artillerie in mehreren Generationen, versorgt mit Rüstung und Proviant. Fällt eine Hauptstadt, kapituliert die Nation. |
| **Seestreitkräfte** | Seegebiete, Kriegsschiffe in drei Generationen und Truppentransporter; Seeschlachten, Blockaden feindlicher Häfen und Landungen an fremden Küsten. |
| **Schlachten** | Eigene Schlachten auf einem Hex-Schlachtfeld aus dem Provinzgelände selbst befehligen (Deckung, Flüsse mit Brücken und Furten, Schanzen, Flanken, Reserven) – oder automatisch berechnen lassen. |

**Szenarien:** „1850 – Aufbruch“, „1865 – Gründerjahre“ und „1880 – Wettrüsten“ (die Welt wird bis zum Startjahr vorentwickelt), 3 bis 7 Großmächte auf drei Kartengrößen.

**Sieg:** Vorherrschaft (die Hälfte aller Provinzen), Eroberung aller Rivalen, eine Zweidrittelmehrheit im Kongress der Nationen (ab 1860 alle zehn Jahre, abschaltbar) – oder die meisten Stimmen im Schlusskongress am Ende der Epoche (ohne Kongress: das höchste Prestige).

### Steuerung

| Eingabe | Wirkung |
| --- | --- |
| Linksklick | Feld bzw. Provinz auswählen |
| Ziehen / Mausrad | Karte verschieben / zoomen |
| Rechtsklick, Esc | Modus beenden, Auswahl aufheben |
| B | Bahnbau-Modus |
| H | Zur Hauptstadt springen |
| W A S D / Pfeiltasten | Karte bewegen |
| 1–8 | Reiter wechseln |
| N | Nächste freie Kolonne |
| F | Nächste Flotte |
| Enter | Runde beenden |
| F1 / F11 | Hilfe / Vollbild |
| Schlacht: Linksklick / Tab / Enter | Einheit wählen, ziehen, angreifen / nächste Einheit / Zug beenden |

---

## Entwicklung

```bash
npm install          # Abhängigkeiten
npm run dev          # Entwicklungsserver im Browser (http://localhost:5173)
npm test             # Regeltests und Simulationen (Vitest)
npm run build        # Typprüfung + Web-Build nach dist/
npm start            # Web-Build + Start in Electron
npm run dist:win     # Windows-Installer und portable EXE nach release/
```

### Projektaufbau

```
src/engine/   Spiellogik ohne Oberfläche (deterministisch, vollständig testbar)
  mapgen.ts     Kartengenerator (Hex-Karte, Gelände, Provinzen, Startgebiete)
  economy.ts    Förderung, Transport, Industrie, Ernährung, Steuern, Weltmarkt
  military.ts   Truppenbefehle, Schlachten, Eroberung, Kapitulation
  tactical.ts   Taktische Schlachten: Schlachtfeld, Bewegung, Feuer, Nahkampf, Schlacht-KI
  naval.ts      Seegebiete, Flotten, Seeschlachten, Blockaden, Landungen
  minors.ts     Kleinstaaten: Handel, Nachfrage und Angebot, Konzessionen
  congress.ts   Kongress der Nationen: Kandidaten, Stimmen, Abstimmungssieg
  scenario.ts   Startszenarien mit vorentwickelter Welt
  civilians.ts  Kolonnen und ihre Aufträge (Bahn, Depots, Häfen, Ausbau, Erkundung)
  diplomacy.ts  Beziehungen, Verträge, Krieg und Frieden
  ai.ts         Computergegner (Wirtschaft, Bahnbau, Handel, Militär, Diplomatie)
  actions.ts    Alle Spieleraktionen mit Prüfungen und Kosten
  turn.ts       Rundenablauf, Ereignisse, Siegbedingungen
src/ui/       Oberfläche (Canvas-Kartenrenderer, Seitenleiste, Dialoge, Speicherstände)
electron/     Desktop-Hülle für Windows (eigenes app://-Protokoll, Fenster, Vollbild)
tests/        Vitest-Tests: Kartengenerator, Regeln, Systeme, Schlachten, KI-Simulationen, Leistung
```

Die Spiellogik ist deterministisch: Der gesamte Zustand inklusive Zufallsgenerator steckt in einem
serialisierbaren Objekt. Gleicher Startwert und gleiche Züge ergeben exakt dasselbe Spiel.

## Neue Version veröffentlichen

1. Versionsnummer in `package.json` erhöhen (z. B. `1.1.0`) und in `CHANGELOG.md` einen Abschnitt
   `## 1.1.0 – <Datum>` mit den Änderungen ergänzen.
2. Die Änderung per Pull Request nach `main` übernehmen.
3. Nach dem Merge baut GitHub Actions die Windows-Dateien, legt den Tag `v1.1.0` an und
   veröffentlicht den Release mit Installer, portabler EXE und dem Changelog-Abschnitt als Beschreibung.

Ist die Version auf `main` unverändert, wird kein Release erstellt. Ein von Hand angelegter Tag `v*`
erzeugt ebenfalls einen Release.

## Lizenz

MIT
