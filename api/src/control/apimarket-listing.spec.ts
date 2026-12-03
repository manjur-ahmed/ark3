import { parseApiMarketHtml, parseApiMarketLink } from './apimarket-listing';

const page = (product: unknown) =>
  `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { publicProduct: product } } })}</script></html>`;

const plan = (endpoints: Array<{ path: string; requestType: string }>, apiPrefix: string) => ({ currentProductConfig: { apiPrefix, endpoints } });

// Written like API.market's template, ending with a status-code table that must not be read as inputs.
const TEMPLATE = `# Instagram Profile API

## API Documentation

### Base URL

\`\`\`
https://prod.api.market/api/v1/livewebapis/instagram-profile
\`\`\`

### Endpoints

#### 1. Instagram Profile

Get an Instagram account's public profile by handle.

**Method:** \`POST\`

**Endpoint:** \`/instagram/profile\`

**Parameters:**

| Name | In | Description | Type | Required |
|---|---|---|---|---|
| \`handle\` | body | Instagram username without the @. | string | Yes |

**Example Request:**

\`\`\`bash
curl -X POST 'https://prod.api.market/api/v1/livewebapis/instagram-profile/instagram/profile' \\
  -H 'x-api-market-key: YOUR_API_KEY' \\
  -d '{"handle": "nasa"}'
\`\`\`

**Example Response (200 OK):**

\`\`\`json
{ "found": true, "data": { "handle": "nasa", "followers": 104231918 } }
\`\`\`

When nothing matches the input, the API returns \`404\`:

\`\`\`json
{ "found": false, "data": null }
\`\`\`

## Status Codes

| Code | Status | Description |
|---|---|---|
| 200 | OK | Success |
| 400 | Bad Request | Missing input |
`;

// Paths first mentioned in passing, then defined by their own sections and call URLs.
const ASYNC = `## API Documentation

### Asynchronous Processing
1. Send a POST request to \`/predictions\`.
2. Poll GET \`/predictions/{id}\` with that ID.

#### Create a Prediction
\`\`\`bash
curl -X POST "https://prod.api.market/api/v1/magicapi/upscaler/predictions" -d '{"image": "https://x/y.jpg", "scale": 2}'
\`\`\`

Response (201 Created):
\`\`\`json
{ "id": "abc", "status": "starting" }
\`\`\`

#### Check Prediction Status
\`\`\`bash
curl -X GET "https://prod.api.market/api/v1/magicapi/upscaler/predictions/{id}"
\`\`\`

Response when the prediction has finished (200 OK):
\`\`\`json
{ "id": "abc", "status": "succeeded", "output": "https://x/out.jpg" }
\`\`\`
`;

describe('API.market links', () => {
  it('reads a product page and a call URL as the same product', () => {
    const want = {
      kind: 'apimarket',
      provider: 'livewebapis',
      product: 'instagram-profile',
      url: 'https://api.market/store/livewebapis/instagram-profile',
    };
    expect(parseApiMarketLink('https://api.market/store/livewebapis/instagram-profile')).toEqual(want);
    expect(parseApiMarketLink('https://prod.api.market/api/v1/livewebapis/instagram-profile/instagram/profile')).toEqual(want);
  });
  it('ignores other links', () => {
    expect(parseApiMarketLink('https://zylalabs.com/api/1/x')).toBeNull();
    expect(parseApiMarketLink('https://api.market/pricing')).toBeNull();
  });
});

describe('API.market product pages', () => {
  it('reads a templated product: the provider, the full call path, inputs and the success example only', () => {
    const listing = parseApiMarketHtml(
      page({
        slug: 'instagram-profile',
        title: 'Instagram Profile API',
        description: TEMPLATE,
        workspace: { slug: 'livewebapis', name: 'livewebapis' },
        pricingPlans: [
          plan([{ path: '/instagram/profile', requestType: 'post' }], 'instagram-profile'),
          plan([{ path: '/instagram/profile', requestType: 'post' }], 'instagram-profile'),
        ],
      }),
      parseApiMarketLink('https://api.market/store/livewebapis/instagram-profile')!,
    );
    expect(listing).toMatchObject({ owner: 'livewebapis', title: 'Instagram Profile API', host: 'prod.api.market' });
    expect(listing.endpoints).toHaveLength(1); // the same endpoint on every plan counts once
    const e = listing.endpoints[0];
    expect(e).toMatchObject({ method: 'POST', route: '/api/v1/livewebapis/instagram-profile/instagram/profile', name: 'Instagram Profile' });
    expect(e.description).toBe("Get an Instagram account's public profile by handle.");
    expect(e.params).toEqual([{ name: 'handle', in: 'body', required: true, description: 'Instagram username without the @.', example: 'nasa' }]);
    expect(e.bodyExample).toEqual({ handle: 'nasa' });
    expect(e.responseExample).toEqual({ found: true, data: { handle: 'nasa', followers: 104231918 } });
  });

  it('finds each endpoint’s own section, not where its path is first mentioned in passing', () => {
    const listing = parseApiMarketHtml(
      page({
        slug: 'upscaler',
        title: 'Upscaler',
        description: ASYNC,
        workspace: { slug: 'magicapi', name: 'MagicAPI' },
        pricingPlans: [
          plan(
            [
              { path: '/predictions', requestType: 'post' },
              { path: '/predictions/{id}', requestType: 'get' },
            ],
            'upscaler',
          ),
        ],
      }),
      parseApiMarketLink('https://api.market/store/magicapi/upscaler')!,
    );
    const [create, check] = listing.endpoints;
    expect(create.name).toBe('Create a Prediction');
    expect(create.params.map((p) => [p.name, p.in, p.example])).toEqual([
      ['image', 'body', 'https://x/y.jpg'],
      ['scale', 'body', '2'],
    ]);
    expect(create.responseExample).toEqual({ id: 'abc', status: 'starting' });
    expect(check.name).toBe('Check Prediction Status');
    expect(check.params).toEqual([{ name: 'id', in: 'path', required: true, description: '' }]);
    expect(check.responseExample).toEqual({ id: 'abc', status: 'succeeded', output: 'https://x/out.jpg' });
  });

  it('keeps endpoints the description doesn’t document, without inputs or examples', () => {
    const listing = parseApiMarketHtml(
      page({
        slug: 'qr',
        title: 'QR',
        description: 'Makes QR codes.',
        workspace: { slug: 'devtoolbox' },
        pricingPlans: [plan([{ path: '/qr', requestType: 'get' }], 'qr')],
      }),
      parseApiMarketLink('https://api.market/store/devtoolbox/qr')!,
    );
    expect(listing.endpoints[0]).toMatchObject({ method: 'GET', route: '/api/v1/devtoolbox/qr/qr', params: [] });
    expect(listing.endpoints[0].responseExample).toBeUndefined();
  });
});
