// solver.mjs — a from-scratch two-phase Rubik's Cube solver.
//
// Written in this session for the make.fun rubiks-cube-solver-01-run-20261206 bounty.
// It implements Herbert Kociemba's two-phase algorithm from the published description:
// phase 1 drives a cube into the subgroup <U, D, R2, F2, L2, B2> (all corners and edges
// oriented, middle-slice edges in the middle slice), phase 2 solves inside that subgroup.
// No code is copied from any existing solver and no external solver is vendored; the move
// tables and coordinate definitions are the standard ones the competition's kit itself
// fixes (generator/subject/cube.mjs), which the checker replays.
//
// The search is deterministic: it counts nodes, never the clock, so two runs on the same
// set write the same bytes. Each cube is solved twice — as itself and as its inverse —
// and the shorter solution wins, because the two-phase search is not symmetric in that
// choice. A fixed node budget bounds the work per cube.

// ------------------------------------------------------------------ combinatorics

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const CNK = [];
for (let n = 0; n <= 12; n++) {
  CNK.push(new Array(13).fill(0));
  for (let k = 0; k <= n; k++) CNK[n][k] = k === 0 || k === n ? 1 : CNK[n - 1][k - 1] + CNK[n - 1][k];
}

// ------------------------------------------------------------------ the cube
//
// Faces U=0 R=1 F=2 D=3 L=4 B=5. Corners URF=0 UFL=1 ULB=2 UBR=3 DFR=4 DLF=5 DBL=6
// DRB=7. Edges UR=0 UF=1 UL=2 UB=3 DR=4 DF=5 DL=6 DB=7 FR=8 FL=9 BL=10 BR=11.
// A move number is face*3 + power (0 quarter, 1 half, 2 counter-quarter).

export const FACES = 'URFDLB';

// The six quarter turns as cubie permutations and orientation deltas (Kociemba's
// standard move cubes): applying move m to a cube sends the cubie at position m.cp[i]
// to position i, twisting it by m.co[i] (corners) / m.eo[i] (edges).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

export function makeCube() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function resetCube(c) {
  for (let i = 0; i < 8; i++) { c.cp[i] = i; c.co[i] = 0; }
  for (let i = 0; i < 12; i++) { c.ep[i] = i; c.eo[i] = 0; }
}

const _cp = new Array(8); const _co = new Array(8);
const _ep = new Array(12); const _eo = new Array(12);

/** Applies one quarter turn of face f to cube c, in place. */
function applyBasic(c, f) {
  const m = BASIC[f];
  for (let i = 0; i < 8; i++) { _cp[i] = c.cp[m.cp[i]]; _co[i] = (c.co[m.cp[i]] + m.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { _ep[i] = c.ep[m.ep[i]]; _eo[i] = (c.eo[m.ep[i]] + m.eo[i]) % 2; }
  for (let i = 0; i < 8; i++) { c.cp[i] = _cp[i]; c.co[i] = _co[i]; }
  for (let i = 0; i < 12; i++) { c.ep[i] = _ep[i]; c.eo[i] = _eo[i]; }
}

/** Applies move number m (face*3 + power) to cube c, in place. */
export function applyMove(c, m) {
  const f = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyBasic(c, f);
}

export function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// ------------------------------------------------------------------ facelets
//
// Kociemba's 54-letter facelet string: faces U, R, F, D, L, B, nine facelets each,
// row by row as the face is seen from outside (U up for the side faces, F at the
// bottom of U's picture and at the top of D's). The tables below name, for each cubie
// position, the three (corner) / two (edge) facelet indices holding it.

const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

export function cubeToFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  }
  return out.join('');
}

/** The cube a facelet string names, or null when it names none a cube can be in. */
export function cubeFromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = makeCube();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  if (cubeToFacelets(c) !== s) return null;
  return c;
}

/** The inverse cube: the state that undoes c. */
export function invertCube(c) {
  const inv = makeCube();
  for (let i = 0; i < 8; i++) { inv.cp[c.cp[i]] = i; inv.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { inv.ep[c.ep[i]] = i; inv.eo[c.ep[i]] = c.eo[i]; }
  return inv;
}

/** Inverts a move list (reverse order, each move inverted). */
export function invertMoves(moves) {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) {
    const m = moves[moves.length - 1 - i];
    const f = (m / 3) | 0; const p = m % 3;
    out[i] = f * 3 + (p === 0 ? 2 : p === 2 ? 0 : 1);
  }
  return out;
}

