"""Run homr (CPU) on masked pages, one page after another in one process.
Model load (ONNX session creation) is timed separately from inference.
Usage (homr venv): python -I scripts/run_homr.py inputs/masked out/homr [image stems, default p1..p7]"""
import json, os, shutil, sys, time, warnings
warnings.filterwarnings("ignore")
import onnxruntime as ort

acc = {"session_init": 0.0, "run": 0.0}
_init = ort.InferenceSession.__init__
def init(self, *a, **k):
    t = time.perf_counter(); _init(self, *a, **k); acc["session_init"] += time.perf_counter() - t
ort.InferenceSession.__init__ = init
for meth in ("run", "run_with_iobinding"):
    orig = getattr(ort.InferenceSession, meth)
    def wrap(self, *a, _o=orig, **k):
        t = time.perf_counter(); r = _o(self, *a, **k); acc["run"] += time.perf_counter() - t; return r
    setattr(ort.InferenceSession, meth, wrap)

from homr.main import main  # noqa: E402
import homr  # noqa: E402

src, out = sys.argv[1], sys.argv[2]
stems = sys.argv[3:] or [f"p{i}" for i in range(1, 8)]
os.makedirs(out, exist_ok=True)
res = {"engine": "homr", "version": "0.7.0", "device": "CPU (onnxruntime %s, %s)" % (ort.__version__, ort.get_available_providers()), "pages": []}
for p in stems:
    img = os.path.join(out, f"{p}.png")
    shutil.copy(os.path.join(src, f"{p}.png"), img)
    acc.update(session_init=0.0, run=0.0)
    sys.argv = ["homr", img]
    t0 = time.perf_counter(); ok = True
    try:
        main()
    except Exception as e:  # keep going on other pages
        ok = False; print("FAILED", p, repr(e), file=sys.stderr)
    wall = time.perf_counter() - t0
    res["pages"].append({"page": p, "ok": ok, "wall_s": round(wall, 1), "model_load_s": round(acc["session_init"], 1),
                         "onnx_run_s": round(acc["run"], 1), "wall_minus_load_s": round(wall - acc["session_init"], 1)})
    print(f"=== {p}: {res['pages'][-1]}", file=sys.stderr, flush=True)
    os.remove(img)
with open(os.path.join(out, "timing.json"), "w") as f:
    json.dump(res, f, indent=1)
