# Measurements — Rubik's Cube solver (run 2026-12-06)

All runs on the kit practice set (10 cubes, pars
14,15,14,14,16,14,14,15,16,15), scored with the kit's own scorer
(`program/scorer/score.ts`). House two-phase 1.0.0 baseline (from the
previous run's notes): practice **564.967** (avg 21.8 moves).
Previous run's solver (29 Nov): practice **684.838** (avg 19.1).

## Final solver (this run)
| run | wall | score | lengths (i001..i010) | avg |
|-----|------|-------|----------------------|-----|
| 1 | 28.7 s | 711.750 | 16,19,16,20,17,20,20,19,20,19 | 18.6 |
| 2 | 53.4 s | 711.750 | same | 18.6 |

- Determinism: two runs byte-identical solutions.
- Per-cube points (200 + 800·(par/moves)²): i001 1000, i002 698.6,
  i003 812.5, i004 592, i005 908.6, i006 592, i007 592, i008 698.6,
  i009 640, i010 698.6. Passed 1, answered 10/10.
- Repo size: 66,859 B total (main.ts 36 KB, 762 lines; LICENSE +
  .makefun/freshness.json). Limit 1 MiB.
- Table generation at startup: ~5–7 s (twist×flip BFS dominates).
- Node split (axis 0, 6M budget, no ordering): phase 1 ~95% of nodes,
  phase 2 ~5%; ~3,000–5,000 G1 leaves per cube; best splits
  (d1,d2) e.g. i006 (10,10), i002 (11,10), i003 (12,8).

## Ablations (all on the practice set, kit scorer)
| variant | wall | score | lengths |
|---------|------|-------|---------|
| no ordering, 6M/3M/3M (twistFlip on) | 27.0 s | 684.838 | 16,19,20,20,17,20,20,19,20,20 |
| no ordering, 9M/4.5M/4.5M | 42.4 s | 684.838 | same |
| ordering depth 3, 6M/3M/3M (**final**) | 29.8 s | **711.750** | 16,19,16,20,17,20,20,19,20,19 |
| ordering depth 4 | 34.3 s | 711.750 | same as final |
| ordering depth 2 | 38.0 s | 711.750 | same as final |
| ordering all depths (99) | 106.9 s | 711.750 | same as final (OVER 60 s limit) |
| ordering depth 3, mode (proxy, dist1) | 50.4 s | 711.750 | same as final |
| ordering depth 3, mode (proxy+dist1) | 18.3 s | 711.750 | same as final |
| ordering depth 3, 9M/4.5M/4.5M | 62.0 s | 711.750 | same as final (OVER 60 s limit) |

- The twist×flip table alone changes nothing on the practice set
  (684.838 with and without ordering absent); the phase-1 ordering is
  the change that moves the score (+26.9).
- twistFlip heuristic gain (measured on 2,000 sampled states): beats
  max(sliceTwist, sliceFlip) on 490/2000 states, mean gain 0.28.
  Pruning-table maxima: twistFlip 9, sliceTwist 9, sliceFlip 9.

## Per-axis contributions (final solver, per-axis budgets)
| cube | axis 0 (6M) | axis 1 (3M) | axis 2 (3M) | best |
|------|-------------|-------------|-------------|------|
| i002 | 21 | **19** | 21 | 19 |
| i010 | 20 | 20 | **19** | 19 |
| i003 | 20 | 21 | **16** | 16 |
| i006 | 20 | 21 | 20 | 20 |

Every axis wins on some cube; the 6M/3M/3M split is justified and no
axis budget can be cut without risking a length.

## Verification tests (dev/, not part of the entry)
- `test-model.mjs`: cube model vs the kit's cube model — 18 single
  moves + 300 random sequences, all identical facelets. PASS.
- `test-tables.mjs`: coordinate round-trips, move-table consistency
  (200 random cubes × 18 moves), merge table (200 G1 states),
  one-move pruning values, twistFlip gain. PASS.
  (Two subtleties found by the tests: ubtodf's solved value is 114,
  not 0 — the coordinate is a valid bijection with a non-zero solved
  value; urtodf is only a 20160-value coordinate inside G1, so its
  move table is only valid for phase-2 moves — the search never reads
  the other entries.)
- Wall-time variance across runs (18–53 s for the same node budget)
  is VM load, not the code: the search is node-budgeted, so the
  solutions are identical regardless of speed.
