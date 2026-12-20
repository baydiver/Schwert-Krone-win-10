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
  gemalte Karte mit Relief, Jahreszeiten (Frühjahr/Herbst), Flüssen, Küsten und Brandung, sichtbaren Ausbauten,
  wachsenden Industriestädten, Truppenfiguren, Minikarte und Animationen (Züge, Rauch, Wasser, Wolken, Schlachten –
  über „Animation“ abschaltbar)
- Keine Abhängigkeit von DirectDraw, 16-Bit-Komponenten, veralteten Laufzeitbibliotheken oder Kompatibilitätsmodi
- Spielstände werden im Benutzerprofil gespeichert (`%APPDATA%\Dampf und Krone`) und lassen sich als Datei exportieren/importieren
- Fenster- und Vollbildmodus (F11), läuft auch auf Mehrmonitor- und 4K-Systemen

---

## Spielprinzip

| Bereich | Was du tust |
| --- | --- |
| **Rohstoffe** | Ackerland → Getreide, Steppe → Vieh, Weide → Wolle, Wald → Holz, Hügel → Kohle, Gebirge → Eisenerz (manchmal Gold). Felder liefern nur, wenn sie an das Bahnnetz angebunden sind. Flussauen bringen +1 Ertrag bei Landwirtschaft. |
| **Eisenbahn** | Verlege Schienen von deiner Hauptstadt aus (Taste **B**). Jedes Bahnfeld bindet sich selbst und alle Nachbarfelder an. |
| **Ausbau** | Höhere Ausbaustufen steigern den Ertrag eines Feldes (bis Stufe 3, teils erst mit Erfindungen). |
| **Transport** | Fuhrwerke und Güterzüge begrenzen, wie viel in die Hauptstadt gelangt. |
| **Industrie** | Sägewerk, Stahlwerk, Weberei, Maschinenfabrik und Warenmanufaktur veredeln Rohstoffe. Arbeiter müssen ernährt werden; Facharbeiter leisten doppelt so viel. |
| **Handel** | Kaufe und verkaufe auf dem Weltmarkt. Preise reagieren auf Angebot und Nachfrage aller Nationen. |
| **Erfindungen** | 15 Patente von der Fruchtwechselwirtschaft bis zum Maschinengewehr werden im Lauf der Zeit verfügbar. |
| **Diplomatie** | Geschenke, Handelsabkommen, Nichtangriffspakte, Verteidigungsbündnisse, Krieg und Frieden. |
| **Militär** | Infanterie, Kavallerie und Artillerie; Gelände und Festungen stärken Verteidiger. Fällt eine Hauptstadt, kapituliert die Nation. |
| **Kleinstaaten** | Unabhängige Gebiete können per Anschlussvertrag gekauft oder besetzt werden. |

**Sieg:** Vorherrschaft (die Hälfte aller Provinzen), Eroberung aller Rivalen – oder das höchste Prestige am Ende der Epoche.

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
| Enter | Runde beenden |
| F1 / F11 | Hilfe / Vollbild |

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
  diplomacy.ts  Beziehungen, Verträge, Krieg und Frieden
  ai.ts         Computergegner (Wirtschaft, Bahnbau, Handel, Militär, Diplomatie)
  actions.ts    Alle Spieleraktionen mit Prüfungen und Kosten
  turn.ts       Rundenablauf, Ereignisse, Siegbedingungen
src/ui/       Oberfläche (Canvas-Kartenrenderer, Seitenleiste, Dialoge, Speicherstände)
electron/     Desktop-Hülle für Windows (eigenes app://-Protokoll, Fenster, Vollbild)
tests/        Vitest-Tests: Kartengenerator, Regeln, 100-Runden-KI-Simulationen, Leistung
```

Die Spiellogik ist deterministisch: Der gesamte Zustand inklusive Zufallsgenerator steckt in einem
serialisierbaren Objekt. Gleicher Startwert und gleiche Züge ergeben exakt dasselbe Spiel.

## Lizenz

MIT
