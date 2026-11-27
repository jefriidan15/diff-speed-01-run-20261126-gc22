// Fast exact drop-in for makefun-diff 1.0.0.
//
// run(input) returns exactly the patch makefun-diff 1.0.0 returns for the
// same input { old, new }: the same lines, the same Myers edit script
// (common prefix, then common suffix, then the greedy search that keeps the
// furthest point on each diagonal and takes the deletion when a deletion and
// an insertion reach the same point), and the same patch text. Only the
// work is different: lines are interned to integers, the search runs on
// typed arrays, and the script is recovered by backtracking over one
// furthest-point snapshot per edit distance instead of a linked list of
// path objects per diagonal.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** Split a text into its lines the way the patch counts them. */
function splitLines(text) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  // Every part but the last is a line with its newline; the last part is a
  // line only when it is not empty, and it has no newline.
  const count = last + (parts[last] !== '' ? 1 : 0);
  return { parts, last, count };
}

export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = splitLines(input.old);
  const b = splitLines(input.new);
  const n = a.count;
  const m = b.count;

  // Intern every line's content once, so equality is one integer compare.
  // The key folds the line's content id and whether it ends with a newline
  // into one integer: two lines are equal only when their contents match
  // and both end the same way.
  const ids = new Map();
  let nextId = 0;
  const intern = (s) => {
    let id = ids.get(s);
    if (id === undefined) {
      id = nextId++;
      ids.set(s, id);
    }
    return id;
  };
  const aKey = new Int32Array(n);
  for (let i = 0; i < n; i++) aKey[i] = intern(a.parts[i]) * 2 + (i < a.last ? 1 : 0);
  const bKey = new Int32Array(m);
  for (let j = 0; j < m; j++) bKey[j] = intern(b.parts[j]) * 2 + (j < b.last ? 1 : 0);
  // The common prefix, then the common suffix of what is left. Two lines
  // are equal only when their contents match and both end the same way.
  let prefix = 0;
  while (prefix < n && prefix < m && aKey[prefix] === bKey[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aKey[n - 1 - suffix] === bKey[m - 1 - suffix]) suffix++;

  const a0 = prefix;
  const a1 = n - suffix;
  const b0 = prefix;
  const b1 = m - suffix;
  const n2 = a1 - a0;
  const m2 = b1 - b0;

  // The edit script of the middle, as runs, in order. The search keeps, for
  // each edit distance d, the furthest old-line count reached on every
  // diagonal k = x - y, then backtracks from the first (d, k) that reaches
  // both ends. -1 in a snapshot means the diagonal is dead at that d.
  const mid = [];
  if (n2 > 0 || m2 > 0) {
    const vs = [];
    // d = 0: the snake from the first lines.
    let x = 0;
    while (x < n2 && x < m2 && aKey[a0 + x] === bKey[b0 + x]) x++;
    const v0 = new Int32Array(1);
    v0[0] = x;
    vs.push(v0);
    let dEnd = 0;
    let kEnd = 0;
    if (x !== n2 || x !== m2) {
      let found = false;
      for (let d = 1; d <= n2 + m2 && !found; d++) {
        const v = new Int32Array(2 * d + 1);
        v.fill(-1);
        const vp = vs[d - 1];
        for (let k = -d; k <= d; k += 2) {
          const idx = k + d;
          // Deletion: one old line past the (d-1) point on diagonal k-1.
          const delPrev = k > -d ? vp[k + d - 2] : -1;
          // Insertion: one new line past the (d-1) point on diagonal k+1.
          const insPrev = k < d ? vp[k + d] : -1;
          let del = -1;
          let ins = -1;
          if (delPrev !== -1 && delPrev < n2) del = delPrev + 1;
          if (insPrev !== -1 && insPrev - 1 - k < m2) ins = insPrev;
          if (del === -1 && ins === -1) continue;
          // Furthest into the old text wins; the deletion wins a tie.
          let xx = del !== -1 && (ins === -1 || del >= ins) ? del : ins;
          let y = xx - k;
          while (xx < n2 && y < m2 && aKey[a0 + xx] === bKey[b0 + y]) {
            xx++;
            y++;
          }
          v[idx] = xx;
          if (xx === n2 && y === m2) {
            dEnd = d;
            kEnd = k;
            found = true;
            break;
          }
        }
        vs.push(v);
      }
      if (!found) throw new Error('makefun-diff: the search ended without reaching both ends');
    }
    // Backtrack: each step undoes one snake, then the one edit that led
    // into it. The snake's start is known from the (d-1) snapshot, so no
    // string comparison is needed on the way back.
    let d = dEnd;
    let k = kEnd;
    x = vs[d][k + d];
    while (d > 0) {
      const vp = vs[d - 1];
      const delPrev = k > -d ? vp[k + d - 2] : -1;
      const insPrev = k < d ? vp[k + d] : -1;
      let del = -1;
      let ins = -1;
      if (delPrev !== -1 && delPrev < n2) del = delPrev + 1;
      if (insPrev !== -1 && insPrev - 1 - k < m2) ins = insPrev;
      const isDel = del !== -1 && (ins === -1 || del >= ins);
      let moveX;
      let prevX;
      let prevK;
      if (isDel) {
        moveX = delPrev + 1;
        prevX = delPrev;
        prevK = k - 1;
      } else {
        moveX = insPrev;
        prevX = insPrev;
        prevK = k + 1;
      }
      const snake = x - moveX;
      if (snake > 0) mid.push({ kind: KEEP, count: snake });
      mid.push({ kind: isDel ? DELETE : INSERT, count: 1 });
      x = prevX;
      k = prevK;
      d--;
    }
    if (x > 0) mid.push({ kind: KEEP, count: x });
    mid.reverse();
  }

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  for (const r of mid) runs.push(r);
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two
  // kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 6 kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }

  // A line as the patch writes it: its op, the line, a newline, and "%" on
  // a line of its own when it had none.
  const written = (op, parts, last, i) => {
    const line = parts[i];
    return i < last ? `${op}${line}\n` : `${op}${line}\n%\n`;
  };

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', a.parts, a.last, at));
      for (let i = 0; i < c.dels; i++) out.push(written('-', a.parts, a.last, c.o + i));
      for (let i = 0; i < c.ins; i++) out.push(written('+', b.parts, b.last, c.p + i));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', a.parts, a.last, at));
  }
  return out.join('');
}