export const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ------------------------------------------------------------------ coordinates
//
// Phase 1 tracks corner twist (3^7 = 2187), edge flip (2^11 = 2048) and the slice
// (which 4 of the 12 edge positions hold the middle-slice edges, 495), combined with
// the middle-slice edge permutation (24) into FRtoBR (11880). Phase 2 tracks the
// permutation of corners URF..DLF (20160), of edges UR..DF (20160, reached through the
// merge of URtoUL and UBtoDF), and the middle-slice permutation (24), plus corner
// parity (2). A permutation coordinate is (combination rank) * k! + (Lehmer code):
// the combination ranks which positions the tracked pieces occupy, the Lehmer code
// their order. `fromEnd` counts the combination from the far end of the position list,
// which puts the phase-2 states (tracked pieces in the last positions) at rank 0.

function twistGet(c) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + c.co[i];
  return v;
}
function twistSet(c, v) {
  let s = 0;
  for (let i = 6; i >= 0; i--) { c.co[i] = v % 3; s += c.co[i]; v = (v / 3) | 0; }
  c.co[7] = (3 - (s % 3)) % 3;
}
function flipGet(c) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + c.eo[i];
  return v;
}
function flipSet(c, v) {
  let s = 0;
  for (let i = 10; i >= 0; i--) { c.eo[i] = v % 2; s += c.eo[i]; v = (v / 2) | 0; }
  c.eo[11] = (2 - (s % 2)) % 2;
}

/** A permutation coordinate over `tracked` pieces among `nPos` positions. */
function makePermCoord(nPos, tracked, fromEnd) {
  const k = tracked.length;
  const fk = FACT[k];
  const size = CNK[nPos][k] * fk;
  const isTracked = new Uint8Array(nPos);
  const rankOf = new Int8Array(nPos).fill(-1);
  for (let t = 0; t < k; t++) { isTracked[tracked[t]] = 1; rankOf[tracked[t]] = t; }

  function get(perm) {
    let a = 0;
    let x = 0;
    const order = new Array(k);
    if (fromEnd) {
      for (let j = nPos - 1; j >= 0; j--) {
        if (isTracked[perm[j]]) { a += CNK[nPos - 1 - j][x + 1]; order[k - 1 - x] = perm[j]; x++; }
      }
    } else {
      for (let j = 0; j < nPos; j++) {
        if (isTracked[perm[j]]) { a += CNK[j][x + 1]; order[x] = perm[j]; x++; }
      }
    }
    // Lehmer code of `order`, via a bitmask of the ranks already placed. `order`
    // lists the pieces in ascending position order, so the solved arrangement (the
    // tracked pieces in their own order) codes as 0.
    let b = 0;
    let mask = 0;
    for (let i = 0; i < k; i++) {
      const r = rankOf[order[i]];
      let cnt = 0;
      for (let s = 0; s < r; s++) if ((mask & (1 << s)) === 0) cnt++;
      b += cnt * FACT[k - 1 - i];
      mask |= (1 << r);
    }
    return a * fk + b;
  }

  function set(perm, index) {
    let b = index % fk;
    let a = (index / fk) | 0;
    // Unrank the Lehmer code into the pieces' order.
    const remaining = tracked.slice();
    const order = new Array(k);
    for (let i = 0; i < k; i++) {
      const f = FACT[k - 1 - i];
      const r = (b / f) | 0;
      b -= r * f;
      order[i] = remaining.splice(r, 1)[0];
    }
    // Unrank the combination into the positions. `order` lists the pieces in the
    // order `get` scans them, so the first placement takes the last of them.
    for (let j = 0; j < nPos; j++) perm[j] = -1;
    let x = k - 1;
    if (fromEnd) {
      for (let j = 0; j < nPos; j++) {
        if (x < 0) break;
        const cc = CNK[nPos - 1 - j][x + 1];
        if (a >= cc) { perm[j] = order[k - 1 - x]; a -= cc; x--; }
      }
    } else {
      for (let j = nPos - 1; j >= 0; j--) {
        if (x < 0) break;
        const cc = CNK[j][x + 1];
        if (a >= cc) { perm[j] = order[x]; a -= cc; x--; }
      }
    }
  }

  return { size, get, set };
}

const COORD = {
  twist: { size: 2187, get: (c) => twistGet(c), set: (c, v) => twistSet(c, v), corner: false },
  flip: { size: 2048, get: (c) => flipGet(c), set: (c, v) => flipSet(c, v), corner: false },
  frtobr: null, // filled below (needs makePermCoord)
  urftodlf: null,
  urtodf: null,
  urtoul: null,
  ubtodf: null,
};
COORD.frtobr = (() => { const p = makePermCoord(12, [8, 9, 10, 11], true); return { size: p.size, get: (c) => p.get(c.ep), set: (c, v) => p.set(c.ep, v), corner: false }; })();
COORD.urftodlf = (() => { const p = makePermCoord(8, [0, 1, 2, 3, 4, 5], false); return { size: p.size, get: (c) => p.get(c.cp), set: (c, v) => p.set(c.cp, v), corner: true }; })();
COORD.urtodf = (() => { const p = makePermCoord(12, [0, 1, 2, 3, 4, 5], false); return { size: p.size, get: (c) => p.get(c.ep), set: (c, v) => p.set(c.ep, v), corner: false }; })();
COORD.urtoul = (() => { const p = makePermCoord(12, [0, 1, 2], false); return { size: p.size, get: (c) => p.get(c.ep), set: (c, v) => p.set(c.ep, v), corner: false }; })();
COORD.ubtodf = (() => { const p = makePermCoord(12, [3, 4, 5], false); return { size: p.size, get: (c) => p.get(c.ep), set: (c, v) => p.set(c.ep, v), corner: false }; })();

