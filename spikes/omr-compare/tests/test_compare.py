"""Synthetic tests for compare.py. Run: python -I -m unittest discover -s tests -t ."""
import os
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import compare  # noqa: E402

HEAD = '<?xml version="1.0"?><score-partwise version="4.0"><part-list>{parts}</part-list>'


def n(step, octave, dur=1, alter=None, chord=False, staff=1, grace=False, tie=None, voice=1, rest=False):
    """One <note>; dur in divisions (divisions=2 -> 1 = eighth)."""
    x = "<note>" + ("<grace/>" if grace else "") + ("<chord/>" if chord else "")
    x += "<rest/>" if rest else f"<pitch><step>{step}</step>{f'<alter>{alter}</alter>' if alter is not None else ''}<octave>{octave}</octave></pitch>"
    x += "" if grace else f"<duration>{dur}</duration>"
    x += f'<tie type="{tie}"/>' if tie else ""
    return x + f"<voice>{voice}</voice><staff>{staff}</staff></note>"


def back(d):
    return f"<backup><duration>{d}</duration></backup>"


def measure(body, num=1, new_system=False, new_page=False, attrs=True, comment=None):
    pr = ""
    if new_system or new_page:
        pr = '<print' + (' new-system="yes"' if new_system else "") + (' new-page="yes"' if new_page else "") + "/>"
    at = "<attributes><divisions>2</divisions><key><fifths>-1</fifths></key><staves>2</staves></attributes>" if attrs else ""
    c = f"<!-- {comment} -->" if comment else ""
    return f'<measure number="{num}">{c}{pr}{at}{body}</measure>'


def score(measures, name="Bandura"):
    return HEAD.format(parts=f'<score-part id="P1"><part-name>{name}</part-name></score-part>') + \
        '<part id="P1">' + "".join(measures) + "</part></score-partwise>"


# system: treble C5 D5 (eighths) + E5; bass F3 half-note under first two, chord A3+C4 under E5
SYS_A = (n("C", 5) + n("D", 5) + n("E", 5, 2) + back(4) +
         n("F", 3, 2, staff=2) + n("A", 3, 2, staff=2) + n("C", 4, 2, staff=2, chord=True))
SYS_B = n("B", 4, 1, alter=-1) + n("A", 4) + n("G", 4, 2) + back(4) + n("D", 3, 4, staff=2)


