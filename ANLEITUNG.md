# NIOgrid – Illustrator-Panel

Macht aus einem Bild ein Raster aus Vektorformen, angelehnt an das Eurovision-2025-Design aus Basel:
Formen in einem strengen Raster, Größe nach Bildinhalt, Farben aus Cyan, Magenta, Gelb und Schwarz.

## Installation (einmalig)

Im Terminal:

```bash
zsh ~/Developer/NIOgrid-Plugin/install.sh
```

Danach Illustrator neu starten und **Fenster → Erweiterungen → NIOgrid** öffnen.

Das Skript kopiert das Panel nach `~/Library/Application Support/Adobe/CEP/extensions/NIOgrid`
und erlaubt Illustrator, nicht signierte Panels zu laden (`PlayerDebugMode`).
Nach Änderungen am Panel das Skript einfach nochmals ausführen. Eine alte Version unter dem
früheren Namen „Herzraster“ entfernt es dabei automatisch.

## Bedienung

1. **Bild laden**
   - *Bild wählen…* oder Bild auf die Vorschau ziehen, **oder**
   - etwas in Illustrator auswählen und *Aus Auswahl* klicken. Das geht mit verknüpften und
     eingebetteten Bildern (auch PSD, TIFF, Bilder in Schnittmasken: dann zählt der sichtbare Ausschnitt),
     aber auch mit **Verläufen**, Flächen und beliebiger Vektorgrafik, auch mehreren Objekten zusammen.
     Das Raster wird genau über die Auswahl gelegt.
   - Über *Bild wählen…* lesbar sind JPG, PNG, GIF, WebP und BMP. Transparente Bereiche bleiben leer.
2. **Muster** (ganz oben im Panel)
   - *Punktraster*: das bisherige Raster aus Formen (alle folgenden Abschnitte).
   - *Organisch (Labyrinth)*: verschlungene, organische Linien wie bei Turing- bzw. Reaction-Diffusion-Mustern.
     *Strukturen* = wie viele Linien ungefähr über die Breite gehen. *Dichte* = mehr oder weniger Fläche.
     *Bildeinfluss* = wie stark das Bild die Breite der Formen steuert (0 % = gleichmäßiges Muster ohne Bild).
     *Variante* = anderes Muster mit denselben Einstellungen. *Darstellung*: *Flächen* (ein zusammengesetzter Pfad)
     oder *Konturlinien* (nur die Umrisse als Linie, Stärke unter *Linienstärke*)
     oder *Linien, gleiche Stärke* (die Mittellinie jeder Form als Linie mit runden Enden; alle Linien
     gleich dick, Stärke unter *Linienstärke*. Für Flächen in Illustrator: Objekt → Pfad → Konturlinie).
   - *Linienraster*: parallele Linien, deren Stärke dem Bild folgt. *Linien* = Anzahl über die Breite,
     *Winkel* = 90° senkrecht, 0° waagerecht, 45° schräg. *Min./Max. %* gelten hier für die Linienstärke
     im Verhältnis zum Linienabstand. Wo das Bild unter der *Schwelle* liegt, wird die Linie unterbrochen und läuft spitz aus.
   - *Streifen*: mehrfarbige, leicht unregelmäßige Bänder wie Stoffbahnen (Vorbild: die „Morphie“-Streifen
     von „Studien wirken“). *Streifen* = Anzahl über die Breite, *Winkel* wie beim Linienraster.
     *Unregelmäßig %* = wie verschieden breit die Streifen sind (ab und zu ein ganz schmaler).
     *Breitenverlauf* = Streifen werden zu einer Seite hin breiter (negativ: links breit, positiv: rechts breit).
     *Schwung %* = wie stark die Streifen gemeinsam schwingen, *Bögen* = wie viele Bögen über die Länge.
     *Lücke %* = Abstand zwischen den Streifen. *Schattenkante %* = dunklere Kante auf einer Seite jedes
     Streifens (wirkt wie Falten). *Farben*: *Verlauf durch die Palette* (die Palettenfarben verteilt über die Breite,
     dazwischen gemischt; bei CMYK-Farben auch die CMYK-Werte), *der Reihe nach*, *zufällig* oder *aus dem Bild*.
     *Variante* würfelt Breiten und Schwung neu.
     Das Bild bestimmt die Form: Wo es unter der *Schwelle* liegt, enden die Streifen spitz; dazwischen werden sie
     schmaler bis *Min. %* der Breite. Mit *Größe nach: Alle gleich groß* füllen die Streifen die ganze Fläche.
     *Am Rahmen beschneiden*: an = Streifen enden genau am Rahmen; aus = sie laufen über den Rahmen hinaus,
     jeder Streifen unterschiedlich weit, höchstens um den *Überstand %* (Anteil der kürzeren Seite). Die Vorschau zeigt
     den Überstand mit, der Rahmen ist gestrichelt eingezeichnet. In Illustrator sitzt der Rahmen auf der Zeichenfläche,
     der Überstand ragt darüber hinaus. Das SVG wird ringsum größer, das PNG zeigt nur den Rahmen, das PDF bekommt ihn als Beschnittzugabe.
     In Illustrator ist jeder Streifen ein eigener Pfad, in der Reihenfolge von links nach rechts.
   - Organisch und Linien verwenden eine Farbe (*Farbe* im Abschnitt Farbe) und die Einstellungen
     *Größe nach*, *Schwelle* und *Stufen* aus dem Abschnitt Größe. Form und Raster sind dabei ausgeblendet.
