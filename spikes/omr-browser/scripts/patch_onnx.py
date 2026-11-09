"""Rewrite ConvTranspose nodes with negative end-pads (oemer unet_big) into
pads=0 + output_padding, which yields the same output shape and values (the
extra row/col = bias only). Usage: python -I patch_onnx.py <in.onnx> <out.onnx>"""
import sys, onnx
from onnx import helper
m = onnx.load(sys.argv[1])
n_fixed = 0
for node in m.graph.node:
    if node.op_type != "ConvTranspose":
        continue
    attrs = {a.name: a for a in node.attribute}
    pads = list(attrs["pads"].ints) if "pads" in attrs else []
    if not any(p < 0 for p in pads):
        continue
    half = len(pads) // 2
    begin, end = pads[:half], pads[half:]
    assert all(p >= 0 for p in begin), pads
    out_pad = [max(0, -e) for e in end]
    new_end = [max(0, e) for e in end]
    keep = [a for a in node.attribute if a.name not in ("pads", "output_padding")]
    del node.attribute[:]
    node.attribute.extend(keep)
    node.attribute.append(helper.make_attribute("pads", begin + new_end))
    node.attribute.append(helper.make_attribute("output_padding", out_pad))
    n_fixed += 1
onnx.save(m, sys.argv[2])
print(f"patched {n_fixed} ConvTranspose nodes -> {sys.argv[2]}")
