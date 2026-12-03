import { currentPublicHost, fetchListing, fetchListingSpec, ListingError, parseLink, parseListingHtml, sampleRequestFor } from './rapidapi-listing';

describe('RapidAPI link parsing', () => {
  it('reads a normal listing link', () => {
    expect(parseLink('https://rapidapi.com/OmkarCloud/api/best-vinted-scraper-free-1000-calls')).toEqual({
      kind: 'listing',
      owner: 'OmkarCloud',
      slug: 'best-vinted-scraper-free-1000-calls',
      url: 'https://rapidapi.com/OmkarCloud/api/best-vinted-scraper-free-1000-calls',
    });
  });

  it('reads a display-name listing link with %20s', () => {
    const l = parseLink('https://rapidapi.com/ReefAPI/api/Vinted%20Second-Hand%20Marketplace%20Data%20API');
    expect(l).toMatchObject({ kind: 'listing', owner: 'ReefAPI', slug: 'Vinted Second-Hand Marketplace Data API' });
    expect(l.url).toBe('https://rapidapi.com/ReefAPI/api/Vinted%20Second-Hand%20Marketplace%20Data%20API');
  });

  it('ignores extra listing path segments and query strings (playground, pricing)', () => {
    expect(parseLink('https://rapidapi.com/OmkarCloud/api/best-vinted-scraper-free-1000-calls/playground/apiendpoint_123?x=1')).toMatchObject({
      kind: 'listing',
      slug: 'best-vinted-scraper-free-1000-calls',
    });
  });

  it('reads a *.p.rapidapi.com request URL as host + endpoint + example params', () => {
    expect(parseLink('https://vinted-api3.p.rapidapi.com/search?query=hoodie')).toEqual({
      kind: 'host',
      host: 'vinted-api3.p.rapidapi.com',
      path: '/search',
      query: { query: 'hoodie' },
      url: 'https://vinted-api3.p.rapidapi.com',
    });
  });

  it.each([
    'https://example.com/OmkarCloud/api/x',
    'http://vinted-api3.p.rapidapi.com/search',
    'https://evil.com/?h=vinted-api3.p.rapidapi.com',
    'https://vinted-api3.p.rapidapi.com.evil.com/search',
    'not a url',
  ])('rejects %s', (url) => {
    expect(() => parseLink(url)).toThrow(ListingError);
  });
});

describe('API host', () => {
  it("uses RapidAPI's current public host over a host the docs quote more often", () => {
    const flight = '{"publicdns":[{"proxyMode":"","address":"vinted-second-hand-marketplace-data-api.p.rapidapi.com","current":true,"id":"x"}]}';
    expect(currentPublicHost(flight)).toBe('vinted-second-hand-marketplace-data-api.p.rapidapi.com');
  });
  it('has no answer when the page has no public host record', () => {
    expect(currentPublicHost('{"endpoints":[]}')).toBeUndefined();
  });
});

describe('listings that leave the OpenAPI document out of the page', () => {
  const flight =
    '{"publicdns":[{"address":"instagram-looter2.p.rapidapi.com","current":true}]}' +
    '{"id":"apiversion_1","apiVersionType":"public","endpoints":[{"method":"GET","route":"/profile","name":"Profile"},{"method":"GET","route":"/web-profile","name":"Web profile"}],"spec":null}';
  const html = `<script>self.__next_f.push([1,${JSON.stringify(flight)}])</script>`;
  const ref = { owner: 'irrors-apis', slug: 'instagram-looter2', url: 'https://rapidapi.com/irrors-apis/api/instagram-looter2' };
  const spec = {
    info: { title: 'Instagram Looter' },
    paths: {
      '/profile': {
        get: {
          parameters: [
            { name: 'username', in: 'query', required: false, schema: { default: 'javan' } },
            { name: 'id', in: 'query', required: false, schema: { type: 'number' } },
            { $ref: '#/components/parameters/x-rapidapi-host' },
          ],
        },
      },
      '/web-profile': { get: { parameters: [{ name: 'username', in: 'query', required: true, schema: { default: 'javan' } }] } },
    },
  };

  it('has routes but no inputs from the page alone', () => {
    expect(parseListingHtml(html, ref).endpoints.map((e) => e.params)).toEqual([[], []]);
  });

  it('takes inputs and examples from the separately loaded document', () => {
    const listing = parseListingHtml(html, ref, spec);
    expect(listing.title).toBe('Instagram Looter');
    expect(listing.endpoints[1].params).toEqual([{ name: 'username', in: 'query', required: true, description: '', example: 'javan' }]);
    expect(sampleRequestFor(listing.endpoints[1]).query).toEqual({ username: 'javan' });
  });

  it('fills one optional input when an endpoint has no required ones', () => {
    expect(sampleRequestFor(parseListingHtml(html, ref, spec).endpoints[0]).query).toEqual({ username: 'javan' });
  });

  function fakeRapidApi(graphql: () => Response) {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const impl = (url: string, init?: RequestInit): Promise<Response> => {
      calls.push({ url, init });
      if (url === ref.url) return Promise.resolve(new Response(html, { status: 200 }));
      if (url.endsWith('/gateway/csrf'))
        return Promise.resolve(new Response(JSON.stringify({ csrfToken: 'tok' }), { status: 200, headers: { 'set-cookie': 'csrf=abc; Path=/' } }));
      return Promise.resolve(graphql());
    };
    return { impl, calls };
  }

  it('loads the document the way RapidAPI’s page does when the page has none', async () => {
    const { impl, calls } = fakeRapidApi(() => new Response(JSON.stringify({ data: { exportOpenApiDocument: spec } }), { status: 200 }));
    const listing = await fetchListing(ref.url, impl);
    expect(listing.endpoints[1].params[0].example).toBe('javan');
    const gql = calls.find((c) => c.url.endsWith('/gateway/graphql'))!;
    expect((gql.init!.headers as Record<string, string>)['csrf-token']).toBe('tok');
    expect((gql.init!.headers as Record<string, string>).cookie).toBe('csrf=abc');
    expect(JSON.parse(gql.init!.body as string).variables).toEqual({
      apiOwnerSlug: 'irrors-apis',
      apiSlug: 'instagram-looter2',
      apiVersionId: 'apiversion_1',
    });
  });

  it('still imports the routes if RapidAPI refuses or changes that query', async () => {
    for (const reply of [
      () => new Response('Forbidden', { status: 403 }),
      () => new Response(JSON.stringify({ errors: [{ message: 'nope' }] }), { status: 200 }),
    ]) {
      const listing = await fetchListing(ref.url, fakeRapidApi(reply).impl);
      expect(listing.endpoints).toHaveLength(2);
      expect(listing.endpoints[0].params).toEqual([]);
    }
    await expect(fetchListingSpec(ref, undefined, () => Promise.reject(new Error('down')))).resolves.toBeNull();
  });
});
