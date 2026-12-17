# NIOgrid – Übergabe

Stand: 17.12.2026, Version `?v=1.8.2` (Cache-Zähler in `index.html`).

## Worum es geht

NIOgrid ist ein Panel für **Adobe Illustrator 2027 (v31)**. Es macht aus Bildern, Verläufen oder Grafiken
ein Vektorraster aus Formen (Standard: Kreise), im Stil des Designs von **Eurovision 2025 Basel**.
Früherer Name: „Herzraster“. Technik: **CEP** (CSXS 12, unsigniert), nicht UXP.

Die Bedienung für den Nutzer steht in [ANLEITUNG.md](ANLEITUNG.md). Sie ist aktuell zu halten.

## Dateien

| Datei | Inhalt |
|---|---|
| `index.html` | Panel-Oberfläche. Läuft auch im normalen Browser (dann nur SVG speichern). |
| `css/style.css` | Illustrator-Look, einklappbare Bereiche, ab 560 px zweispaltig |
| `js/raster.js` | Rechenkern ohne DOM: Raster, Größen, Farbmodi, SVG, Verschmelzen (`window.NIOgrid`) |
| `js/main.js` | Panel-Logik: Regler, Farbeditor, Vorschau, Live, Einstellungen pro Raster; Browser-App |
| `js/web.js` | Nur Browser-App: PDF, Formen aus SVG, ASE |
| `tools/build-web.js`, `web/NIOgrid.html` | Browser-App als eine Datei |
| `jsx/host.jsx` | ExtendScript in Illustrator (alle Funktionen heißen `ng…`, Antwort als JSON) |
| `CSXS/manifest.xml` | Id `ch.niogrid.panel.main`, Standardgröße 320 × 620 |
| `install.sh` | Kopiert nach `~/Library/Application Support/Adobe/CEP/extensions/NIOgrid`, setzt PlayerDebugMode |

Git: lokales Repo (Branch `main`, kein Remote). `install.sh` kopiert `.git` nicht mit.

Installieren und danach Illustrator neu starten:

```bash
zsh ~/Developer/NIOgrid-Plugin/install.sh
```

Bei jeder Änderung an JS/CSS den Zähler `?v=` in `index.html` erhöhen, sonst lädt CEP alte Dateien.

## Funktionen (Stand)

- **Muster** (`pattern`): `dots` (Punktraster), `organic`, `lines`, `stripes`. `NG.buildPattern` verteilt darauf.
  Organisch und Linien liefern `grid.kind = 'paths'` mit fertigen Pfaden (`grid.paths`, eine Gruppe `ng-c0`, eine Farbe = `singleColor`).
  - Organisch: Turing-Feld (Aktivator/Inhibitor mit Box-Blur r=2/5, 200 Schritte, `tanh`), zwischengespeichert pro Größe/Variante.
    Der Bildton verschiebt die Schwelle (`orgInfluence`), Konturen per Marching Squares, Douglas-Peucker, Catmull-Rom.
    Konturlinien: `grid.stroke` > 0, Illustrator setzt Linienfarbe und -stärke per `ngStrokeAll` (skaliert auf die Zielbreite).
    Linien gleicher Stärke (`orgStyle: 'lines'`): Maske v > 0 wird per Zhang-Suen ausgedünnt (`thin`), als Graph verfolgt
    (`skeletonLines`, Seitenäste < 0,4 Periode fallen weg), geglättet (`relax`) und als Kontur mit runden Enden gezeichnet (`grid.center`).
    In Illustrator am 13.12. geprüft (Testdokument): alle Linien Kontur, runde Enden, Stärke skaliert.
  - Linien: parallele Linien im Winkel `lineAngle`, Breite aus Ton mit Min./Max./Schwelle/Stufen, spitze Enden an Unterbrechungen.
  - Getestet in Node und im Browser (Playwright), **noch nicht in Illustrator**.
  - **Streifen** (`stripes`, 1.8.0, `buildStripes`): Grenzen zwischen den Streifen = Grundposition + gemeinsame
    Wellen (3 Sinus über Länge u und Breite s, Stärke `stripeWave`, Bögen `stripeWaveLen`) + eigene kleine Welle je Grenze.
    Breiten zufällig (`stripeIrregular`) mit Verlauf (`stripeSkew`); außen Zusatzstreifen, damit der Rand gefüllt bleibt.
    Bildton → Breitenfaktor `Min. % .. 100 %` (kein Max.), unter Schwelle spitzes Ende. Polygone am Rechteck
    abgeschnitten (Sutherland-Hodgman). Ohne Lücke überlappen Streifen um ~1 % (keine Blitzer).
    Farben: `stripeColors` blend/cycle/random/image; Verlauf mischt RGB und CMYK (Volltonfarben nicht mischbar).
    `stripeShade`: zusätzlicher Pfad mit dunklerer Farbe (RGB × 0,72, CMYK K + 28).
    `stripeClip` (1.8.1): false = kein Beschnitt, Streifen enden je zufällig 25–100 % von `stripeOverhang` (1.8.2, % der
    kürzeren Seite, `grid.over` in pt) hinter dem Rahmen; Polygone am um `over` vergrößerten Rechteck abgeschnitten.
    SVG-viewBox und PDF-MediaBox wachsen um `over` (TrimBox = Rahmen), der unsichtbare Rahmen bleibt bei 0 0 W H.
    Vorschau zeigt den Überstand mit gestricheltem Rahmen; PNG bleibt beim Rahmen. Randstreifen,
    die weniger als 60 % der Rahmenlänge im Rahmen liegen, fallen weg. `ngPlace` richtet deshalb nach `ng-rahmen` aus, nicht nach der Gruppe.
    `grid.flat = true`: SVG ohne Farbgruppen, Pfade `ng<Farbe>_<Nr>` in Zeichenreihenfolge; `ngPlace` setzt mit
    `o.flat` jede Farbe exakt per `fillColor`. Getestet in Node, Browser und PDF, **noch nicht in Illustrator**.
