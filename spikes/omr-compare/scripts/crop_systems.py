"""Cut every bandura grand staff (system) out of the masked pages -> inputs/systems/p<P>s<S>.png.
Used for the "homr per system" variant: homr misses bass staves on full pages (see REPORT).
Usage: python -I scripts/crop_systems.py inputs"""
import json, os, sys
from PIL import Image

root = sys.argv[1]
reg = json.load(open(os.path.join(root, "regions.json"), encoding="utf-8"))
os.makedirs(os.path.join(root, "systems"), exist_ok=True)
for pg in reg["pages"]:
    im = Image.open(os.path.join(root, "masked", f"p{pg['page']}.png"))
    k, st = pg["scale"], pg["staves"]
    for si, sys_ in enumerate(pg["systems"], 1):
        up, lo = st[sys_["bandura"][0]], st[sys_["bandura"][1]]
        il = up["interline"]
        nxt = sys_["bandura"][1] + 1
        y0 = up["top"] - 4.5 * il
        y1 = min(lo["bottom"] + 5 * il, st[nxt]["top"] - 1.5 * il) if nxt < len(st) else lo["bottom"] + 5 * il
        box = (0, max(0, round(y0 * k)), im.width, min(im.height, round(y1 * k)))
        im.crop(box).save(os.path.join(root, "systems", f"p{pg['page']}s{si}.png"))
        print(pg["page"], si, box)
