/*! tf.js – deterministische Zeitleisten und Flowcharts für den Claude-Chat-Visualizer. MIT */

/*
 * ÜBERBLICK
 * =========
 * tf.js erzeugt aus einer kleinen Datenbeschreibung ("Spec") eine fertige SVG-Grafik.
 * Alle Positionen werden hier im Code nach festen Regeln berechnet. Gleiche Daten
 * ergeben deshalb immer exakt die gleiche Grafik ("deterministisch").
 *
 * Verwendung im Chat-Widget:
 *
 *   <div id="tf"></div>
 *   <script src="https://cdn.jsdelivr.net/gh/coyote-hh/zeitleisten-flowcharts@<commit>/tf.js"></script>
 *   <script>TF.render('#tf', { type: "gantt", phases: [...], milestones: [...] })</script>
 *
 * Unterstützte Grafiktypen (Feld "type" in der Spec):
 *   - "flowchart": lineare Abfolge von Kästen, von oben nach unten mit Pfeilen verbunden
 *   - "gantt":     maßstabsgetreue Zeitleiste mit Phasen (Balken) und Meilensteinen (Kreise)
 *   - "events":    Chronik als senkrechte Liste, nicht maßstabsgetreu
 *
 * Gestaltung:
 *   Die Grafik nutzt die CSS-Klassen, die der Chat-Visualizer bereits mitbringt:
 *     t / ts / th   Text normal (14px) / klein und gedämpft (12px) / fett (14px)
 *     c-<farbe>     Farbfamilie für Kästen, Balken und Kreise, z. B. c-teal
 *     arr / leader  Pfeil-Linie / gestrichelte Hilfslinie
 *   Dadurch passen die Farben automatisch zu hellem und dunklem Modus.
 *
 * Aufbau dieser Datei:
 *   1. Konstanten
 *   2. Hilfsfunktionen (Text, Zahlen, Datum, Farben, Legende, SVG-Rahmen)
 *   3. Die drei Zeichenfunktionen flowchart(), gantt() mit bar(), events()
 *   4. Öffentliche Schnittstelle: TF.svg() und TF.render()
 */

/*
 * Die gesamte Bibliothek steckt in einer sofort ausgeführten Funktion (IIFE).
 * So bleiben alle internen Namen privat. Nach außen sichtbar ist nur das Objekt TF.
 * Der Parameter g ist das globale Objekt: im Browser "window", in Node.js "globalThis".
 */
