const MAX_REGEX_LENGTH = 200;
const MAX_REGEX_INPUT_LENGTH = 10_000;

export interface RegexValidationResult {
  valid: boolean;
  reason?: string;
  regex?: RegExp;
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function readBracedQuantifier(
  pattern: string,
  index: number,
): { endIndex: number; maxRepeats: number } | null {
  if (pattern[index] !== '{') return null;
  let i = index + 1;
  let minStr = '';
  while (i < pattern.length && isDigit(pattern[i])) {
    minStr += pattern[i++];
  }
  if (!minStr) return null;

  if (pattern[i] === '}') {
    const n = Number(minStr);
    return { endIndex: i, maxRepeats: n };
  }
  if (pattern[i] !== ',') return null;
  i++;

  let maxStr = '';
  while (i < pattern.length && isDigit(pattern[i])) {
    maxStr += pattern[i++];
  }
  if (pattern[i] !== '}') return null;

  const maxRepeats = maxStr ? Number(maxStr) : Infinity;
  return { endIndex: i, maxRepeats };
}

function readQuantifier(
  pattern: string,
  index: number,
): {
  endIndex: number;
  unbounded: boolean;
  repeatsMoreThanOnce: boolean;
} | null {
  const ch = pattern[index];
  if (ch === '+' || ch === '*') {
    let end = index;
    if (pattern[index + 1] === '?' || pattern[index + 1] === '+') {
      end++;
    }
    return { endIndex: end, unbounded: true, repeatsMoreThanOnce: true };
  }
  if (ch === '?') {
    let end = index;
    if (pattern[index + 1] === '?' || pattern[index + 1] === '+') {
      end++;
    }
    return { endIndex: end, unbounded: false, repeatsMoreThanOnce: false };
  }
  if (ch === '{') {
    const braced = readBracedQuantifier(pattern, index);
    if (!braced) return null;
    let end = braced.endIndex;
    if (pattern[end + 1] === '?' || pattern[end + 1] === '+') {
      end++;
    }
    return {
      endIndex: end,
      unbounded: braced.maxRepeats === Infinity,
      repeatsMoreThanOnce: braced.maxRepeats > 1,
    };
  }
  return null;
}

/**
 * Detect common catastrophic backtracking (ReDoS) constructs:
 * - nested quantifiers such as `(a+)+`, `(a*)*`, `([a-z]+){2,}`, `(a|b+)+`
 * - backreferences (`\1` .. `\9`)
 * - multiple unbounded wildcards in the same group/branch (`.*.*.*`)
 */
export function hasCatastrophicBacktrackingRisk(
  pattern: string,
): string | null {
  interface GroupState {
    hasInnerQuantifier: boolean;
    hasAlternation: boolean;
    unboundedWildcards: number;
  }

  const stack: GroupState[] = [
    { hasInnerQuantifier: false, hasAlternation: false, unboundedWildcards: 0 },
  ];
  let inCharClass = false;
  let lastWasQuantifiableWildcard = false;

  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];

    if (ch === '\\') {
      const next = pattern[i + 1];
      if (!next) return 'Trailing escape character';
      if (!inCharClass && next >= '1' && next <= '9') {
        return 'Backreferences are not allowed in alert regex patterns';
      }
      lastWasQuantifiableWildcard = false;
      i++;
      continue;
    }

    if (inCharClass) {
      if (ch === ']') {
        inCharClass = false;
      }
      continue;
    }

    if (ch === '[') {
      inCharClass = true;
      lastWasQuantifiableWildcard = false;
      continue;
    }

    if (ch === '(') {
      lastWasQuantifiableWildcard = false;
      stack.push({
        hasInnerQuantifier: false,
        hasAlternation: false,
        unboundedWildcards: 0,
      });
      continue;
    }

    if (ch === ')') {
      lastWasQuantifiableWildcard = false;
      if (stack.length <= 1) continue;
      const closed = stack.pop()!;
      const parent = stack[stack.length - 1];
      const q = readQuantifier(pattern, i + 1);
      if (q) {
        if (q.repeatsMoreThanOnce && closed.hasInnerQuantifier) {
          return 'Nested quantifiers are not allowed (ReDoS risk)';
        }
        if (q.repeatsMoreThanOnce && closed.hasAlternation) {
          // Conservative guard on quantified alternations unless trivial single chars
          parent.hasInnerQuantifier = true;
        }
        if (q.repeatsMoreThanOnce) {
          parent.hasInnerQuantifier = true;
        }
        i = q.endIndex;
      } else if (closed.hasInnerQuantifier) {
        parent.hasInnerQuantifier = true;
      }
      continue;
    }

    if (ch === '|') {
      stack[stack.length - 1].hasAlternation = true;
      lastWasQuantifiableWildcard = false;
      continue;
    }

    if (ch === '.') {
      lastWasQuantifiableWildcard = true;
      continue;
    }

    const q = readQuantifier(pattern, i);
    if (q) {
      const current = stack[stack.length - 1];
      if (q.repeatsMoreThanOnce) {
        current.hasInnerQuantifier = true;
      }
      if (q.unbounded && lastWasQuantifiableWildcard) {
        current.unboundedWildcards++;
        if (current.unboundedWildcards > 2) {
          return 'Too many unbounded wildcards in a single pattern';
        }
      }
      lastWasQuantifiableWildcard = false;
      i = q.endIndex;
      continue;
    }

    lastWasQuantifiableWildcard = false;
  }

  return null;
}

export function validateRegexPattern(pattern: string): RegexValidationResult {
  if (typeof pattern !== 'string' || pattern.length === 0) {
    return { valid: false, reason: 'Regex pattern must be a non-empty string' };
  }
  if (pattern.length > MAX_REGEX_LENGTH) {
    return {
      valid: false,
      reason: `Regex pattern exceeds maximum length of ${MAX_REGEX_LENGTH} characters`,
    };
  }

  const risk = hasCatastrophicBacktrackingRisk(pattern);
  if (risk) {
    return { valid: false, reason: risk };
  }

  try {
    const regex = new RegExp(pattern, 'i');
    return { valid: true, regex };
  } catch (err) {
    return {
      valid: false,
      reason: err instanceof Error ? err.message : 'Invalid regular expression',
    };
  }
}

export function safeRegexTest(pattern: string, input: string): boolean {
  const validation = validateRegexPattern(pattern);
  if (!validation.valid || !validation.regex) {
    return false;
  }
  const bounded =
    input.length > MAX_REGEX_INPUT_LENGTH
      ? input.slice(0, MAX_REGEX_INPUT_LENGTH)
      : input;
  return validation.regex.test(bounded);
}
