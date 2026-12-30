#!/usr/bin/env python3
"""Draws assets/AdarSymbols.ttf: the signs of a terminal that phones get wrong.

iOS draws ⏸ ⏹ ⏺ ⬆ ⬇ as blue emoji and Android has no ⏴ ⏵ ⏶ ⏷ at all, so what an agent
prints (Claude Code's ⏺ and ⏵⏵) came out as pictures or empty boxes. The font has
only these signs, on Geist Mono's grid, and goes after it in the terminal.

Run it only to change a sign: pip install fonttools, then python3 scripts/make-symbols.py"""
import math
import os

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

# Geist Mono: 600 of 1000 wide, capitals 710 high.
WIDTH, MIDDLE, CENTRE = 600, 300, 357


def shape(*outlines):
    pen = TTGlyphPen(None)
    for points in outlines:
        pen.moveTo(points[0])
        for point in points[1:]:
            pen.lineTo(point)
        pen.closePath()
    return pen.glyph()


def circle(radius):
    pen, steps = TTGlyphPen(None), 8
    at = lambda turn, r: (round(MIDDLE + r * math.cos(turn)), round(CENTRE + r * math.sin(turn)))
    # Clockwise, as TrueType fills: each arc is one curve with its corner outside the circle.
    turns = [-2 * math.pi * k / steps for k in range(steps + 1)]
    pen.moveTo(at(0, radius))
    for a, b in zip(turns, turns[1:]):
        pen.qCurveTo(at((a + b) / 2, radius / math.cos(math.pi / steps)), at(b, radius))
    pen.closePath()
    return pen.glyph()


def turned(points, quarter):
    """The same outline a quarter of a turn clockwise, as many times as asked."""
    for _ in range(quarter):
        points = [(MIDDLE + (y - CENTRE), CENTRE - (x - MIDDLE)) for x, y in points]
    return points


def box(left, bottom, right, top):
    return [(left, bottom), (left, top), (right, top), (right, bottom)]


UP = [(60, 147), (300, 567), (540, 147)]
ARROW = [(300, 650), (560, 370), (400, 370), (400, 64), (200, 64), (200, 370), (40, 370)]
SIGNS = {
    0x23F4: ('left', shape(turned(UP, 3))),
    0x23F5: ('right', shape(turned(UP, 1))),
    0x23F6: ('up', shape(UP)),
    0x23F7: ('down', shape(turned(UP, 2))),
    0x23F8: ('pause', shape(box(110, 107, 245, 607), box(355, 107, 490, 607))),
    0x23F9: ('stop', shape(box(65, 122, 535, 592))),
    0x23FA: ('record', circle(262)),
    0x2B05: ('arrowLeft', shape(turned(ARROW, 3))),
    0x2B06: ('arrowUp', shape(ARROW)),
    0x2B07: ('arrowDown', shape(turned(ARROW, 2))),
}

glyphs = {'.notdef': shape(box(60, 0, 540, 710)), **{name: glyph for name, glyph in SIGNS.values()}}
font = FontBuilder(1000, isTTF=True)
font.setupGlyphOrder(list(glyphs))
font.setupCharacterMap({code: name for code, (name, _) in SIGNS.items()})
font.setupGlyf(glyphs)
table = font.font['glyf']
font.setupHorizontalMetrics({name: (WIDTH, table[name].xMin) for name in glyphs})
font.setupHorizontalHeader(ascent=1005, descent=-295)
font.setupNameTable({'familyName': 'Adar Symbols', 'styleName': 'Regular', 'copyright': 'Adar, MIT license'})
font.setupOS2(sTypoAscender=1005, sTypoDescender=-295, usWinAscent=1088, usWinDescent=394, sxHeight=530, sCapHeight=710)
font.setupPost(isFixedPitch=1)
font.font['head'].created = font.font['head'].modified = 0  # the same file each time
font.font.recalcTimestamp = False
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'AdarSymbols.ttf')
font.save(out)
print(os.path.getsize(out), 'bytes,', len(SIGNS), 'signs')
