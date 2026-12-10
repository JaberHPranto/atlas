/**
 * Diffs for reviewing an AI proposal: which blocks changed, and inside a
 * changed paragraph, which words. Plain longest-common-subsequence; notes are
 * small enough (hundreds of blocks, a paragraph's words) that O(n·m) is fine.
 */

/** A run of changed blocks: `old` blocks [oldStart, oldEnd) become new blocks [newStart, newEnd). */
export interface BlockHunk {
  newEnd: number;
  newStart: number;
  oldEnd: number;
  oldStart: number;
}

/** Pairs of indices (old, new) of a longest common subsequence. */
function commonPairs<T>(
  a: readonly T[],
  b: readonly T[],
  same: (x: T, y: T) => boolean
) {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const lengths = new Uint32Array(rows * cols);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lengths[i * cols + j] = same(a[i] as T, b[j] as T)
        ? (lengths[(i + 1) * cols + j + 1] ?? 0) + 1
        : Math.max(
            lengths[(i + 1) * cols + j] ?? 0,
            lengths[i * cols + j + 1] ?? 0
          );
    }
  }
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (same(a[i] as T, b[j] as T)) {
      pairs.push([i, j]);
      i += 1;
      j += 1;
    } else if (
      (lengths[(i + 1) * cols + j] ?? 0) >= (lengths[i * cols + j + 1] ?? 0)
    ) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return pairs;
}

/** The changed runs between two block lists, in order. */
export function diffBlocks<T>(
  oldBlocks: readonly T[],
  newBlocks: readonly T[],
  same: (a: T, b: T) => boolean
): BlockHunk[] {
  const hunks: BlockHunk[] = [];
  let oldAt = 0;
  let newAt = 0;
  const pairs = [
    ...commonPairs(oldBlocks, newBlocks, same),
    [oldBlocks.length, newBlocks.length],
  ];
  for (const [oldMatch, newMatch] of pairs) {
    if (
      oldMatch !== undefined &&
      newMatch !== undefined &&
      (oldMatch > oldAt || newMatch > newAt)
    ) {
      hunks.push({
        oldStart: oldAt,
        oldEnd: oldMatch,
        newStart: newAt,
        newEnd: newMatch,
      });
    }
    oldAt = (oldMatch ?? 0) + 1;
    newAt = (newMatch ?? 0) + 1;
  }
  return hunks;
}

export type WordOp =
  | { kind: "same"; text: string }
  | { kind: "removed"; text: string }
  | { kind: "added"; text: string };

const TOKENS = /\s+|[^\s]+/gu;

/**
 * Word-level changes from `before` to `after`. Whitespace counts as its own
 * token, so joining the "same" and "removed" texts gives `before` back, and
 * "same" and "added" gives `after`. Neighbouring ops of a kind are merged.
 */
export function diffWords(before: string, after: string): WordOp[] {
  const a = before.match(TOKENS) ?? [];
  const b = after.match(TOKENS) ?? [];
  const ops: WordOp[] = [];
  const push = (kind: WordOp["kind"], text: string) => {
    const last = ops.at(-1);
    if (last && last.kind === kind) {
      last.text += text;
    } else {
      ops.push({ kind, text });
    }
  };
  let i = 0;
  let j = 0;
  for (const [ai, bj] of [
    ...commonPairs(a, b, (x, y) => x === y),
    [a.length, b.length],
  ]) {
    for (; i < (ai ?? 0); i += 1) {
      push("removed", a[i] ?? "");
    }
    for (; j < (bj ?? 0); j += 1) {
      push("added", b[j] ?? "");
    }
    if (ai !== undefined && ai < a.length) {
      push("same", a[ai] ?? "");
    }
    i = (ai ?? 0) + 1;
    j = (bj ?? 0) + 1;
  }
  return tidyWordOps(ops);
}

/**
 * Lone spaces between two edits read as noise ("~~a~~ ~~b~~"): fold a
 * whitespace-only "same" that sits between changes into both sides.
 */
function tidyWordOps(ops: WordOp[]): WordOp[] {
  const out: WordOp[] = [];
  for (let k = 0; k < ops.length; k += 1) {
    const op = ops[k] as WordOp;
    const prev = ops[k - 1];
    const next = ops[k + 1];
    const between =
      prev && next && prev.kind !== "same" && next.kind !== "same";
    if (op.kind === "same" && op.text.trim() === "" && between) {
      out.push(
        { kind: "removed", text: op.text },
        { kind: "added", text: op.text }
      );
    } else {
      out.push({ ...op });
    }
  }
  // Group removals before additions within each changed stretch, merging runs.
  const grouped: WordOp[] = [];
  let removed = "";
  let added = "";
  const flush = () => {
    if (removed) {
      grouped.push({ kind: "removed", text: removed });
    }
    if (added) {
      grouped.push({ kind: "added", text: added });
    }
    removed = "";
    added = "";
  };
  for (const op of out) {
    if (op.kind === "removed") {
      removed += op.text;
    } else if (op.kind === "added") {
      added += op.text;
    } else {
      flush();
      grouped.push(op);
    }
  }
  flush();
  return grouped;
}
