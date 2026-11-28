import { getOperation } from '../operations/registry';
import { proposeWithOpenAi, redactSample } from './ai-mapper';
import { testMapping } from './proposer';

const post = getOperation('instagram.get_post', '1.0')!;

function fakeOpenAi(content: unknown, capture?: (body: any) => void): typeof fetch {
  return (_url: string, init: RequestInit) => {
    capture?.(JSON.parse(init.body as string));
    return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }), { status: 200 }));
  };
}

const SAMPLE = {
  item: { code: 'abc12345', likes: '42', author: { name: 'someone' }, created: 1767225600 },
  api_key: 'sk-live-should-never-leave',
  session_token: 'tok',
};

const GOOD = {
  operation: 'instagram.get_post',
  pathTemplate: '',
  requestParams: [{ from: 'shortcode', in: 'query', name: 'code' }],
  responseFields: [
    { from: '/item/code', to: 'shortcode', transform: 'string' },
    { from: '/item/likes', to: 'like_count', transform: 'int_from_string' },
    { from: '/item/author/name', to: 'author.username', transform: 'string' },
    { from: '/item/created', to: 'published_at', transform: 'unix_seconds' },
  ],
  sampleInput: [{ field: 'shortcode', value: 'abc12345' }],
  confidence: 0.92,
  notes: 'likes is a numeric string',
};

describe('AI mapper', () => {
  it('redacts secret-looking keys, long strings and long arrays before prompting', () => {
    const out = redactSample({ api_key: 'x', nested: { Authorization: 'Bearer y', list: [1, 2, 3, 4, 5] }, text: 'a'.repeat(400) }) as any;
    expect(out.api_key).toBe('[redacted]');
    expect(out.nested.Authorization).toBe('[redacted]');
    expect(out.nested.list).toHaveLength(3);
    expect(out.text.length).toBeLessThan(310);
  });

  it('never sends credentials to the model and uses a strict JSON schema', async () => {
    let sent: any;
    await proposeWithOpenAi(
      { apiKey: 'k', model: 'test-model' },
      { method: 'GET', path: '/post' },
      { query: { code: 'abc12345' } },
      SAMPLE,
      fakeOpenAi(GOOD, (b) => (sent = b)),
    );
    const prompt = JSON.stringify(sent.messages);
    expect(prompt).not.toContain('sk-live-should-never-leave');
    expect(prompt).not.toContain('"tok"');
    expect(sent.response_format.json_schema.strict).toBe(true);
    expect(sent.temperature).toBe(0);
  });

  it('turns a good proposal into a mapping that passes the same fixture tests', async () => {
    const p = await proposeWithOpenAi(
      { apiKey: 'k', model: 'm' },
      { method: 'GET', path: '/post' },
      { query: { code: 'abc12345' } },
      SAMPLE,
      fakeOpenAi(GOOD),
    );
    expect(p.operation?.slug).toBe('instagram.get_post');
    const tests = testMapping(post, {
      operation: post.slug,
      operationVersion: '1.0',
      mapping: p.mapping,
      fixture: { input: p.sampleInput, response: SAMPLE },
      provenance: { kind: 'ai' },
    });
    expect(tests.every((t) => t.passed)).toBe(true);
  });

  it('a hallucinated field or wrong identity fails validation, so it cannot be published', async () => {
    const bad = { ...GOOD, responseFields: [...GOOD.responseFields.slice(1), { from: '/item/not_there', to: 'shortcode', transform: 'string' }] };
    const p = await proposeWithOpenAi({ apiKey: 'k', model: 'm' }, { method: 'GET', path: '/post' }, null, SAMPLE, fakeOpenAi(bad));
    const tests = testMapping(post, {
      operation: post.slug,
      operationVersion: '1.0',
      mapping: p.mapping,
      fixture: { input: p.sampleInput, response: SAMPLE },
      provenance: { kind: 'ai' },
    });
    expect(tests.find((t) => t.name === 'fixture satisfies contract')?.passed).toBe(false);
  });

  it('maps "none" to no operation and clamps confidence', async () => {
    const p = await proposeWithOpenAi(
      { apiKey: 'k', model: 'm' },
      { method: 'GET', path: '/x' },
      null,
      {},
      fakeOpenAi({ ...GOOD, operation: 'none', confidence: 7 }),
    );
    expect(p.operation).toBeNull();
    expect(p.confidence).toBe(1);
  });
});