- Formen: Kreis, Quadrat, Raute, Schweizerkreuz, eigene Formen aus der Auswahl (löschbar).
- Raster 90° oder 120° (Dreiecksgitter). Größe nach Farbintensität, Dunkelheit, Helligkeit oder gleich. Stufen 0–100.
- Farbmodi: nächste Palettenfarbe, nach Helligkeit, zufällig, **Ebenen übereinander**, Originalfarben, eine Farbe.
- Farben als CMYK, RGB oder Volltonfarbe, mit Reglern wie in Illustrator. Übernahme aus Farbfeldern und Farbe-Bedienfeld.
  Die Standardpalette folgt dem Dokument (RGB oder CMYK). Farbfelder lassen sich **per Ziehen umsortieren**.
- **Ebenen übereinander**: Jede Palettenfarbe ist eine eigene Ebene. Die Palettenreihenfolge ist die Stapelung
  (erste unten). Standard: kein Versatz. Wo das Bild weiß oder schwarz ist, werden alle Punkte klein.
- **Verschmelzen**: eine Fläche (zusammengesetzter Pfad) pro Farbe, keine Gruppe. Bei Kreisen exakte
  Kreisvereinigung: Für jeden Kreis werden die freien Bögen bestimmt und an den Schnittpunkten verkettet
  (`mergeColor` in `raster.js`). Pixelgenau geprüft, 120.000 Punkte in etwa 0,3 s. Andere Formen: Pathfinder in Illustrator.
- Hintergrundfläche: nur ein Rechteck dahinter, ohne Einfluss auf die Punkte.
- **Live in Illustrator**: Die Gruppe „NIOgrid (Live)“ wird bei jeder Änderung ersetzt. Ältere NIOgrid-Raster an
  derselben Stelle werden ausgeblendet (`note` = `niogrid-ausgeblendet-durch-live`); beim Verwerfen kommen sie wieder.
- **Einstellungen pro Raster**: Jedes Raster trägt einen Tag `NIOgrid` mit JSON (`id`, `bounds`, `image`, `settings`).
  Das Ausgangsbild liegt in `~/Library/Application Support/NIOgrid/Bilder`. Das Panel fragt alle 0,8 s die Auswahl
  ab (`ngSelRaster`) und lädt beim Anklicken eines Rasters (oder des Bildes darunter) dessen Einstellungen.
  Dann heißt der Knopf „Raster aktualisieren“ und ersetzt genau dieses Raster.
- **Zwischenspeicher aufräumen**: 5 s nach dem Start ruft das Panel `ngCleanCache(ordner, 180)`. Gelöscht werden
  `ng*.png/jpg`, die älter als 180 Tage sind und in keinem offenen Dokument per Tag benutzt werden. Beim Laden
  eines Rasters schreibt `applyMeta` das Bild neu, damit sein Änderungsdatum frisch ist.
- Panel: Bereiche einklappbar (auch die Vorschau, dann wird sie nicht gezeichnet), Eingaben verzögert
  (Tippen 0,6 s, Regler bei Stillstand), „Alles zurücksetzen“ mit Bestätigung, Werte immer im erlaubten Bereich.
- Sprache: Deutsch (Deutschland), ß, Zahlen im Format `de-DE`.

## Browser-App (1.7.0)

