"""Structural diff of two oemer MusicXML outputs (same engine, different runtime).
Not an accuracy measure: it only checks that browser == native.
Usage: python -I compare_xml.py <a.musicxml> <b.musicxml>"""
import sys
import difflib
import xml.etree.ElementTree as ET


def notes(path):
    seq = []
    for m in ET.parse(path).getroot().iter("measure"):
        for n in m.iter("note"):
            p = n.find("pitch")
            pitch = "rest" if p is None else p.findtext("step") + (p.findtext("alter") or "") + p.findtext("octave")
            seq.append(f"{m.get('number')}:{pitch}/{n.findtext('type')}{'+' if n.find('chord') is not None else ''}")
    return seq


a, b = notes(sys.argv[1]), notes(sys.argv[2])
sm = difflib.SequenceMatcher(a=a, b=b, autojunk=False)
print(f"notes: {len(a)} vs {len(b)}; identical={a == b}; similarity={sm.ratio():.3f}")
for op in [o for o in sm.get_opcodes() if o[0] != "equal"][:10]:
    print(op, a[op[1]:op[2]][:5], b[op[3]:op[4]][:5])
