"""Rebuild the deployed icons with fonttools, Pillow and Inkscape."""
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
import sys

from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from PIL import Image

out = Path(__file__).resolve().parents[1] / 'assets/icons'
out.mkdir(parents=True, exist_ok=True)
font = TTFont(sys.argv[1] if len(sys.argv) > 1 else
              '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf')
glyphs = font.getGlyphSet()
cmap = font.getBestCmap()

def lettering(text, width, baseline, fill):
    names = [cmap[ord(char)] for char in text]
    scale = width / sum(glyphs[name].width for name in names)
    offset = 0
    paths = []
    for name in names:
        pen = SVGPathPen(glyphs)
        glyphs[name].draw(pen)
        paths.append(f'<path transform="translate({offset})" d="{pen.getCommands()}"/>')
        offset += glyphs[name].width
    return (f'<g transform="translate({(512-width)/2} {baseline}) scale({scale} {-scale})" '
            f'fill="{fill}" stroke="#090e18" stroke-width="{7/scale}" stroke-linejoin="round">'
            + ''.join(paths) + '</g>')

art = lettering('Work', 434, 237, '#53c4ff') + lettering('Craft', 462, 397, '#ffca43')

def svg(background='', transform=''):
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">'
            '<title>Work Craft</title>' + background + f'<g transform="{transform}">{art}</g></svg>')

def render(source):
    with TemporaryDirectory() as directory:
        png = Path(directory) / 'icon.png'
        run(['inkscape', '--pipe', '--export-type=png', f'--export-filename={png}'],
            input=source.encode(), capture_output=True, check=True)
        return Image.open(png).convert('RGBA')


regular = svg()
(out / 'icon.svg').write_text(regular + '\n')
image = render(regular)
mask = render(svg('<path fill="#e8f3ff" d="M0 0h512v512H0z"/>', 'translate(96 96) scale(.625)'))
for size in (32, 48, 96, 128, 144, 192, 256, 384, 512):
    image.resize((size, size), Image.Resampling.LANCZOS).save(out / f'icon-{size}.png')
for size in (192, 512):
    mask.resize((size, size), Image.Resampling.LANCZOS).save(out / f'icon-maskable-{size}.png')
mask.resize((180, 180), Image.Resampling.LANCZOS).save(out / 'apple-touch-icon.png')
image.save(out / 'favicon.ico', sizes=[(16,16),(32,32),(48,48)])
