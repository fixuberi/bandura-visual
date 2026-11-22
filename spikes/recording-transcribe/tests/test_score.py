"""Tests for score.py - run: .venv/Scripts/python.exe -I tests/test_score.py"""
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from score import score, cluster_windows, all_readings  # noqa: E402


def n(s, t, c=0):
    return {'string': s, 'onset': t, 'cluster': c}


class ScoreTest(unittest.TestCase):
    def test_identical_is_100(self):
        t = [n(1, 1.0), n(4, 1.1), n(6, 1.2)]
        r = score(t, t)
        self.assertEqual((r['found'], r['extra'], r['found_pct']), (3, 0, 100.0))

    def test_tolerance_is_50ms_inclusive(self):
        r = score([n(1, 1.0), n(2, 2.0)], [n(1, 1.049), n(2, 2.051)])
        self.assertEqual((r['found'], r['extra']), (1, 1))

    def test_wrong_string_is_miss_plus_extra(self):
        r = score([n(9, 1.0)], [n(10, 1.0)])
        self.assertEqual((r['found'], r['extra']), (0, 1))

    def test_one_prediction_hits_one_note(self):
        r = score([n(4, 1.00), n(4, 1.04)], [n(4, 1.02)])
        self.assertEqual((r['found'], r['extra']), (1, 0))
        r = score([n(4, 1.00)], [n(4, 1.00), n(4, 1.01)])
        self.assertEqual((r['found'], r['extra']), (1, 1))

    def test_matching_beats_greedy(self):
        # greedy nearest-first takes 1.06<->1.04 (20 ms) and leaves 1.00 vs 1.10 (100 ms); matching pairs both at 40 ms
        truth = [n(7, 1.00), n(7, 1.06)]
        pred = [n(7, 1.04), n(7, 1.10)]
        r = score(truth, pred)
        self.assertEqual(r['found'], 2)

    def test_ignore_windows_drop_predictions(self):
        r = score([n(1, 1.0)], [n(1, 1.0), n(5, 52.0)], ignore=[{'start': 51.5, 'end': 52.5}])
        self.assertEqual((r['found'], r['extra']), (1, 0))

    def test_errors_are_signed_ms(self):
        r = score([n(1, 1.0), n(2, 2.0), n(3, 3.0)], [n(1, 1.010), n(2, 1.990), n(3, 3.020)])
        self.assertAlmostEqual(r['err_median_ms'], 10.0, places=3)
        self.assertAlmostEqual(r['bias_ms'], 10.0, places=3)

    def test_cluster_reading_ignores_order_inside_chord(self):
        truth = {'notes': [n(1, 1.0, 0), n(4, 1.2, 0), n(6, 3.0, 1)],
                 'notes_asc': [n(1, 1.0, 0), n(4, 1.2, 0), n(6, 3.0, 1)],
                 'notes_nnls': [n(1, 1.0, 0), n(4, 1.2, 0), n(6, 3.0, 1)], 'ignore': []}
        pred = [n(4, 1.0), n(1, 1.2), n(6, 3.0)]  # 1 and 4 swapped in time
        res = all_readings(truth, pred)
        self.assertEqual(res['strict']['found'], 1)
        self.assertEqual(res['cluster']['found'], 3)
        w = cluster_windows(truth)
        self.assertAlmostEqual(w[0][0], 0.95)
        self.assertAlmostEqual(w[0][1], 1.25)

    def test_empty_predictions(self):
        r = score([n(1, 1.0)], [])
        self.assertEqual((r['found'], r['extra'], r['found_pct']), (0, 0, 0.0))


if __name__ == '__main__':
    unittest.main()
