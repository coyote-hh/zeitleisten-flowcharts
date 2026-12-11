/*! tf.js – deterministic timelines and flowcharts for the chat Visualizer. MIT */
(function (g) {
  "use strict";
  var W = 380;
  var MID = { gray: "#888780", purple: "#7F77DD", teal: "#1D9E75", coral: "#D85A30", pink: "#D4537E", blue: "#378ADD", amber: "#BA7517", green: "#639922", red: "#E24B4A" };
  var COLORS = ["gray", "purple", "teal", "coral", "pink", "blue", "amber", "green", "red"];
  var MARKER = '<defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="context-stroke" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>';

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function f1(v) { return (Math.round(v * 10) / 10).toString(); }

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

  function wrap(s, maxw, size, bold) {
    if (!s) return [];
    var words = String(s).split(/\s+/), lines = [], cur = "";
    words.forEach(function (w) {
      var c = cur ? cur + " " + w : w;
      if (cur && tw(c, size, bold) > maxw) { lines.push(cur); cur = w; } else cur = c;
    });
    if (cur) lines.push(cur);
    return lines;
  }

  function T(x, y, s, cls, anchor, central) {
    return '<text class="' + (cls || "t") + '" x="' + f1(x) + '" y="' + f1(y) + '"' +
      (anchor && anchor !== "start" ? ' text-anchor="' + anchor + '"' : "") +
      (central ? ' dominant-baseline="central"' : "") + ">" + esc(s) + "</text>";
  }

  function parseDate(v) {
    if (typeof v === "number") return v;
    var m = /^(-?\d{1,4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/.exec(String(v).trim());
    if (!m) throw new Error("Unbekanntes Datum: " + v);
    return +m[1] + ((+m[2] || 1) - 1) / 12 + ((+m[3] || 1) - 1) / 365;
  }
  function yearOf(v) { return typeof v === "number" ? String(Math.floor(v)) : String(v).trim().slice(0, 4); }

  function niceStep(span) {
    var b = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
    for (var i = 0; i < b.length; i++) if (span / b[i] <= 6) return b[i];
    return 1000 * (Math.floor(span / 6000) + 1);
  }

  function colorFn(spec) {
    var groups = spec.groups || {}, map = {}, used = COLORS.filter(function (c) {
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

  function legend(spec, y) {
    var groups = spec.groups || {}, keys = Object.keys(groups).filter(function (k) { return k[0] !== "_"; });
    if (!keys.length) return { parts: [], y: y };
    var out = [], x = 20, ry = y;
    keys.forEach(function (k) {
      var w = 36 + tw(k, 12);
      if (x + w > W - 10 && x > 20) { x = 20; ry += 22; }
      out.push('<g class="c-' + groups[k] + '"><rect x="' + f1(x) + '" y="' + f1(ry - 6) + '" width="12" height="12" rx="3" stroke-width="0.5"/></g>');
      out.push(T(x + 18, ry, k, "ts", "start", true));
      x += w;
    });
    return { parts: out, y: ry + 14 };
  }

  function finish(parts, h, title, desc) {
    return '<svg width="100%" viewBox="0 0 ' + W + " " + Math.ceil(h) + '" role="img"><title>' + esc(title) +
      "</title><desc>" + esc(desc) + "</desc>" + MARKER + parts.join("") + "</svg>";
  }

  function flowchart(spec) {
    var color = colorFn(spec), items = spec.items || [], prompt = spec.click_prompt, maxw = 0;
    items.forEach(function (it) { maxw = Math.max(maxw, tw(it.title, 14, true), tw(it.subtitle, 12)); });
    var bw = Math.max(220, Math.min(340, maxw + 48)), bx = (W - bw) / 2, parts = [], y = 20;
    items.forEach(function (it, i) {
      var tl = wrap(it.title, bw - 32, 14, true), sl = wrap(it.subtitle, bw - 32, 12);
      var content = 20 * tl.length + 18 * sl.length, h = Math.max(44, content + 24), ramp = color(it.group);
      var click = prompt ? ' onclick="sendPrompt(' + esc(JSON.stringify(prompt.replace("{title}", it.title || ""))) + ')"' : "";
      parts.push('<g class="' + (prompt ? "node " : "") + "c-" + ramp + '"' + click + '><rect x="' + f1(bx) + '" y="' + f1(y) +
        '" width="' + f1(bw) + '" height="' + f1(h) + '" rx="8" stroke-width="0.5"/>');
      var ty = y + (h - content) / 2;
      tl.forEach(function (l) { parts.push(T(W / 2, ty + 10, l, "th", "middle", true)); ty += 20; });
      sl.forEach(function (l) { parts.push(T(W / 2, ty + 9, l, "ts", "middle", true)); ty += 18; });
      parts.push("</g>");
      y += h;
      if (i < items.length - 1) {
        parts.push('<line x1="' + W / 2 + '" y1="' + f1(y + 2) + '" x2="' + W / 2 + '" y2="' + f1(y + 22) + '" class="arr" marker-end="url(#arrow)"/>');
        y += 24;
      }
    });
    y += 30;
    var lg = legend(spec, y);
    return finish(parts.concat(lg.parts), lg.parts.length ? lg.y + 20 : y - 10, spec.title || "Flowchart",
      spec.desc || items.map(function (i) { return i.title; }).join(" → "));
  }

  function bar(ramp, x0, x1, y, gradual) {
    var w = x1 - x0;
    if (!gradual) return '<g class="c-' + ramp + '"><rect x="' + f1(x0) + '" y="' + f1(y) + '" width="' + f1(w) + '" height="12" rx="3" stroke-width="0.5"/></g>';
    if (w < 24) return '<g class="c-' + ramp + '"><rect x="' + f1(x0) + '" y="' + f1(y) + '" width="' + f1(w) + '" height="12" rx="3" stroke-width="0.5" stroke-dasharray="2 2" style="fill-opacity:.5"/></g>';
    var out = '<g class="c-' + ramp + '">';
    [0.25, 0.5, 0.75].forEach(function (o, i) {
      out += '<rect x="' + f1(x0 + i * 4) + '" y="' + f1(y) + '" width="3" height="12" style="fill:' + (MID[ramp] || MID.gray) + ';fill-opacity:' + o + ';stroke:none"/>';
    });
    return out + '<rect x="' + f1(x0 + 12) + '" y="' + f1(y) + '" width="' + f1(w - 12) + '" height="12" rx="3" stroke-width="0.5"/></g>';
  }

  function gantt(spec) {
    var color = colorFn(spec), phases = spec.phases || [], miles = spec.milestones || [], vals = [];
    phases.forEach(function (p) { vals.push(parseDate(p.start), parseDate(p.end)); });
    miles.forEach(function (m) { vals.push(parseDate(m.date)); });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), span = Math.max(hi - lo, 1);
    var step = niceStep(span), aLo = lo - span * 0.03, aHi = hi + span * 0.03;
    var L = 24, R = W - 24;
    function X(v) { return L + (v - aLo) / (aHi - aLo) * (R - L); }
    var parts = [], y = 20, anyGradual = false;
    phases.forEach(function (p) {
      var s = parseDate(p.start), e = parseDate(p.end), when = p.when;
      if (when == null) { var a = yearOf(p.start), b = yearOf(p.end); when = a === b ? a : a + "–" + b; }
      var text = (p.label + " " + when).trim(), x0 = X(s), x1 = Math.max(X(e), x0 + 4), w = tw(text);
      if (x0 + w <= W - 8) parts.push(T(x0, y + 14, text));
      else if (x1 - w >= 8) parts.push(T(x1, y + 14, text, "t", "end"));
      else parts.push(T(8, y + 14, text));
      parts.push(bar(color(p.group), x0, x1, y + 22, p.gradual));
      if (p.gradual) anyGradual = true;
      y += 44;
    });
    var sorted = miles.slice().sort(function (a, b) { return parseDate(a.date) - parseDate(b.date); });
    var levels = [], placed = [];
    sorted.forEach(function (m, i) {
      var x = X(parseDate(m.date)), lvl = 0;
      while (lvl < levels.length && levels[lvl] > x - 20) lvl++;
      levels[lvl] = x;
      placed.push({ n: i + 1, x: x, lvl: lvl, m: m });
    });
    var lane = levels.length * 22, axisY = y + 8 + lane + (lane ? 8 : 0);
    placed.forEach(function (p) {
      var cy = axisY - 16 - p.lvl * 22;
      parts.push('<line x1="' + f1(p.x) + '" y1="' + f1(cy + 9) + '" x2="' + f1(p.x) + '" y2="' + f1(axisY) + '" class="leader"/>');
      parts.push('<g class="c-' + color(p.m.group || "_milestone") + '"><circle cx="' + f1(p.x) + '" cy="' + f1(cy) +
        '" r="9" stroke-width="0.5"/>' + T(p.x, cy, p.n, "ts", "middle", true) + "</g>");
    });
    parts.push('<line x1="' + L + '" y1="' + f1(axisY) + '" x2="' + R + '" y2="' + f1(axisY) + '" stroke="var(--b)" stroke-width="0.5"/>');
    for (var t = Math.ceil(aLo / step) * step; t <= aHi; t += step) {
      var x = X(t);
      parts.push('<line x1="' + f1(x) + '" y1="' + f1(axisY - 4) + '" x2="' + f1(x) + '" y2="' + f1(axisY + 4) + '" stroke="var(--b)" stroke-width="0.5"/>');
      parts.push(T(x, axisY + 20, Math.round(t), "ts", "middle"));
    }
    y = axisY + 48;
    placed.forEach(function (p) {
      parts.push('<g class="c-' + color(p.m.group || "_milestone") + '"><circle cx="30" cy="' + f1(y) + '" r="9" stroke-width="0.5"/>' +
        T(30, y, p.n, "ts", "middle", true) + "</g>");
      var lines = wrap((p.m.when || p.m.date) + " · " + p.m.label, W - 70, 14);
      lines.forEach(function (l, j) { parts.push(T(48, y + j * 20, l, "t", "start", true)); });
      y += 20 * lines.length + 8;
    });
    y += 10;
    var lg = legend(spec, y);
    if (anyGradual) {
      var gy = lg.parts.length ? lg.y + 14 : y;
      lg.parts.push(bar("gray", 20, 44, gy - 6, true));
      lg.parts.push(T(52, gy, spec.gradual_label || "fließender Übergang (kein einzelner Auslöser)", "ts", "start", true));
      lg.y = gy + 14;
    }
    return finish(parts.concat(lg.parts), (lg.parts.length ? lg.y + 20 : y), spec.title || "Zeitleiste",
      spec.desc || "Phasen und Meilensteine auf einer Zeitachse");
  }

  function events(spec) {
    var color = colorFn(spec), items = spec.items || [], sx = 36, parts = [], y = 30, rows = [], ys = [];
    items.forEach(function (it) {
      rows.push({ it: it, lt: wrap(it.when ? it.when + " · " + it.label : it.label, W - 80, 14, true), ld: wrap(it.detail, W - 80, 12) });
    });
    rows.forEach(function (r) { ys.push(y); y += 20 * r.lt.length + 18 * r.ld.length + 18; });
    parts.push('<line x1="' + sx + '" y1="' + ys[0] + '" x2="' + sx + '" y2="' + f1(ys[ys.length - 1]) + '" stroke="var(--b)" stroke-width="1"/>');
    rows.forEach(function (r, i) {
      var yy = ys[i], ty = yy;
      parts.push('<g class="c-' + color(r.it.group) + '"><circle cx="' + sx + '" cy="' + f1(yy) + '" r="' + (r.it.highlight ? 8 : 6) + '" stroke-width="0.5"/></g>');
      r.lt.forEach(function (l) { parts.push(T(sx + 20, ty, l, "th", "start", true)); ty += 20; });
      r.ld.forEach(function (l) { parts.push(T(sx + 20, ty - 2, l, "ts", "start", true)); ty += 18; });
    });
    var last = rows[rows.length - 1];
    y = ys[ys.length - 1] + 20 * last.lt.length + 18 * last.ld.length + 20;
    var lg = legend(spec, y);
    return finish(parts.concat(lg.parts), lg.parts.length ? lg.y + 20 : y, spec.title || "Zeitleiste",
      spec.desc || "Ereignisse in zeitlicher Reihenfolge");
  }

  var TYPES = { flowchart: flowchart, gantt: gantt, events: events };

  function svg(spec) {
    var f = TYPES[spec.type];
    if (!f) throw new Error("type muss flowchart, gantt oder events sein");
    return f(spec);
  }

  function render(target, specs) {
    var el = typeof target === "string" ? document.querySelector(target) : target;
    if (!Array.isArray(specs)) specs = [specs];
    try {
      el.innerHTML = specs.map(function (s) { return '<div style="margin:0 0 1rem">' + svg(s) + "</div>"; }).join("");
    } catch (e) {
      el.innerHTML = '<p style="color:var(--text-danger);font-size:13px">' + esc(e.message) + "</p>";
    }
  }

  g.TF = { svg: svg, render: render, version: "1.1.0" };
  if (typeof module !== "undefined" && module.exports) module.exports = g.TF;
})(typeof window !== "undefined" ? window : globalThis);
