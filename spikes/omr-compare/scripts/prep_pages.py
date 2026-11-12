"""Prepare engine inputs from the 1-bit book scans.

1. Detect staff lines (horizontal projection), group them into 5-line staves.
2. Assign staves to systems by the known page layout (page 1: first system is
   bandura only = 2 staves; every other system = voice + 2 bandura staves).
   The layout rule is checked against the detected staff count; a mismatch aborts.
3. White out each voice staff band: from the gap above it down to the gap above
   the bandura upper staff (minus a margin for ledger lines / hand marks).
4. Write regions to inputs/regions.json, masked pages as grayscale PNG
   (inputs/masked/pN.png, interline ~21 px) and small previews (inputs/preview/pN.png).

Usage: python -I scripts/prep_pages.py <scan_dir> <out_inputs_dir>
"""
import json
import os
import sys

import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
SRC_DPI = 1200  # PNG metadata; physical page ~6.2 x 9.3 in
TARGET_INTERLINE = 21.0  # px; Audiveris likes ~20, oemer/homr rescale by page size anyway
LEDGER_MARGIN = 3.0  # interlines kept above the bandura upper staff


def find_staves(ink: np.ndarray, x0: int, x1: int):
    """Staff lines in a vertical strip [x0, x1): narrow enough that page skew stays < line thickness."""
    w = x1 - x0
    rows = ink[:, x0:x1].sum(axis=1)
    cand = np.where(rows > 0.6 * w)[0]
    lines, start = [], None
    for i, y in enumerate(cand):
        if start is None:
            start = y
        if i == len(cand) - 1 or cand[i + 1] != y + 1:
            lines.append((start + y) / 2.0)
            start = None
    staves, i = [], 0
    while i + 4 < len(lines):
        grp = lines[i:i + 5]
        gaps = np.diff(grp)
        if gaps.max() < 1.3 * gaps.min():
            staves.append({"top": float(grp[0]), "bottom": float(grp[-1]), "interline": float(gaps.mean())})
            i += 5
        else:
            i += 1
    return staves, len(lines)


def layout(page: int, n: int):
    """Return list of systems as lists of staff indexes (voice first if present)."""
    systems, i = [], 0
    if page == 1:
        systems.append({"voice": None, "bandura": [0, 1]})
        i = 2
    while i + 2 < n:
        systems.append({"voice": i, "bandura": [i + 1, i + 2]})
        i += 3
    if i != n:
        raise SystemExit(f"page {page}: {n} staves do not fit the layout rule")
    return systems


def main(scan_dir: str, out_dir: str):
    os.makedirs(os.path.join(out_dir, "masked"), exist_ok=True)
    os.makedirs(os.path.join(out_dir, "preview"), exist_ok=True)
    regions = {"source_dpi": SRC_DPI, "target_interline": TARGET_INTERLINE, "ledger_margin_interlines": LEDGER_MARGIN, "pages": []}
    for p in range(1, 8):
        im = Image.open(os.path.join(scan_dir, f"супрун {p}.png")).convert("L")
        arr = np.array(im)
        ink = arr < 128
        w = ink.shape[1]
        for frac in (0.40, 0.30, 0.50, 0.60, 0.20):  # strip centre as fraction of width
            x0, x1 = int((frac - 0.06) * w), int((frac + 0.06) * w)
            staves, nlines = find_staves(ink, x0, x1)
            try:
                systems = layout(p, len(staves))
                break
            except SystemExit as e:
                print(f"  strip {frac}: {e}")
        else:
            raise SystemExit(f"page {p}: no strip fits the layout")
        masks = []
        for si, s in enumerate(systems):
            if s["voice"] is None:
                continue
            v = staves[s["voice"]]
            b = staves[s["bandura"][0]]
            il = v["interline"]
            prev_bottom = staves[s["voice"] - 1]["bottom"] if s["voice"] > 0 else 0.0
            y0 = int(max(0, (prev_bottom + v["top"]) / 2 if s["voice"] > 0 else v["top"] - 6 * il))
            y1 = int(b["top"] - LEDGER_MARGIN * b["interline"])
            masks.append({"system": si + 1, "y0": y0, "y1": y1})
            arr[y0:y1, :] = 255
        il_mean = float(np.mean([s["interline"] for s in staves]))
        scale = TARGET_INTERLINE / il_mean
        dpi = round(SRC_DPI * scale)
        small = Image.fromarray(arr).resize((round(arr.shape[1] * scale), round(arr.shape[0] * scale)), Image.LANCZOS)
        small.save(os.path.join(out_dir, "masked", f"p{p}.png"), dpi=(dpi, dpi))
        small.resize((small.width // 3, small.height // 3), Image.LANCZOS).save(os.path.join(out_dir, "preview", f"p{p}.png"))
        regions["pages"].append({
            "page": p, "size": [arr.shape[1], arr.shape[0]], "staff_lines": nlines,
            "staves": staves, "systems": systems, "voice_masks": masks,
            "interline_src": round(il_mean, 1), "scale": round(scale, 4), "dpi_out": dpi, "size_out": [small.width, small.height],
        })
        print(f"p{p}: {len(staves)} staves, {len(systems)} systems, interline {il_mean:.1f}px, out {small.size} @{dpi}dpi, masks {len(masks)}")
    with open(os.path.join(out_dir, "regions.json"), "w", encoding="utf-8") as f:
        json.dump(regions, f, indent=1, ensure_ascii=False)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
