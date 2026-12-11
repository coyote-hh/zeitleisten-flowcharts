#!/usr/bin/env python3
"""Deterministic renderer for timelines and flowcharts (stdlib only).

Usage:
  python3 render.py spec.json --format svg|inline|ascii [--out FILE]

  svg    standalone SVG with its own styles (light + dark), for SendUserFile
  inline SVG that uses the chat Visualizer's built-in classes, for show_widget
  ascii  plain text for a code block

Spec types: "flowchart", "gantt", "events" (see SKILL.md).
"""
import argparse
import json
import re
import sys
from html import escape

W = 380

# Ramp stops: 50, 100, 200, 400, 600, 800, 900
RAMPS = {
    "gray":   ["#F1EFE8", "#D3D1C7", "#B4B2A9", "#888780", "#5F5E5A", "#444441", "#2C2C2A"],
    "purple": ["#EEEDFE", "#CECBF6", "#AFA9EC", "#7F77DD", "#534AB7", "#3C3489", "#26215C"],
    "teal":   ["#E1F5EE", "#9FE1CB", "#5DCAA5", "#1D9E75", "#0F6E56", "#085041", "#04342C"],
    "coral":  ["#FAECE7", "#F5C4B3", "#F0997B", "#D85A30", "#993C1D", "#712B13", "#4A1B0C"],
    "pink":   ["#FBEAF0", "#F4C0D1", "#ED93B1", "#D4537E", "#993556", "#72243E", "#4B1528"],
    "blue":   ["#E6F1FB", "#B5D4F4", "#85B7EB", "#378ADD", "#185FA5", "#0C447C", "#042C53"],
    "green":  ["#EAF3DE", "#C0DD97", "#97C459", "#639922", "#3B6D11", "#27500A", "#173404"],
    "amber":  ["#FAEEDA", "#FAC775", "#EF9F27", "#BA7517", "#854F0B", "#633806", "#412402"],
    "red":    ["#FCEBEB", "#F7C1C1", "#F09595", "#E24B4A", "#A32D2D", "#791F1F", "#501313"],
}
DEFAULT_ORDER = ["gray", "purple", "teal", "coral", "pink", "blue", "amber", "green", "red"]

MARKER = ('<defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" '
          'markerHeight="6" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" '
          'stroke="context-stroke" stroke-width="1.5" stroke-linecap="round" '
          'stroke-linejoin="round"/></marker></defs>')


def standalone_style():
    css = [
        "svg{--p:#1f1e1d;--s:#5f5e5a;--b:#b4b2a9;--bg:#ffffff}",
        "@media (prefers-color-scheme: dark){svg{--p:#ecebe6;--s:#b4b2a9;--b:#5f5e5a;--bg:#1f1e1d}}",
        ".t{font:400 14px system-ui,sans-serif;fill:var(--p)}",
        ".ts{font:400 12px system-ui,sans-serif;fill:var(--s)}",
        ".th{font:500 14px system-ui,sans-serif;fill:var(--p)}",
        ".arr{stroke:var(--s);stroke-width:1.5;fill:none}",
        ".leader{stroke:var(--s);stroke-width:.5;stroke-dasharray:3 3;fill:none}",
    ]
    dark = []
    for name, r in RAMPS.items():
        c = f".c-{name}"
        css.append(f"{c}>rect,{c}>circle{{fill:{r[0]};stroke:{r[4]}}}"
                   f"{c}>.th,{c}>.t{{fill:{r[5]}}}{c}>.ts{{fill:{r[4]}}}")
        dark.append(f"{c}>rect,{c}>circle{{fill:{r[5]};stroke:{r[2]}}}"
                    f"{c}>.th,{c}>.t{{fill:{r[1]}}}{c}>.ts{{fill:{r[2]}}}")
    css.append("@media (prefers-color-scheme: dark){" + "".join(dark) + "}")
    return "<style>" + "".join(css) + "</style>"


# ---------- text helpers ----------

def tw(s, size=14, bold=False):
    w = 0.0
    for ch in s:
        if ch == " ":
            k = 0.28
        elif ch in "il.,:;'|!·()[]-":
            k = 0.32
        elif ch in "frtjI":
            k = 0.40
        elif ch in "mwMW":
            k = 0.85
        elif ch.isupper() or ch.isdigit():
            k = 0.64
        elif ord(ch) > 0x2E80:
            k = 1.0
        else:
            k = 0.55
        w += k * size
    return w * (1.05 if bold else 1.0)


