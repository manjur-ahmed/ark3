// Semantic validation of a mapped response. "Valid" means it satisfies the
// contract, not that the upstream returned HTTP 200.

import { OperationDefinition } from '../operations/registry';

export type OutputVerdict =
  | { valid: true; quality: number; completeness: number }
  | { valid: false; reason: 'empty_response' | 'missing_required' | 'wrong_identity'; detail: string };

function get(data: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as any)[part] : undefined), data);
}

export function checkOutput(op: OperationDefinition, input: Record<string, string>, data: Record<string, unknown>): OutputVerdict {
  const values = op.output.map((f) => get(data, f.path));
  if (values.every((v) => v === null || v === undefined)) {
    return { valid: false, reason: 'empty_response', detail: 'no contract fields present' };
  }
  for (const field of op.output) {
    const value = get(data, field.path);
    if (field.required && (value === null || value === undefined || value === '')) {
      return { valid: false, reason: 'missing_required', detail: `${field.path} is required` };
    }
    if (field.identityOf) {
      const expected = input[field.identityOf];
      const actual = typeof value === 'string' ? value : String(value);
      const same = field.caseInsensitive ? actual.toLowerCase() === expected.toLowerCase() : actual === expected;
      if (!same) return { valid: false, reason: 'wrong_identity', detail: `${field.path} does not match the requested ${field.identityOf}` };
    }
  }
  const optional = op.output.filter((f) => !f.required);
  const present = optional.filter((f) => get(data, f.path) !== null && get(data, f.path) !== undefined).length;
  const completeness = optional.length ? present / optional.length : 1;
  // Quality combines field coverage with having passed the semantic checks.
  // It is not a claim that the data is true.
  return { valid: true, completeness, quality: 0.5 + 0.5 * completeness };
}
