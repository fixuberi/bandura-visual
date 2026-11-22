"""Scoring for spike S3: predicted (string, onset) notes against the ground truth of chords.wav.

  .venv/Scripts/python.exe -I score.py truth/chords.truth.json out/<method>/chords.notes.json [--json out.json]

A hit = same string and |onset error| <= 50 ms (gate MR.1). One prediction can hit one truth note at most:
per string, the pairing is a minimum-cost bipartite matching (Hungarian on |dt|; pairs outside the tolerance are
forbidden) - a greedy nearest-first pairing can lose a hit when two notes of one string are close.
Predictions inside an `ignore` window of the truth count neither as hits nor as extra notes.

Three readings of the same predictions:
- strict      - truth `notes`: onsets = flux peaks, string <-> peak hand-assigned with evidence (ground_truth.py);
                the gate.
- bass-treble - truth `notes_asc`: same onset slots, strings bass -> treble inside each chord.
- nnls-order  - truth `notes_nnls`: string <-> peak from an NNLS fit of the spectral rise alone.
  The last two show how much a score depends on the order inside a chord, the least certain part of the truth.
- cluster   - the string must start somewhere inside its chord's cluster (first onset - 50 ms ... last + 50 ms):
              order inside a chord does not matter. Upper bound of what the gate can measure.
"""
import argparse
import json
import pathlib
import sys

import numpy as np
from scipy.optimize import linear_sum_assignment

TOL = 0.050


def _match_string(truth_windows, pred_times):
    """truth_windows: [(lo, hi, centre)], pred_times: [t] -> [(ti, pi, t - centre)]: maximum matching, min |dt|."""
    if not truth_windows or not pred_times:
        return []
    big = 1e6
    cost = np.full((len(truth_windows), len(pred_times)), big)
    for i, (lo, hi, c) in enumerate(truth_windows):
        for j, t in enumerate(pred_times):
            if lo - 1e-9 <= t <= hi + 1e-9:
                cost[i, j] = abs(t - c)
    r, c = linear_sum_assignment(cost)
    return [(i, j, pred_times[j] - truth_windows[i][2]) for i, j in zip(r, c) if cost[i, j] < big]


def in_ignore(t, ignore):
    return any(w['start'] <= t <= w['end'] for w in ignore)


def score(truth_notes, preds, ignore=(), tol=TOL, windows=None):
    """truth_notes: [{string, onset}], preds: [{string, onset}].
    windows: optional {truth index: (lo, hi)} replacing onset +- tol (the `cluster` reading).
    Returns dict(found, total, found_pct, extra, err_median_ms, err_p90_ms, bias_ms, misses, extras)."""
    preds = [p for p in preds if not in_ignore(p['onset'], ignore)]
    hits, errors, matched_pred = 0, [], set()
    miss = set(range(len(truth_notes)))
    for s in sorted({n['string'] for n in truth_notes} | {p['string'] for p in preds}):
        ti = [i for i, n in enumerate(truth_notes) if n['string'] == s]
        pi = [j for j, p in enumerate(preds) if p['string'] == s]
        tw = []
        for i in ti:
            c = truth_notes[i]['onset']
            lo, hi = windows[i] if windows else (c - tol, c + tol)
            tw.append((lo, hi, c))
        for a, b, d in _match_string(tw, [preds[j]['onset'] for j in pi]):
            hits += 1
            errors.append(1000 * d)
            matched_pred.add(pi[b])
            miss.discard(ti[a])
    extras = [preds[j] for j in range(len(preds)) if j not in matched_pred]
    total = len(truth_notes)
    abs_err = np.abs(errors) if errors else np.array([np.nan])
    return dict(found=hits, total=total, found_pct=round(100 * hits / total, 1) if total else 0.0,
                extra=len(extras), err_median_ms=round(float(np.median(abs_err)), 1),
                err_p90_ms=round(float(np.percentile(abs_err, 90)), 1),
                bias_ms=round(float(np.median(errors)), 1) if errors else None,
                misses=sorted([truth_notes[i] for i in miss], key=lambda n: n['onset']),
                extras=sorted(extras, key=lambda p: p['onset']))


def cluster_windows(truth, key='notes', tol=TOL):
    span = {}
    for n in truth[key]:
        lo, hi = span.get(n['cluster'], (n['onset'], n['onset']))
        span[n['cluster']] = (min(lo, n['onset']), max(hi, n['onset']))
    return {i: (span[n['cluster']][0] - tol, span[n['cluster']][1] + tol) for i, n in enumerate(truth[key])}


def all_readings(truth, preds):
    ig = truth.get('ignore', [])
    return {
        'strict': score(truth['notes'], preds, ig),
        'bass-treble': score(truth['notes_asc'], preds, ig),
        'nnls-order': score(truth['notes_nnls'], preds, ig),
        'cluster': score(truth['notes'], preds, ig, windows=cluster_windows(truth)),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('truth')
    ap.add_argument('pred')
    ap.add_argument('--json')
    ap.add_argument('--verbose', action='store_true')
    a = ap.parse_args()
    truth = json.loads(pathlib.Path(a.truth).read_text(encoding='utf-8'))
    pred = json.loads(pathlib.Path(a.pred).read_text(encoding='utf-8'))
    res = all_readings(truth, pred['notes'])
    for k, r in res.items():
        print(f"{k:<10} found {r['found']}/{r['total']} = {r['found_pct']}%  extra {r['extra']}  "
              f"|err| median {r['err_median_ms']} ms, p90 {r['err_p90_ms']} ms, bias {r['bias_ms']} ms")
    if a.verbose:
        print('misses (strict):', ' '.join(f"s{m['string']}@{m['onset']:.2f}" for m in res['strict']['misses']))
        print('extras (strict):', ' '.join(f"s{m['string']}@{m['onset']:.2f}" for m in res['strict']['extras']))
    if a.json:
        out = {k: {kk: vv for kk, vv in r.items() if kk not in ('misses', 'extras')} for k, r in res.items()}
        out['seconds'] = pred.get('seconds')
        out['audio_seconds'] = pred.get('audio_seconds')
        pathlib.Path(a.json).parent.mkdir(parents=True, exist_ok=True)
        pathlib.Path(a.json).write_text(json.dumps(out, indent=1), encoding='utf-8')


if __name__ == '__main__':
    sys.exit(main())
