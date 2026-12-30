"""Make web/amos.woff2, the 8x8 font of AMOS's editor, each dot twice as high as wide, as on its screen.

usage: python tools/build_font.py web/licences/AROS-default_font.c web/amos.woff2   (pip install fonttools brotli)
AMOS draws with the Topaz font of AROS (rom/graphics/default_font.c there), so the result is under
the AROS Public License 1.1 as well, not the AGPL.
"""
import re
import sys

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

DOT_X, DOT_Y, BASE = 100, 200, 7  # the last of the 8 rows is below the line


def outline(rows):
    """Trace round the dots, so that no seams show between them."""
    dots = {(x, BASE - 1 - y) for y in range(8) for x in range(8) if rows[y] >> (7 - x) & 1}
    edges = {}
    for x, y in dots:
        for beside, start, end in (((x - 1, y), (x, y), (x, y + 1)), ((x, y + 1), (x, y + 1), (x + 1, y + 1)),
                                   ((x + 1, y), (x + 1, y + 1), (x + 1, y)), ((x, y - 1), (x + 1, y), (x, y))):
            if beside not in dots:
                edges.setdefault(start, []).append(end)
    pen = TTGlyphPen(None)
    while edges:
        first = at = next(iter(edges))
        path = []
        while True:
            path.append(at)
            ends = edges[at]
            to = ends.pop()
            if not ends:
                del edges[at]
            at = to
            if at == first:
                break
        pen.moveTo((path[0][0] * DOT_X, path[0][1] * DOT_Y))
        for x, y in path[1:]:
            pen.lineTo((x * DOT_X, y * DOT_Y))
        pen.closePath()
    return pen.glyph()


def read_characters(source):
    """The 8 rows of each character from 32 to 255."""
    text = re.sub(r'/\*.*?\*/', '', open(source, encoding='latin-1').read(), flags=re.S)
    euro = dict(re.findall(r'#define (A4_\d) (0x\w+)', text.split('#else')[0]))  # AROS builds it this way
    table = lambda name: [int(euro.get(value, value), 16) for value in
                          re.search(name + r'\[\] = \{(.*?)\}', text, re.S)[1].replace(',', ' ').split()]
    dots, places = table('topaz8_chardata'), table('topaz8_charloc')
    assert len(dots) == 8 * 192, 'default_font.c changed'
    return {32 + i: [dots[row * 192 + (place >> 16) // 8] for row in range(8)] for i, place in enumerate(places[:224])}


def main(source, out):
    characters = read_characters(source)
    codes = [*range(32, 127), *range(160, 256)]
    names = {code: f'uni{code:04X}' for code in codes}
    glyphs = {names[code]: outline(characters[code]) for code in codes}
    glyphs['.notdef'] = outline(bytes(8))
    font = FontBuilder(16 * DOT_X, isTTF=True)
    font.setupGlyphOrder(['.notdef', *names.values()])
    font.setupCharacterMap(names)
    font.setupGlyf(glyphs)
    font.setupHorizontalMetrics({name: (8 * DOT_X, getattr(glyph, 'xMin', 0) or 0) for name, glyph in glyphs.items()})
    font.setupHorizontalHeader(ascent=BASE * DOT_Y, descent=-DOT_Y)
    font.setupNameTable({
        'familyName': 'AMOS editor', 'styleName': 'Regular',
        'copyright': 'Copyright (C) 1995-2026, The AROS Development Team. Converted from rom/graphics/default_font.c.',
        'licenseDescription': 'AROS Public License 1.1'})
    font.setupOS2(sTypoAscender=BASE * DOT_Y, sTypoDescender=-DOT_Y, usWinAscent=BASE * DOT_Y, usWinDescent=DOT_Y)
    font.setupPost(isFixedPitch=1)
    font.font.flavor = 'woff2'
    font.save(out)


main(*sys.argv[1:])
