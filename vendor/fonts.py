# Writes fonts.js: the Noto fonts for the PDF, cut down to the letters below. Only needed to change the fonts. Needs fonttools and,
# from https://github.com/google/fonts (ofl/notosans, notosanshebrew, notosansmono), the variable fonts:
#   python fonts.py NotoSans.ttf NotoSansHebrew.ttf NotoSansMono.ttf
import base64, json, os, sys, zlib
from io import BytesIO
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

span = lambda a, b: list(range(a, b + 1))
LATIN = span(0x20, 0x7E) + span(0xA0, 0x17F) + span(0x218, 0x21B) + span(0x2010, 0x2027) + span(0x2030, 0x203A) + [0x20AA, 0x20AC, 0x2116, 0x2122, 0x2212]
MORE = span(0x370, 0x3FF) + span(0x400, 0x45F) + span(0x490, 0x491)
SIGNS = span(0x2190, 0x21FF) + span(0x2200, 0x22FF) + span(0x2500, 0x25FF) + [0x2713, 0x2717]
HEBREW = [0x20, 0x5BE] + span(0x5D0, 0x5EA) + span(0x5F0, 0x5F4) + [0x20AA]  # points need placing that the PDF writer does not do

out = []
def cut(path, family, weight, letters):
    font = instantiateVariableFont(TTFont(path), {'wght': weight, 'wdth': 100})
    options = Options(layout_features=[], hinting=False, name_IDs=[0, 1, 2, 13, 14], notdef_outline=True)
    options.drop_tables += ['GSUB', 'GPOS', 'GDEF', 'STAT']
    sub = Subsetter(options)
    sub.populate(unicodes=letters)
    sub.subset(font)
    data = BytesIO()
    font.save(data)
    scale = 1000 / font['head'].unitsPerEm
    order = font.getGlyphOrder()
    pairs = [[c, font.getGlyphID(g)] for c, g in sorted(font.getBestCmap().items())]
    out.append({
        'family': family, 'weight': weight, 'name': f'{family}-{weight}',
        'ascent': round(font['hhea'].ascent * scale), 'descent': round(font['hhea'].descent * scale), 'cap': round(font['OS/2'].sCapHeight * scale) or 700,
        'box': [round(font['head'].__dict__[k] * scale) for k in ('xMin', 'yMin', 'xMax', 'yMax')],
        'widths': [round(font['hmtx'][g][0] * scale, 1) for g in order], 'glyphs': [n for p in pairs for n in p],
        'size': len(data.getvalue()), 'data': base64.b64encode(zlib.compress(data.getvalue(), 9)).decode(),
    })
    print(f'{family} {weight}: {len(pairs)} letters, {len(out[-1]["data"]) // 1024} KB')

sans, hebrew, mono = sys.argv[1:]
for weight in (400, 700):
    cut(sans, 'PdfSans', weight, LATIN + MORE + SIGNS)
    cut(hebrew, 'PdfHebrew', weight, HEBREW)
cut(mono, 'PdfMono', 400, LATIN + MORE + SIGNS)
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fonts.js'), 'w', encoding='ascii', newline='\n') as f:
    f.write('/* Noto Sans, Noto Sans Hebrew and Noto Sans Mono, cut down. Copyright 2022 The Noto Project Authors. SIL Open Font License 1.1, see noto.LICENSE.txt */\n')
    f.write(f'globalThis.PDF_FONTS = {json.dumps(out, separators=(",", ":"))};\n')