def wrap(s, maxw, size=14, bold=False):
    if not s:
        return []
    words, lines, cur = str(s).split(), [], ""
    for w in words:
        cand = (cur + " " + w).strip()
        if cur and tw(cand, size, bold) > maxw:
            lines.append(cur)
            cur = w
        else:
            cur = cand
    if cur:
        lines.append(cur)
    return lines


def wrap_chars(s, n):
    if not s:
        return []
    words, lines, cur = str(s).split(), [], ""
    for w in words:
        cand = (cur + " " + w).strip()
        if cur and len(cand) > n:
            lines.append(cur)
            cur = w
        else:
            cur = cand
    if cur:
        lines.append(cur)
    return lines


def T(x, y, s, cls="t", anchor="start", central=False):
    a = f' text-anchor="{anchor}"' if anchor != "start" else ""
    c = ' dominant-baseline="central"' if central else ""
    return f'<text class="{cls}" x="{x:.1f}" y="{y:.1f}"{a}{c}>{escape(str(s))}</text>'


def f1(v):
    return f"{v:.1f}"


# ---------- dates ----------

def parse_date(v):
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip()
    m = re.match(r"^(-?\d{1,4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$", s)
    if not m:
        raise ValueError(f"Unbekanntes Datum: {v!r} (erwartet YYYY, YYYY-MM oder YYYY-MM-DD)")
    y = int(m.group(1))
    mo = int(m.group(2) or 1)
    d = int(m.group(3) or 1)
    return y + (mo - 1) / 12 + (d - 1) / 365


def year_of(v):
    return str(v).strip()[:4] if not isinstance(v, (int, float)) else str(int(v))


def nice_step(span, max_ticks=6):
    for base in [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000]:
        if span / base <= max_ticks:
            return base
    return 1000 * (int(span / 6000) + 1)


# ---------- groups / colors ----------

def group_map(spec):
    groups = spec.get("groups") or {}
    used = [n for n in DEFAULT_ORDER if n not in groups.values()]
    mapping = dict(groups)

    def color(g):
        if g is None:
            return groups.get("_default", "gray")
        if g in RAMPS:
            return g
        if g not in mapping:
            mapping[g] = used.pop(0) if used else "gray"
        return mapping[g]
    return color, groups


def legend_svg(groups, y, inline):
    items = [(k, v) for k, v in groups.items() if not k.startswith("_")]
    if not items:
        return [], y
    out, x, row_y = [], 20.0, y
    for label, ramp in items:
        w = 12 + 6 + tw(label, 12) + 18
        if x + w > W - 10 and x > 20:
            x, row_y = 20.0, row_y + 22
        out.append(f'<g class="c-{ramp}"><rect x="{f1(x)}" y="{f1(row_y - 6)}" width="12" '
                   f'height="12" rx="3" stroke-width="0.5"/></g>')
        out.append(T(x + 18, row_y, label, "ts", central=True))
        x += w
    return out, row_y + 14


def finish(parts, height, title, desc, inline):
    head = (f'<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="0 0 {W} {int(height)}" '
            f'role="img"><title>{escape(title)}</title><desc>{escape(desc)}</desc>')
    body = MARKER
    if not inline:
        body += standalone_style()
        body += f'<rect width="{W}" height="{int(height)}" fill="var(--bg)"/>'
    return head + body + "".join(parts) + "</svg>"


# ---------- flowchart ----------