function cornerParity(c) {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
}

// ------------------------------------------------------------------ tables
//
// Move tables: for each coordinate value, the value after each of the 18 moves.
// Built once at startup by setting a representative cube, turning it, and reading the
// coordinate back. Pruning tables: breadth-first distances in the coordinate graphs,
// built with a queue (each state expanded once).

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 495; // 11880 / 24
const N_SLICE2 = 24;
const N_URF = 20160;
const N_URD = 20160;
const N_PARITY = 2;

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;
/** A quarter turn flips corner parity, a half turn does not. */
const PARITY_FLIP = [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1];

/** The moves allowed after a move of face `last` (6 = none): never the same face
 * twice, and an opposite pair only in the order U then D, R then L, F then B. */
function allowedAfter(moves) {
  const out = [];
  for (let last = 0; last <= 6; last++) {
    const arr = [];
    for (const m of moves) {
      const f = (m / 3) | 0;
      if (last === 6 || (f !== last && f !== last - 3)) arr.push(m);
    }
    out.push(arr);
  }
  return out;
}
const ALL_MOVES = Array.from({ length: 18 }, (_, m) => m);
const NEXT1 = allowedAfter(ALL_MOVES);
const NEXT2 = allowedAfter(MOVES2);

const T = {};

function buildMoveTable(coord, moves, limit = coord.size) {
  const table = new Int32Array(limit * 18);
  const c = makeCube();
  for (let i = 0; i < limit; i++) {
    resetCube(c);
    coord.set(c, i);
    for (let f = 0; f < 6; f++) {
      for (let p = 0; p < 3; p++) {
        applyBasic(c, f);
        table[i * 18 + f * 3 + p] = coord.get(c);
      }
      applyBasic(c, f);
    }
  }
  // Moves not in `moves` are never read; URtoDF's non-phase-2 entries would fall
  // outside its 20160 range, so clear them to 0 rather than keep a meaningless value.
  if (moves !== ALL_MOVES) {
    for (let i = 0; i < limit; i++) {
      for (let m = 0; m < 18; m++) if (!moves.includes(m)) table[i * 18 + m] = 0;
    }
  }
  return table;
}

function buildPruning(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  let done = 0;
  table[0] = 0;
  queue[tail++] = 0;
  done++;
  while (head < tail) {
    const i = queue[head++];
    const d = table[i];
    for (const m of moves) {
      const j = next(i, m);
      if (table[j] === 255) {
        table[j] = d + 1;
        queue[tail++] = j;
        done++;
      }
    }
  }
  if (done !== size) throw new Error(`pruning table incomplete: ${done}/${size}`);
  return table;
}

