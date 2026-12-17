# BV-27 — scan panel: smooth follow during playback

Status: **done** · 2026-12-17 · branch `fix/bv-27-scan-scroll` (from `main`) · Linear BV-27 (bug)

## Problem

While a piece plays with «За грою» (Follow playback) on, the «Скан» panel jumps often. Cause, in `scan-viewer.ts` `frame()` → `scrollTo(ids[0], 'auto')` → `view/zoom.ts` `revealScroll`:

1. **Wrong anchor.** `soundingAt` returns ids by onset, so `ids[0]` is the *oldest* sounding note. A held note (voice, bass) keeps the anchor on itself while new notes move on. When it ends, the anchor jumps to the newest note.
2. **Both axes together.** When the box leaves the view on one axis, `revealScroll` re-centres on both. Zoomed in, a note leaving on the right also moves the view vertically to that single note: the voice staff or the bandura staves.
3. **Centred and instant.** The box goes to the centre, so it leaves the view again after half a screen; `'auto'` makes every move a jump.
4. Manual scrolling during playback is overridden on the next note.

## Decisions

| # | Question | Answer | Status |
|---|---|---|---|
| F1 | What the follow scroll tracks | The newest sounding notes: those with the latest onset (chord + voice together), as one union box. Held notes stay lit, they do not hold the scroll | ✅ user |
| F2 | Where to scroll when the anchor leaves the view | Per axis, only the axis it left. Vertical: anchor box centre at ⅓ of the height (box taller than the view: its top at the margin). Horizontal: anchor box left at ¼ of the width | ✅ user |
| F3 | Motion | `smooth` | ✅ user |
| F4 | Manual scroll during playback | Pause following for 3 s after wheel (incl. Ctrl + wheel zoom), pointer down in the panel (scrollbar drag, note click), scroll keys. Highlighting continues. After the pause the follow catches up with one smooth move | ✅ user |
| F5 | Roll → scan reveal (`link.focus`) | Unchanged: `revealScroll` stays, centred, used only by that one-off reveal | default |
| F6 | Smooth scroll in flight | Compute against the target being scrolled to (remember the last issued target until the scroll reaches it or the user takes over), so a frame mid-animation does not issue a new move | default |
| F7 | Critic pass | Skipped: a local fix in one component + two pure helpers | default |

## Design

- `model/scan-index.ts`: `leadingAt(t): string[]` — sounding notes with a box whose onset is the latest ≤ t (onsets within 1 ms count as one). Pure.
- New `view/follow.ts` (pure):
  - `unionBox(boxes: ScreenBox[]): ScreenBox`
  - `followScroll(box, view, margin = 24): { top?: number; left?: number } | null` — per axis per F2, clamped at 0; null if the box is inside the margins on both axes
  - `FollowPause` — `touch(nowMs)`, `paused(nowMs)`, 3000 ms
- `scan-viewer.ts` `frame()`: highlight as now (all sounding ids); scroll only if playing, not paused, and the leading ids changed → union of their screen boxes on the leading page → `followScroll` against the in-flight target (F6) → `scrollTo({..., behavior: 'smooth'})` with the untouched axis kept. Listeners on the scroller (`wheel`, `pointerdown`, `keydown`) call `pause.touch(performance.now())`. Header comment of the component and of `view/zoom.ts` updated.

## Steps

- [x] Plan + user answers (F1–F4) ✅
- [x] ✅ Chunk 1 — `leadingAt`, `view/follow.ts`, `frame()` + pause listeners; specs: leading group (held note excluded, same-onset chord + voice), `followScroll` per axis (only vertical / only horizontal / both / inside → null / clamp / tall box), `FollowPause` (angular-specialist, Sonnet): done — 508 specs green, build Initial total 610.41 kB, electron tsc clean
- [x] ✅ Review: tests, build, electron tsc
- [x] ✅ You: UI check — play a scan with «За грою», at «По ширині» and zoomed in: no back-and-forth, one smooth move per line / screen; scroll by hand → 3 s later it catches up; click on the roll still reveals the note
- [ ] Linear BV-27 Done, PR ← next

## Log

| Date | Event |
|---|---|
| 2026-12-17 | Cause found (oldest note as anchor, both axes re-centred, instant); F1–F4 answered by the user (recommended options); plan drafted |
| 2026-12-17 | Chunk 1 done: `leadingAt`, `view/follow.ts`, per-axis smooth follow with in-flight target (F6) and 3 s pause; 508 specs, build 610.41 kB, electron tsc clean |
| 2026-12-17 | UI check passed |
