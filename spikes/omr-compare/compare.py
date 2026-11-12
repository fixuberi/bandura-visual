"""M0.1: OMR output vs reference — notes with correct pitch AND onset order within the system.

How it works (one entry point, stdlib only):
  1. load_source(path) -> {page: [system, ...]}, system = list of Note(midi, onset_key, staff, grace)
       - a FILE is a multi-page score: <print new-page> / <print new-system> split it
         (reference: one measure per system; `<!-- page P, system S -->` comments are cross-checked);
       - a DIRECTORY holds one engine file per page: p<N>.musicxml | .xml | .mxl (new-page inside = new system).
     Onsets: per part, <duration>/<backup>/<forward> in quarters; <chord/> reuses the previous onset;
     measure start = previous start + longest part/voice in that measure (no barlines needed);
     grace notes keep their own onset just before the main note; tie continuations are dropped; rests ignored.
  2. groups(system) -> ordered list of chords (pitch multisets) — notes within 1/48 quarter merge.
  3. align(ref_groups, eng_groups): DP (LCS) over groups, a pair scores |pitch multiset intersection|.
     Each group matches at most one group, so a split chord or a staff that drifted in time loses notes.
  4. Mapping engine -> reference: per page; if both have the same number of systems — system by system
     ("system" mode), otherwise the page's systems are concatenated and aligned as one sequence ("page" mode).
     --pair: an engine that read each staff as its own system (2x the systems) gets them glued back into
     grand staves first ("+paired"); this is a post-processing step the app could do, reported separately.

Metrics per page / system (accuracy = matched reference notes / reference notes):
  strict    both staves merged into one onset sequence  <- gate Q-C
  per_staff each staff aligned on its own (cross-staff timing ignored; diagnostic)
  pitch_bag order ignored, multiset of pitches per mapped unit (upper bound; diagnostic)
  extra     engine notes not matched under `strict`
  ref-staff cover  each reference staff aligned against all engine staves (shows a staff the engine missed)

Usage:
  python -I compare.py score --ref REF.musicxml --engine out/homr [--pages 1-3] [--json out.json]
  python -I compare.py agree out/homr out/oemer [--pages 1-7]      # engine vs engine, NOT accuracy
  python -I compare.py stats out/homr [--pages 1-7]                # what an engine output contains
"""
from __future__ import annotations

import argparse
import io
import json
import os
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from collections import Counter, namedtuple
from fractions import Fraction

Note = namedtuple("Note", "midi onset staff grace")  # onset = (Fraction, grace_rank, grace_index)
STEP = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
TYPE_Q = {"maxima": 32, "long": 16, "breve": 8, "whole": 4, "half": 2, "quarter": 1, "eighth": Fraction(1, 2),
          "16th": Fraction(1, 4), "32nd": Fraction(1, 8), "64th": Fraction(1, 16), "128th": Fraction(1, 32)}
MERGE_TOL = Fraction(1, 48)
PAGE_FILE = re.compile(r"^p(\d+)\.(musicxml|xml|mxl)$", re.I)
SYS_COMMENT = re.compile(r"page\s*(\d+)\s*,\s*system\s*(\d+)", re.I)


# ---------- 1. loading ----------

def read_xml(path: str) -> ET.Element:
    if path.lower().endswith(".mxl"):
        with zipfile.ZipFile(path) as z:
            names = [n for n in z.namelist() if not n.startswith("META-INF") and n.lower().endswith((".xml", ".musicxml"))]
            try:
                root = ET.fromstring(z.read("META-INF/container.xml"))
                rf = root.find(".//{*}rootfile") or root.find(".//rootfile")
                names = [rf.get("full-path")] if rf is not None else names
            except KeyError:
                pass
            data = z.read(names[0])
    else:
        with open(path, "rb") as f:
            data = f.read()
    parser = ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))
    parser.feed(data)
    return parser.close()


def note_quarters(n: ET.Element, divisions: int) -> Fraction:
    d = n.findtext("duration")
    if d is not None:
        return Fraction(int(float(d)), divisions)
    t = TYPE_Q.get((n.findtext("type") or "").strip())
    if t is None:
        return Fraction(0)
    q = Fraction(t)
    dots = len(n.findall("dot"))
    q = q * (2 - Fraction(1, 2 ** dots))
    tm = n.find("time-modification")
    if tm is not None:
        q = q * int(tm.findtext("normal-notes") or 1) / int(tm.findtext("actual-notes") or 1)
    return q


