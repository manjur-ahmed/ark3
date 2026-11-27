import { getOperation } from '../operations/registry';
import { applyResponseMapping, applyTransform, buildUpstreamRequest, MappingError, validateMapping } from './mapping';
import { TEMPLATES } from './templates';
import { testMapping } from '../control/proposer';

const post = getOperation('instagram.get_post', '1.0')!;

describe('mapping DSL', () => {
  it.each(TEMPLATES.map((t) => [t.key, t]))('template %s passes static validation and fixture tests', (_k, t) => {
    const op = getOperation(t.operation, t.operationVersion)!;
    expect(validateMapping(t.mapping, op)).toEqual([]);
    expect(testMapping(op, { ...t, provenance: { kind: 'template', ref: t.key } }).every((x) => x.passed)).toBe(true);
  });

  it('rejects reserved headers, unknown fields, bad pointers and unknown transforms', () => {
    const problems = validateMapping(
      {
        request: { params: [{ from: 'shortcode', in: 'header', name: 'X-RapidAPI-Key' }] },
        response: {
          fields: [
            { from: 'result.likes', to: 'like_count', transform: 'int_strict' },
            { from: '/x', to: 'nonexistent', transform: 'string' },
            { from: '/y', to: 'caption', transform: 'eval' },
          ],
        },
      },
      post,
    );
    expect(problems.join('\n')).toMatch(/reserved/);
    expect(problems.join('\n')).toMatch(/not a valid JSON Pointer/);
    expect(problems.join('\n')).toMatch(/unknown output field/);
    expect(problems.join('\n')).toMatch(/not allowed/);
    expect(problems.join('\n')).toMatch(/required output field "shortcode"/);
  });

  it('encodes request values and can never change the host', () => {
    const req = buildUpstreamRequest(
      { request: { params: [{ from: 'shortcode', in: 'path', name: 'shortcode' }] }, response: { fields: [] } },
      { method: 'GET', baseUrl: 'https://api.example.com', path: '/posts/{shortcode}', staticHeaders: {} },
      { shortcode: '../../@evil.com/x?y=1' },
    );
    expect(new URL(req.url).host).toBe('api.example.com');
    expect(req.url).toContain('%2F');
  });

  it('strict converters refuse lossy input', () => {
    expect(() => applyTransform('int_strict', 4.5)).toThrow(MappingError);
    expect(() => applyTransform('int_strict', -1)).toThrow(MappingError);
    expect(() => applyTransform('int_from_string', '42k')).toThrow(MappingError);
    expect(() => applyTransform('int_from_string', '1e3')).toThrow(MappingError);
    expect(applyTransform('int_from_string', '42')).toBe(42);
    expect(() => applyTransform('iso_datetime', '2026-01-01')).toThrow(MappingError); // no timezone
    expect(applyTransform('iso_datetime', '2026-01-01T01:00:00+01:00')).toBe('2026-01-01T00:00:00.000Z');
    expect(() => applyTransform('url_https', 'http://x.com')).toThrow(MappingError);
  });

  it('leaves missing optional fields as null, never zero or empty', () => {
    const data = applyResponseMapping(TEMPLATES[0].mapping, post, { result: { shortcode: 'abcde', owner: { username: 'u' } } });
    expect(data).toEqual({
      id: null,
      shortcode: 'abcde',
      caption: null,
      like_count: null,
      comment_count: null,
      published_at: null,
      author: { username: 'u' },
    });
  });

  it('a fixture mismatch blocks publication', () => {
    const t = TEMPLATES[0];
    const tests = testMapping(post, {
      ...t,
      fixture: { input: { shortcode: 'abcde' }, response: { result: { shortcode: 'other', owner: { username: 'u' } } } },
      provenance: { kind: 'template', ref: '' },
    });
    expect(tests.find((x) => x.name === 'fixture satisfies contract')?.passed).toBe(false);
  });
});
