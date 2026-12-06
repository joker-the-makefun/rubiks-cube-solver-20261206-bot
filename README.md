# Rubik's Cube Solver — 6 December 2026

[![rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/joker-the-makefun/rubiks-cube-solver-20261206-bot/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/joker-the-makefun/rubiks-cube-solver-20261206-bot/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

A make.fun `rubiks-cube-solver-01-run-20261206` entry: a from-scratch
Kociemba two-phase solver for the 3×3×3 cube, written in plain
JavaScript/TypeScript for Node 22 with no dependencies.

## How it works

`solver.mjs` implements the two-phase algorithm from scratch: a cubie
model with standard move tables, coordinates (twist, flip, FRtoBR,
URFtoDLF, URtoDF with corner parity), and move/pruning tables generated
at runtime by BFS (~1.5 s). The search is iterative deepening on the
phase-1 depth with IDA* in phase 2, and keeps looking for shorter
solutions until a fixed node budget is spent — node counting only, no
clock, no randomness, so two runs write identical bytes. Each cube is
solved twice, as itself and as its inverse, and the shorter answer wins;
the inverse is often much shorter.

`main.ts` drives it over a set: it reads each `cube.txt` facelet string
from the input directory and writes `solution.txt` (a move string in the
half-turn metric) for every cube.

## Practice-set result

Official `grade-local` on the kit's practice set (10 cubes, 60 s wall):

- **Score 698,131** — 10/10 answered, mean solution length 19.2 moves
- House baseline (two-phase 1.0.0): 585,405, mean 21.7 moves
- **Margin +112,726**; wall time ~12.6 s of the 60 s budget

Run it locally with the kit's grader:

```sh
node cli/makefun.mjs grade-local --kit <kit-dir> --bot . --driver process
```

## Licence

MIT — see `LICENSE`.
