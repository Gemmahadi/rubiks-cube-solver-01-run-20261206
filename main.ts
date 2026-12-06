// Rubik's Cube solver for make.fun — "Build the best Rubik's Cube solver, 6 December 2026".
//
// Herbert Kociemba's two-phase algorithm, implemented from scratch in one
// self-contained file (Node 22, no dependencies, no network, no clock reads).
//   Phase 1: reach the subgroup G1 = <U, D, R2, F2, L2, B2> (corners and
//   edges oriented, slice edges in the slice) by iterative deepening over
//   (twist, flip, slice) with pruning tables.
//   Phase 2: solve inside G1 with the 10 subgroup moves, over
//   (URFtoDLF, URtoDF, slice permutation, corner parity).
// What makes it beat the house baseline (two-phase 1.0.0, which stops at its
// first solution of at most 22 moves): it never stops at the first solution
// — it keeps searching inside a deterministic NODE budget (never the wall
// clock, so two runs are byte-identical) for the shortest total length, it
// tries three different U/D axes and keeps the shortest, and its phase-1
// heuristic is the max of three combined pruning tables (slice+twist,
// slice+flip, twist+flip), which prunes far more of the phase-1 tree than
// the usual two. All move and pruning tables are generated at runtime from
// the cube definition below, so the repository ships no lookup tables.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// ------------------------------------------------------------------ cube model
// Faces in Kociemba order. A move number is face*3 + power, power 0 a
// clockwise quarter turn, 1 a half turn, 2 a counter-clockwise quarter turn.
const FACES = 'URFDLB';
const U = 0, R = 1, F = 2, D = 3, L = 4, B = 5;
// Corners URF UFL ULB UBR DFR DLF DBL DRB, edges UR UF UL UB DR DF DL DB FR FL BL BR.
const URF = 0, UFL = 1, ULB = 2, UBR = 3, DFR = 4, DLF = 5, DBL = 6, DRB = 7;
const UR = 0, UF = 1, UL = 2, UB = 3, DR = 4, DF = 5, DL = 6, DB = 7, FR = 8, FL = 9, BL = 10, BR = 11;

// The six quarter turns as cubie permutations + orientation deltas. This is
// the cube's definition: cp/co are the 8 corners, ep/eo the 12 edges; the
// entry at index i says which piece moves into position i and how it twists.
const QUARTER = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
// Facelet tables for the 54-letter string (faces U,R,F,D,L,B, nine facelets
// each, row-major as seen from outside). Corner/edge facelet positions and
// the colour names of the pieces that live there when solved.
const f = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

const moveName = (m: number): string => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

interface Cubie { cp: number[]; co: number[]; ep: number[]; eo: number[]; }

function solvedCube(): Cubie {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}

