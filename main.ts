// A nonogram solver: exact line solving to a fixed point, single-cell probing,
// and depth-first search over the cells line solving cannot settle.
// Pure and deterministic: every choice is fixed by the grid, and work is
// budgeted in line solves, never in wall time. One run answers every puzzle
// in the input directory; each answer is solution.txt, one '#' / '.' row per
// puzzle row.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNK = 0;
const FIL = 1;
const EMP = 2;

type Status = 'solved' | 'stuck' | 'contradiction' | 'out';

/** One puzzle's clues: rows top to bottom, cols left to right. */
function readPuzzle(text: string) {
  const lines = text.trim().split('\n');
  const [w, h] = lines[0].split(' ').map(Number);
  const clue = (s: string) => (s.trim() === '0' ? [] : s.trim().split(/\s+/).map(Number));
  return {
    w,
    h,
    rows: lines.slice(1, 1 + h).map(clue),
    cols: lines.slice(1 + h, 1 + h + w).map(clue),
  };
}

type Puzzle = ReturnType<typeof readPuzzle>;

/** Shared scratch for one line solve; reused so the hot loop allocates nothing. */
const ws = {
  fwd: new Uint8Array(64 * 80),
  bwd: new Uint8Array(64 * 80),
  emp: new Int32Array(80),
  fil: new Int32Array(80),
  canE: new Uint8Array(80),
  mark: new Int32Array(81),
};

/**
 * Solve one line exactly: every arrangement of the clue's blocks consistent
 * with the known cells is weighed, and the cells they all agree on are written
 * to `out`. Answers false when no arrangement fits.
 */
function solveLine(line: Int8Array, clue: number[], out: Int8Array): boolean {
  const L = line.length;
  const k = clue.length;
  const W1 = L + 1;
  const W2 = L + 2;
  const { fwd, bwd, emp, fil, canE, mark } = ws;
  fwd.fill(0, 0, (k + 1) * W1);
  bwd.fill(0, 0, (k + 1) * W2);
  emp[0] = 0;
  fil[0] = 0;
  for (let i = 0; i < L; i++) {
    emp[i + 1] = emp[i] + (line[i] === EMP ? 1 : 0);
    fil[i + 1] = fil[i] + (line[i] === FIL ? 1 : 0);
  }
  const noEmp = (a: number, b: number) => emp[b] - emp[a] === 0;
  const noFil = (a: number, b: number) => fil[b] - fil[a] === 0;
  // fwd[j][i]: the first j blocks fit in the first i cells.
  for (let i = 0; i <= L; i++) fwd[i] = noFil(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W1;
    const prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[base + i - 1] === 1 && line[i - 1] !== FIL;
      if (!ok) {
        const s = i - len;
        if (s >= 0 && noEmp(s, i)) {
          if (j === 1) ok = fwd[s] === 1;
          else ok = s >= 1 && line[s - 1] !== FIL && fwd[prev + s - 1] === 1;
        }
      }
      fwd[base + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;
  // bwd[j][i]: blocks j..k-1 fit in cells [i, L).
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFil(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * W2;
    const next = (j + 1) * W2;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FIL && bwd[base + i + 1] === 1;
      if (!ok) {
        const e = i + len;
        if (e <= L && noEmp(i, e)) {
          if (j === k - 1) ok = bwd[k * W2 + e] === 1;
          else ok = e < L && line[e] !== FIL && bwd[next + e + 1] === 1;
        }
      }
      bwd[base + i] = ok ? 1 : 0;
    }
  }
  // A cell may stay empty when some split of the blocks leaves it out.
  for (let c = 0; c < L; c++) {
    if (line[c] === FIL) continue;
    let e = 0;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        e = 1;
        break;
      }
    }
    canE[c] = e;
  }
  // Every placement of every block votes for the cells it covers.
  mark.fill(0, 0, L + 1);
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (!noEmp(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FIL && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FIL && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      mark[s]++;
      mark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += mark[c];
    if (line[c] === FIL) {
      out[c] = FIL;
      continue;
    }
    const f = run > 0;
    const e = canE[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNK : f ? FIL : EMP;
  }
  return true;
}

/** Whether a fully known line matches its clue. */
function lineMatches(cells: Int8Array, clue: number[]): boolean {
  let j = 0;
  let run = 0;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === FIL) run++;
    else if (run > 0) {
      if (j >= clue.length || clue[j] !== run) return false;
      j++;
      run = 0;
    }
  }
  if (run > 0) {
    if (j >= clue.length || clue[j] !== run) return false;
    j++;
  }
  return j === clue.length;
}

/** Whether a grid with no unknown cell satisfies every clue. */
function verify(p: Puzzle, grid: Int8Array): boolean {
  const { w: W, h: H, rows, cols } = p;
  const buf = new Int8Array(Math.max(W, H));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) buf[x] = grid[y * W + x];
    if (!lineMatches(buf.subarray(0, W), rows[y])) return false;
  }
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) buf[y] = grid[y * W + x];
    if (!lineMatches(buf.subarray(0, H), cols[x])) return false;
  }
  return true;
}

interface Budget {
  n: number;
  limit: number;
}

/**
 * Line solving to a fixed point on `grid` (changed in place), starting from
 * the dirty lines given (all of them by default). Work is counted in line
 * solves and stops at the budget with status 'out'.
 */
