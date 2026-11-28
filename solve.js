// solve.js — a fast drop-in for makefun-diff 1.0.0, written from scratch.
//
// The rule it implements (the competition's): a text is cut into lines after
// every "\n"; the lines both texts share at the start are kept, then the lines
// both share at the end of what is left; between them Myers's greedy search
// runs from the first lines, keeping on each diagonal the path that reaches
// furthest into the old text and, when a deletion and an insertion reach the
// same point, the deletion's, never moving past either text's end, pruning no
// edge diagonal, and following every run of lines equal in both as far as it
// goes; the first path to reach both ends is the script. The patch then lists
// the change runs in hunks with 3 kept lines of context, two runs at most 6
// kept lines apart sharing a hunk, deletions before insertions in a run, and a
// "%" line after a line that ends its text with no newline.
//
// Speed comes from three things, none of which changes the script:
//   - the search frontier lives in one flat Int32Array, one entry per
//     (d, k), instead of one linked path object per (d, k), and the walk
//     through it uses running indices instead of recomputed ones;
//   - every depth's frontier is kept, so the winning path is recovered by
//     walking back from the end, instead of carrying a history on every path;
//   - lines are compared as strings, but only where the search actually
//     compares them (following a snake), so no line-numbering pass is needed.

/** The op of a kept, a deleted and an inserted line. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** A frontier entry with no path on its diagonal. */
const NO_PATH = -2;

/** The patch's first word. */
const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(parts[i] + '\n');
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

/**
 * The edit script of the middle (the lines between the common prefix and the
 * common suffix) as runs [kind, count], in order. a/b are the old/new line
 * arrays; the middle is a[base .. base + N) into b[base .. base + M).
 *
 * The search runs forward exactly as the rule states and stores, for every
 * depth d, the furthest old position reached on every diagonal k (depth d's
 * frontier at flat index d*d + k + d, -2 where no path exists). The endpoint
 * is the first (d, k) whose snake reaches both ends; walking back from it
 * through the stored frontiers, re-applying the same tie-break at each step,
 * recovers the very path the forward search took.
 */

/**
 * Scratch frontier storage, reused across calls. It holds no answers and no
 * result of any case: only the per-depth frontiers of the search in progress,
 * which every call rewrites from depth 0 before reading any of them. Reusing
 * it avoids paying first-touch page faults on a fresh hundred-megabyte
 * buffer for every case.
 */
let traceBuf = null;
let traceCap = 0;