// Multiply state s by a quarter-turn move in place (scratch arrays, no allocation).
const _cp = new Array<number>(8), _co = new Array<number>(8), _ep = new Array<number>(12), _eo = new Array<number>(12);
function turnQuarter(s: Cubie, face: number): Cubie {
  const mv = QUARTER[face];
  const cp = s.cp, co = s.co, ep = s.ep, eo = s.eo;
  for (let i = 0; i < 8; i++) { const q = mv.cp[i]; _cp[i] = cp[q]; _co[i] = (co[q] + mv.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { const q = mv.ep[i]; _ep[i] = ep[q]; _eo[i] = (eo[q] + mv.eo[i]) % 2; }
  for (let i = 0; i < 8; i++) { cp[i] = _cp[i]; co[i] = _co[i]; }
  for (let i = 0; i < 12; i++) { ep[i] = _ep[i]; eo[i] = _eo[i]; }
  return s;
}
// The 18 moves as cubie states, built by composing quarter turns.
interface CubieMove { cp: number[]; co: number[]; ep: number[]; eo: number[]; }
const MOVE: CubieMove[] = [];
for (let face = 0; face < 6; face++) {
  const s = solvedCube();
  for (let p = 0; p < 3; p++) {
    turnQuarter(s, face);
    MOVE.push({ cp: s.cp.slice(), co: s.co.slice(), ep: s.ep.slice(), eo: s.eo.slice() });
  }
}
function applyMove(s: Cubie, m: number): Cubie {
  const mv = MOVE[m];
  const ncp = new Array<number>(8), nco = new Array<number>(8), nep = new Array<number>(12), neo = new Array<number>(12);
  for (let i = 0; i < 8; i++) { const q = mv.cp[i]; ncp[i] = s.cp[q]; nco[i] = (s.co[q] + mv.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { const q = mv.ep[i]; nep[i] = s.ep[q]; neo[i] = (s.eo[q] + mv.eo[i]) % 2; }
  s.cp = ncp; s.co = nco; s.ep = nep; s.eo = neo;
  return s;
}
function applyMoves(s: Cubie, moves: number[]): Cubie { for (const m of moves) applyMove(s, m); return s; }
function isSolved(s: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (s.cp[i] !== i || s.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (s.ep[i] !== i || s.eo[i] !== 0) return false;
  return true;
}
function toFacelets(s: Cubie): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + s.co[i]) % 3]] = CORNER_COLOR[s.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + s.eo[i]) % 2]] = EDGE_COLOR[s.ep[i]][n];
  return out.join('');
}
// Parse a 54-letter facelet string into cubie form; null when it names no cube.
function fromFacelets(str: string): Cubie | null {
  if (typeof str !== 'string' || !/^[URFDLB]{54}$/.test(str)) return null;
  for (let i = 0; i < 6; i++) if (str[9 * i + 4] !== FACES[i]) return null;
  const s = solvedCube();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && str[CORNER_FACELET[i][ori]] !== 'U' && str[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c1 = str[CORNER_FACELET[i][(ori + 1) % 3]];
    const c2 = str[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === str[CORNER_FACELET[i][ori]] && cc[1] === c1 && cc[2] === c2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    s.cp[i] = j; s.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = str[EDGE_FACELET[i][0]], b = str[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    s.ep[i] = j; s.eo[i] = o;
  }
  if (toFacelets(s) !== str) return null;
  return s;
}
function cornerParity(s: Cubie): number {
  let inv = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (s.cp[j] > s.cp[i]) inv++;
  return inv % 2;
}

// ---------------------------------------------------------------- combinatorics
// Exact helpers: binomial coefficients, partial-permutation counts, colex
// combination rank/unrank, and Lehmer (factorial) permutation rank/unrank
// for partial permutations (k items chosen in order from a pool of n).
function cnk(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let r = 1;
  for (let i = 0; i < k; i++) { r *= (n - i); r /= (i + 1); }
  return r;
}
function permCount(n: number, k: number): number { // P(n,k) = n*(n-1)*...*(n-k+1)
  let r = 1;
  for (let i = 0; i < k; i++) r *= (n - i);
  return r;
}
// positions: ascending list of k positions in 0..n-1. rank = sum C(p_i, i+1).
function combRank(pos: number[]): number {
  let r = 0;
  for (let i = 0; i < pos.length; i++) r += cnk(pos[i], i + 1);
  return r;
}
function combUnrank(rank: number, k: number, n: number): number[] {
  const pos = new Array<number>(k);
  for (let i = k - 1; i >= 0; i--) {
    let p = i;
    while (p + 1 < n && cnk(p + 1, i + 1) <= rank) p++;
    pos[i] = p;
    rank -= cnk(p, i + 1);
  }
  return pos;
}
// rank in [0, P(n,k)): digit i counts the still-unused values smaller than
// values[i], weighted by the completions P(n-i-1, k-i-1).
function permRank(values: number[], pool: number[]): number {
  const rest = pool.slice();
  let r = 0;
  const n = pool.length, k = values.length;
  for (let i = 0; i < k; i++) {
    const idx = rest.indexOf(values[i]);
    r += idx * permCount(n - i - 1, k - i - 1);
    rest.splice(idx, 1);
  }
  return r;
}
function permUnrank(rank: number, k: number, pool: number[]): number[] {
  const rest = pool.slice();
  const out = new Array<number>(k);
  const n = pool.length;
  for (let i = 0; i < k; i++) {
    const f = permCount(n - i - 1, k - i - 1);
    const idx = (rank / f) | 0;
    rank -= idx * f;
    out[i] = rest[idx];
    rest.splice(idx, 1);
  }
  return out;
}

// ---------------------------------------------------------------- coordinates
// twist: corner orientations as a base-3 number over the first 7 corners (2187).
// flip:  edge orientations as a base-2 number over the first 11 edges (2048).
// frtobr: positions of the 4 slice edges FR FL BL BR (495 combinations) times
//         their order (24 permutations) = 11880; slice = frtobr/24, and the
//         slice permutation alone is frtobr%24. Positions are counted from the
//         END of the edge list, so the solved cube has slice rank 0.
// urftodlf: positions of corners URF..DLF (28 combinations) times their order
//         (720) = 20160. urtodf: positions of edges UR..DF (28) times their
//         order (720) = 20160. urtoul / ubtodf: positions of edges UR,UF,UL /
//         UB,DR,DF (220 combinations) times their order (6) = 1320 each.
function twistGet(s: Cubie): number { let v = 0; for (let i = 0; i < 7; i++) v = 3 * v + s.co[i]; return v; }
function twistSet(s: Cubie, v: number): Cubie {
  let sum = 0;
  for (let i = 6; i >= 0; i--) { s.co[i] = v % 3; sum += s.co[i]; v = (v / 3) | 0; }
  s.co[7] = (3 - (sum % 3)) % 3;
  s.cp = [0, 1, 2, 3, 4, 5, 6, 7]; s.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; s.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  return s;
}
function flipGet(s: Cubie): number { let v = 0; for (let i = 0; i < 11; i++) v = 2 * v + s.eo[i]; return v; }
function flipSet(s: Cubie, v: number): Cubie {
  let sum = 0;
  for (let i = 10; i >= 0; i--) { s.eo[i] = v % 2; sum += s.eo[i]; v = (v / 2) | 0; }
  s.eo[11] = sum % 2;
  s.cp = [0, 1, 2, 3, 4, 5, 6, 7]; s.co = [0, 0, 0, 0, 0, 0, 0, 0]; s.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  return s;
}
// Positions + order of the edge values in [lo, hi] among the 12 edge slots.
function edgeSetGet(s: Cubie, lo: number, hi: number): number {
  const pos: number[] = [], vals: number[] = [];
  for (let i = 0; i < 12; i++) if (s.ep[i] >= lo && s.ep[i] <= hi) { pos.push(i); vals.push(s.ep[i]); }
  const pool: number[] = [];
  for (let v = lo; v <= hi; v++) pool.push(v);
  return combRank(pos) * permCount(hi - lo + 1, hi - lo + 1) + permRank(vals, pool);
}
function edgeSetSet(s: Cubie, index: number, lo: number, hi: number): Cubie {
  const k = hi - lo + 1;
  const full = permCount(k, k);
  const cr = (index / full) | 0, pr = index % full;
  const pos = combUnrank(cr, k, 12);
  const pool: number[] = [];
  for (let v = lo; v <= hi; v++) pool.push(v);
  const order = permUnrank(pr, k, pool);
  s.ep = new Array<number>(12).fill(-1);
  for (let j = 0; j < k; j++) s.ep[pos[j]] = order[j];
  let nxt = 0;
  const others: number[] = [];
  for (let v = 0; v < 12; v++) if (v < lo || v > hi) others.push(v);
  for (let i = 0; i < 12; i++) if (s.ep[i] === -1) s.ep[i] = others[nxt++];
  s.cp = [0, 1, 2, 3, 4, 5, 6, 7]; s.co = [0, 0, 0, 0, 0, 0, 0, 0]; s.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  return s;
}
function frtobrGet(s: Cubie): number {
  const pos: number[] = [], vals: number[] = [];
  for (let i = 0; i < 12; i++) if (s.ep[i] >= 8) { pos.push(i); vals.push(s.ep[i]); }
  const rev = pos.map((p) => 11 - p).reverse();
  return combRank(rev) * 24 + permRank(vals, [8, 9, 10, 11]);
}
function frtobrSet(s: Cubie, v: number): Cubie {
  const pr = v % 24, cr = (v / 24) | 0;
  const rev = combUnrank(cr, 4, 12);
  const pos = rev.map((p) => 11 - p).reverse();
  const order = permUnrank(pr, 4, [8, 9, 10, 11]);
  s.ep = new Array<number>(12).fill(-1);
  for (let j = 0; j < 4; j++) s.ep[pos[j]] = order[j];
  let nxt = 0;
  for (let i = 0; i < 12; i++) if (s.ep[i] === -1) s.ep[i] = nxt++;
  s.cp = [0, 1, 2, 3, 4, 5, 6, 7]; s.co = [0, 0, 0, 0, 0, 0, 0, 0]; s.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  return s;
}
const urtoulGet = (s: Cubie): number => edgeSetGet(s, 0, 2);
const urtoulSet = (s: Cubie, v: number): Cubie => edgeSetSet(s, v, 0, 2);
const ubtodfGet = (s: Cubie): number => edgeSetGet(s, 3, 5);
const ubtodfSet = (s: Cubie, v: number): Cubie => edgeSetSet(s, v, 3, 5);
const urtodfGet = (s: Cubie): number => edgeSetGet(s, 0, 5);
const urtodfSet = (s: Cubie, v: number): Cubie => edgeSetSet(s, v, 0, 5);
function urftodlfGet(s: Cubie): number {
  const pos: number[] = [], vals: number[] = [];
  for (let i = 0; i < 8; i++) if (s.cp[i] <= 5) { pos.push(i); vals.push(s.cp[i]); }
  return combRank(pos) * 720 + permRank(vals, [0, 1, 2, 3, 4, 5]);
}
function urftodlfSet(s: Cubie, v: number): Cubie {
  const cr = (v / 720) | 0, pr = v % 720;
  const pos = combUnrank(cr, 6, 8);
  const order = permUnrank(pr, 6, [0, 1, 2, 3, 4, 5]);
  s.cp = new Array<number>(8).fill(-1);
  for (let j = 0; j < 6; j++) s.cp[pos[j]] = order[j];
  const rest = [0, 1, 2, 3, 4, 5, 6, 7].filter((x) => !order.includes(x));
  let nxt = 0;
  for (let i = 0; i < 8; i++) if (s.cp[i] === -1) s.cp[i] = rest[nxt++];
  s.co = [0, 0, 0, 0, 0, 0, 0, 0]; s.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; s.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  return s;
}

// ---------------------------------------------------------------- tables
// All tables are generated at runtime from the cube definition above.
const N_TWIST = 2187, N_FLIP = 2048, N_FRTOBR = 11880, N_SLICE = 495;
const N_URFTODLF = 20160, N_URTODF = 20160, N_URTOUL = 1320, N_UBTODF = 1320;
// Phase 2's moves: U U2 U' R2 F2 D D2 D' L2 B2.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
// After a move of face f, the next move may not use face f, nor the opposite
// face when it comes earlier in the pair order (U,D) (R,L) (F,B): this drops
// the duplicate orders of commuting opposite-face turns.
function movesAfter(lastFace: number, phase2: boolean): number[] {
  const out: number[] = [];
  const cand = phase2 ? MOVES2 : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  for (const m of cand) {
    const face = (m / 3) | 0;
    if (lastFace === 6) { out.push(m); continue; }
    if (face === lastFace || face === lastFace - 3) continue;
    out.push(m);
  }
  return out;
}
const NEXT1 = Array.from({ length: 7 }, (_, f) => movesAfter(f, false));
const NEXT2 = Array.from({ length: 7 }, (_, f) => movesAfter(f, true));
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

// Move table for one coordinate: apply each of the 18 moves to the
// representative cube of every coordinate value and read the result back.
function buildMoveTable(size: number, setFn: (s: Cubie, v: number) => Cubie, getFn: (s: Cubie) => number): Int32Array {
  const tab = new Int32Array(size * 18);
  const s = solvedCube();
  for (let i = 0; i < size; i++) {
    setFn(s, i);
    for (let face = 0; face < 6; face++) {
      for (let p = 0; p < 3; p++) { turnQuarter(s, face); tab[i * 18 + face * 3 + p] = getFn(s); }
      turnQuarter(s, face);
    }
  }
  return tab;
}

interface Tables {
  twistMove: Int32Array; flipMove: Int32Array; frtobrMove: Int32Array;
  urfMove: Int32Array; urtodfMove: Int32Array; urtoulMove: Int32Array; ubtodfMove: Int32Array;
  sliceMove: Int32Array; merge: Int32Array;
  sliceTwist: Uint8Array; sliceFlip: Uint8Array; twistFlip: Uint8Array;
  sliceUrfParity: Uint8Array; sliceUrParity: Uint8Array;
}
const T = {} as Tables;

// Breadth-first distances from the solved state, queue-based, transitions
// inlined (no per-edge closure calls: this is the hot part of table
// generation). Phase 1: index = coord*495 + slice, all 18 moves.
// Phase 2: index = (coord*24 + slicePerm)*2 + parity, the 10 subgroup moves;
// a quarter turn flips corner parity, a half turn does not.
function bfsPhase1(coordMove: Int32Array, nCoord: number, sliceMove: Int32Array): Uint8Array {
  const size = N_SLICE * nCoord;
  const dist = new Uint8Array(size).fill(255);
  const q = new Int32Array(size);
  dist[0] = 0; q[0] = 0;
  let head = 0, tail = 1;
  while (head < tail) {
    const i = q[head++];
    const d = dist[i] + 1;
    const c = (i / 495) | 0, sl = i % 495;
    const cb = c * 18, sb = sl * 18;
    for (let m = 0; m < 18; m++) {
      const j = coordMove[cb + m] * 495 + sliceMove[sb + m];
      if (dist[j] === 255) { dist[j] = d; q[tail++] = j; }
    }
  }
  return dist;
}
function bfsTwistFlip(twistMove: Int32Array, flipMove: Int32Array): Uint8Array {
  // Index = twist*2048 + flip; 18 moves. The (twist, flip) distance is a
  // lower bound on phase 1 that is often strictly above max(twist, flip).
  const size = N_TWIST * N_FLIP;
  const dist = new Uint8Array(size).fill(255);
  const q = new Int32Array(size);
  dist[0] = 0; q[0] = 0;
  let head = 0, tail = 1;
  while (head < tail) {
    const i = q[head++];
    const d = dist[i] + 1;
    const tw = (i / 2048) | 0, fl = i % 2048;
    const tb = tw * 18, fb = fl * 18;
    for (let m = 0; m < 18; m++) {
      const j = twistMove[tb + m] * 2048 + flipMove[fb + m];
      if (dist[j] === 255) { dist[j] = d; q[tail++] = j; }
    }
  }
  return dist;
}
function bfsPhase2(coordMove: Int32Array, frtobrMove: Int32Array): Uint8Array {
  const size = 24 * N_URFTODLF * 2;
  const dist = new Uint8Array(size).fill(255);
  const q = new Int32Array(size);
  dist[0] = 0; q[0] = 0;
  let head = 0, tail = 1;
  while (head < tail) {
    const i = q[head++];
    const d = dist[i] + 1;
    const par = i % 2, fp = ((i / 2) | 0) % 24, c = (i / 48) | 0;
    const cb = c * 18, fb = fp * 18;
    for (let k = 0; k < 10; k++) {
      const m = MOVES2[k];
      const j = (coordMove[cb + m] * 24 + frtobrMove[fb + m]) * 2 + (par ^ ((m % 3 === 1) ? 0 : 1));
      if (dist[j] === 255) { dist[j] = d; q[tail++] = j; }
    }
  }
  return dist;
}

let tablesReady = false;
function initTables(): void {
  if (tablesReady) return;
  T.twistMove = buildMoveTable(N_TWIST, twistSet, twistGet);
  T.flipMove = buildMoveTable(N_FLIP, flipSet, flipGet);
  T.frtobrMove = buildMoveTable(N_FRTOBR, frtobrSet, frtobrGet);
  T.urfMove = buildMoveTable(N_URFTODLF, urftodlfSet, urftodlfGet);
  T.urtodfMove = buildMoveTable(N_URTODF, urtodfSet, urtodfGet);
  T.urtoulMove = buildMoveTable(N_URTOUL, urtoulSet, urtoulGet);
  T.ubtodfMove = buildMoveTable(N_UBTODF, ubtodfSet, ubtodfGet);
  // Slice-only move table (the slice position after a move depends only on
  // the slice position, not on the order of the slice edges).
  T.sliceMove = new Int32Array(N_SLICE * 18);
  for (let sl = 0; sl < N_SLICE; sl++) for (let m = 0; m < 18; m++) T.sliceMove[sl * 18 + m] = (T.frtobrMove[(sl * 24) * 18 + m] / 24) | 0;
  // Merge table: (URtoUL, UBtoDF) -> URtoDF, for the 336x336 values reachable
  // in phase 2 (edges UR,UF,UL / UB,DR,DF inside the UD layer). -1 = overlap.
  const ulPos: number[][] = [], ulVal: number[][] = [], dfPos: number[][] = [], dfVal: number[][] = [];
  {
    const s = solvedCube();
    for (let x = 0; x < 336; x++) {
      urtoulSet(s, x);
      const p: number[] = [], v: number[] = [];
      for (let i = 0; i < 12; i++) if (s.ep[i] <= 2) { p.push(i); v.push(s.ep[i]); }
      ulPos.push(p); ulVal.push(v);
    }
    for (let y = 0; y < 336; y++) {
      ubtodfSet(s, y);
      const p: number[] = [], v: number[] = [];
      for (let i = 0; i < 12; i++) if (s.ep[i] >= 3 && s.ep[i] <= 5) { p.push(i); v.push(s.ep[i]); }
      dfPos.push(p); dfVal.push(v);
    }
  }
  T.merge = new Int32Array(336 * 336).fill(-1);
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      const pos6 = ulPos[x].concat(dfPos[y]).sort((a, b) => a - b);
      if (new Set(pos6).size < 6) continue;
      const val6 = pos6.map((p) => {
        const j = ulPos[x].indexOf(p);
        return j >= 0 ? ulVal[x][j] : dfVal[y][dfPos[y].indexOf(p)];
      });
      T.merge[x * 336 + y] = combRank(pos6) * 720 + permRank(val6, [0, 1, 2, 3, 4, 5]);
    }
  }
  // Pruning tables, queue BFS with inline transitions.
  // sliceTwist / sliceFlip: index = coord*495 + slice, 18 moves.
  T.sliceTwist = bfsPhase1(T.twistMove, N_TWIST, T.sliceMove);
  T.sliceFlip = bfsPhase1(T.flipMove, N_FLIP, T.sliceMove);
  // twistFlip: index = twist*2048 + flip, 18 moves. New against the usual
  // two-table phase-1 heuristic: it often beats max(twist, flip) by 1-2.
  T.twistFlip = bfsTwistFlip(T.twistMove, T.flipMove);
  // sliceUrfParity / sliceUrParity: index = (coord*24 + slicePerm)*2 + parity,
  // phase-2 moves only. A quarter turn flips corner parity, a half turn not.
  T.sliceUrfParity = bfsPhase2(T.urfMove, T.frtobrMove);
  T.sliceUrParity = bfsPhase2(T.urtodfMove, T.frtobrMove);
  tablesReady = true;
}

