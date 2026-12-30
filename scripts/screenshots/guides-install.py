# Puts the pictures guides.sh took in site/src/assets, each at the size it had there (needs Pillow).
#   python3 scripts/screenshots/guides-install.py <workdir> [repository]
import os, sys
from PIL import Image

WORK = os.path.realpath(sys.argv[1])
ROOT = os.path.realpath(sys.argv[2]) if len(sys.argv) > 2 else os.path.realpath(os.path.join(os.path.dirname(__file__), '..', '..'))
SCENES = {'work': ['partial', 'staged', 'conflicts', 'aiReview'], 'graph': ['tree', 'history'], 'undo': ['undo'], 'light': ['light'], 'pulls': ['review', 'since'], 'recover': ['recover']}
for scene, names in SCENES.items():
    for name in names:
        source, place = f'{WORK}/{scene}/shots/{name}.png', f'{ROOT}/site/src/assets/{name}.png'
        if not os.path.exists(source):
            print('not taken:', f'{scene}/{name}')
            continue
        picture, before = Image.open(source).convert('RGB'), Image.open(place).size
        if picture.size != before:
            sys.exit(f'{source} is {picture.size}, not {before}')
        picture.save(place, optimize=True)
        print(os.path.relpath(place, ROOT), os.path.getsize(place) // 1024, 'KB')
