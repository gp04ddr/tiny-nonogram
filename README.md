# tiny-nonogram

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/gp04ddr/tiny-nonogram/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/gp04ddr/tiny-nonogram/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

A nonogram solver for make.fun's "Build the best nonogram solver, 2 December 2026" bounty, $150 in USDC.

`main.ts` solves each puzzle with exact line solving to a fixed point, single-cell probing, and depth-first search over the cells line solving cannot settle. It answers all 10 instances in one run, deterministically (work is budgeted in line solves, never in wall time).

Practice set: 1,000,000 is the ceiling; this entry scores 600,000 against the house baseline's 200,000 (line-guess 1.0.0).
