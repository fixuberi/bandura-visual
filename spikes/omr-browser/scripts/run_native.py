"""Run oemer natively with per-stage timing. Usage: python -I run_native.py <img> <outdir>"""
import sys, time, os
import onnxruntime as rt
from oemer import ete
import oemer.inference as inf

timings = {}
_orig = ete.inference
def timed_inference(model_path, *a, **kw):
    t = time.perf_counter()
    r = _orig(model_path, *a, **kw)
    timings[os.path.basename(model_path)] = time.perf_counter() - t
    return r
ete.inference = timed_inference

img, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
print("onnxruntime", rt.__version__, rt.get_available_providers())
sys.argv = ["oemer", img, "-o", out, "--save-cache"]
t0 = time.perf_counter()
ete.main()
total = time.perf_counter() - t0
nn = sum(timings.values())
print("\n=== TIMING ===")
for k, v in timings.items():
    print(f"{k}: {v:.1f}s")
print(f"post-processing (non-NN): {total-nn:.1f}s")
print(f"TOTAL: {total:.1f}s")