def midi_of(p: ET.Element) -> int:
    alter = p.findtext("alter")
    return 12 * (int(p.findtext("octave")) + 1) + STEP[p.findtext("step").strip()] + round(float(alter or 0))


def is_tie_continuation(n: ET.Element) -> bool:
    types = {t.get("type") for t in n.findall("tie")} | {t.get("type") for t in n.findall("notations/tied")}
    return "stop" in types


def measure_boundaries(parts: list[ET.Element], multi_page: bool):
    """Measure index -> (page, system). <print new-page|new-system> in any part advances the counter;
    a `<!-- page P, system S -->` comment inside or right before a measure sets it explicitly."""
    n = max(len(p.findall("measure")) for p in parts)
    flags = [[False, False, None] for _ in range(n)]  # new_page, new_system, comment (page, system)
    for p in parts:
        idx, pending = -1, None
        for el in p:
            if el.tag is ET.Comment:
                m = SYS_COMMENT.search(el.text or "")
                pending = tuple(int(x) for x in m.groups()) if m else pending
                continue
            if el.tag != "measure":
                continue
            idx += 1
            for c in el:
                if c.tag is ET.Comment and SYS_COMMENT.search(c.text or ""):
                    pending = tuple(int(x) for x in SYS_COMMENT.search(c.text).groups())
                elif c.tag == "print":
                    flags[idx][0] |= c.get("new-page") == "yes"
                    flags[idx][1] |= c.get("new-system") == "yes"
            if pending and flags[idx][2] is None:
                flags[idx][2] = pending
            pending = None
    page, system, out = 1, 1, []
    for i, (new_page, new_sys, comment) in enumerate(flags):
        if i > 0 and new_page and multi_page:
            page, system = page + 1, 1
        elif i > 0 and (new_sys or new_page):
            system += 1
        if comment and multi_page:
            if comment != (page, system):
                print(f"warning: measure {i + 1}: <print> gives page/system {(page, system)}, comment {comment}; using comment", file=sys.stderr)
            page, system = comment
        out.append((page, system))
    return out


def parse_score(root: ET.Element, part_filter=None, multi_page=True):
    """-> {page: {system: [Note]}}"""
    parts = root.findall("part")
    names = {sp.get("id"): (sp.findtext("part-name") or "") for sp in root.iter("score-part")}
    if part_filter:
        parts = [p for p in parts if part_filter(p.get("id"), names.get(p.get("id"), ""), p)] or parts
    where = measure_boundaries(parts, multi_page)
    # measure lengths: longest position reached in any part/voice
    n = len(where)
    lengths = [Fraction(0)] * n
    per_part_notes = []
    staff_base = 0
    for part in parts:
        divisions = 1
        notes = []  # (measure_idx, pos, rank, gidx, midi, staff)
        max_staff = 1
        for mi, m in enumerate(part.findall("measure")):
            pos = Fraction(0); hi = Fraction(0); last_onset = None; grace_run = 0
            for el in m:
                if el.tag == "attributes":
                    d = el.findtext("divisions")
                    if d:
                        divisions = int(float(d))
                    st = el.findtext("staves")
                    if st:
                        max_staff = max(max_staff, int(st))
                elif el.tag == "backup":
                    pos -= Fraction(int(float(el.findtext("duration"))), divisions)
                elif el.tag == "forward":
                    pos += Fraction(int(float(el.findtext("duration"))), divisions)
                    hi = max(hi, pos)
                elif el.tag == "note":
                    staff = int(el.findtext("staff") or 1)
                    max_staff = max(max_staff, staff)
                    grace = el.find("grace") is not None
                    chord = el.find("chord") is not None
                    if chord and last_onset is not None:
                        onset = last_onset
                    elif grace:
                        grace_run += 1
                        onset = (pos, 0, grace_run)
                    else:
                        onset = (pos, 1, 0)
                        grace_run = 0
                    if not grace and not chord:
                        dur = note_quarters(el, divisions)
                        start = pos
                        pos += dur
                        hi = max(hi, pos)
                        onset = (start, 1, 0)
                    last_onset = onset
                    p = el.find("pitch")
                    if p is None or el.find("rest") is not None or is_tie_continuation(el):
                        continue
                    notes.append((mi, onset, midi_of(p), staff_base + staff, grace))
            if mi < n:
                lengths[mi] = max(lengths[mi], hi)
        staff_base += max_staff
        per_part_notes.append(notes)
    starts, acc = [], Fraction(0)
    for i in range(n):
        if i > 0 and where[i] != where[i - 1]:
            acc = Fraction(0)  # onsets restart per system
        starts.append(acc)
        acc += lengths[i]
    out: dict[int, dict[int, list[Note]]] = {}
    for notes in per_part_notes:
        for mi, (pos, rank, gi), midi, staff, grace in notes:
            if mi >= n:
                continue
            page, system = where[mi]
            out.setdefault(page, {}).setdefault(system, []).append(Note(midi, (starts[mi] + pos, rank, gi), staff, grace))
    for page in {pg for pg, _ in where}:
        for system in {s for pg, s in where if pg == page}:
            out.setdefault(page, {}).setdefault(system, [])
    return out


