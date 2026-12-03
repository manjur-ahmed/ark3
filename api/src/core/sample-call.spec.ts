import { buildSampleRequest, hasData, trimExample } from './sample-call';
import { linkMarketplace, quotaRemaining, sampleProblem } from '../control/quickstart.controller';

describe('build-time test calls', () => {
  const ep = {
    method: 'GET' as const,
    base_url: 'https://instagram-looter2.p.rapidapi.com',
    path: '/profile/{username}',
    static_headers: { 'X-RapidAPI-Host': 'instagram-looter2.p.rapidapi.com' },
    sample_request: { query: { fields: 'full_name' }, pathParams: { username: 'nasa' } },
  };

  it('fills the example inputs into the request', () => {
    expect(buildSampleRequest(ep)).toEqual({
      method: 'GET',
      url: 'https://instagram-looter2.p.rapidapi.com/profile/nasa?fields=full_name',
      headers: { accept: 'application/json', 'X-RapidAPI-Host': 'instagram-looter2.p.rapidapi.com' },
    });
  });

  it('makes no call when a path value has no example', () => {
    expect(buildSampleRequest({ ...ep, sample_request: { query: {}, pathParams: {} } })).toBeNull();
  });

  it('keeps a response’s shape but only a few items of each list', () => {
    const live = { items: Array.from({ length: 50 }, (_, i) => ({ id: i, tags: ['a', 'b', 'c', 'd'] })), bio: 'x'.repeat(1000) };
    const trimmed = trimExample(live) as { items: Array<{ tags: string[] }>; bio: string };
    expect(trimmed.items).toHaveLength(3);
    expect(trimmed.items[0].tags).toEqual(['a', 'b', 'c']);
    expect(trimmed.bio.length).toBeLessThan(310);
  });

  it('only keeps responses with data', () => {
    expect([{}, [], null, undefined].map(hasData)).toEqual([false, false, false, false]);
    expect([{ a: 1 }, [1], 'x', 0].map(hasData)).toEqual([true, true, true, true]);
  });

  it('explains a refused call in words', () => {
    expect(sampleProblem(403, undefined, 'RapidAPI')).toMatch(/RapidAPI refused the call \(HTTP 403\): check you’re subscribed/);
    expect(sampleProblem(0, 'timeout')).toBe('the API didn’t answer in time');
  });
});

describe('which platform a pasted link needs', () => {
  it('knows each supported platform', () => {
    expect(linkMarketplace('https://rapidapi.com/irrors-apis/api/instagram-looter2')).toBe('rapidapi');
    expect(linkMarketplace('https://api.market/store/livewebapis/instagram-profile')).toBe('apimarket');
    expect(linkMarketplace('https://zylalabs.com/api-marketplace/data/vinted+api/1234')).toBe('zyla');
    expect(linkMarketplace('https://example.com/docs')).toBeNull();
  });
});

describe('the plan’s remaining quota', () => {
  it('reads the smallest remaining count from the rate-limit headers', () => {
    expect(
      quotaRemaining({
        'x-ratelimit-rapid-free-plans-hard-limit-remaining': '499998',
        'x-ratelimit-requests-remaining': '148',
        'x-ratelimit-requests-limit': '150',
      }),
    ).toBe(148);
    expect(quotaRemaining({})).toBeNull();
  });
});
