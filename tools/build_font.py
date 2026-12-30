"""Make web/amos.woff2, the 8x8 font of AMOS's editor, each dot twice as high as wide, as on its screen.

usage: python tools/build_font.py CHARACTERS OUT.woff2   (pip install fonttools brotli)
CHARACTERS holds 256 characters of 8 bytes, as AMOS keeps them in memory (T_JeuDefo in its +W.s).
AMOS draws them with AROS's own Topaz, so they follow the AROS licence.
"""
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


def main(source, out):
    data = open(source, 'rb').read()
    assert len(data) == 2048, 'expected 256 characters of 8 bytes'
    codes = [*range(32, 127), *range(160, 256)]
    names = {code: f'uni{code:04X}' for code in codes}
    glyphs = {names[code]: outline(data[code * 8:code * 8 + 8]) for code in codes}
    glyphs['.notdef'] = outline(bytes(8))
    font = FontBuilder(16 * DOT_X, isTTF=True)
    font.setupGlyphOrder(['.notdef', *names.values()])
    font.setupCharacterMap(names)
    font.setupGlyf(glyphs)
    font.setupHorizontalMetrics({name: (8 * DOT_X, getattr(glyph, 'xMin', 0) or 0) for name, glyph in glyphs.items()})
    font.setupHorizontalHeader(ascent=BASE * DOT_Y, descent=-DOT_Y)
    font.setupNameTable({'familyName': 'AMOS editor', 'styleName': 'Regular'})
    font.setupOS2(sTypoAscender=BASE * DOT_Y, sTypoDescender=-DOT_Y, usWinAscent=BASE * DOT_Y, usWinDescent=DOT_Y)
    font.setupPost(isFixedPitch=1)
    font.font.flavor = 'woff2'
    font.save(out)


main(*sys.argv[1:])