// ---------------------------------------------------------------- search
// Node budgets (deterministic: the search counts nodes, never the clock).
// Tuned on the practice set; see the repo's MEASUREMENTS.md.
const NODE_MAIN = 6000000;    // node budget for the first (identity) orientation
const NODE_OTHER = 3000000;   // node budget for each rotated orientation
const NODE_FALLBACK = 3000000; // last-resort budget if no solution was found

// Debug counters for the last solveCube call (dev use only; the entry
// point never reads them). p1nodes/p2nodes = nodes spent in each phase,
// leaves = G1 states reached, bestD1/bestD2 = the split of the best
// solution found, cacheHits = G1 states answered from the phase-2 cache.
const DEBUG = { p1nodes: 0, p2nodes: 0, leaves: 0, cacheHits: 0, bestD1: -1, bestD2: -1 };

// Solve one cube state, accepting only totals strictly below maxLen.
// Returns {moves, nodes}: the shortest solution found within nodeBudget.
function solveCube(cube: Cubie, nodeBudget: number, maxLen: number): { moves: number[] | null; nodes: number } {
  initTables();
  DEBUG.p1nodes = 0; DEBUG.p2nodes = 0; DEBUG.leaves = 0; DEBUG.cacheHits = 0; DEBUG.bestD1 = -1; DEBUG.bestD2 = -1;
  const flip0 = flipGet(cube);
  const twist0 = twistGet(cube);
  const fr0 = frtobrGet(cube);
  const slice0 = (fr0 / 24) | 0;
  const par0 = cornerParity(cube);
  const urf0 = urftodlfGet(cube);
  const ul0 = urtoulGet(cube);
  const df0 = ubtodfGet(cube);
  const path = new Int8Array(48);
  let best: number[] | null = null;
  let bestLen = maxLen;
  let spent = 0;
  let stop = false;
  // Cache of phase-2 results per G1 state (URFtoDLF, URtoDF, slice perm,
  // parity, last phase-1 face): the shortest phase-2 moves found, and how
  // far the search proved there is nothing shorter.
  const cache = new Map<number, { best: number[] | null; explored: number }>();
  const dist1 = (fl: number, tw: number, sl: number): number => {
    const a = T.sliceFlip[fl * 495 + sl];
    const b = T.sliceTwist[tw * 495 + sl];
    const c = T.twistFlip[tw * 2048 + fl];
    return a > b ? (a > c ? a : c) : (b > c ? b : c);
  };
  const dist2 = (ud: number, uf: number, fp: number, pa: number): number => {
    const a = T.sliceUrParity[(ud * 24 + fp) * 2 + pa];
    const b = T.sliceUrfParity[(uf * 24 + fp) * 2 + pa];
    return a > b ? a : b;
  };

  // Phase 2: depth-first search inside G1, limited to `togo` more moves.
  // Returns the absolute depth at which the cube is solved, or -1.
  function phase2(depth: number, togo: number, ud: number, uf: number, fp: number, pa: number, last: number): number {
    if (++spent > nodeBudget) { stop = true; return -1; }
    DEBUG.p2nodes++;
    const d = dist2(ud, uf, fp, pa);
    if (d === 0) return depth;
    if (togo === 0 || d > togo) return -1;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      const r = phase2(depth + 1, togo - 1, T.urtodfMove[ud * 18 + m], T.urfMove[uf * 18 + m], T.frtobrMove[fp * 18 + m], pa ^ ((m % 3 === 1) ? 0 : 1), (m / 3) | 0);
      if (r >= 0) return r;
      if (stop) return -1;
    }
    return -1;
  }

  // Try phase 2 from the G1 state reached by the first d1 moves of path.
  function startPhase2(d1: number): void {
    let uf = urf0, fp = fr0, pa = par0, ul = ul0, df = df0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      uf = T.urfMove[uf * 18 + m];
      fp = T.frtobrMove[fp * 18 + m];
      pa ^= ((m % 3 === 1) ? 0 : 1);
      ul = T.urtoulMove[ul * 18 + m];
      df = T.ubtodfMove[df * 18 + m];
    }
    const ud = T.merge[ul * 336 + df];
    if (ud < 0) return;
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(ud, uf, fp, pa);
    const key = (((((uf * 20160 + ud) * 24 + fp) * 2 + pa) * 7 + last));
    const cached = cache.get(key);
    if (cached && cached.best) {
      DEBUG.cacheHits++;
      if (d1 + cached.best.length < bestLen) {
        for (let i = 0; i < cached.best.length; i++) path[d1 + i] = cached.best[i];
        best = Array.from(path.subarray(0, d1 + cached.best.length));
        bestLen = d1 + cached.best.length;
        DEBUG.bestD1 = d1; DEBUG.bestD2 = cached.best.length;
      }
      return;
    }
    const from = Math.max(d2min, cached ? cached.explored + 1 : d2min);
    for (let d2 = from; d1 + d2 < bestLen; d2++) {
      const r = phase2(d1, d2, ud, uf, fp, pa, last);
      if (stop) return;
      if (r >= 0) {
        const moves = Array.from(path.subarray(d1, r));
        cache.set(key, { best: moves, explored: d2 });
        best = Array.from(path.subarray(0, r));
        bestLen = r;
        DEBUG.bestD1 = d1; DEBUG.bestD2 = r - d1;
        return;
      }
      cache.set(key, { best: null, explored: d2 });
    }
  }