def flowchart_svg(spec, inline):
    color, groups = group_map(spec)
    items = spec["items"]
    prompt = spec.get("click_prompt") if inline else None
    maxw = 0
    for it in items:
        maxw = max(maxw, tw(it.get("title", ""), 14, True), tw(it.get("subtitle", ""), 12))
    bw = max(220, min(340, maxw + 48))
    bx = (W - bw) / 2
    parts, y = [], 20.0
    for i, it in enumerate(items):
        tl = wrap(it.get("title", ""), bw - 32, 14, True)
        sl = wrap(it.get("subtitle", ""), bw - 32, 12)
        content = 20 * len(tl) + 18 * len(sl)
        h = max(44, content + 24)
        ramp = color(it.get("group"))
        onclick = ""
        if prompt:
            p = prompt.replace("{title}", it.get("title", "")).replace("'", "’")
            onclick = f' onclick="sendPrompt(\'{escape(p)}\')"'
        cls = f"node c-{ramp}" if prompt else f"c-{ramp}"
        g = [f'<g class="{cls}"{onclick}><rect x="{f1(bx)}" y="{f1(y)}" width="{f1(bw)}" '
             f'height="{f1(h)}" rx="8" stroke-width="0.5"/>']
        ty = y + (h - content) / 2
        for line in tl:
            g.append(T(W / 2, ty + 10, line, "th", "middle", True))
            ty += 20
        for line in sl:
            g.append(T(W / 2, ty + 9, line, "ts", "middle", True))
            ty += 18
        g.append("</g>")
        parts.extend(g)
        y += h
        if i < len(items) - 1:
            parts.append(f'<line x1="{W/2}" y1="{f1(y + 2)}" x2="{W/2}" y2="{f1(y + 22)}" '
                         f'class="arr" marker-end="url(#arrow)"/>')
            y += 24
    y += 30
    leg, y2 = legend_svg(groups, y, inline)
    parts.extend(leg)
    height = (y2 + 20) if leg else (y - 10)
    return finish(parts, height, spec.get("title", "Flowchart"),
                  spec.get("desc", " → ".join(i.get("title", "") for i in items)), inline)


def flowchart_ascii(spec):
    items = spec["items"]
    inner = 0
    blocks = []
    for it in items:
        lines = wrap_chars(it.get("title", ""), 34) + wrap_chars(it.get("subtitle", ""), 34)
        blocks.append(lines)
        inner = max(inner, *(len(l) for l in lines))
    inner += 2
    pad = 2
    out = []
    for i, lines in enumerate(blocks):
        out.append(" " * pad + "┌" + "─" * inner + "┐")
        for l in lines:
            out.append(" " * pad + "│" + l.center(inner) + "│")
        out.append(" " * pad + "└" + "─" * inner + "┘")
        if i < len(blocks) - 1:
            mid = pad + 1 + inner // 2
            out.append(" " * mid + "│")
            out.append(" " * mid + "▼")
    return "\n".join(out)


# ---------- gantt (phases + milestones) ----------

def bar(ramp, x0, x1, y, gradual=False):
    w = x1 - x0
    if not gradual:
        return (f'<g class="c-{ramp}"><rect x="{f1(x0)}" y="{f1(y)}" width="{f1(w)}" '
                f'height="12" rx="3" stroke-width="0.5"/></g>')
    if w < 24:
        return (f'<g class="c-{ramp}"><rect x="{f1(x0)}" y="{f1(y)}" width="{f1(w)}" height="12" '
                f'rx="3" stroke-width="0.5" stroke-dasharray="2 2" style="fill-opacity:.5"/></g>')
    mid = RAMPS.get(ramp, RAMPS["gray"])[3]
    out = f'<g class="c-{ramp}">'
    for i, o in enumerate([0.25, 0.5, 0.75]):
        out += (f'<rect x="{f1(x0 + i * 4)}" y="{f1(y)}" width="3" height="12" '
                f'style="fill:{mid};fill-opacity:{o};stroke:none"/>')
    return out + (f'<rect x="{f1(x0 + 12)}" y="{f1(y)}" width="{f1(w - 12)}" height="12" '
                  f'rx="3" stroke-width="0.5"/></g>')