(function (g) {
  "use strict";

  /* ------------------------------------------------------------------ */
  /* 1. KONSTANTEN                                                      */
  /* ------------------------------------------------------------------ */

  /*
   * Breite der Zeichenfläche in SVG-Einheiten. Der Visualizer ist etwa 380 Pixel
   * breit, so entspricht eine Einheit einem Pixel und Schriftgrößen stimmen 1:1.
   * Die Höhe ergibt sich dagegen jeweils aus dem Inhalt.
   */
  var W = 380;

  /*
   * Mittlere Farbtöne (Stufe "400") jeder Farbfamilie. Normalerweise kommen die
   * Farben über die CSS-Klassen c-<farbe>. Nur die Streifen des fließenden
   * Übergangs (siehe bar()) brauchen einen festen Farbwert, weil sie eine eigene
   * Deckkraft bekommen und die Klassenfarbe dafür zu hell wäre.
   */
  var MID = { gray: "#888780", purple: "#7F77DD", teal: "#1D9E75", coral: "#D85A30", pink: "#D4537E", blue: "#378ADD", amber: "#BA7517", green: "#639922", red: "#E24B4A" };

  /*
   * Alle erlaubten Farbnamen in der Reihenfolge, in der sie automatisch vergeben
   * werden, wenn eine Gruppe ohne feste Farbzuordnung auftaucht (siehe colorFn()).
   */
  var COLORS = ["gray", "purple", "teal", "coral", "pink", "blue", "amber", "green", "red"];

  /*
   * Definition der Pfeilspitze, die jedes SVG einmal enthält.
   * "context-stroke" sorgt dafür, dass die Spitze dieselbe Farbe wie ihre Linie hat.
   */
  var MARKER = '<defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="context-stroke" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>';

  /* ------------------------------------------------------------------ */
  /* 2. HILFSFUNKTIONEN                                                 */
  /* ------------------------------------------------------------------ */

  /**
   * Maskiert Sonderzeichen, damit Texte aus der Spec das SVG nicht beschädigen.
   * Beispiel: "A & B" wird zu "A &amp; B". Schützt auch davor, dass eingeschleuster
   * HTML-Code ausgeführt wird.
   * @param {*} s  beliebiger Wert, wird in Text umgewandelt
   * @returns {string} sicherer Text für SVG/HTML
   */
  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  /**
   * Rundet eine Zahl auf eine Nachkommastelle und gibt sie als Text zurück.
   * Hält das erzeugte SVG kurz (statt 123.456789 steht dort 123.5).
   * @param {number} v
   * @returns {string}
   */
  function f1(v) { return (Math.round(v * 10) / 10).toString(); }

  /**
   * Schätzt die Breite eines Textes in Pixeln ("text width").
   *
   * Hintergrund: Ein SVG bricht Text nicht selbst um und kann vor dem Anzeigen
   * nicht messen, wie breit ein Wort wird. Deshalb wird jede Zeichenbreite als
   * Anteil der Schriftgröße geschätzt:
   *   Leerzeichen 0,28 · schmale Zeichen (i, l, Satzzeichen) 0,32 · f r t j I 0,40
   *   breite Zeichen (m, w, M, W) 0,85 · Großbuchstaben und Ziffern 0,64
   *   asiatische Schriftzeichen 1,0 · alle übrigen Kleinbuchstaben 0,55
   * Fettschrift ist etwa 5 % breiter. Die Werte sind etwas großzügig gewählt,
   * damit Text eher zu viel als zu wenig Platz bekommt.
   *
   * @param {string}  s     der Text
   * @param {number}  size  Schriftgröße in px (Standard 14)
   * @param {boolean} bold  true bei Fettschrift
   * @returns {number} geschätzte Breite in px
   */
  function tw(s, size, bold) {
    size = size || 14; var w = 0; s = String(s || "");
    for (var i = 0; i < s.length; i++) {
      var ch = s[i], k;
      if (ch === " ") k = 0.28;
      else if ("il.,:;'|!·()[]-".indexOf(ch) >= 0) k = 0.32;
      else if ("frtjI".indexOf(ch) >= 0) k = 0.40;
      else if ("mwMW".indexOf(ch) >= 0) k = 0.85;
      else if (/[A-Z0-9ÄÖÜ]/.test(ch)) k = 0.64;
      else if (ch.charCodeAt(0) > 0x2E80) k = 1.0;
      else k = 0.55;
      w += k * size;
    }
    return w * (bold ? 1.05 : 1);
  }

  /**
   * Bricht einen Text an Wortgrenzen in Zeilen um, die höchstens maxw Pixel breit sind.
   *
   * Vorgehen: Wörter werden nacheinander an die aktuelle Zeile angehängt. Würde die
   * Zeile dadurch zu breit, wird sie abgeschlossen und das Wort beginnt eine neue.
   * Ein einzelnes Wort, das allein schon zu breit ist, wird nicht zerteilt.
   *
   * @param {string}  s     der Text (leer oder undefined ergibt keine Zeilen)
   * @param {number}  maxw  maximale Zeilenbreite in px
   * @param {number}  size  Schriftgröße in px
   * @param {boolean} bold  Fettschrift ja/nein
   * @returns {string[]} die Zeilen
   */
  function wrap(s, maxw, size, bold) {
    if (!s) return [];
    var words = String(s).split(/\s+/), lines = [], cur = "";
    words.forEach(function (w) {
      var c = cur ? cur + " " + w : w;           // Zeile mit dem neuen Wort zur Probe
      if (cur && tw(c, size, bold) > maxw) { lines.push(cur); cur = w; } else cur = c;
    });
    if (cur) lines.push(cur);
    return lines;
  }

  /**
   * Baut ein SVG-<text>-Element.
   * @param {number}  x, y     Position. Bei central=true ist y die senkrechte Mitte
   *                           des Textes, sonst seine Grundlinie.
   * @param {*}       s        der Text (wird maskiert)
   * @param {string}  cls      CSS-Klasse: "t", "ts" oder "th" (Standard "t")
   * @param {string}  anchor   "start" (linksbündig ab x), "middle" (um x zentriert)
   *                           oder "end" (rechtsbündig, endet bei x)
   * @param {boolean} central  true = senkrecht auf y zentrieren
   * @returns {string} SVG-Code
   */
  function T(x, y, s, cls, anchor, central) {
    return '<text class="' + (cls || "t") + '" x="' + f1(x) + '" y="' + f1(y) + '"' +
      (anchor && anchor !== "start" ? ' text-anchor="' + anchor + '"' : "") +
      (central ? ' dominant-baseline="central"' : "") + ">" + esc(s) + "</text>";
  }

  /**
   * Wandelt eine Datumsangabe in eine Kommazahl (Jahre) um, damit man damit
   * rechnen und sie auf der Zeitachse platzieren kann.
   *
   * Erlaubte Formen:  1994 (Zahl)  ·  "1994"  ·  "2000-12"  ·  "2005-04-27"
   * Beispiele:  "2000-12"    → 2000 + 11/12        ≈ 2000,917
   *             "2005-04-27" → 2005 + 3/12 + 26/365 ≈ 2005,321
   * Die Genauigkeit (Monat = 1/12 Jahr, Tag = 1/365 Jahr) reicht für die Darstellung.
   *
   * @param {number|string} v
   * @returns {number} Jahr als Kommazahl
   * @throws {Error} bei einem nicht erkannten Format
   */
  function parseDate(v) {
    if (typeof v === "number") return v;
    var m = /^(-?\d{1,4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/.exec(String(v).trim());
    if (!m) throw new Error("Unbekanntes Datum: " + v);
    return +m[1] + ((+m[2] || 1) - 1) / 12 + ((+m[3] || 1) - 1) / 365;
  }

  /**
   * Liefert nur das Jahr einer Datumsangabe als Text, z. B. "2005-04-27" → "2005".
   * Wird für die automatische Jahresangabe hinter Phasennamen benutzt.
   */
  function yearOf(v) { return typeof v === "number" ? String(Math.floor(v)) : String(v).trim().slice(0, 4); }

  /**
   * Wählt einen "runden" Abstand für die Jahreszahlen auf der Zeitachse,
   * sodass höchstens etwa 6 Beschriftungen entstehen.
   * Beispiel: Zeitraum 17 Jahre → Schritt 5 (1990, 1995, 2000, …).
   * @param {number} span  Länge des Zeitraums in Jahren
   * @returns {number} Abstand zwischen zwei Achsenbeschriftungen in Jahren
   */
  function niceStep(span) {
    var b = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
    for (var i = 0; i < b.length; i++) if (span / b[i] <= 6) return b[i];
    return 1000 * (Math.floor(span / 6000) + 1);   // nur für extrem lange Zeiträume
  }

  /**
   * Erzeugt eine Funktion, die zu einem Gruppennamen die Farbe liefert.
   *
   * Regeln, in dieser Reihenfolge:
   *   1. Kein Gruppenname           → spec.groups._default, sonst "gray"
   *   2. Gruppe in spec.groups      → die dort festgelegte Farbe
   *   3. Gruppenname ist selbst ein Farbname (z. B. "teal") → diese Farbe
   *   4. Unbekannte Gruppe          → nächste noch freie Farbe aus COLORS. Das
   *                                    Ergebnis wird gemerkt, damit dieselbe
   *                                    Gruppe immer dieselbe Farbe behält.
   *
   * @param {object} spec  die Spec, ausgewertet wird spec.groups
   * @returns {function(string): string} Gruppenname → Farbname
   */
  function colorFn(spec) {
    var groups = spec.groups || {}, map = {}, used = COLORS.filter(function (c) {
      // "used" enthält trotz des Namens die noch FREIEN Farben:
      // alle Farben, die in spec.groups nicht schon vergeben sind.
      return Object.keys(groups).map(function (k) { return groups[k]; }).indexOf(c) < 0;
    });
    Object.keys(groups).forEach(function (k) { map[k] = groups[k]; });
    return function (gr) {
      if (gr == null) return groups._default || "gray";
      if (COLORS.indexOf(gr) >= 0 && !(gr in map)) return gr;
      if (!(gr in map)) map[gr] = used.shift() || "gray";
      return map[gr];
    };
  }

  /**
   * Zeichnet die Legende: je Gruppe ein kleines Farbquadrat mit Namen.
   * Einträge stehen nebeneinander und springen in eine neue Zeile, wenn sie
   * rechts nicht mehr passen. Gruppennamen mit "_" am Anfang (z. B. "_default")
   * sind intern und erscheinen nicht.
   *
   * @param {object} spec  ausgewertet wird spec.groups
   * @param {number} y     senkrechte Position der ersten Legendenzeile
   * @returns {{parts: string[], y: number}} SVG-Teile und die Unterkante der Legende
   */
  function legend(spec, y) {
    var groups = spec.groups || {}, keys = Object.keys(groups).filter(function (k) { return k[0] !== "_"; });
    if (!keys.length) return { parts: [], y: y };
    var out = [], x = 20, ry = y;
    keys.forEach(function (k) {
      var w = 36 + tw(k, 12);                                   // Quadrat + Abstand + Text + Lücke
      if (x + w > W - 10 && x > 20) { x = 20; ry += 22; }       // Zeilenumbruch
      out.push('<g class="c-' + groups[k] + '"><rect x="' + f1(x) + '" y="' + f1(ry - 6) + '" width="12" height="12" rx="3" stroke-width="0.5"/></g>');
      out.push(T(x + 18, ry, k, "ts", "start", true));
      x += w;
    });
    return { parts: out, y: ry + 14 };
  }

  /**
   * Setzt alle gezeichneten Teile zu einem vollständigen SVG zusammen.
   * Die Höhe h wird aufgerundet. <title> und <desc> sind für Screenreader gedacht.
   * @param {string[]} parts  die einzelnen SVG-Elemente
   * @param {number}   h      Gesamthöhe
   * @param {string}   title  Kurztitel der Grafik
   * @param {string}   desc   Beschreibung in einem Satz
   * @returns {string} komplettes <svg>…</svg>
   */
  function finish(parts, h, title, desc) {
    return '<svg width="100%" viewBox="0 0 ' + W + " " + Math.ceil(h) + '" role="img"><title>' + esc(title) +
      "</title><desc>" + esc(desc) + "</desc>" + MARKER + parts.join("") + "</svg>";
  }

  /* ------------------------------------------------------------------ */
  /* 3. ZEICHENFUNKTIONEN                                               */
  /* ------------------------------------------------------------------ */

  /**
   * FLOWCHART: Kästen untereinander, verbunden durch Pfeile.
   *
   * Erwartete Spec:
   *   { type: "flowchart", title, groups?, click_prompt?,
   *     items: [ { title, subtitle?, group? }, … ] }
   *
   * Ablauf:
   *   1. Einheitliche Kastenbreite bestimmen: längster Titel oder Untertitel
   *      plus 48 px Innenabstand, mindestens 220 und höchstens 340 px.
   *      Alle Kästen sind gleich breit und waagerecht zentriert.
   *   2. Für jeden Schritt Titel (fett, 20 px Zeilenhöhe) und Untertitel
   *      (klein, 18 px Zeilenhöhe) umbrechen. Die Kastenhöhe richtet sich
   *      nach der Zeilenzahl, mindestens 44 px.
   *   3. Text senkrecht im Kasten zentrieren.
   *   4. Zwischen zwei Kästen einen 20 px langen Pfeil mit 2 px Luft setzen.
   *   5. Legende darunter.
   *
   * click_prompt (optional), z. B. "Erzähl mehr über {title}": Jeder Kasten
   * wird antippbar und schickt diesen Text, mit eingesetztem Titel, in den Chat.
   */
  function flowchart(spec) {
    var color = colorFn(spec), items = spec.items || [], prompt = spec.click_prompt, maxw = 0;

    // 1. breitesten Text suchen und daraus die Kastenbreite ableiten
    items.forEach(function (it) { maxw = Math.max(maxw, tw(it.title, 14, true), tw(it.subtitle, 12)); });
    var bw = Math.max(220, Math.min(340, maxw + 48)), bx = (W - bw) / 2, parts = [], y = 20;

    items.forEach(function (it, i) {
      // 2. Zeilen umbrechen (16 px Rand links und rechts) und Höhe berechnen
      var tl = wrap(it.title, bw - 32, 14, true), sl = wrap(it.subtitle, bw - 32, 12);
      var content = 20 * tl.length + 18 * sl.length, h = Math.max(44, content + 24), ramp = color(it.group);

      // optionaler Klick-Handler. JSON.stringify setzt den Text korrekt in Anführungszeichen.
      var click = prompt ? ' onclick="sendPrompt(' + esc(JSON.stringify(prompt.replace("{title}", it.title || ""))) + ')"' : "";
      // Klasse "node" (nur mit click_prompt) gibt einen Hover-Effekt
      parts.push('<g class="' + (prompt ? "node " : "") + "c-" + ramp + '"' + click + '><rect x="' + f1(bx) + '" y="' + f1(y) +
        '" width="' + f1(bw) + '" height="' + f1(h) + '" rx="8" stroke-width="0.5"/>');

      // 3. Textblock senkrecht zentrieren. ty läuft von Zeile zu Zeile nach unten.
      var ty = y + (h - content) / 2;
      tl.forEach(function (l) { parts.push(T(W / 2, ty + 10, l, "th", "middle", true)); ty += 20; });
      sl.forEach(function (l) { parts.push(T(W / 2, ty + 9, l, "ts", "middle", true)); ty += 18; });
      parts.push("</g>");
      y += h;

      // 4. Pfeil zum nächsten Kasten, aber nicht nach dem letzten
      if (i < items.length - 1) {
        parts.push('<line x1="' + W / 2 + '" y1="' + f1(y + 2) + '" x2="' + W / 2 + '" y2="' + f1(y + 22) + '" class="arr" marker-end="url(#arrow)"/>');
        y += 24;
      }
    });

    // 5. Legende, falls Gruppen definiert sind. Sonst endet die Grafik knapp unter dem letzten Kasten.
    y += 30;
    var lg = legend(spec, y);
    return finish(parts.concat(lg.parts), lg.parts.length ? lg.y + 20 : y - 10, spec.title || "Flowchart",
      spec.desc || items.map(function (i) { return i.title; }).join(" → "));
  }

  /**
   * Zeichnet einen Phasenbalken der Zeitleiste (12 px hoch).
   *
   * Drei Varianten:
   *   - normal:          ein abgerundetes Rechteck von x0 bis x1
   *   - fließend, breit: drei schmale Streifen mit steigender Deckkraft
   *                      (25 %, 50 %, 75 %) als "Einlauf", dahinter der normale
   *                      Balken. Zeigt: Die Phase beginnt nicht an einem Stichtag.
   *   - fließend, schmal (unter 24 px): kein Platz für Streifen, stattdessen
   *                      gestrichelter Rand und halbe Deckkraft
   *
   * Die Streifen bekommen ihre Farbe per style-Attribut. Das ist nötig, weil die
   * CSS-Klasse c-<farbe> sonst Füllung und Rand überschreiben würde.
   *
   * @param {string}  ramp     Farbname, z. B. "purple"
   * @param {number}  x0, x1   linker und rechter Rand in px
   * @param {number}  y        Oberkante in px
   * @param {boolean} gradual  true = fließender Übergang
   * @returns {string} SVG-Code
   */
  function bar(ramp, x0, x1, y, gradual) {
    var w = x1 - x0;
    if (!gradual) return '<g class="c-' + ramp + '"><rect x="' + f1(x0) + '" y="' + f1(y) + '" width="' + f1(w) + '" height="12" rx="3" stroke-width="0.5"/></g>';
    if (w < 24) return '<g class="c-' + ramp + '"><rect x="' + f1(x0) + '" y="' + f1(y) + '" width="' + f1(w) + '" height="12" rx="3" stroke-width="0.5" stroke-dasharray="2 2" style="fill-opacity:.5"/></g>';
    var out = '<g class="c-' + ramp + '">';
    [0.25, 0.5, 0.75].forEach(function (o, i) {
      // je Streifen 3 px breit, 4 px Abstand von Streifenanfang zu Streifenanfang
      out += '<rect x="' + f1(x0 + i * 4) + '" y="' + f1(y) + '" width="3" height="12" style="fill:' + (MID[ramp] || MID.gray) + ';fill-opacity:' + o + ';stroke:none"/>';
    });
    // der eigentliche Balken beginnt 12 px weiter rechts, direkt nach den Streifen
    return out + '<rect x="' + f1(x0 + 12) + '" y="' + f1(y) + '" width="' + f1(w - 12) + '" height="12" rx="3" stroke-width="0.5"/></g>';
  }

  /**
   * GANTT: maßstabsgetreue Zeitleiste mit Phasen und Meilensteinen.
   *
   * Erwartete Spec:
   *   { type: "gantt", title, groups?, gradual_label?,
   *     phases:     [ { label, start, end, group?, when?, gradual? }, … ],
   *     milestones: [ { label, date, when?, group? }, … ] }
   *
   * Aufbau der Grafik von oben nach unten:
   *   a) je Phase eine Zeile: Beschriftung, darunter der Balken (44 px pro Zeile)
   *   b) Meilenstein-Spur: nummerierte Kreise über der Achse
   *   c) Zeitachse mit Jahreszahlen
   *   d) Liste der Meilensteine: Nummer, Datum, Bezeichnung
   *   e) Legende, gegebenenfalls mit Erklärung des fließenden Übergangs
   */
  function gantt(spec) {
    var color = colorFn(spec), phases = spec.phases || [], miles = spec.milestones || [], vals = [];

    // Alle vorkommenden Zeitpunkte sammeln, um den darzustellenden Zeitraum zu bestimmen
    phases.forEach(function (p) { vals.push(parseDate(p.start), parseDate(p.end)); });
    miles.forEach(function (m) { vals.push(parseDate(m.date)); });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), span = Math.max(hi - lo, 1);

    // Achse links und rechts um 3 % des Zeitraums verlängern, damit nichts am Rand klebt
    var step = niceStep(span), aLo = lo - span * 0.03, aHi = hi + span * 0.03;

    // Zeichenbereich der Achse: 24 px Rand links und rechts
    var L = 24, R = W - 24;
    // Umrechnung Zeitpunkt (Jahre) → waagerechte Position (px). Lineare Abbildung aLo..aHi → L..R
    function X(v) { return L + (v - aLo) / (aHi - aLo) * (R - L); }

    // a) Phasen ------------------------------------------------------------
    var parts = [], y = 20, anyGradual = false;
    phases.forEach(function (p) {
      var s = parseDate(p.start), e = parseDate(p.end), when = p.when;

      // Jahresangabe automatisch bilden, falls "when" fehlt: "1994" oder "1994–2000".
      // when: "" in der Spec schaltet die Angabe ganz ab.
      if (when == null) { var a = yearOf(p.start), b = yearOf(p.end); when = a === b ? a : a + "–" + b; }

      // Balken mindestens 4 px breit, damit auch sehr kurze Phasen sichtbar bleiben
      var text = (p.label + " " + when).trim(), x0 = X(s), x1 = Math.max(X(e), x0 + 4), w = tw(text);

      // Beschriftung platzieren, erste passende Variante gewinnt:
      //   1. linksbündig am Balkenanfang, wenn sie rechts noch ins Bild passt
      //   2. rechtsbündig am Balkenende, wenn sie links noch ins Bild passt
      //   3. sonst ganz links am Bildrand
      if (x0 + w <= W - 8) parts.push(T(x0, y + 14, text));
      else if (x1 - w >= 8) parts.push(T(x1, y + 14, text, "t", "end"));
      else parts.push(T(8, y + 14, text));

      parts.push(bar(color(p.group), x0, x1, y + 22, p.gradual));
      if (p.gradual) anyGradual = true;   // merken, um später den Legendeneintrag zu ergänzen
      y += 44;
    });

    // b) Meilensteine auf "Etagen" verteilen, damit sich Kreise nicht überlappen ----
    // Chronologisch sortieren. Die Nummer jedes Meilensteins ergibt sich aus dieser Reihenfolge.
    var sorted = miles.slice().sort(function (a, b) { return parseDate(a.date) - parseDate(b.date); });

    // levels[k] = x-Position des letzten Kreises auf Etage k.
    // Ein neuer Kreis kommt auf die unterste Etage, auf der er mindestens 20 px
    // Abstand zum vorherigen Kreis hat. Gibt es keine solche Etage, wird eine neue angelegt.
    // So stapeln sich nur Meilensteine, die zeitlich sehr dicht beieinander liegen.
    var levels = [], placed = [];
    sorted.forEach(function (m, i) {
      var x = X(parseDate(m.date)), lvl = 0;
      while (lvl < levels.length && levels[lvl] > x - 20) lvl++;
      levels[lvl] = x;
      placed.push({ n: i + 1, x: x, lvl: lvl, m: m });
    });

    // Höhe der Meilenstein-Spur: 22 px pro Etage. Darunter liegt die Achse.
    var lane = levels.length * 22, axisY = y + 8 + lane + (lane ? 8 : 0);

    // Kreise mit Nummer zeichnen, dazu eine gestrichelte Linie hinunter zur Achse
    placed.forEach(function (p) {
      var cy = axisY - 16 - p.lvl * 22;                 // Etage 0 direkt über der Achse
      parts.push('<line x1="' + f1(p.x) + '" y1="' + f1(cy + 9) + '" x2="' + f1(p.x) + '" y2="' + f1(axisY) + '" class="leader"/>');
      parts.push('<g class="c-' + color(p.m.group || "_milestone") + '"><circle cx="' + f1(p.x) + '" cy="' + f1(cy) +
        '" r="9" stroke-width="0.5"/>' + T(p.x, cy, p.n, "ts", "middle", true) + "</g>");
    });

    // c) Zeitachse mit Teilstrichen und Jahreszahlen ---------------------------
    // var(--b) ist die Rahmenfarbe des Visualizers (passt zu hell und dunkel)
    parts.push('<line x1="' + L + '" y1="' + f1(axisY) + '" x2="' + R + '" y2="' + f1(axisY) + '" stroke="var(--b)" stroke-width="0.5"/>');
    // erster Teilstrich: das erste Vielfache von "step" innerhalb der Achse
    for (var t = Math.ceil(aLo / step) * step; t <= aHi; t += step) {
      var x = X(t);
      parts.push('<line x1="' + f1(x) + '" y1="' + f1(axisY - 4) + '" x2="' + f1(x) + '" y2="' + f1(axisY + 4) + '" stroke="var(--b)" stroke-width="0.5"/>');
      parts.push(T(x, axisY + 20, Math.round(t), "ts", "middle"));
    }

    // d) Liste der Meilensteine unter der Achse ---------------------------------
    // Die Achse trägt nur Nummern. Die Texte stehen hier, weil sie auf der Achse
    // bei 380 px Breite sofort kollidieren würden.
    y = axisY + 48;
    placed.forEach(function (p) {
      parts.push('<g class="c-' + color(p.m.group || "_milestone") + '"><circle cx="30" cy="' + f1(y) + '" r="9" stroke-width="0.5"/>' +
        T(30, y, p.n, "ts", "middle", true) + "</g>");
      var lines = wrap((p.m.when || p.m.date) + " · " + p.m.label, W - 70, 14);
      lines.forEach(function (l, j) { parts.push(T(48, y + j * 20, l, "t", "start", true)); });
      y += 20 * lines.length + 8;
    });

    // e) Legende ---------------------------------------------------------------
    y += 10;
    var lg = legend(spec, y);
    // Kommt mindestens eine fließende Phase vor, erklärt ein zusätzlicher Eintrag das Zeichen
    if (anyGradual) {
      var gy = lg.parts.length ? lg.y + 14 : y;
      lg.parts.push(bar("gray", 20, 44, gy - 6, true));
      lg.parts.push(T(52, gy, spec.gradual_label || "fließender Übergang (kein einzelner Auslöser)", "ts", "start", true));
      lg.y = gy + 14;
    }
    return finish(parts.concat(lg.parts), (lg.parts.length ? lg.y + 20 : y), spec.title || "Zeitleiste",
      spec.desc || "Phasen und Meilensteine auf einer Zeitachse");
  }

  /**
   * EVENTS: Chronik als senkrechte Liste (Abstände NICHT maßstabsgetreu).
   *
   * Erwartete Spec:
   *   { type: "events", title, groups?,
   *     items: [ { when?, label, detail?, group?, highlight? }, … ] }
   *
   * Links verläuft eine senkrechte Linie, an ihr hängt je Ereignis ein Punkt.
   * Rechts daneben stehen "Datum · Bezeichnung" fett und darunter optional ein
   * Detailtext. highlight: true macht den Punkt größer, z. B. für das Zielereignis.
   *
   * Zweistufig: Erst werden alle Zeilen umbrochen und die Positionen berechnet,
   * dann wird gezeichnet. So steht die Länge der Linie vorher fest und sie kann
   * hinter den Punkten liegen.
   */
  function events(spec) {
    var color = colorFn(spec), items = spec.items || [], sx = 36, parts = [], y = 30, rows = [], ys = [];

    // Stufe 1: Texte umbrechen (lt = Titelzeilen, ld = Detailzeilen)
    items.forEach(function (it) {
      rows.push({ it: it, lt: wrap(it.when ? it.when + " · " + it.label : it.label, W - 80, 14, true), ld: wrap(it.detail, W - 80, 12) });
    });
    // senkrechte Position jedes Eintrags. Abstand = Höhe des Textblocks + 18 px Luft.
    rows.forEach(function (r) { ys.push(y); y += 20 * r.lt.length + 18 * r.ld.length + 18; });

    // Stufe 2: Linie vom ersten bis zum letzten Punkt, dann Punkte und Texte
    parts.push('<line x1="' + sx + '" y1="' + ys[0] + '" x2="' + sx + '" y2="' + f1(ys[ys.length - 1]) + '" stroke="var(--b)" stroke-width="1"/>');
    rows.forEach(function (r, i) {
      var yy = ys[i], ty = yy;
      parts.push('<g class="c-' + color(r.it.group) + '"><circle cx="' + sx + '" cy="' + f1(yy) + '" r="' + (r.it.highlight ? 8 : 6) + '" stroke-width="0.5"/></g>');
      r.lt.forEach(function (l) { parts.push(T(sx + 20, ty, l, "th", "start", true)); ty += 20; });
      r.ld.forEach(function (l) { parts.push(T(sx + 20, ty - 2, l, "ts", "start", true)); ty += 18; });
    });

    // Unterkante des letzten Eintrags bestimmen, dort folgt die Legende
    var last = rows[rows.length - 1];
    y = ys[ys.length - 1] + 20 * last.lt.length + 18 * last.ld.length + 20;
    var lg = legend(spec, y);
    return finish(parts.concat(lg.parts), lg.parts.length ? lg.y + 20 : y, spec.title || "Zeitleiste",
      spec.desc || "Ereignisse in zeitlicher Reihenfolge");
  }

  /* ------------------------------------------------------------------ */
  /* 4. ÖFFENTLICHE SCHNITTSTELLE                                       */
  /* ------------------------------------------------------------------ */

  /* Zuordnung Spec-Typ → Zeichenfunktion */
  var TYPES = { flowchart: flowchart, gantt: gantt, events: events };

  /**
   * TF.svg(spec): erzeugt aus einer Spec den SVG-Code als Text, ohne ihn anzuzeigen.
   * Praktisch zum Testen oder für Node.js.
   * @param {object} spec
   * @returns {string} <svg>…</svg>
   * @throws {Error} bei unbekanntem Typ oder fehlerhaftem Datum
   */
  function svg(spec) {
    var f = TYPES[spec.type];
    if (!f) throw new Error("type muss flowchart, gantt oder events sein");
    return f(spec);
  }

  /**
   * TF.render(target, specs): zeichnet eine oder mehrere Grafiken in ein Element.
   *
   * @param {string|Element} target  CSS-Selektor (z. B. "#tf") oder das Element selbst
   * @param {object|object[]} specs  eine Spec oder ein Array von Specs. Mehrere
   *                                 Grafiken erscheinen untereinander mit Abstand.
   *
   * Bei einem Fehler (z. B. falsches Datum) erscheint statt einer leeren Fläche
   * eine rote Fehlermeldung, damit das Problem sofort sichtbar ist.
   */
  function render(target, specs) {
    var el = typeof target === "string" ? document.querySelector(target) : target;
    if (!Array.isArray(specs)) specs = [specs];
    try {
      el.innerHTML = specs.map(function (s) { return '<div style="margin:0 0 1rem">' + svg(s) + "</div>"; }).join("");
    } catch (e) {
      el.innerHTML = '<p style="color:var(--text-danger);font-size:13px">' + esc(e.message) + "</p>";
    }
  }

  /* Veröffentlichen: im Browser als window.TF, in Node.js zusätzlich per require() */
  g.TF = { svg: svg, render: render, version: "1.1.0" };
  if (typeof module !== "undefined" && module.exports) module.exports = g.TF;
})(typeof window !== "undefined" ? window : globalThis);