class T(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()

    def tearDown(self):
        shutil.rmtree(self.d)

    def write(self, name, xml):
        p = os.path.join(self.d, name)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w", encoding="utf-8") as f:
            f.write(xml)
        return p

    def ref(self):
        return self.write("ref.musicxml", score([
            measure(SYS_A, 1, comment="page 1, system 1"),
            measure(SYS_B, 2, new_system=True, comment="page 1, system 2"),
            measure(SYS_A, 3, new_page=True, comment="page 2, system 1")]))

    def eng(self, page, systems_xml):
        ms = [measure(b, i + 1, new_system=i > 0) for i, b in enumerate(systems_xml)]
        self.write(f"eng/p{page}.musicxml", score(ms, name="Piano"))
        return os.path.join(self.d, "eng")

    def run_pages(self, eng_dir):
        ref = compare.load_source(self.ref(), ref=True)
        eng = compare.load_source(eng_dir)
        return {pg: compare.compare_page(ref[pg], eng.get(pg, [])) for pg in ref}

    def test_reference_structure(self):
        ref = compare.load_source(self.ref(), ref=True)
        self.assertEqual(sorted(ref), [1, 2])
        self.assertEqual([len(s) for s in ref[1]], [6, 4])
        gs = compare.groups(ref[1][0])
        # C5+F3 | D5 | E5+A3+C4
        self.assertEqual([sorted(g.elements()) for g in gs], [[53, 72], [74], [57, 60, 76]])
        self.assertEqual(compare.groups(ref[1][1])[0], {70: 1, 50: 1})  # Bb4 via <alter>

    def test_identical_is_100(self):
        self.eng(1, [SYS_A, SYS_B]); d = self.eng(2, [SYS_A])
        r = self.run_pages(d)
        for pg in (1, 2):
            self.assertEqual(r[pg]["mode"], "system")
            self.assertEqual(r[pg]["strict"], r[pg]["ref_notes"])
            self.assertEqual(r[pg]["extra"], 0)
        self.assertEqual(compare.summarize(r)["strict_pct"], 100.0)

    def test_one_wrong_pitch(self):
        bad = SYS_A.replace("<step>D</step>", "<step>E</step>", 1)
        d = self.eng(1, [bad, SYS_B])
        r = self.run_pages(d)[1]
        self.assertEqual(r["strict"], r["ref_notes"] - 1)
        self.assertEqual(r["extra"], 1)

    def test_swapped_order(self):
        swapped = n("D", 5) + n("C", 5) + n("E", 5, 2) + back(4) + \
            n("F", 3, 2, staff=2) + n("A", 3, 2, staff=2) + n("C", 4, 2, staff=2, chord=True)
        d = self.eng(1, [swapped, SYS_B])
        r = self.run_pages(d)[1]
        # C5+F3 | D5  vs  D5+F3 | C5 : an order-preserving one-to-one group match keeps 1 of these 3 notes
        self.assertEqual(r["strict"], r["ref_notes"] - 2)
        self.assertEqual(r["pitch_bag"], r["ref_notes"])  # all pitches present

    def test_extra_notes(self):
        more = SYS_A.replace(n("D", 5), n("D", 5) + n("G", 5, 0, grace=True))
        d = self.eng(1, [more, SYS_B])
        r = self.run_pages(d)[1]
        self.assertEqual(r["strict"], r["ref_notes"])
        self.assertEqual(r["extra"], 1)

    def test_page_mode_when_system_count_differs(self):
        # engine puts both systems into one measure/system: falls back to page alignment
        d = self.eng(1, [SYS_A + back(4) + "<forward><duration>4</duration></forward>" + SYS_B.replace(back(4), back(4))])
        r = self.run_pages(d)[1]
        self.assertEqual(r["mode"], "page")
        self.assertEqual(r["eng_notes"], r["ref_notes"])

    def test_staff_drift_strict_vs_per_staff(self):
        # bass shifted by an eighth (engine got a duration wrong): staves on their own are perfect
        drift = n("C", 5) + n("D", 5) + n("E", 5, 2) + back(4) + "<forward><duration>1</duration></forward>" + \
            n("F", 3, 2, staff=2) + n("A", 3, 2, staff=2) + n("C", 4, 2, staff=2, chord=True)
        d = self.eng(1, [drift, SYS_B])
        r = self.run_pages(d)[1]
        self.assertLess(r["strict"], r["ref_notes"])
        self.assertEqual(r["per_staff"], r["ref_notes"])

    def test_ties_grace_tuplets(self):
        tied = n("C", 5, 1, tie="start") + n("C", 5, 1, tie="stop")
        self.assertEqual(len(compare.load_source(self.write("t/p1.musicxml", score([measure(tied)])))[1][0]), 1)
        grace = n("A", 4, grace=True) + n("B", 4, grace=True) + n("C", 5, 2)
        gs = compare.groups(compare.load_source(self.write("g/p1.musicxml", score([measure(grace)])))[1][0])
        self.assertEqual([list(g) for g in gs], [[69], [71], [72]])  # graces keep their own onsets, before the main note
        trip = "".join(f'<note><pitch><step>{s}</step><octave>5</octave></pitch><type>eighth</type>'
                       f'<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification></note>'
                       for s in "CDE") + back(2) + n("F", 3, 2)
        # no <duration>: falls back to type + time-modification; bass F3 lines up with the first triplet note
        gs = compare.groups(compare.load_source(self.write("u/p1.musicxml", score([measure(trip)])))[1][0])
        self.assertEqual(gs[0], {72: 1, 53: 1})
        self.assertEqual(len(gs), 3)

    def test_multi_part_engine(self):
        # engine emits two single-staff parts instead of one grand staff
        x = HEAD.format(parts='<score-part id="P1"><part-name>A</part-name></score-part><score-part id="P2"><part-name>B</part-name></score-part>')
        at = "<attributes><divisions>2</divisions></attributes>"
        up = n("C", 5) + n("D", 5) + n("E", 5, 2)
        lo = n("F", 3, 2) + n("A", 3, 2) + n("C", 4, 2, chord=True)
        x += f'<part id="P1"><measure number="1">{at}{up}</measure><measure number="2"><print new-system="yes"/>{SYS_B.split(back(4))[0]}</measure></part>'
        x += f'<part id="P2"><measure number="1">{at}{lo}</measure><measure number="2">{n("D", 3, 4)}</measure></part></score-partwise>'
        self.write("m/p1.musicxml", x)
        r = self.run_pages(os.path.join(self.d, "m"))[1]
        self.assertEqual(r["strict"], r["ref_notes"])
        self.assertEqual(r["per_staff"], r["ref_notes"])

    def test_pair_single_staff_systems(self):
        # oemer-like: every staff of the grand staff comes out as its own single-staff system
        up_a, lo_a = SYS_A.split(back(4))
        up_b, lo_b = SYS_B.split(back(4))
        lo_a, lo_b = lo_a.replace("<staff>2</staff>", "<staff>1</staff>"), lo_b.replace("<staff>2</staff>", "<staff>1</staff>")
        d = self.eng(1, [up_a, lo_a, up_b, lo_b])
        ref = compare.load_source(self.ref(), ref=True)
        eng = compare.load_source(d)
        plain = compare.compare_page(ref[1], eng[1])
        paired = compare.compare_page(ref[1], eng[1], pair=True)
        self.assertEqual(plain["mode"], "page")
        self.assertLess(plain["strict"], plain["ref_notes"])
        self.assertEqual(paired["mode"], "system+paired")
        self.assertEqual(paired["strict"], paired["ref_notes"])
        self.assertEqual(paired["per_staff"], paired["ref_notes"])

    def test_missed_lower_staff_shows_in_coverage(self):
        d = self.eng(1, [SYS_A.split(back(4))[0], SYS_B.split(back(4))[0]])  # treble only
        r = self.run_pages(d)[1]
        self.assertEqual(r["by_ref_staff"][1], [6, 6])
        self.assertEqual(r["by_ref_staff"][2], [0, 4])


if __name__ == "__main__":
    unittest.main()
