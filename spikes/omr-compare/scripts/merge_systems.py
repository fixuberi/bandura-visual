"""Join per-system engine outputs p<P>s<S>.musicxml into one page file p<P>.musicxml:
the first measure of system S>1 gets <print new-system="yes"/>, other <print> elements are dropped,
so compare.py maps the page system by system.
Assumes one part per file (true for homr grand-staff output).
Usage: python -I scripts/merge_systems.py out/homr-sys"""
import os, re, sys
import xml.etree.ElementTree as ET

d = sys.argv[1]
files = {}
for fn in os.listdir(d):
    m = re.match(r"p(\d+)s(\d+)\.musicxml$", fn)
    if m:
        files.setdefault(int(m.group(1)), {})[int(m.group(2))] = fn
for page, systems in sorted(files.items()):
    trees = [ET.parse(os.path.join(d, systems[s])) for s in sorted(systems)]
    target = trees[0].getroot().find("part")
    measures = [list(t.getroot().find("part").findall("measure")) for t in trees]
    for m in measures[0]:
        target.remove(m)
    num = 0
    for k, ms in enumerate(measures):
        for i, m in enumerate(ms):
            num += 1
            m.set("number", str(num))
            for pr in m.findall("print"):
                m.remove(pr)
            if i == 0 and k > 0:
                m.insert(0, ET.Element("print", {"new-system": "yes"}))
            target.append(m)
    trees[0].write(os.path.join(d, f"p{page}.musicxml"), encoding="UTF-8", xml_declaration=True)
    print(page, sorted(systems), num, "measures")
