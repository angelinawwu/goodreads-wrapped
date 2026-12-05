# usage: glyphs.py fontfile chars -> json {upm, glyphs:{char: svgpath (font units, y up)}}
import sys, json
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
f = TTFont(sys.argv[1]); gs = f.getGlyphSet(); cmap = f.getBestCmap()
out = {}
for ch in sys.argv[2]:
    g = cmap.get(ord(ch))
    if g is None: out[ch] = None; continue
    pen = SVGPathPen(gs); gs[g].draw(pen); out[ch] = pen.getCommands()
print(json.dumps({"upm": f['head'].unitsPerEm, "glyphs": out}))
