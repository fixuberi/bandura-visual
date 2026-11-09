"""Compare original vs patched unet_big outputs. Usage: python -I compare_patch.py <orig> <patched>"""
import sys, numpy as np, onnxruntime as rt
print("ort", rt.__version__)
x = np.random.RandomState(0).randint(0, 255, (2, 256, 256, 3)).astype(np.uint8)
outs = []
for p in sys.argv[1:3]:
    try:
        s = rt.InferenceSession(p, providers=["CPUExecutionProvider"])
        outs.append(s.run(None, {"input": x})[0]); print("ok", p, outs[-1].shape)
    except Exception as e:
        print("FAIL", p, str(e)[:200]); outs.append(None)
if all(o is not None for o in outs):
    print("max abs diff:", float(np.abs(outs[0] - outs[1]).max()))
    print("argmax agreement:", float((outs[0].argmax(-1) == outs[1].argmax(-1)).mean()))
