# Puts the pictures projects.sh took in their places: site/src/assets, docs/screenshot.png and the card links to the site
# show, site/public/assets/og.jpg, whose window is the agents view (needs Pillow).
#   python3 scripts/screenshots/projects-install.py <workdir> [repository]
import os, sys
from PIL import Image, ImageDraw

WORK = os.path.realpath(sys.argv[1])
ROOT = os.path.realpath(sys.argv[2]) if len(sys.argv) > 2 else os.path.realpath(os.path.join(os.path.dirname(__file__), '..', '..'))
BIG, SMALL = (2880, 1760), (2400, 1200)
SIZES = {'window': {'screenshot': BIG, 'files': BIG, 'editor': BIG, 'terminal': BIG, 'both': BIG, 'board': (2400, 1240), 'agents': SMALL}, 'ask': {'ask': SMALL}, 'commands': {'commands': SMALL}, 'parallel': {'parallel': BIG}}
for scene, names in SIZES.items():
    for name, size in names.items():
        source = f'{WORK}/{scene}/shots/{name}.png'
        if not os.path.exists(source):
            print('not taken:', f'{scene}/{name}')
            continue
        picture = Image.open(source).convert('RGB')
        if picture.size != size:
            sys.exit(f'{source} is {picture.size}, not {size}')
        places = [f'{ROOT}/site/src/assets/{name}.png'] + ([f'{ROOT}/docs/screenshot.png'] if name == 'terminal' else [])
        for place in places:
            picture.save(place, optimize=True)
            print(os.path.relpath(place, ROOT), os.path.getsize(place) // 1024, 'KB')
        if name == 'board':
            # inside the window's border, which goes from 560,86 to the right edge and 608
            place, k = f'{ROOT}/site/public/assets/og.jpg', 4
            card = Image.open(place).convert('RGB')
            view = picture.resize((round(1200 * 521 / 620), 521), Image.LANCZOS).crop((0, 0, 639, 521))
            mask = Image.new('L', (639 * k, 521 * k), 0)
            ImageDraw.Draw(mask).rounded_rectangle((0, 0, 700 * k, 521 * k - 1), 13 * k, fill=255)
            card.paste(view, (561, 87), mask.resize((639, 521), Image.LANCZOS))
            card.save(place, quality=92, subsampling=0, optimize=True)
            print(os.path.relpath(place, ROOT), os.path.getsize(place) // 1024, 'KB')
