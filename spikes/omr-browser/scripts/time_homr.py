"""Run homr with per-model ONNX timing. Usage: python -I time_homr.py <img>"""
import sys, time, os, collections, warnings
warnings.filterwarnings("ignore")
import onnxruntime as ort
acc = collections.defaultdict(lambda: [0.0, 0])
_Init = ort.InferenceSession.__init__
def init(self, path, *a, **k):
    _Init(self, path, *a, **k); self._tag = os.path.basename(str(path))[:20]
ort.InferenceSession.__init__ = init
for meth in ("run", "run_with_iobinding"):
    orig = getattr(ort.InferenceSession, meth)
    def wrap(self, *a, _o=orig, **k):
        t = time.perf_counter(); r = _o(self, *a, **k)
        e = acc[getattr(self, "_tag", "?")]; e[0] += time.perf_counter() - t; e[1] += 1; return r
    setattr(ort.InferenceSession, meth, wrap)
from homr.main import main
sys.argv = ["homr", sys.argv[1]]
t0 = time.perf_counter(); main(); total = time.perf_counter() - t0
print("\n=== TIMING ===")
for k, (s, n) in acc.items(): print(f"{k}: {s:.2f}s in {n} calls")
print(f"TOTAL {total:.1f}s")
