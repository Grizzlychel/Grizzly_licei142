# Картинка верха платы 5.2.1G из Gerber организаторов (медь, маска, шелкография, отверстия) — для модели робота.
# Нужны gerbonara и rsvg-convert. Картинка кладётся рядом с исходниками: если она уже есть, заново не строится.
import os, re, subprocess, warnings

def render_top(gerber_dir, png, width=2048):
    """Возвращает (путь к PNG, окно картинки в координатах SVG: x, y, ширина, высота; y_svg = −y_gerber)."""
    svg = png[:-4] + '.svg'
    if not (os.path.exists(png) and os.path.exists(svg)):
        from gerbonara import LayerStack
        with warnings.catch_warnings():
            warnings.simplefilter('ignore')
            text = str(LayerStack.open(gerber_dir).to_pretty_svg(side='top'))
        open(svg, 'w', encoding='utf-8').write(text)
        subprocess.run(['rsvg-convert', '-w', str(width), svg, '-o', png], check=True)
    head = open(svg, encoding='utf-8').read(600)
    view = [float(v) for v in re.search(r'viewBox="([^"]+)"', head)[1].split()]
    return png, view