export function buildTables() {
  if (T.ready) return T;
  T.twist = buildMoveTable(COORD.twist, ALL_MOVES);
  T.flip = buildMoveTable(COORD.flip, ALL_MOVES);
  T.frtobr = buildMoveTable(COORD.frtobr, ALL_MOVES);
  T.urf = buildMoveTable(COORD.urftodlf, ALL_MOVES);
  T.urd = buildMoveTable(COORD.urtodf, MOVES2, N_URD); // only the phase-2 subrange: the six edges inside the eight U/D positions
  T.urul = buildMoveTable(COORD.urtoul, ALL_MOVES);
  T.ubdf = buildMoveTable(COORD.ubtodf, ALL_MOVES);
  // URtoDF from (URtoUL, UBtoDF): the two halves name the same six edges, so their
  // combination is the full coordinate; -1 where the halves disagree (never happens
  // for a cube that has finished phase 1).
  T.merge = new Int32Array(336 * 336);
  const a = makeCube();
  const b = makeCube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      resetCube(a);
      resetCube(b);
      COORD.urtoul.set(a, x);
      COORD.ubtodf.set(b, y);
      let bad = false;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) { bad = true; break; }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = bad ? -1 : COORD.urtodf.get(b);
    }
  }
  // Phase-1 pruning: (twist, slice) and (flip, slice). The slice transition does not
  // depend on the middle-slice permutation, so the representative uses permutation 0.
  T.sliceTwist = buildPruning(N_SLICE * N_TWIST, ALL_MOVES, (i, m) => {
    const slice = i % N_SLICE;
    const twist = (i / N_SLICE) | 0;
    return T.twist[twist * 18 + m] * N_SLICE + ((T.frtobr[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceFlip = buildPruning(N_SLICE * N_FLIP, ALL_MOVES, (i, m) => {
    const slice = i % N_SLICE;
    const flip = (i / N_SLICE) | 0;
    return T.flip[flip * 18 + m] * N_SLICE + ((T.frtobr[slice * 24 * 18 + m] / 24) | 0);
  });
  // Phase-2 pruning: (corner permutation, middle-slice permutation, parity) and
  // (edge permutation, middle-slice permutation, parity). The middle-slice permutation
  // is read off a representative whose tracked edges sit in the last four positions,
  // which phase-2 moves preserve.
  T.p2urf = buildPruning(N_SLICE2 * N_URF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = (i / 2 / N_SLICE2) | 0;
    return (T.urf[c * 18 + m] * N_SLICE2 + T.frtobr[slice * 18 + m]) * 2 + (parity ^ PARITY_FLIP[m]);
  });
  T.p2urd = buildPruning(N_SLICE2 * N_URD * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = (i / 2 / N_SLICE2) | 0;
    return (T.urd[c * 18 + m] * N_SLICE2 + T.frtobr[slice * 18 + m]) * 2 + (parity ^ PARITY_FLIP[m]);
  });
  T.ready = true;
  return T;
}

// ------------------------------------------------------------------ the search
//
// Iterative deepening on the phase-1 depth: for each phase-1 length d1, every
// phase-1 path of that length is tried, and for each one phase 2 is searched from its
// lower bound up to the best length found so far. The first solution is usually long;
// the search keeps going for shorter ones until the node budget is spent, so the
// answer improves with the budget. Nodes — not the clock — bound the work, which
// keeps the result identical from run to run.

/**
 * Solves one cube. Returns { moves } (move numbers) or null when the budget runs out
 * before any solution is found. With `first`, stops at the first solution instead of
 * searching for shorter ones.
 */
export function solveCube(cube, budget, first = false) {
  buildTables();
  const flip0 = COORD.flip.get(cube);
  const twist0 = COORD.twist.get(cube);
  const frtobr0 = COORD.frtobr.get(cube);
  const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORD.urftodlf.get(cube);
  const urtoul0 = COORD.urtoul.get(cube);
  const ubtodf0 = COORD.ubtodf.get(cube);

  const path = new Int8Array(40);
  let best = null;
  let bestLen = 23;
  let spent = 0;
  let stop = false;

  const dist1 = (flip, twist, slice) =>
    Math.max(T.sliceFlip[N_SLICE * flip + slice], T.sliceTwist[N_SLICE * twist + slice]);
  const dist2 = (urtodf, urftodlf, frtobr, parity) =>
    Math.max(
      T.p2urd[(N_SLICE2 * urtodf + (frtobr % 24)) * 2 + parity],
      T.p2urf[(N_SLICE2 * urftodlf + (frtobr % 24)) * 2 + parity],
    );

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > budget) { stop = true; return false; }
    const d2 = dist2(urtodf, urftodlf, frtobr, parity);
    if (togo === 0) return d2 === 0;
    if (d2 > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.urd[urtodf * 18 + m], T.urf[urftodlf * 18 + m], T.frtobr[frtobr * 18 + m], parity ^ PARITY_FLIP[m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0;
    let frtobr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.urf[urftodlf * 18 + m];
      frtobr = T.frtobr[frtobr * 18 + m];
      parity ^= PARITY_FLIP[m];
      urtoul = T.urul[urtoul * 18 + m];
      ubtodf = T.ubdf[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (first) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > budget) { stop = true; return; }
    const d1 = dist1(flip, twist, slice);
    if (togo === 0) {
      // A phase-2 move at the end of phase 1 belongs in phase 2 instead: the state
      // one move earlier is already in the subgroup, so this split is a duplicate.
      if (d1 === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (d1 > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (T.frtobr[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return best === null ? null : { moves: best, nodes: Math.min(spent, budget) };
}

/**
 * Solves a cube as itself and as its inverse, and keeps the shorter solution. The
 * two searches explore different trees, and the inverse often yields a shorter
 * answer. Falls back to a first-solution search with a larger budget when neither
 * orientation finds one in budget (rare: the first solution usually costs far less
 * than the budget).
 */
export function solveBoth(cube, budget) {
  const r1 = solveCube(cube, budget);
  const r2 = solveCube(invertCube(cube), budget);
  let best = null;
  if (r1 !== null) best = r1.moves;
  if (r2 !== null) {
    const m2 = invertMoves(r2.moves);
    if (best === null || m2.length < best.length) best = m2;
  }
  if (best === null) {
    const r3 = solveCube(cube, 3 * budget, true);
    if (r3 !== null) best = r3.moves;
  }
  return best;
}
