// A two-phase Rubik's Cube solver for rubiks-cube-solver-01-run-20261206: one program
// answers all 10 cubes of a set in one run. The solver is solver.mjs (Kociemba's
// two-phase algorithm, written from scratch); this file only drives it over /input
// and writes /output/<id>/solution.txt. The node budget bounds the work per cube, so
// two runs on the same set write the same bytes.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildTables, cubeFromFacelets, moveName, solveBoth } from './solver.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
// Search nodes per orientation (each cube is solved as itself and as its inverse).
const BUDGET = 12000000;

buildTables();
for (const id of readdirSync(I).sort()) {
  const cube = cubeFromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const moves = solveBoth(cube, BUDGET) ?? [];
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
