---
name: zeitleisten-und-flowcharts
description: Zeitleisten, Chronologien, Phasenpläne und lineare Flowcharts schnell und deterministisch per Skript zeichnen (SVG, Inline-Grafik oder ASCII), statt Koordinaten von Hand zu berechnen.
---

# Zeitleisten und Flowcharts

Ziel: Darstellungen in Sekunden und mit wenig Tokens erzeugen. Das Layout berechnet
`scripts/render.py` (nur Python-Standardbibliothek). Du schreibst **nur die Daten**
als kleines JSON und rechnest **keine Koordinaten selbst aus**.

Pfad zum Skript: `scripts/render.py` im Ordner dieser SKILL.md. Falls unbekannt:
`find / -path '*zeitleisten-und-flowcharts/scripts/render.py' 2>/dev/null | head -1`

## Ablauf

Daten aus dem Gespräch nehmen (nicht neu recherchieren, wenn sie schon vorliegen),
als Spezifikation (Format unten) aufschreiben, dann einen der drei Wege nehmen.

### Standard: Grafik direkt im Chat (über CDN, nur Daten übergeben)

Das Zeichenprogramm `tf.js` liegt im öffentlichen Repo `coyote-hh/zeitleisten-flowcharts`
und wird über jsDelivr geladen. Kein Skript ausführen, keine Koordinaten rechnen.
Visualizer-`read_me` einmal aufrufen (Pflicht des Tools), nicht studieren, dann
show_widget mit genau diesem Gerüst:

```html
<h2 class="sr-only">EIN SATZ, WAS DIE GRAFIK ZEIGT</h2>
<div id="tf"></div>
<script src="https://cdn.jsdelivr.net/gh/coyote-hh/zeitleisten-flowcharts@efb3745/tf.js"></script>
<script>TF.render('#tf', SPEC)</script>
```

`SPEC` ist ein Objekt oder ein Array mehrerer Specs (z. B. Flowchart **und** Zeitleiste
in einem Widget). Die Versionsangabe `@efb3745` (tf.js 1.1) ist ein fester Commit; nicht auf `@main`
ändern, sonst können zwischengespeicherte alte Fassungen geladen werden.

### Als Datei (zum Herunterladen oder Weitergeben)

`python3 scripts/render.py spec.json --format svg --out Name.svg`, dann die Datei mit
SendUserFile (`display: "render"`) senden.

### Als Text, sofort

`python3 scripts/render.py spec.json --format ascii` und in einen Codeblock kopieren.

Antwort danach: höchstens eine Zeile mit der Kernaussage. Inhalt nicht wiederholen.

Bleibt die CDN-Grafik leer (Person meldet es), auf den Datei-Weg ausweichen.

## Spezifikationen

Gemeinsam für alle Typen:
- `title`, optional `desc` (für Screenreader)
- `groups`: Gruppenname → Farbe. Erzeugt automatisch eine Legende.
  Farben: `gray, purple, teal, coral, pink, blue, amber, green, red`.
  Grau für Vorphasen und neutrale Schritte, eine Akzentfarbe für die Hauptphase, `teal` für das Ziel bzw. den Meilenstein.
- Datumswerte: `1994`, `"2000-12"` oder `"2005-04-27"`.

### flowchart: lineare Abfolge von Schritten (von oben nach unten)

```json
{"type":"flowchart","title":"A380-Entwicklung",
 "groups":{"Studien":"gray","Programm":"purple","Ziel":"teal"},
 "click_prompt":"Erzähl mehr über {title}",
 "items":[
  {"title":"UHCA-Studien","subtitle":"1988 · erste Konzepte","group":"Studien"},
  {"title":"Erstflug","subtitle":"27. April 2005","group":"Ziel"}]}
```
`click_prompt` (optional, nur bei `inline`) macht Kästen antippbar.
Untertitel kurz halten (≤ 5 Wörter). Verzweigungen kann das Skript nicht: dafür
mehrere lineare Flowcharts oder ASCII von Hand.

### gantt: maßstabsgetreue Zeitleiste mit Phasen und Meilensteinen

```json
{"type":"gantt","title":"A380-Zeitleiste",
 "groups":{"Studien":"gray","Programm":"purple","Meilenstein":"teal"},
 "phases":[
  {"label":"UHCA-Studien","start":1988,"end":1994,"group":"Studien"},
  {"label":"A380-Programm","start":"2000-12","end":"2005-04","group":"Programm"},
  {"label":"Erprobung","start":"2005-04","end":"2007-10","group":"Programm","gradual":true}],
 "milestones":[
  {"label":"Erstflug","date":"2005-04-27","when":"27.04.2005","group":"Meilenstein"}]}
```
**Regel: Jede Phase braucht einen Auslöser.** Für jede Phase einen Meilenstein auf
(oder sehr nahe an) ihrem Startdatum setzen, der erklärt, warum hier eine neue Phase
beginnt. Den Auslöser ehrlich wählen (das auslösende Ereignis, nicht die spätere Reaktion
darauf). Gibt es kein einzelnes auslösendes Ereignis, weil der Übergang fließend ist, **keinen
Meilenstein erfinden**, sondern die Phase mit `"gradual": true` markieren: Ihr Balken beginnt
dann mit einem abgestuften Einlauf, und die Legende erklärt das Zeichen automatisch.
Ereignisse innerhalb einer fließenden Phase dürfen trotzdem als Meilensteine erscheinen.
Vor dem Zeichnen prüfen: Phase ohne Auslöser und ohne `gradual` = Fehler, nachbessern.

Die Jahresangabe hinter dem Phasennamen wird automatisch ergänzt; mit `"when":"…"`
überschreiben oder mit `"when":""` weglassen. Meilensteine erscheinen als nummerierte
Marker auf der Achse, die nicht überlappen, und darunter als Liste.

### events: Chronik als senkrechte Liste (nicht maßstabsgetreu)

```json
{"type":"events","title":"A380",
 "items":[
  {"when":"1994","label":"Projekt A3XX","detail":"eigene Entwicklung","group":"Studien"},
  {"when":"27.04.2005","label":"Erstflug","group":"Ziel","highlight":true}]}
```

## Welcher Typ?

- Schritte, Prozess, Ablauf → `flowchart`
- Dauer, Überlappung, Phasen → `gantt`
- viele Einzelereignisse, Chronik → `events`
- Wunsch „Zeitleiste“ ohne Angabe: `gantt`, wenn es Zeiträume gibt, sonst `events`.
