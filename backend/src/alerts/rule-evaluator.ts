import { safeRegexTest } from './safe-regex';

export type AlertScopeType =
  'ALL' | 'CUSTOM_FEED' | 'TAG' | 'SOURCE' | 'WATCHLIST';

export type AlertMatchMode = 'ALL' | 'ANY';

export type AlertConditionField =
  'title' | 'content' | 'url' | 'diff_text' | 'diff_number';

export type AlertConditionOperator =
  'contains' | 'not_contains' | 'equals' | 'regex' | 'not_regex' | 'gt' | 'lt';

export interface AlertCondition {
  field: AlertConditionField;
  operator: AlertConditionOperator;
  value: string;
}

export interface AlertEvaluationTarget {
  title?: string | null;
  content?: string | null;
  url?: string | null;
  diffText?: string | null;
  diffNumber?: number | null;
}

/**
 * Parse a numeric value from plain numbers or formatted currency/metric text
 * (e.g. "89.90", "$1,299.50", "R$ 49,90", "-5.25").
 */
export function extractNumericValue(
  raw: string | number | null | undefined,
): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  if (!text) return null;

  const match = text.match(/-?\d[\d.,]*/);
  if (!match) return null;
  let token = match[0];

  const lastDot = token.lastIndexOf('.');
  const lastComma = token.lastIndexOf(',');

  if (lastDot !== -1 && lastComma !== -1) {
    if (lastComma > lastDot) {
      // European / PT-BR style: 1.299,90
      token = token.replace(/\./g, '').replace(',', '.');
    } else {
      // US style: 1,299.90
      token = token.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    const decimals = token.length - lastComma - 1;
    if (decimals === 3 && token.indexOf(',') === lastComma) {
      // Ambiguous 3-digit group (e.g. 1,200) -> thousands separator
      token = token.replace(/,/g, '');
    } else {
      token = token.replace(/,/g, '.');
    }
  } else if ((token.match(/\./g) ?? []).length > 1) {
    token = token.replace(/\./g, '');
  }

  const parsed = Number(token);
  return Number.isFinite(parsed) ? parsed : null;
}

function resolveFieldString(
  field: AlertConditionField,
  target: AlertEvaluationTarget,
): string {
  switch (field) {
    case 'title':
      return target.title ?? '';
    case 'content':
      return target.content ?? '';
    case 'url':
      return target.url ?? '';
    case 'diff_text':
      return target.diffText ?? '';
    case 'diff_number':
      return target.diffNumber !== null && target.diffNumber !== undefined
        ? String(target.diffNumber)
        : (target.diffText ?? '');
  }
}

export function evaluateCondition(
  condition: AlertCondition,
  target: AlertEvaluationTarget,
): boolean {
  const expected = String(condition.value ?? '');

  if (condition.operator === 'gt' || condition.operator === 'lt') {
    const actualNum =
      condition.field === 'diff_number' &&
      typeof target.diffNumber === 'number' &&
      Number.isFinite(target.diffNumber)
        ? target.diffNumber
        : extractNumericValue(resolveFieldString(condition.field, target));
    const expectedNum = extractNumericValue(expected);
    if (actualNum === null || expectedNum === null) return false;
    return condition.operator === 'gt'
      ? actualNum > expectedNum
      : actualNum < expectedNum;
  }

  const actual = resolveFieldString(condition.field, target);

  switch (condition.operator) {
    case 'contains':
      return (
        expected.length > 0 &&
        actual.toLowerCase().includes(expected.toLowerCase())
      );
    case 'not_contains':
      return (
        expected.length > 0 &&
        !actual.toLowerCase().includes(expected.toLowerCase())
      );
    case 'equals':
      return actual.trim().toLowerCase() === expected.trim().toLowerCase();
    case 'regex':
      return safeRegexTest(expected, actual);
    case 'not_regex':
      return !safeRegexTest(expected, actual);
    default:
      return false;
  }
}

export function evaluateRuleConditions(
  matchMode: AlertMatchMode,
  conditions: AlertCondition[],
  target: AlertEvaluationTarget,
): boolean {
  if (!Array.isArray(conditions) || conditions.length === 0) {
    return false;
  }
  if (matchMode === 'ANY') {
    return conditions.some((c) => evaluateCondition(c, target));
  }
  return conditions.every((c) => evaluateCondition(c, target));
}