def bandura_filter(pid, name, part):
    return bool(re.search(r"бандур|bandura", name, re.I))


def load_source(path: str, pages=None, ref=False):
    """-> {page: [ [Note...] per system in order ]}"""
    res = {}
    if os.path.isdir(path):
        for fn in sorted(os.listdir(path)):
            m = PAGE_FILE.match(fn)
            if not m:
                continue
            pg = int(m.group(1))
            if pages and pg not in pages:
                continue
            sc = parse_score(read_xml(os.path.join(path, fn)), multi_page=False)
            systems = []
            for p in sorted(sc):
                systems += [sc[p][s] for s in sorted(sc[p])]
            res[pg] = systems
    else:
        sc = parse_score(read_xml(path), bandura_filter if ref else None, multi_page=True)
        for pg in sorted(sc):
            if pages and pg not in pages:
                continue
            res[pg] = [sc[pg][s] for s in sorted(sc[pg])]
    return res


# ---------- 2. onset groups ----------

def groups(notes, staff=None):
    ns = sorted((n for n in notes if staff is None or n.staff == staff), key=lambda n: n.onset)
    out, last = [], None
    for n in ns:
        if last is not None and n.onset[1:] == last[1:] and n.onset[0] - last[0] < MERGE_TOL:
            out[-1][n.midi] += 1
        else:
            out.append(Counter({n.midi: 1}))
            last = n.onset
    return out


# ---------- 3. alignment ----------

def align(a, b) -> int:
    """Max total multiset overlap of an order-preserving one-to-one group matching."""
    if not a or not b:
        return 0
    prev = [0] * (len(b) + 1)
    for ga in a:
        cur = [0] * (len(b) + 1)
        for j, gb in enumerate(b, 1):
            s = sum((ga & gb).values())
            cur[j] = max(prev[j], cur[j - 1], prev[j - 1] + s if s else 0)
        prev = cur
    return prev[-1]


def total(gs):
    return sum(sum(g.values()) for g in gs)


def staves_of(systems):
    return sorted({n.staff for s in systems for n in s})


def pair_staves(ref_systems, eng_systems):
    """Engine read each staff of a grand staff as its own system (oemer does): if it has exactly twice as many
    systems as the reference, glue systems 2k-1 / 2k into one system as upper / lower staff (both start at 0)."""
    if len(eng_systems) != 2 * len(ref_systems):
        return eng_systems, False
    return [[n._replace(staff=1) for n in eng_systems[2 * k]] + [n._replace(staff=2) for n in eng_systems[2 * k + 1]]
            for k in range(len(ref_systems))], True