// Phase-1 move ordering by a phase-2 proxy. At depths below ORDER_DEPTH
// the allowed moves are tried in order of the child's sliceUrfParity
// value, which biases the partial deepest level toward G1 leaves with a
// small phase-2 distance. (On the practice set this lifts the score from
// 684.838 to 711.750; deeper ordering costs time without helping, and
// ordering by the phase-1 heuristic instead does not help.) The (urf,
// slicePerm, parity) values are only tracked at those depths, so the deep
// tree pays no extra lookups.
const ORDER_DEPTH = 3;

// Phase 1: iterative-deepening search for paths of exactly `togo` moves
  // into G1 (twist = flip = slice = 0). uf/fp/pa are the phase-2
  // coordinates, meaningful only while depth < ORDER_DEPTH.
  function phase1(depth: number, togo: number, fl: number, tw: number, sl: number, last: number, uf: number, fp: number, pa: number): void {
    if (++spent > nodeBudget) { stop = true; return; }
    DEBUG.p1nodes++;
    if (togo === 0) {
      if (dist1(fl, tw, sl) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) { DEBUG.leaves++; startPhase2(depth); }
      return;
    }
    if (dist1(fl, tw, sl) > togo) return;
    if (depth < ORDER_DEPTH) {
      // Order the allowed moves by the child's phase-2 proxy (ascending),
      // ties broken by move index so the order stays deterministic.
      const cand = NEXT1[last];
      const scored: [number, number][] = [];
      for (let k = 0; k < cand.length; k++) {
        const m = cand[k];
        const uf2 = T.urfMove[uf * 18 + m];
        const fp2 = T.frtobrMove[fp * 18 + m];
        const pa2 = pa ^ ((m % 3 === 1) ? 0 : 1);
        scored.push([T.sliceUrfParity[(uf2 * 24 + (fp2 % 24)) * 2 + pa2], m]);
      }
      scored.sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
      for (let k = 0; k < scored.length; k++) {
        const m = scored[k][1];
        path[depth] = m;
        phase1(depth + 1, togo - 1, T.flipMove[fl * 18 + m], T.twistMove[tw * 18 + m], T.sliceMove[sl * 18 + m], (m / 3) | 0, T.urfMove[uf * 18 + m], T.frtobrMove[fp * 18 + m], pa ^ ((m % 3 === 1) ? 0 : 1));
        if (stop) return;
      }
      return;
    }
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flipMove[fl * 18 + m], T.twistMove[tw * 18 + m], T.sliceMove[sl * 18 + m], (m / 3) | 0, 0, 0, 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6, urf0, fr0, par0);
  return { moves: best, nodes: spent };
}