def gantt_svg(spec, inline):
    color, groups = group_map(spec)
    phases = spec.get("phases", [])
    miles = spec.get("milestones", [])
    vals = []
    for p in phases:
        vals += [parse_date(p["start"]), parse_date(p["end"])]
    for m in miles:
        vals.append(parse_date(m["date"]))
    lo, hi = min(vals), max(vals)
    span = max(hi - lo, 1)
    step = nice_step(span)
    a_lo, a_hi = lo - span * 0.03, hi + span * 0.03
    lo_t = -(-a_lo // step) * step
    hi_t = (a_hi // step) * step
    L, R = 24.0, W - 24.0

    def X(v):
        return L + (v - a_lo) / (a_hi - a_lo) * (R - L)

    parts, y, any_gradual = [], 20.0, False
    for p in phases:
        s, e = parse_date(p["start"]), parse_date(p["end"])
        label = p["label"]
        when = p.get("when")
        if when is None:
            ys, ye = year_of(p["start"]), year_of(p["end"])
            when = ys if ys == ye else f"{ys}–{ye}"
        text = f"{label} {when}".strip()
        x0, x1 = X(s), max(X(e), X(s) + 4)
        w = tw(text)
        if x0 + w <= W - 8:
            parts.append(T(x0, y + 14, text))
        elif x1 - w >= 8:
            parts.append(T(x1, y + 14, text, anchor="end"))
        else:
            parts.append(T(8, y + 14, text))
        parts.append(bar(color(p.get("group")), x0, x1, y + 22, p.get("gradual")))
        any_gradual = any_gradual or bool(p.get("gradual"))
        y += 44

    # milestone lane (stacked so markers never overlap)
    levels, placed = [], []
    for idx, m in enumerate(sorted(miles, key=lambda m: parse_date(m["date"]))):
        x = X(parse_date(m["date"]))
        lvl = 0
        while lvl < len(levels) and levels[lvl] > x - 20:
            lvl += 1
        if lvl == len(levels):
            levels.append(x)
        else:
            levels[lvl] = x
        placed.append((idx + 1, x, lvl, m))
    lane = len(levels) * 22
    axis_y = y + 8 + lane + (8 if lane else 0)
    for n, x, lvl, m in placed:
        cy = axis_y - 16 - lvl * 22
        parts.append(f'<line x1="{f1(x)}" y1="{f1(cy + 9)}" x2="{f1(x)}" y2="{f1(axis_y)}" class="leader"/>')
        ramp = color(m.get("group", "_milestone"))
        parts.append(f'<g class="c-{ramp}"><circle cx="{f1(x)}" cy="{f1(cy)}" r="9" stroke-width="0.5"/>'
                     + T(x, cy, n, "ts", "middle", True) + "</g>")

    parts.append(f'<line x1="{L}" y1="{f1(axis_y)}" x2="{R}" y2="{f1(axis_y)}" stroke="var(--b)" stroke-width="0.5"/>')
    t = lo_t
    while t <= hi_t + 1e-9:
        x = X(t)
        parts.append(f'<line x1="{f1(x)}" y1="{f1(axis_y - 4)}" x2="{f1(x)}" y2="{f1(axis_y + 4)}" stroke="var(--b)" stroke-width="0.5"/>')
        parts.append(T(x, axis_y + 20, int(t), "ts", "middle"))
        t += step
    y = axis_y + 48
    for n, x, lvl, m in placed:
        ramp = color(m.get("group", "_milestone"))
        when = m.get("when", str(m["date"]))
        parts.append(f'<g class="c-{ramp}"><circle cx="30" cy="{f1(y)}" r="9" stroke-width="0.5"/>'
                     + T(30, y, n, "ts", "middle", True) + "</g>")
        lines = wrap(f"{when} · {m['label']}", W - 70, 14)
        for j, line in enumerate(lines):
            parts.append(T(48, y + j * 20, line, "t", central=True))
        y += 20 * len(lines) + 8
    y += 10
    leg, y2 = legend_svg(groups, y, inline)
    if any_gradual:
        gy = (y2 + 14) if leg else y
        leg.append(bar("gray", 20, 44, gy - 6, True))
        leg.append(T(52, gy, spec.get("gradual_label", "fließender Übergang (kein einzelner Auslöser)"), "ts", central=True))
        y2 = gy + 14
    parts.extend(leg)
    height = (y2 + 20) if leg else y
    return finish(parts, height, spec.get("title", "Zeitleiste"),
                  spec.get("desc", "Phasen und Meilensteine auf einer Zeitachse"), inline)


def gantt_ascii(spec):
    phases = spec.get("phases", [])
    miles = spec.get("milestones", [])
    vals = [parse_date(p["start"]) for p in phases] + [parse_date(p["end"]) for p in phases]
    vals += [parse_date(m["date"]) for m in miles]
    lo, hi = min(vals), max(vals)
    cols = 30
    def C(v):
        return int(round((v - lo) / max(hi - lo, 1e-9) * (cols - 1)))
    out = []
    for p in phases:
        s, e = C(parse_date(p["start"])), C(parse_date(p["end"]))
        when = p.get("when") or f"{year_of(p['start'])}–{year_of(p['end'])}"
        out.append(f"{p['label']} {when}")
        out.append(" " * s + "█" * max(1, e - s + 1))
    axis = ["─"] * cols
    for i, m in enumerate(sorted(miles, key=lambda m: parse_date(m["date"]))):
        axis[C(parse_date(m["date"]))] = "★" if i == len(miles) - 1 else "◆"
    out.append("".join(axis))
    a, b = year_of(lo), year_of(hi)
    out.append(a + " " * max(1, cols - len(a) - len(b)) + b)
    for m in sorted(miles, key=lambda m: parse_date(m["date"])):
        out.append(f"◆ {m.get('when', m['date'])}: {m['label']}")
    return "\n".join(out)


# ---------- events (vertical list) ----------

def events_svg(spec, inline):
    color, groups = group_map(spec)
    items = spec["items"]
    sx = 36.0
    parts, y = [], 30.0
    rows = []
    for it in items:
        lines_t = wrap(f"{it['when']} · {it['label']}" if it.get("when") else it["label"], W - 80, 14, True)
        lines_d = wrap(it.get("detail", ""), W - 80, 12)
        rows.append((it, lines_t, lines_d))
    first_y = y
    ys = []
    for it, lt, ld in rows:
        ys.append(y)
        y += 20 * len(lt) + 18 * len(ld) + 18
    last_y = ys[-1]
    parts.append(f'<line x1="{sx}" y1="{f1(first_y)}" x2="{sx}" y2="{f1(last_y)}" stroke="var(--b)" stroke-width="1"/>')
    for (it, lt, ld), yy in zip(rows, ys):
        ramp = color(it.get("group"))
        r = 8 if it.get("highlight") else 6
        parts.append(f'<g class="c-{ramp}"><circle cx="{sx}" cy="{f1(yy)}" r="{r}" stroke-width="0.5"/></g>')
        ty = yy
        for line in lt:
            parts.append(T(sx + 20, ty, line, "th", central=True))
            ty += 20
        for line in ld:
            parts.append(T(sx + 20, ty - 2, line, "ts", central=True))
            ty += 18
    y = last_y + 20 * len(rows[-1][1]) + 18 * len(rows[-1][2]) + 20
    leg, y2 = legend_svg(groups, y, inline)
    parts.extend(leg)
    height = (y2 + 20) if leg else y
    return finish(parts, height, spec.get("title", "Zeitleiste"),
                  spec.get("desc", "Ereignisse in zeitlicher Reihenfolge"), inline)


def events_ascii(spec):
    items = spec["items"]
    wcol = max(len(str(it.get("when", ""))) for it in items)
    out = []
    for i, it in enumerate(items):
        when = str(it.get("when", "")).ljust(wcol)
        mark = "★" if it.get("highlight") else "●"
        lines = wrap_chars(it["label"], 28) + wrap_chars(it.get("detail", ""), 28)
        out.append(f"{when}  {mark}  {lines[0]}")
        cont = " " * wcol + ("  │  " if i < len(items) - 1 else "     ")
        for l in lines[1:]:
            out.append(cont + l)
        if i < len(items) - 1:
            out.append(" " * wcol + "  │")
    return "\n".join(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("spec")
    ap.add_argument("--format", choices=["svg", "inline", "ascii"], default="svg")
    ap.add_argument("--out")
    a = ap.parse_args()
    with open(a.spec, encoding="utf-8") as fh:
        spec = json.load(fh)
    kind = spec.get("type")
    fns = {
        "flowchart": (flowchart_svg, flowchart_ascii),
        "gantt": (gantt_svg, gantt_ascii),
        "events": (events_svg, events_ascii),
    }
    if kind not in fns:
        sys.exit("spec.type muss 'flowchart', 'gantt' oder 'events' sein")
    svg_fn, ascii_fn = fns[kind]
    result = ascii_fn(spec) if a.format == "ascii" else svg_fn(spec, a.format == "inline")
    if a.out:
        with open(a.out, "w", encoding="utf-8") as fh:
            fh.write(result + "\n")
        print(f"geschrieben: {a.out} ({len(result)} Zeichen)")
    else:
        print(result)


if __name__ == "__main__":
    main()
