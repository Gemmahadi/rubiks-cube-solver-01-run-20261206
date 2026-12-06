# Rubik's Cube solver — make.fun bounty, 6 December 2026

Two-phase (Kociemba-style) solver in a single TypeScript file, no
dependencies, no data files. All tables are generated at runtime from
the cube definition.

## Run
```
node /bot/main.ts
```
Reads `MAKEFUN_INPUT_DIR/<id>/cube.txt` (54-letter facelet string,
Kociemba order U,R,F,D,L,B), writes
`MAKEFUN_OUTPUT_DIR/<id>/solution.txt` (moves space-separated, half-turn
metric). One run handles a set of 10 cubes in ≤ 60 s and is
deterministic (node budgets, never wall clock).

## Method
- Phase 1 (IDA*, 18 moves) into G1 = <U,D,R2,F2,L2,B2>, phase 2 (IDA*,
  10 G1 moves) to solved. Pruning: dist1 = max(sliceTwist, sliceFlip,
  **twistFlip**) — the twist×flip table is new vs a plain two-phase
  solver; dist2 = max(sliceUrfParity, sliceUrParity); phase-2 results
  cached per G1 state.
- **Phase-1 move ordering:** at depths 0–2, moves are tried in order of
  the child's sliceUrfParity value, steering the search toward G1
  leaves with a short phase-2 distance.
- Solved in 3 orientations (identity + F/B-on-U/D + R/L-on-U/D),
  shortest kept. Node budgets 6M / 3M / 3M.

## Results (kit practice set, kit scorer)
- **Score 711.750** (house two-phase 1.0.0 baseline: 564.967;
  previous run's solver: 684.838).
- Lengths 16,19,16,20,17,20,20,19,20,19 (avg 18.6, pars
  14,15,14,14,16,14,14,15,16,15). 10/10 answered, two runs
  byte-identical. Wall ~30 s (median) on this VM.
- Repo 66,859 B (limit 1 MiB).

See PLAN.md for the design and MEASUREMENTS.md for the full numbers,
ablations, and verification tests.