3. **Form**: Kreis (Standard), Quadrat, Raute oder Schweizerkreuz.
   *Eigene Form aus Auswahl*: Eine eigene Form in Illustrator zeichnen, auswählen, Knopf klicken.
   Jede übernommene Form bekommt einen eigenen Knopf. Zum Löschen mit der Maus über die Form fahren und **×** klicken.
   Löcher (zusammengesetzte Pfade) werden übernommen, Text vorher in Pfade umwandeln.
4. **Raster**
   - *90° – quadratisch*: Zeilen und Spalten im rechten Winkel.
   - *120° – Dreiecksraster*: Jede zweite Zeile ist um eine halbe Zelle versetzt und die Zeilen rücken
     zusammen (Zeilenabstand = Spaltenabstand × √3/2). Jede Form hat sechs gleich weit entfernte Nachbarn.
   - *Spalten*: Anzahl Formen pro Zeile. Die Zeilen ergeben sich aus dem Seitenverhältnis.
5. **Größe**
   - *Farbintensität*: Weiß wird klein, kräftige Farben und Schwarz groß. Passt am besten zur CMYK-Palette.
   - *Dunkelheit / Helligkeit*: klassischer Raster nach Helligkeit.
   - *Alle gleich groß*: nur die Farbe wechselt, wie bei Flaggen.
   - *Min./Max.*: kleinste und größte Form in % der Zelle, bis 300 %. Über 100 % überlappen die Formen
     (dichter, überlagerter Look wie bei den ESC-Plakaten).
   - *Stufen*: 0 = stufenlos, sonst Anzahl fester Größen (bis 100). 3–5 wirken strenger, „schweizerischer“.
   - *Schwelle*: Zellen mit weniger Ton bleiben leer.
6. **Bild anpassen**: Helligkeit, Kontrast und Gamma, bevor gerastert wird.
7. **Farbe**
   - *Palette – nächste Farbe*: Jede Zelle bekommt die ähnlichste Palettenfarbe (Standard: CMYK).
     *Weiße Bereiche leer lassen* lässt den Hintergrund frei.
   - *Palette – nach Helligkeit*: dunkle Stellen bekommen die dunkelste Palettenfarbe usw.
   - *Palette – zufällig*: Konfetti-Look. Mit *Zufallswert* eine andere Verteilung wählen.
   - *Palette – Ebenen übereinander* (Look der ESC-Infotafeln): An jeder Rasterposition liegt pro
     Palettenfarbe eine eigene Form, leicht versetzt übereinander. Jede Ebene ist so groß, wie stark ihre
     Farbe an dieser Stelle im Bild vorkommt. In Übergängen sind so mehrere Farben gleichzeitig sichtbar.
     - *Versatz X/Y*: wie weit die Farbebenen gegeneinander verschoben sind (in % der Zelle). Standard: kein Versatz.
     - *Farbtrennung*: klein = jede Farbe nur dort, wo sie genau passt; groß = Farben überlagern sich länger.
     - Die Reihenfolge der Palette ist die Stapelung: erste Farbe unten, letzte oben. Farbfelder lassen sich
       mit der Maus an eine andere Stelle ziehen. Die Standardpaletten gehen von dunkel nach hell, so mischen
       sich die Ebenen von weitem zur Bildfarbe. Wo das Bild weiß oder schwarz ist, werden alle Punkte klein.
     - Tipp: Eine Farbe, die fast überall vorkommt (z. B. Blau), verschmilzt zu einer großen Fläche mit Löchern.
       Wo das Bild hell ist, fehlen dort die Punkte und die Hintergrundfläche scheint durch. Soll Blau der
       Grund sein, Blau aus der Palette nehmen und als Hintergrundfläche wählen.
   - *Originalfarben*: jede Form in der Farbe des Bildes.
   - *Eine Farbe*: alles einfarbig.
   - **Farben ändern**: Farbfeld anklicken. Darunter öffnen sich Regler wie im Farbe-Bedienfeld von Illustrator:
     C/M/Y/K (0–100 %) in CMYK-Dokumenten, R/G/B (0–255) in RGB-Dokumenten. Das Panel richtet sich
     automatisch nach dem aktiven Dokument. Volltonfarben bekommen einen Tonwert-Regler.
     *Aus Illustrator übernehmen* setzt die aktuelle Flächenfarbe bzw. das ausgewählte Farbfeld ein.
   - *+ Neu*: neue Farbe. *+ Aus Illustrator*: alle im Farbfelder-Bedienfeld ausgewählten Farbfelder
     (sonst die aktuelle Flächenfarbe aus dem Farbe-Bedienfeld) in die Palette übernehmen.
     CMYK-Werte und Volltonfarben (Pantone usw.) bleiben dabei exakt erhalten.
   - Über ein Farbfeld fahren und × klicken zum Entfernen.
   - *Hintergrundfläche*: ein Rechteck zuunterst hinter dem Raster (in Illustrator „Hintergrund“ in der
     Gruppe). Es ist nur eine Fläche und verändert weder Größe noch Farbe der Punkte.