function propagate(
  p: Puzzle,
  grid: Int8Array,
  budget: Budget,
  dirtyRows: Uint8Array | null = null,
  dirtyCols: Uint8Array | null = null,
): Status {
  const { w: W, h: H, rows, cols } = p;
  const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
  const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unk = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x];
        if (rowBuf[x] === UNK) unk++;
      }
      if (unk === 0) {
        if (!lineMatches(rowBuf, rows[y])) return 'contradiction';
        continue;
      }
      if (++budget.n > budget.limit) return 'out';
      if (!solveLine(rowBuf, rows[y], rowOut)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x];
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unk = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x];
        if (colBuf[y] === UNK) unk++;
      }
      if (unk === 0) {
        if (!lineMatches(colBuf, cols[x])) return 'contradiction';
        continue;
      }
      if (++budget.n > budget.limit) return 'out';
      if (!solveLine(colBuf, cols[x], colOut)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y];
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNK) return 'stuck';
  return verify(p, grid) ? 'solved' : 'contradiction';
}

/**
 * Probing on `grid` (changed in place): line solving, then each unknown cell
 * tried both ways; a value that contradicts is ruled out, the cells both
 * trials agree on are set, and it goes on until a full pass moves nothing.
 */
function probe(p: Puzzle, grid: Int8Array, budget: Budget): Status {
  const { w: W, h: H } = p;
  let s = propagate(p, grid, budget);
  if (s !== 'stuck') return s;
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNK) continue;
      const y = (cell / W) | 0;
      const x = cell % W;
      const gA = grid.slice();
      gA[cell] = FIL;
      const drA = new Uint8Array(H);
      const dcA = new Uint8Array(W);
      drA[y] = 1;
      dcA[x] = 1;
      const sA = propagate(p, gA, budget, drA, dcA);
      if (sA === 'solved') {
        grid.set(gA);
        return 'solved';
      }
      if (sA === 'out') return 'out';
      const gB = grid.slice();
      gB[cell] = EMP;
      const drB = new Uint8Array(H);
      const dcB = new Uint8Array(W);
      drB[y] = 1;
      dcB[x] = 1;
      const sB = propagate(p, gB, budget, drB, dcB);
      if (sB === 'out') return 'out';
      if (sB === 'solved' && sA === 'contradiction') {
        grid.set(gB);
        return 'solved';
      }
      if (sA === 'contradiction' && sB === 'contradiction') return 'contradiction';
      if (sA === 'contradiction') {
        grid.set(gB);
        moved = true;
      } else if (sB === 'contradiction') {
        grid.set(gA);
        moved = true;
      } else {
        let changed = false;
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNK && gA[i] !== UNK && gA[i] === gB[i]) {
            grid[i] = gA[i];
            changed = true;
          }
        }
        if (changed) {
          const s2 = propagate(p, grid, budget);
          if (s2 !== 'stuck') return s2;
          moved = true;
        }
      }
    }
  }
  return 'stuck';
}

/** The unknown cell to branch on: the first unknown cell of the line with the fewest unknown cells. */
function branchCell(p: Puzzle, grid: Int8Array): number {
  const { w: W, h: H } = p;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNK) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNK) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  return best;
}

/**
 * Depth-first search for one solution: probe at the root, plain propagation
 * below it, branching on the most settled line's first unknown cell.
 * Answers true with the solution in `grid`, false when the budget runs out
 * or the tree is exhausted (the grid then holds a partial answer).
 */
function solve(p: Puzzle, budget: Budget): { grid: Int8Array; solved: boolean } {
  const grid = new Int8Array(p.w * p.h);
  const first = probe(p, grid, budget);
  if (first === 'solved') return { grid, solved: true };
  if (first !== 'stuck') return { grid, solved: false };
  const visit = (g: Int8Array): boolean => {
    if (budget.n > budget.limit) return false;
    const s = propagate(p, g, budget);
    if (s === 'solved') {
      grid.set(g);
      return true;
    }
    if (s !== 'stuck') return false;
    const cell = branchCell(p, g);
    if (cell < 0) return false;
    for (const v of [FIL, EMP]) {
      const next = g.slice();
      next[cell] = v;
      if (visit(next)) return true;
      if (budget.n > budget.limit) return false;
    }
    return false;
  };
  const ok = visit(grid.slice());
  return { grid, solved: ok };
}

/** solution.txt's text for a grid: '#' filled, '.' anything else. */
function gridText(p: Puzzle, grid: Int8Array): string {
  const out: string[] = [];
  for (let y = 0; y < p.h; y++) {
    let row = '';
    for (let x = 0; x < p.w; x++) row += grid[y * p.w + x] === FIL ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const DBG = process.env.NG_DEBUG === '1';
// Work budget per puzzle in line solves; the set shares it in order, small
// puzzles first, so a hard puzzle cannot starve the rest. 600k line solves
// is about 17 seconds here, leaving room for a slower grading sandbox
// inside the 60 second wall limit; the big puzzles need far more than any
// share to fall, so a larger budget would only burn wall time. (600k, not
// 400k: the fifth puzzle needs ~75k work on its own, and a 400k total
// starves it to 500,000 overall.)
const TOTAL_WORK = 600000;
const ids = readdirSync(I).sort();
let remaining = TOTAL_WORK;
for (let k = 0; k < ids.length; k++) {
  const id = ids[k];
  const t0 = Date.now();
  const puzzle = readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const share = Math.floor(remaining / (ids.length - k));
  const budget: Budget = { n: 0, limit: share };
  const { grid, solved } = solve(puzzle, budget);
  remaining -= budget.n;
  if (DBG) console.error(`${id}: ${puzzle.w}x${puzzle.h} solved=${solved} work=${budget.n} ms=${Date.now() - t0}`);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}
