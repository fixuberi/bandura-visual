"""oemer inside Pyodide. The two UNets run in onnxruntime-web (JS); this module
does oemer's own tiling/merge, then feeds the predictions to oemer.ete.extract
through its pickle-cache path, so the rest of oemer runs unchanged.

JS must expose `globalThis.runModel(key, Uint8Array, n) -> Promise<Float32Array>`.
"""
import os
import sys
import time
import types
import pickle
from argparse import Namespace

# oemer imports matplotlib only for debug plots: stub it (saves ~10 MB download).
_mpl = types.ModuleType("matplotlib")
_plt = types.ModuleType("matplotlib.pyplot")
_mpl.pyplot = _plt
sys.modules.setdefault("matplotlib", _mpl)
sys.modules.setdefault("matplotlib.pyplot", _plt)

import cv2
import numpy as np
from PIL import Image
import js
from pyodide.ffi import to_js

from oemer import ete, layers
from oemer.inference import resize_image

MODELS = {  # key -> (window, channels) from oemer checkpoints/*/metadata.pkl
    "unet_big": (256, 3),
    "seg_net": (288, 4),
}


def _tiles(image, win, step):
    for y in range(0, image.shape[0], step):
        if y + win > image.shape[0]:
            y = image.shape[0] - win
        for x in range(0, image.shape[1], step):
            if x + win > image.shape[1]:
                x = image.shape[1] - win
            yield y, x


async def infer(key, img_path, step_size=128, batch_size=16):
    """Same maths as oemer.inference.inference(), model call bridged to JS."""
    win, ch = MODELS[key]
    image_pil = Image.fromarray(cv2.imread(img_path)).convert("RGB")
    image = np.array(resize_image(image_pil))
    coords = list(_tiles(image, win, step_size))
    out = np.zeros(image.shape[:2] + (ch,), dtype=np.float32)
    mask = np.zeros(image.shape[:2] + (1,), dtype=np.float32)
    t_nn = 0.0
    for i in range(0, len(coords), batch_size):
        chunk = coords[i:i + batch_size]
        batch = np.ascontiguousarray(
            np.stack([image[y:y + win, x:x + win] for y, x in chunk]), dtype=np.uint8)
        t = time.perf_counter()
        res = await js.runModel(key, to_js(batch.ravel()), len(chunk))
        t_nn += time.perf_counter() - t
        pred = np.frombuffer(res.to_bytes(), dtype=np.float32).reshape(len(chunk), win, win, ch)
        for (y, x), hop in zip(chunk, pred):
            out[y:y + win, x:x + win] += hop
            mask[y:y + win, x:x + win] += 1
    out /= mask
    return np.argmax(out, axis=-1), {"tiles": len(coords), "image": list(image.shape[:2]), "nn_s": t_nn}


async def run(img_path, out_dir, without_deskew=False):
    os.makedirs(out_dir, exist_ok=True)
    stats = {}
    t0 = time.perf_counter()
    staff_symbols, stats["unet_big"] = await infer("unet_big", img_path)
    t1 = time.perf_counter()
    sep, stats["seg_net"] = await infer("seg_net", img_path)
    t2 = time.perf_counter()
    pred = {
        "staff": np.where(staff_symbols == 1, 1, 0),
        "symbols": np.where(staff_symbols == 2, 1, 0),
        "stems_rests": np.where(sep == 1, 1, 0),
        "note": np.where(sep == 2, 1, 0),
        "clefs_keys": np.where(sep == 3, 1, 0),
    }
    stem = os.path.splitext(img_path)[0]
    with open(stem + ".pkl", "wb") as f:  # oemer's own cache format
        pickle.dump(pred, f)
    ete.clear_data()
    args = Namespace(img_path=img_path, output_path=out_dir, use_tf=False,
                     save_cache=False, without_deskew=without_deskew)
    mxl_path = ete.extract(args)
    t3 = time.perf_counter()
    stats.update(stage1_s=t1 - t0, stage2_s=t2 - t1, postprocess_s=t3 - t2, total_s=t3 - t0)
    with open(mxl_path, encoding="utf-8") as f:
        xml = f.read()
    return {"stats": stats, "musicxml": xml}
