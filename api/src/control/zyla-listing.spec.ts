import { fetchPublicPage, isBotCheck } from '../net/page-fetch';
import { parseZylaHtml, parseZylaLink } from './zyla-listing';

// A trimmed copy of a Zyla API page's markup: one GET endpoint and one POST endpoint with a JSON body.
const PAGE = `<html><head><title>Instagram Profile API | Zyla API Hub</title>
<link rel="canonical" href="https://zylalabs.com/api-marketplace/social+media/instagram+profile+api/12390"></head><body>
<div id="accordionExample_23416" data-cy="Endpoint-23416"><span class="endpoint-method-pill endpoint-method-pill--get">GET</span>
<span class="endpoint-name-text"> Get Profile Details </span>
<div class="marketplace-endpoint-description text-break">Retrieve a public profile by username.</div>
<span class="codebox--dark__url">https://zylalabs.com/api/12390/instagram+profile+api/23416/get+profile+details</span>
<table class="spec-table" role="table"><thead><tr><th>Object</th></tr></thead><tbody>
<tr><td><code class="spec-code spec-code--name">username</code></td><td><span class="spec-badge spec-badge--required">Required</span> <span class="spec-desc">username of an user</span></td></tr>
<tr><td><code class="spec-code spec-code--name">nextCursor</code></td><td><span class="spec-badge spec-badge--optional">Optional</span> <span class="spec-desc">page cursor</span></td></tr>
<tr><td><code class="spec-code spec-code--name">Authorization</code></td><td><span class="spec-desc">your key</span></td></tr>
</tbody></table>
<input type="text" class="form-control" value="a92_mm" id="username" name="username">
<code class="responseCode" id="response_0" data-raw-source="{ &quot;data&quot;: { &quot;username&quot;: &quot;a92_mm&quot; } }"></code></div>
<div data-cy="Endpoint-16541"><span class="endpoint-method-pill endpoint-method-pill--post">POST</span>
<span class="endpoint-name-text">Convert text to speech</span>
<span class="codebox--dark__url">https://zylalabs.com/api/12390/instagram+profile+api/16541/convert</span>
<table class="spec-table" role="table"><tbody>
<tr><td><code class="spec-code spec-code--name">Request Body</code></td><td><span class="spec-badge spec-badge--required">Required</span> <span class="spec-desc"> Json </span></td></tr>
</tbody></table>
<textarea class="form-control" id="request_body" name="request_body">{ &quot;text&quot;: &quot;Hi&quot;, &quot;speed&quot;: 2, &quot;opts&quot;: { &quot;a&quot;: 1 } }</textarea>
</div></body></html>`;

describe('Zyla links', () => {
  it('reads an API page link and a call URL as the same API', () => {
    expect(parseZylaLink('https://zylalabs.com/api-marketplace/social+media+%26+networking/instagram+profile+api/12390')?.apiId).toBe('12390');
    expect(parseZylaLink('https://zylalabs.com/api/12390/instagram+profile+api/23416/get+profile+details?username=a')?.apiId).toBe('12390');
  });
  it('ignores links that are not Zyla API links', () => {
    expect(parseZylaLink('https://rapidapi.com/owner/api/name')).toBeNull();
    expect(parseZylaLink('https://zylalabs.com/pricing')).toBeNull();
  });
});

describe('Zyla API pages', () => {
  const listing = parseZylaHtml(PAGE, parseZylaLink('https://zylalabs.com/api/12390/x')!);

  it('reads the API: its title as the provider, the canonical page, zylalabs.com as host', () => {
    expect(listing).toMatchObject({ title: 'Instagram Profile API', owner: 'Instagram Profile API', host: 'zylalabs.com' });
    expect(listing.url).toBe('https://zylalabs.com/api-marketplace/social+media/instagram+profile+api/12390');
  });

  it('reads a GET endpoint: route, inputs with examples, example response; skips the key header', () => {
    const e = listing.endpoints[0];
    expect(e).toMatchObject({ method: 'GET', route: '/api/12390/instagram+profile+api/23416/get+profile+details', name: 'Get Profile Details' });
    expect(e.description).toBe('Retrieve a public profile by username.');
    expect(e.params).toEqual([
      { name: 'username', in: 'query', required: true, description: 'username of an user', example: 'a92_mm' },
      { name: 'nextCursor', in: 'query', required: false, description: 'page cursor' },
    ]);
    expect(e.responseExample).toEqual({ data: { username: 'a92_mm' } });
  });

  it('reads a POST endpoint: each top-level key of the example body becomes a body input', () => {
    const e = listing.endpoints[1];
    expect(e.method).toBe('POST');
    expect(e.bodyExample).toEqual({ text: 'Hi', speed: 2, opts: { a: 1 } });
    expect(e.params.map((p) => [p.name, p.in, p.example])).toEqual([
      ['text', 'body', 'Hi'],
      ['speed', 'body', '2'],
      ['opts', 'body', undefined],
    ]);
  });
});

describe('reading pages behind a bot check', () => {
  const challenge = '<html><head><title>Just a moment...</title></head><body>cloudflare challenge</body></html>';
  const respond = (status: number, body: string) => Promise.resolve(new Response(body, { status }));

  afterEach(() => delete process.env.SCRAPERAPI_KEY);

  it('recognises a bot-check page', () => {
    expect(isBotCheck(403, challenge)).toBe(true);
    expect(isBotCheck(200, '<title>Instagram API</title>')).toBe(false);
  });

  it('uses the page directly when it isn’t blocked, without the page fetcher', async () => {
    const calls: string[] = [];
    const html = await fetchPublicPage('https://example.com/page', (u: string) => (calls.push(u), respond(200, '<p>ok</p>')));
    expect(html).toBe('<p>ok</p>');
    expect(calls).toEqual(['https://example.com/page']);
  });

  it('goes through ScraperAPI only after a bot check, with the key server-side', async () => {
    process.env.SCRAPERAPI_KEY = 'test-key';
    const calls: string[] = [];
    const fake = ((u: string) => (
      calls.push(u),
      u.startsWith('https://api.scraperapi.com/') ? respond(200, '<p>real</p>') : respond(403, challenge)
    )) as typeof fetch;
    expect(await fetchPublicPage('https://zylalabs.com/x', fake)).toBe('<p>real</p>');
    expect(calls[1]).toBe('https://api.scraperapi.com/?api_key=test-key&url=https%3A%2F%2Fzylalabs.com%2Fx');
  });

  it('reports the block when no page fetcher is configured', async () => {
    await expect(fetchPublicPage('https://zylalabs.com/x', () => respond(403, challenge))).rejects.toThrow('HTTP 403');
  });
});
