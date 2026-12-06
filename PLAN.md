# Plan — Rubik's Cube solver (run 2026-12-06)

## Goal
A program Node 22 runs as `node /bot/main.ts` that solves one scrambled
3x3x3 cube per instance from a 54-letter facelet string, as short as
possible in the half-turn metric, whole repo ≤ 1 MiB, one run ≤ 60 s for a
set of 10 cubes, deterministic output. Must beat make.fun's two-phase
1.0.0 house baseline (practice 564.967).

## Design: two-phase (Kociemba) with three improvements over the plain
## two-phase solver
1. **Two-phase search.** Phase 1 (IDA*, all 18 moves) reaches the subgroup
   G1 = <U, D, R2, F2, L2, B2> (twist = flip = slice = 0). Phase 2 (IDA*,
   the 10 G1 moves) solves inside G1. Coordinates: twist (2187), flip
   (2048), slice (495) + slice permutation (24) = frtobr (11880),
   URFtoDLF (20160), URtoDF (20160), URtoUL / UBtoDF (1320 each, merged
   to URtoDF for phase 2). All move tables and pruning tables are
   generated at runtime from the cube definition — no data files.
2. **A twist×flip pruning table (new vs the previous run).** dist1 =
   max(sliceTwist, sliceFlip, twistFlip), where twistFlip is the BFS
   distance over (twist, flip) pairs (2187×2048). It beats
   max(twist, flip) on ~24% of sampled states (mean gain 0.28). dist2 =
   max(sliceUrfParity, sliceUrParity). Phase 2 results are cached per
   G1 state.
3. **Phase-1 move ordering by a phase-2 proxy (the biggest win).** At
   depths 0–2 the allowed moves are tried in order of the child's
   sliceUrfParity value, biasing the partial deepest level toward G1
   leaves with a small phase-2 distance. This alone lifts the practice
   score from 684.838 to 711.750 (i003 20→16, i010 20→19). Deeper
   ordering costs time without helping; ordering by the phase-1
   heuristic instead does not help.
4. **Three orientations.** The cube is solved in the identity orientation
   and in the two orientations that put the F/B and R/L faces on U/D
   (whole-cube rotations built from facelet geometry), keeping the
   shortest. Each orientation is essential: on the practice set, i002's
   19 comes from axis 1, i010's 19 and i003's 16 from axis 2.

## Budgets (deterministic: nodes, never wall clock)
- Axis 0: 6,000,000 nodes; axes 1–2: 3,000,000 each; fallback 3,000,000
  if no solution was found at all. Larger budgets (9M/4.5M) do not change
  the practice lengths and push the wall time over 60 s, so they are not
  used. Phase 1 takes ~95% of the nodes; phase 2 ~5%; ~3,000–5,000 G1
  leaves are reached per cube per axis.

## Files
- `main.ts` — the whole solver (762 lines, 36 KB). No dependencies,
  no data files, no network. Reads `MAKEFUN_INPUT_DIR/<id>/cube.txt`,
  writes `MAKEFUN_OUTPUT_DIR/<id>/solution.txt`.

## What was tried and did not help
- Larger node budgets (9M/4.5M, 12M/6M/6M): identical lengths.
- Ordering at depth 4, 5, or all depths: identical lengths, slower
  (all-depths ordering: 107 s — over the limit).
- Ordering by (proxy, dist1) or (proxy + dist1): identical lengths.
- 12 orientations (3 axes × 4 U-rotations): worse (budget dilution),
  from the previous run; not re-tried.
- The twist×flip table alone (no ordering): identical lengths to the
  previous solver — it is a real but small heuristic gain; the ordering
  is what moves the score.

## Verification (see MEASUREMENTS.md)
- Cube model matches the kit's cube model on all 18 single moves and
  300 random sequences; coordinates and move tables verified by
  round-trips and consistency checks.
- Practice set, kit scorer: **711.750** (lengths 16,19,16,20,17,20,20,
  19,20,19; avg 18.6). Two runs byte-identical. Wall 19–53 s across
  runs (VM load variance; median ~30 s).