8. **Ausgabe**
   - *Platzierung*: über dem Bild, über der aktuellen Auswahl oder in die Zeichenfläche eingepasst.
   - *Nach Farben gruppieren* (an): eine Untergruppe pro Farbe, leicht auszuwählen und umzufärben.
     Aus: Die Formen liegen in Rasterreihenfolge übereinander. Wichtig bei überlappenden Formen, damit
     Illustrator genau so aussieht wie die Vorschau.
   - *Überlappende Punkte zu einer Fläche verschmelzen*: Pro Farbe entsteht **ein einziger zusammengesetzter
     Pfad** statt vieler Punkte, keine Gruppe. Das sieht man schon in der Vorschau und live.
     Bei Kreisen bleibt jeder Punkt ein exakter Kreis; wo Punkte überlappen, besteht die Kontur aus
     ihren echten Kreisbögen (wie Pathfinder „Vereinen“). Auch Lücken zwischen den Punkten behalten ihre
     exakte Form aus Kreisbögen.
     In die fertige Fläche lässt sich später ein Bild einsetzen (Bild darüber legen, beides auswählen,
     *Objekt → Schnittmaske → Erstellen*, oder *Innen zeichnen*).
     Bei eigenen Formen, Quadrat usw. wird stattdessen beim Zeichnen bzw. Behalten mit Pathfinder vereint.
     Bei *Originalfarben* nicht verfügbar (zu viele Farben).
   - *Live in Illustrator*: Jede Änderung im Panel wird nach einem kurzen Moment direkt im Dokument
     nachgezeichnet. Die Live-Gruppe heißt „NIOgrid (Live)“ und wird jedes Mal ersetzt.
     *Live-Ergebnis behalten* oder Haken entfernen: Die Gruppe bleibt als „NIOgrid“ stehen.
     *Verwerfen*: Die Live-Gruppe wird gelöscht.
     Liegt an derselben Stelle schon ein älteres Raster „NIOgrid“, wird es während Live ausgeblendet,
     damit sich nichts überlagert. Beim *Verwerfen* erscheint es wieder; beim *Behalten* bleibt es
     ausgeblendet (im Ebenen-Bedienfeld wieder einblendbar oder löschbar).
   - *In Illustrator zeichnen*: Ergebnis ist eine Gruppe „NIOgrid“. Palettenfarben sind exakt
     (CMYK-Werte bzw. Volltonfarben).
   - *SVG speichern*: als Datei, z. B. für andere Programme.
   - *Alles zurücksetzen*: setzt alle Einstellungen auf die Standardwerte (zweimal klicken zum Bestätigen).
     Das geladene Bild und deine eigenen Formen bleiben erhalten.

### Einstellungen pro Raster