Gleicher Code wie das Panel. `main.js` unterscheidet über `IN_AI`; Elemente mit `class="web-only"` sind nur im
Browser sichtbar (`ai-only` umgekehrt). `js/web.js` (`window.NIOgridWeb`) enthält PDF-Export (DeviceCMYK,
Separation für Volltonfarben, FlateDecode per `CompressionStream`), `svgToShape` (Pfade, Rechtecke, Kreise usw.
mit Transformationen → NIOgrid-Form), `parseASE`, `colorsFromSVG`. Projektdatei `.niogrid` = JSON mit
`settings`, `customShapes`, `docSpace`, `image` (data-URL). SVG-Export im Browser trägt die Einstellungen in
`<metadata id="niogrid-settings">`. Letztes Bild in IndexedDB (`niogrid`/`kv`/`lastImage`).
`node tools/build-web.js` baut `web/NIOgrid.html` (alles eingebettet, läuft per Doppelklick über file://).
Getestet mit Playwright/Chrome: alle Muster, PDF (mit pdftoppm gerendert), SVG, PNG, eigene Form, Volltonfarbe,
Projekt speichern/öffnen, Wiederherstellen nach Neuladen. **Noch nicht geprüft**: PDF-Import und Strg+V in Illustrator
selbst, Browser unter Windows.

## Wünsche und Entscheidungen des Nutzers

- Kreise müssen **exakte Kreise** bleiben. Abgelehnt wurden: weiche Metaball-Verschmelzung, Abtastung mit Beulen,
  Lücken, die beim Schrumpfen zu runden Punkten werden („rendert nicht schön“).
- Kein nativer Farbwähler (wird im Panel abgeschnitten), sondern Regler wie in Illustrator.
- Panel kompakt, wenig Höhe, wie Illustrator aussehend.
- Der Nutzer schreibt Deutsch. Kurz und klar antworten.

## Illustrator-Eigenheiten (wichtig)

- Gezeichnet wird per **SVG-Import** (`layer.groupItems.createFromFile`). Der Import steckt in einer Extra-Gruppe
  (wird ausgepackt), `_` in ids wird zu Leerzeichen. Danach werden die Farben exakt gesetzt.
- Nach `doc.defaultFillColor = …` mit Auswahl **sofort `app.redraw()`**, sonst verliert Illustrator 2027 das Dokument.
- Umfärben über `doc.selection = [viele Objekte]` ist extrem langsam, lieber `fillColor` pro Pfad.
- Der SVG-Import verfälscht auch RGB-Werte, deshalb werden alle Farben nachträglich exakt gesetzt.
- ExtendScript hat **kein `JSON.parse`**. Tag-Inhalte nie mit `eval` lesen (fremde Dokumente!), siehe `ngMetaBounds`.
- Es heißt `setEntirePath`. Bei Schnittmasken den Maskenpfad lesen, nicht die Bounds.
- Im Isolationsmodus landen neue Objekte in einer temporären Ebene.

## Testen

- **Syntax** (Node fehlt auf dem Mac):
  `osascript -l JavaScript -e "ObjC.import('Foundation'); new Function($.NSString.stringWithContentsOfFileEncodingError('<datei>',4,null).js); 'ok'"`
- **Rechenkern ohne Browser**: `raster.js` per JXA laden (`src.replace('})(this);', '})(root);')`) und `buildGrid`/`toSVG` aufrufen.
- **Illustrator**: Skript mit `#include ".../jsx/host.jsx"` schreiben und mit
  `osascript -e 'tell application id "com.adobe.illustrator" to do javascript (POSIX file "<skript>" as alias)'` ausführen.
  **Immer in einem neuen Testdokument** und am Ende `doc.close(SaveOptions.DONOTSAVECHANGES)`.
  Dokumente des Nutzers nur lesen, nie ändern, Illustrator nie beenden.
- **Browser-Vorschau**: Kopie in einen Ordner außerhalb von OneDrive legen. `python3` braucht `-I` und `os.chdir`,
  sonst scheitert es am Arbeitsordner. Beispiel für `.claude/launch.json`:
  `"runtimeArgs": ["-I","-c","import os, http.server; os.chdir('<ordner>'); http.server.test(HandlerClass=http.server.SimpleHTTPRequestHandler, port=8767, bind='127.0.0.1')"]`.
  Die Testschnittstelle ist `window.NIOgridPanel`. Ein `location.reload()` bricht laufende Skripte ab.
  Danach `launch.json` wieder löschen.

## Offen und ungeprüft

- Im **echten Panel in Illustrator** noch nicht angesehen: neues Layout, Einklappen, Ziehen der Farbfelder,
  Erkennen der Auswahl (Einstellungen pro Raster). Diese Teile wurden nur im Browser bzw. in Testdokumenten geprüft.
- Ältere Raster aus der Zeit vor dem 10.12. haben keine gespeicherten Einstellungen.
- Aufräumen des Bildzwischenspeichers (1.5.3) ist nur per Syntaxprüfung getestet, noch nicht in Illustrator.
- Alter Fehlerbericht „Hintergrund aus → keine Originalfarben“ ließ sich nicht nachstellen; der Nutzer hat nicht mehr darauf geantwortet.