def compare_page(ref_systems, eng_systems, pair=False):
    """-> dict with strict/per_staff/pitch_bag counts and per-system breakdown."""
    paired = False
    if pair:
        eng_systems, paired = pair_staves(ref_systems, eng_systems)
    mode = "system" if len(ref_systems) == len(eng_systems) else "page"
    units = list(zip(ref_systems, eng_systems)) if mode == "system" else [
        ([n for s in ref_systems for n in s], _concat(eng_systems))]
    ref_staves, eng_staves = staves_of(ref_systems), staves_of(eng_systems)
    r = {"mode": mode + ("+paired" if paired else ""), "ref_systems": len(ref_systems), "eng_systems": len(eng_systems),
         "ref_notes": sum(len(s) for s in ref_systems), "eng_notes": sum(len(s) for s in eng_systems),
         "strict": 0, "per_staff": 0 if len(ref_staves) == len(eng_staves) else None, "pitch_bag": 0, "systems": [],
         "by_ref_staff": {st: [0, sum(1 for x in ref_systems for n in x if n.staff == st)] for st in ref_staves}}
    for ref, eng in units:
        m = align(groups(ref), groups(eng))
        r["strict"] += m
        r["pitch_bag"] += sum((Counter(n.midi for n in ref) & Counter(n.midi for n in eng)).values())
        for st in ref_staves:  # coverage of each reference staff, engine staves merged (catches a missed staff)
            r["by_ref_staff"][st][0] += align(groups(ref, st), groups(eng))
        if r["per_staff"] is not None:
            r["per_staff"] += sum(align(groups(ref, rs), groups(eng, es)) for rs, es in zip(ref_staves, eng_staves))
        if mode == "system":
            r["systems"].append({"ref": len(ref), "eng": len(eng), "matched": m, "acc": _pct(m, len(ref))})
    if mode == "page":  # attribute matches to reference systems: align each ref system against the whole engine page
        eng_g = groups(_concat(eng_systems))
        r["systems"] = [{"ref": len(s), "matched_vs_page": align(groups(s), eng_g), "acc": _pct(align(groups(s), eng_g), len(s))} for s in ref_systems]
    r["extra"] = r["eng_notes"] - r["strict"]
    return r


def _concat(systems):
    """Concatenate systems into one timeline: system k is shifted after system k-1."""
    out, shift = [], Fraction(0)
    for s in systems:
        end = max((n.onset[0] for n in s), default=Fraction(0))
        out += [n._replace(onset=(n.onset[0] + shift,) + n.onset[1:]) for n in s]
        shift += end + 1000
    return out


def _pct(a, b):
    return round(100.0 * a / b, 1) if b else None


def summarize(per_page):
    keys = ("ref_notes", "eng_notes", "strict", "pitch_bag", "extra")
    tot = {k: sum(p[k] for p in per_page.values()) for k in keys}
    ps = [p["per_staff"] for p in per_page.values()]
    tot["per_staff"] = None if any(x is None for x in ps) else sum(ps)
    tot["by_ref_staff"] = {}
    for p in per_page.values():
        for st, (m, n) in p["by_ref_staff"].items():
            a = tot["by_ref_staff"].setdefault(st, [0, 0]); a[0] += m; a[1] += n
    tot["by_ref_staff_pct"] = {st: _pct(m, n) for st, (m, n) in tot["by_ref_staff"].items()}
    for k in ("strict", "per_staff", "pitch_bag"):
        tot[k + "_pct"] = _pct(tot[k], tot["ref_notes"]) if tot[k] is not None else None
    return tot


# ---------- CLI ----------

def parse_pages(s):
    if not s:
        return None
    out = set()
    for part in s.split(","):
        a, _, b = part.partition("-")
        out |= set(range(int(a), int(b or a) + 1))
    return out


def print_table(title, per_page, tot, ref_label="ref"):
    print(f"\n{title}")
    print(f"{'page':>4} {'mode':>6} {'sys r/e':>8} {ref_label + ' notes':>10} {'eng notes':>9} {'strict%':>8} {'staff%':>7} {'pitch%':>7} {'extra':>6}  ref-staff cover%")
    for pg, r in sorted(per_page.items()):
        ps = _pct(r["per_staff"], r["ref_notes"]) if r["per_staff"] is not None else "n/a"
        print(f"{pg:>4} {r['mode']:>6} {str(r['ref_systems']) + '/' + str(r['eng_systems']):>8} {r['ref_notes']:>10} {r['eng_notes']:>9} "
              f"{_pct(r['strict'], r['ref_notes']) or 0:>8} {ps:>7} {_pct(r['pitch_bag'], r['ref_notes']) or 0:>7} {r['extra']:>6}  "
              + "/".join(str(_pct(m, n)) for m, n in r["by_ref_staff"].values()))
        if r["mode"].startswith("system"):
            print("      systems strict%: " + ", ".join(str(s["acc"]) for s in r["systems"]))
    print(f" all {'':>6} {'':>8} {tot['ref_notes']:>10} {tot['eng_notes']:>9} {tot['strict_pct'] or 0:>8} "
          f"{tot['per_staff_pct'] if tot['per_staff_pct'] is not None else 'n/a':>7} {tot['pitch_bag_pct'] or 0:>7} {tot['extra']:>6}  "
          + "/".join(str(v) for v in tot["by_ref_staff_pct"].values()))


