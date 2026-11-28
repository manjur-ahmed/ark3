import { ListingError, parseLink } from './rapidapi-listing';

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