function myersRuns(a, b, base, N, M) {
  const runs = [];
  if (N === 0 && M === 0) return runs;

  // The flat trace, depth d's frontier starting at d*d. Sized up front for
  // the depths this distribution reaches, and grown by doubling if a search
  // ever runs deeper (the growth path is cold: it never fires on the
  // competition's cases).
  const est = Math.min(N + M, 5000);
  const size0 = (est + 1) * (est + 1);
  let trace = traceBuf;
  if (trace === null || traceCap < size0) {
    trace = new Int32Array(size0);
    traceBuf = trace;
    traceCap = size0;
  }

  // Depth 0: the opening snake from (-1, -1) on diagonal 0.
  let x = -1;
  let y = -1;
  while (x + 1 < N && y + 1 < M && a[base + x + 1] === b[base + y + 1]) { x++; y++; }
  trace[0] = x;
  let D = 0;
  let kEnd = 0;
  if (!(x + 1 >= N && y + 1 >= M)) {
    let found = false;
    for (let d = 1; d <= N + M && !found; d++) {
      const need = (d + 1) * (d + 1);
      if (need > traceCap) {
        // Deeper than sized for: grow, carrying the stored frontiers over
        // (the walk back needs every depth).
        let grown = traceCap;
        while (grown < need) grown *= 2;
        const next = new Int32Array(grown);
        next.set(trace);
        trace = next;
        traceBuf = trace;
        traceCap = grown;
      }
      const here = d * d;
      const prev = (d - 1) * (d - 1);
      // Running indices: ri is the previous frontier's slot for the
      // insertion's diagonal (k + 1), so the deletion's (k - 1) is ri - 2,
      // and wi is this frontier's slot for k; each advances by 2 per step.
      let ri = prev;
      let wi = here;
      for (let k = -d; k <= d; k += 2) {
        const xm = k > -d ? trace[ri - 2] : NO_PATH;
        const xp = k < d ? trace[ri] : NO_PATH;
        // A move past the end of either text is no candidate.
        const canRemove = xm !== NO_PATH && xm + 1 < N;
        const canAdd = xp !== NO_PATH && xp - k < M;
        if (!canRemove && !canAdd) {
          trace[wi] = NO_PATH;
          ri += 2;
          wi += 2;
          continue;
        }
        // The candidate further into the old text, the deletion on a tie.
        let nx = canRemove && (!canAdd || xm + 1 >= xp) ? xm + 1 : xp;
        let ny = nx - k;
        // Follow the run of lines equal in both as far as it goes.
        while (nx + 1 < N && ny + 1 < M && a[base + nx + 1] === b[base + ny + 1]) { nx++; ny++; }
        trace[wi] = nx;
        if (nx + 1 >= N && ny + 1 >= M) {
          D = d;
          kEnd = k;
          found = true;
          break;
        }
        ri += 2;
        wi += 2;
      }
    }
    if (!found) throw new Error('solve: the search ended without reaching both ends');
  }

  // Walk back from (D, kEnd). The endpoint's old position is N - 1 (-1 when
  // the old middle is empty); each step recovers the edit the forward search
  // took there and the snake before it.
  let d = D;
  let k = kEnd;
  x = N - 1;
  const segs = [];
  while (d > 0) {
    const prev = (d - 1) * (d - 1);
    const xm = k > -d ? trace[prev + (k - 1) + (d - 1)] : NO_PATH;
    const xp = k < d ? trace[prev + (k + 1) + (d - 1)] : NO_PATH;
    const canRemove = xm !== NO_PATH && xm + 1 < N;
    const canAdd = xp !== NO_PATH && xp - k < M;
    if (!canRemove && !canAdd) throw new Error('solve: the stored path breaks on the way back');
    const isDel = canRemove && (!canAdd || xm + 1 >= xp);
    const xEdit = isDel ? xm + 1 : xp;
    const snake = x - xEdit;
    if (snake > 0) segs.push([KEEP, snake]);
    segs.push([isDel ? DELETE : INSERT, 1]);
    x = isDel ? xm : xp;
    k = isDel ? k - 1 : k + 1;
    d--;
  }
  const opening = x + 1;
  if (opening > 0) segs.push([KEEP, opening]);
  segs.reverse();
  // Neighbours of one kind are one run (edits of the same kind in a row).
  for (const [kind, count] of segs) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else runs.push([kind, count]);
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line, hasNewline) {
  return hasNewline ? op + line : op + line + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input: make.fun's own patch of input.old into input.new. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('solve: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const N = n - prefix - suffix;
  const M = m - prefix - suffix;

  // The runs of the edit script: the kept prefix, the middle's script, the kept suffix.
  const runs = [];
  const push = (kind, count) => {
    if (count <= 0) return;
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else runs.push([kind, count]);
  };
  push(KEEP, prefix);
  for (const [kind, count] of myersRuns(a, b, prefix, N, M)) push(kind, count);
  push(KEEP, suffix);

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const [kind, count] of runs) {
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  // Every line of a text ends with a newline when the text does; otherwise
  // every line but the last does.
  const oldEndsNl = input.old.endsWith('\n');
  const newEndsNl = input.new.endsWith('\n');
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', a[at], at < n - 1 || oldEndsNl));
      for (let i = 0; i < c.dels; i++) out.push(written('-', a[c.o + i], c.o + i < n - 1 || oldEndsNl));
      for (let i = 0; i < c.ins; i++) out.push(written('+', b[c.p + i], c.p + i < m - 1 || newEndsNl));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', a[at], at < n - 1 || oldEndsNl));
  }
  return out.join('');
}
