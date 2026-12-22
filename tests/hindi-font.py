"""Compare Hindi shaping with the original font. Requires fonttools, Brotli and uharfbuzz."""
from io import BytesIO
from pathlib import Path
import re
import uharfbuzz as hb
from fontTools.ttLib import TTFont


def shape_text(path):
    font = TTFont(path)
    font.flavor = None
    raw = BytesIO()
    font.save(raw)
    face = hb.Font(hb.Face(raw.getvalue()))
    glyphs = font["glyf"]

    def shape(word):
        buf = hb.Buffer()
        buf.add_str(word)
        buf.guess_segment_properties()
        hb.shape(face, buf)
        result = []
        for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
            glyph = glyphs[font.getGlyphName(info.codepoint)]
            coords, ends, flags = glyph.getCoordinates(glyphs)
            result.append((info.cluster, pos.position, list(coords), ends, list(flags)))
        return result

    return shape


original = shape_text("fonts/mukta-devanagari-400-normal.woff2")
compact = shape_text("fonts/mukta-devanagari-400-hi.woff2")
words = set()
for source in Path("src").rglob("*"):
    if source.suffix in {".js", ".json", ".html", ".py"}:
        words.update(re.findall(r"[\u0900-\u097f\u200c\u200d]+", source.read_text(encoding="utf-8")))
assert len(words) > 200
for word in sorted(words):
    assert original(word) == compact(word), ascii(word)
print("PASS matching Hindi glyph outlines, positions and clusters for", len(words), "strings")