// ---------------------------------------------------------------- rotations
// Whole-cube rotations, built from the 3D geometry of the facelets: each
// facelet has a position (x,y,z) and an outward normal; a rotation permutes
// them, and the colour letters are renamed by where their face moved to, so
// the rotated string stays a valid cube. Axis 1 puts the old F/B faces on
// U/D, axis 2 puts the old R/L faces on U/D; axis 0 is the identity.
function faceletGeom(): { pos: number[][]; nor: number[][] } {
  const defs = [
    (r: number, c: number): [number[], number[]] => [[c - 1, 1, r - 1], [0, 1, 0]],
    (r: number, c: number): [number[], number[]] => [[1, 1 - r, 1 - c], [1, 0, 0]],
    (r: number, c: number): [number[], number[]] => [[c - 1, 1 - r, 1], [0, 0, 1]],
    (r: number, c: number): [number[], number[]] => [[c - 1, -1, 1 - r], [0, -1, 0]],
    (r: number, c: number): [number[], number[]] => [[-1, 1 - r, c - 1], [-1, 0, 0]],
    (r: number, c: number): [number[], number[]] => [[1 - c, 1 - r, -1], [0, 0, -1]],
  ];
  const pos: number[][] = [], nor: number[][] = [];
  for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const [p, n] = defs[f](r, c);
    pos.push(p); nor.push(n);
  }
  return { pos, nor };
}
const GEOM = faceletGeom();
// Rotations: 1 = about the R axis (x,y,z)->(x,-z,y), 2 = about the F axis
// (x,y,z)->(-y,x,z), 3 = about the U axis (x,y,z)->(z,y,-x).
type RotFn = (x: number, y: number, z: number) => number[];
const ROTS: (RotFn | null)[] = [null, (x, y, z) => [x, -z, y], (x, y, z) => [-y, x, z], (x, y, z) => [z, y, -x]];
interface Rotation { perm: number[]; fmap: number[]; invFmap: number[]; }
function buildRotation(axis: number): Rotation {
  const rot = ROTS[axis] as RotFn;
  const keyOf = (p: number[], n: number[]): string => p.join(',') + '|' + n.join(',');
  const indexByKey = new Map<string, number>();
  for (let i = 0; i < 54; i++) indexByKey.set(keyOf(GEOM.pos[i], GEOM.nor[i]), i);
  const perm = new Array<number>(54);
  for (let i = 0; i < 54; i++) {
    const p = GEOM.pos[i], n = GEOM.nor[i];
    perm[i] = indexByKey.get(keyOf(rot(p[0], p[1], p[2]), rot(n[0], n[1], n[2]))) as number;
  }
  const faceNormal = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
  const fmap = new Array<number>(6);
  for (let f = 0; f < 6; f++) {
    const n2 = rot(faceNormal[f][0], faceNormal[f][1], faceNormal[f][2]);
    fmap[f] = faceNormal.findIndex((n) => n[0] === n2[0] && n[1] === n2[1] && n[2] === n2[2]);
  }
  const invFmap = new Array<number>(6);
  for (let f = 0; f < 6; f++) invFmap[fmap[f]] = f;
  return { perm, fmap, invFmap };
}
function composeRot(a: Rotation | null, b: Rotation | null): Rotation | null {
  if (a === null) return b;
  if (b === null) return a;
  const perm = new Array<number>(54);
  for (let i = 0; i < 54; i++) perm[i] = b.perm[a.perm[i]];
  const fmap = new Array<number>(6);
  for (let f = 0; f < 6; f++) fmap[f] = b.fmap[a.fmap[f]];
  const invFmap = new Array<number>(6);
  for (let f = 0; f < 6; f++) invFmap[fmap[f]] = f;
  return { perm, fmap, invFmap };
}
const ROT_U = buildRotation(3);
const ROT_U2 = composeRot(ROT_U, ROT_U) as Rotation;
const ROT_U3 = composeRot(ROT_U2, ROT_U) as Rotation;
// Orientations, grouped by rotation about the U/D axis: the first three are
// the three U/D axes (identity, F/B axis, R/L axis). Only the first three
// change the two-phase search; the rest only relabel it.
const ROTATIONS: (Rotation | null)[] = [null, buildRotation(1), buildRotation(2)];
const ORIENTS: (Rotation | null)[] = [];
for (const k of [null, ROT_U, ROT_U2, ROT_U3]) for (const b of ROTATIONS) ORIENTS.push(composeRot(b, k));
const N_ORIENTS = 3;
function rotateFacelets(str: string, axis: number): string {
  const { perm, fmap } = ORIENTS[axis] as Rotation;
  const out = new Array<string>(54);
  for (let i = 0; i < 54; i++) out[perm[i]] = FACES[fmap[FACES.indexOf(str[i])]];
  return out.join('');
}
function mapMovesBack(moves: number[], axis: number): number[] {
  const { invFmap } = ORIENTS[axis] as Rotation;
  return moves.map((m) => invFmap[(m / 3) | 0] * 3 + (m % 3));
}
function rotateCube(cube: Cubie, axis: number): Cubie {
  return fromFacelets(rotateFacelets(toFacelets(cube), axis)) as Cubie;
}