Jedes gezeichnete Raster merkt sich seine Einstellungen und sein Ausgangsbild. Klickst du in Illustrator
ein NIOgrid-Raster an (oder das Bild darunter), zeigt das Panel sofort genau diese Einstellungen und das
Bild wieder an. Du kannst also zwischendurch andere Einstellungen ausprobieren, ohne etwas zu verlieren.
Ist ein Raster ausgewählt, heißt der Knopf *Raster aktualisieren*: Er ersetzt genau dieses Raster mit den
aktuellen Einstellungen. Die Ausgangsbilder liegen in `~/Library/Application Support/NIOgrid/Bilder`.
Beim Start räumt das Panel diesen Ordner auf: Bilder, die 180 Tage nicht gebraucht wurden und zu keinem
Raster in einem gerade geöffneten Dokument gehören, werden gelöscht. Klickst du ein Raster an, gilt sein Bild
wieder als gebraucht. Fehlt ein Bild, bleiben die Einstellungen erhalten; nur das Bild muss neu gewählt werden.

### Bedienung des Panels

- Jeder Bereich lässt sich über seine Kopfzeile ein- und ausklappen, auch die *Vorschau*. Eingeklappt
  wird die Vorschau nicht gezeichnet, das spart Zeit. Der Zustand bleibt gespeichert.
- In einem breiten Panel stehen die Bereiche in zwei Spalten.
- Beim Tippen in ein Zahlenfeld wird erst nach einer kurzen Pause gerechnet, beim Ziehen am Regler erst,
  wenn er kurz stillsteht.

Gezeichnet wird über einen schnellen Import: rund 17 000 Formen dauern etwa 2,5 s gruppiert und
etwa 9 s ungruppiert (vorher rund 85 s). Verschmolzene Flächen aus 120 000 Punkten dauern etwa 9 s.

## Ohne Illustrator: Browser-App

Für Rechner, auf denen sich das Panel nicht installieren lässt (z. B. Firmen-PC), gibt es
**`web/NIOgrid.html`**: eine einzige Datei, ohne Installation, auch offline. Einfach per Doppelklick
in Edge, Chrome oder Firefox öffnen. Alles läuft lokal, nichts wird hochgeladen.

Alle Muster und Einstellungen sind dieselben wie im Panel. Statt „In Illustrator zeichnen“ gibt es:

- **PDF speichern** (empfohlen): Vektor-PDF mit exakten Farben, CMYK bleibt CMYK, Volltonfarben werden
  in Illustrator zu Volltonfarbfeldern. In Illustrator öffnen oder platzieren.
- **SVG speichern / SVG kopieren**: SVG-Datei bzw. Code in die Zwischenablage, in Illustrator mit Strg+V einfügen.
  Farben kommen dabei als RGB an.
- **PNG speichern**: Pixelbild mit 300 ppi.
- **Farbraum** (Bereich Farbe): CMYK oder RGB, ersetzt den Farbmodus des Dokuments.
- **+ Eigene Form…**: Form in Illustrator kopieren und ins Feld einfügen, oder SVG-Datei wählen.
- **+ Aus Datei…** (Palette): Farbfelder aus einer ASE-Datei (Illustrator: Farbfelder-Menü ›
  Farbfeldbibliothek exportieren › Farbfelder für Austausch speichern) oder aus einem SVG.
- Im Farbeditor: **Hex**-Eingabe und **Volltonfarbe** mit Namen.
- **Projekt speichern / öffnen**: Bild und Einstellungen in einer `.niogrid`-Datei. Ein mit NIOgrid
  gespeichertes SVG enthält die Einstellungen ebenfalls und kann so wieder geöffnet werden.
  Das letzte Bild und die Einstellungen bleiben zusätzlich im Browser gespeichert.
- Bild auch mit **Strg+V** einfügen (Bildschirmfoto, kopiertes Bild oder in Illustrator kopierte Grafik).

Nach Änderungen am Code neu bauen: `node tools/build-web.js`.

## Dateien

| Datei | Inhalt |
|---|---|
| `CSXS/manifest.xml` | Panel-Beschreibung für Illustrator |
| `index.html`, `css/style.css` | Oberfläche |
| `js/raster.js` | Raster-Algorithmus (Bild → Zellen → Formen, SVG) |
| `js/main.js` | Panel-Logik, Vorschau |
| `js/web.js` | Nur Browser-App: PDF-Export, Formen aus SVG, ASE-Farbfelder |
| `tools/build-web.js` | Baut `web/NIOgrid.html` (alles in einer Datei) |
| `web/NIOgrid.html` | Browser-App, fertig gebaut |
| `jsx/host.jsx` | Illustrator-Seite: zeichnet die Formen im Dokument |
| `install.sh` | Installation |
