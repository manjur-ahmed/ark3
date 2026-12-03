import { capJson } from './gateway-core';

describe('bodies kept in the logs', () => {
  it('keeps small bodies as they are', () => {
    expect(JSON.parse(capJson({ data: { id: '1' } })!)).toEqual({ data: { id: '1' } });
  });
  it('keeps nothing when there is no body', () => {
    expect(capJson(undefined)).toBeNull();
  });
  it('stores a truncated preview of a large body', () => {
    const stored = JSON.parse(capJson({ blob: 'x'.repeat(20_000) })!);
    expect(stored.truncated).toBe(true);
    expect(stored.preview).toHaveLength(16_000);
  });
});