// Solve one cube over the orientations, keeping the shortest solution.
// Only totals strictly below the current best are searched for on later
// orientations.
function solveOne(cube: Cubie): { moves: number[] | null; nodes: number } {
  let best: number[] | null = null;
  let bestLen = 23;
  let totalNodes = 0;
  for (let axis = 0; axis < N_ORIENTS; axis++) {
    if (axis > 0 && bestLen <= 16) break;
    const oriented = axis === 0 ? cube : rotateCube(cube, axis);
    const budget = axis === 0 ? NODE_MAIN : NODE_OTHER;
    const r = solveCube(oriented, budget, bestLen);
    totalNodes += r.nodes;
    if (r.moves && r.moves.length < bestLen) {
      best = axis === 0 ? r.moves : mapMovesBack(r.moves, axis);
      bestLen = r.moves.length;
    }
  }
  if (best === null) {
    const r = solveCube(cube, NODE_FALLBACK, 25);
    totalNodes += r.nodes;
    if (r.moves) { best = r.moves; bestLen = r.moves.length; }
  }
  return { moves: best, nodes: totalNodes };
}

// ---------------------------------------------------------------- entry point
function main(): void {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  initTables();
  for (const id of readdirSync(I).sort()) {
    const str = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const cube = fromFacelets(str);
    if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
    const { moves } = solveOne(cube);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
  }
}

// Run as a program (`node /bot/main.ts`); importing this file for tests
// does not run the solver.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();

export { solvedCube, applyMove, applyMoves, isSolved, toFacelets, fromFacelets, cornerParity, moveName, initTables, solveCube, solveOne, rotateCube, mapMovesBack, rotateFacelets, twistGet, flipGet, frtobrGet, urftodlfGet, urtodfGet, urtoulGet, ubtodfGet, T, MOVE, DEBUG };
