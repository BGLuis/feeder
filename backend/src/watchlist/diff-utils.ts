import { createHash } from 'node:crypto';

const MAX_LCS_LINES = 800;

export function computeSha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Compute unified diff lines (`- ` for removed, `+ ` for added, `  ` for
 * context) between previousText and newText using an LCS line diff.
 */
export function computeUnifiedDiffLines(
  previousText: string,
  newText: string,
): string[] {
  const oldLines = previousText ? previousText.split(/\r?\n/) : [];
  const newLines = newText ? newText.split(/\r?\n/) : [];

  if (oldLines.length === 0 && newLines.length === 0) {
    return [];
  }

  // Bound DP matrix size to avoid excessive memory on massive pages
  if (oldLines.length > MAX_LCS_LINES || newLines.length > MAX_LCS_LINES) {
    return [
      ...oldLines.slice(0, MAX_LCS_LINES).map((l) => `- ${l}`),
      ...newLines.slice(0, MAX_LCS_LINES).map((l) => `+ ${l}`),
    ];
  }

  const m = oldLines.length;
  const n = newLines.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0),
  );

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = 1 + dp[i + 1][j + 1];
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const ops: { type: ' ' | '-' | '+'; line: string }[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      ops.push({ type: ' ', line: oldLines[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: '-', line: oldLines[i] });
      i++;
    } else {
      ops.push({ type: '+', line: newLines[j] });
      j++;
    }
  }
  while (i < m) {
    ops.push({ type: '-', line: oldLines[i++] });
  }
  while (j < n) {
    ops.push({ type: '+', line: newLines[j++] });
  }

  // Keep changed lines plus up to 2 surrounding context lines
  const keep = new Array<boolean>(ops.length).fill(false);
  for (let k = 0; k < ops.length; k++) {
    if (ops[k].type !== ' ') {
      for (
        let c = Math.max(0, k - 2);
        c <= Math.min(ops.length - 1, k + 2);
        c++
      ) {
        keep[c] = true;
      }
    }
  }

  return ops
    .filter((_op, idx) => keep[idx])
    .map((op) => `${op.type === ' ' ? ' ' : op.type} ${op.line}`);
}
