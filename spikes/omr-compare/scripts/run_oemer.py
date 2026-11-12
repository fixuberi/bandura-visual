"""Run oemer 0.1.8 (CPU, patched unet_big ONNX from spikes/omr-browser) on one page, fresh process per page.
ONNX session creation (model load) is timed separately; NN time = time inside ete.inference minus load.
Usage (omr-browser/.venv): python -I scripts/run_oemer.py inputs/masked/p1.png out/oemer"""
import json, os, sys, time
import onnxruntime as rt

load = [0.0]
_init = rt.InferenceSession.__init__
def init(self, *a, **k):
    t = time.perf_counter(); _init(self, *a, **k); load[0] += time.perf_counter() - t
rt.InferenceSession.__init__ = init

from oemer import ete  # noqa: E402

nn = {}
_orig = ete.inference
def timed(model_path, *a, **kw):
    t = time.perf_counter(); r = _orig(model_path, *a, **kw)
    nn[os.path.basename(model_path)] = time.perf_counter() - t; return r
ete.inference = timed

img, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
page = int(os.path.basename(img)[1:].split(".")[0])
sys.argv = ["oemer", img, "-o", out, "--without-deskew"] if os.environ.get("OEMER_NO_DESKEW") else ["oemer", img, "-o", out]
t0 = time.perf_counter(); ok = True; err = None
try:
    ete.main()
except Exception as e:
    ok = False; err = repr(e)
    import traceback; traceback.print_exc()
wall = time.perf_counter() - t0
rec = {"page": page, "ok": ok, "error": err, "wall_s": round(wall, 1), "model_load_s": round(load[0], 1),
       "nn_s": {k: round(v, 1) for k, v in nn.items()}, "wall_minus_load_s": round(wall - load[0], 1),
       "device": f"CPU (onnxruntime {rt.__version__})"}
print("=== TIMING", json.dumps(rec))
with open(os.path.join(out, f"p{page}.timing.json"), "w") as f:
    json.dump(rec, f, indent=1)