def cmd_score(args):
    pages = parse_pages(args.pages)
    ref = load_source(args.ref, pages, ref=True)
    eng = load_source(args.engine, pages)
    per_page = {pg: compare_page(ref[pg], eng.get(pg, []), args.pair) for pg in sorted(ref)}
    tot = summarize(per_page)
    label = args.label or "ACCURACY vs reference"
    print_table(f"{label}: {args.engine} vs {args.ref}", per_page, tot)
    if args.json:
        with open(args.json, "w", encoding="utf-8") as f:
            json.dump({"label": label, "ref": args.ref, "engine": args.engine, "pages": per_page, "total": tot}, f, indent=1, default=str)


def cmd_agree(args):
    pages = parse_pages(args.pages)
    a, b = load_source(args.a, pages), load_source(args.b, pages)
    per_page = {pg: compare_page(a[pg], b[pg], args.pair) for pg in sorted(set(a) & set(b))}
    tot = summarize(per_page)
    dice = _pct(2 * tot["strict"], tot["ref_notes"] + tot["eng_notes"])
    print_table(f"AGREEMENT (NOT accuracy): {args.a} as 'ref' vs {args.b}", per_page, tot, ref_label="A")
    print(f"Dice agreement (strict) = 2*matched/(A+B) = {dice}%")
    if args.json:
        with open(args.json, "w", encoding="utf-8") as f:
            json.dump({"label": "agreement, NOT accuracy", "a": args.a, "b": args.b, "pages": per_page, "total": tot, "dice_pct": dice}, f, indent=1, default=str)


def cmd_stats(args):
    pages = parse_pages(args.pages)
    rows = {}
    for fn in sorted(os.listdir(args.dir)):
        m = PAGE_FILE.match(fn)
        if not m or (pages and int(m.group(1)) not in pages):
            continue
        root = read_xml(os.path.join(args.dir, fn))
        notes = [n for n in root.iter("note") if n.find("pitch") is not None]
        words = [w.text.strip() for w in root.iter("words") if w.text and w.text.strip()]
        sys_n = sum(1 for p in (root.find("part").iter("print") if root.find("part") is not None else []) if p.get("new-system") == "yes" or p.get("new-page") == "yes")
        staves = max([int(s.text) for s in root.iter("staves")] or [1])
        rows[int(m.group(1))] = {
            "parts": len(root.findall("part")), "staves_per_part": staves, "measures": len(root.find("part").findall("measure")) if root.find("part") is not None else 0,
            "systems": sys_n + 1, "notes": len(notes), "chord_notes": sum(n.find("chord") is not None for n in notes),
            "grace": sum(n.find("grace") is not None for n in notes), "tuplet_notes": sum(n.find("time-modification") is not None for n in notes),
            "rests": sum(1 for n in root.iter("note") if n.find("rest") is not None), "words": words[:12],
            "key_fifths": sorted({k.text for k in root.iter("fifths")}),
        }
    for pg, r in sorted(rows.items()):
        print(pg, json.dumps(r, ensure_ascii=False))
    if args.json:
        with open(args.json, "w", encoding="utf-8") as f:
            json.dump(rows, f, indent=1, ensure_ascii=False)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("score"); s.add_argument("--ref", required=True); s.add_argument("--engine", required=True)
    s.add_argument("--pages"); s.add_argument("--json"); s.add_argument("--label")
    s.add_argument("--pair", action="store_true", help="glue single-staff systems pairwise into grand staves (see pair_staves)")
    s.set_defaults(fn=cmd_score)
    g = sub.add_parser("agree"); g.add_argument("a"); g.add_argument("b"); g.add_argument("--pages"); g.add_argument("--json")
    g.add_argument("--pair", action="store_true", help="apply pair_staves to B"); g.set_defaults(fn=cmd_agree)
    t = sub.add_parser("stats"); t.add_argument("dir"); t.add_argument("--pages"); t.add_argument("--json"); t.set_defaults(fn=cmd_stats)
    args = ap.parse_args(argv)
    args.fn(args)


if __name__ == "__main__":
    main()
