// Synthetic mock upstreams for local development and tests. No real
// provider, marketplace or data is involved; every payload is invented.
//
// Providers (each its own fake supplier and failure domain):
//   a  Instagram post + profile    GET /provider-a/v1/post?code=   GET /provider-a/v1/profile?username=
//   b  Instagram post only         GET /provider-b/posts/{shortcode}
//   c  Instagram profile only      GET /provider-c/profile?user=
//   d  Instagram post only         POST /provider-d/lookup {shortcode}
//   t  TikTok video                GET /provider-t/video?id=
//
// Every request needs an X-Mock-Key header; the key "invalid" gets 401.
//
// Control (for tests and the README walkthrough):
//   POST /__control {"provider":"a","mode":"timeout","latencyMs":0}
//     modes: ok | invalid_200 | wrong_identity | empty_200 | timeout |
//            error_500 | rate_limit_429 | auth_401 | not_found_404 | drift
//   POST /__reset              all providers back to ok, counters to 0
//   GET  /__calls              upstream call counts per provider
//   GET  /__whoami             credential check (200 or 401)
//   GET  /__subscriptions      the synthetic subscriptions this key holds

import { createServer } from 'node:http';

const PORT = Number(process.env.MOCK_PORT ?? 4010);
const PROVIDERS = ['a', 'b', 'c', 'd', 't'];
let state = {};
let calls = {};
function reset() {
  state = Object.fromEntries(PROVIDERS.map((p) => [p, { mode: 'ok', latencyMs: 0 }]));
  calls = Object.fromEntries(PROVIDERS.map((p) => [p, 0]));
}
reset();

const SUBSCRIPTIONS = [
  { template: 'mock.provider_a.post', name: 'Provider A - Post lookup', supplier: 'Mock Provider A', failureDomain: 'mock-a', method: 'GET', path: '/provider-a/v1/post', costMicros: 2000 },
  { template: 'mock.provider_a.profile', name: 'Provider A - Profile lookup', supplier: 'Mock Provider A', failureDomain: 'mock-a', method: 'GET', path: '/provider-a/v1/profile', costMicros: 2000 },
  { template: 'mock.provider_b.post', name: 'Provider B - Posts', supplier: 'Mock Provider B', failureDomain: 'mock-b', method: 'GET', path: '/provider-b/posts/{shortcode}', costMicros: 1000 },
  { template: 'mock.provider_c.profile', name: 'Provider C - Profiles', supplier: 'Mock Provider C', failureDomain: 'mock-c', method: 'GET', path: '/provider-c/profile', costMicros: null },
  { template: 'mock.provider_d.post', name: 'Provider D - Lookup', supplier: 'Mock Provider D', failureDomain: 'mock-d', method: 'POST', path: '/provider-d/lookup', costMicros: 3000 },
  { template: 'mock.provider_t.video', name: 'Provider T - TikTok video', supplier: 'Mock Provider T', failureDomain: 'mock-t', method: 'GET', path: '/provider-t/video', costMicros: 1500 },
];

const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
};

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
  });
}

// Deterministic synthetic values derived from the identifier.
const seed = (s) => [...s].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % 100000, 7);

const payloads = {
  a_post: (code, mode) => {
    const n = seed(code);
    if (mode === 'drift') return { item: { code, like_total: n } };
    return {
      result: {
        id: 100000 + n,
        shortcode: mode === 'wrong_identity' ? 'someoneelse' : code,
        caption: `Synthetic caption for ${code}`,
        likes: mode === 'invalid_200' ? 'lots' : n % 5000,
        comments: n % 300,
        taken_at: 1767225600 + n,
        owner: { username: `mock_user_${n % 97}` },
      },
    };
  },
  a_profile: (username, mode) => {
    const n = seed(username);
    if (mode === 'drift') return { profile: { handle: username } };
    return {
      result: {
        username: mode === 'wrong_identity' ? 'someone_else' : username,
        full_name: `Mock ${username}`,
        biography: null,
        followers: mode === 'invalid_200' ? -5 : n * 3,
        following: n % 500,
        posts: n % 900,
        is_private: false,
      },
    };
  },
  b_post: (code, mode) => {
    const n = seed(code);
    if (mode === 'drift') return { data: { shortcode: code } };
    return {
      data: {
        code: mode === 'wrong_identity' ? 'someoneelse' : code,
        text: `Synthetic caption for ${code}`,
        like_count: mode === 'invalid_200' ? 4.5 : n % 5000,
        comment_count: null,
        timestamp: new Date((1767225600 + n) * 1000).toISOString(),
        user: { handle: `mock_user_${n % 97}` },
      },
    };
  },
  c_profile: (user, mode) => {
    const n = seed(user);
    if (mode === 'drift') return { u: { name: user } };
    return {
      user: {
        name: mode === 'wrong_identity' ? 'someone_else' : user,
        display: `Mock ${user}`,
        bio: 'Synthetic bio',
        stats: { followers: mode === 'invalid_200' ? '10k' : String(n * 3), following: String(n % 500), media: String(n % 900) },
        url: `https://example.com/${encodeURIComponent(user)}`,
        private: false,
      },
    };
  },
  d_post: (code, mode) => {
    const n = seed(code);
    if (mode === 'drift') return { p: { code } };
    return {
      post: {
        shortcode: mode === 'wrong_identity' ? 'someoneelse' : code,
        caption: null,
        likes: mode === 'invalid_200' ? '42k' : String(n % 5000),
        posted_ms: (1767225600 + n) * 1000,
        author: `mock_user_${n % 97}`,
      },
    };
  },
  t_video: (id, mode) => {
    const n = seed(id);
    if (mode === 'drift') return { video: { id } };
    return {
      aweme: {
        aweme_id: mode === 'wrong_identity' ? '7000000000000000999' : id,
        desc: 'Synthetic video',
        stats: { play: mode === 'invalid_200' ? null : n * 10, digg: n },
        create_time: 1767225600 + n,
        author: { unique_id: `mock_creator_${n % 50}` },
      },
    };
  },
};

async function handleProvider(req, res, provider, build, id) {
  calls[provider] += 1;
  const key = req.headers['x-mock-key'];
  if (!key || key === 'invalid') return json(res, 401, { message: 'Invalid API key' });
  const { mode, latencyMs } = state[provider];
  if (latencyMs) await new Promise((r) => setTimeout(r, latencyMs));
  switch (mode) {
    case 'timeout':
      return; // never answers; the gateway must abort
    case 'error_500':
      return json(res, 500, { message: 'Internal error' });
    case 'rate_limit_429':
      return json(res, 429, { message: 'Too many requests' }, { 'retry-after': '2' });
    case 'auth_401':
      return json(res, 401, { message: 'Invalid API key' });
    case 'not_found_404':
      return json(res, 404, { message: 'Not found' });
    case 'empty_200':
      return json(res, 200, {});
    default:
      if (!id) return json(res, 400, { message: 'missing identifier' });
      return json(res, 200, build(id, mode));
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname;
  try {
    if (path === '/__control' && req.method === 'POST') {
      const body = await readBody(req);
      if (!PROVIDERS.includes(body.provider)) return json(res, 400, { error: 'unknown provider' });
      state[body.provider] = { mode: body.mode ?? 'ok', latencyMs: Number(body.latencyMs ?? 0) };
      return json(res, 200, state);
    }
    if (path === '/__reset' && req.method === 'POST') {
      reset();
      return json(res, 200, { ok: true });
    }
    if (path === '/__calls') return json(res, 200, calls);
    if (path === '/__whoami') {
      const key = req.headers['x-mock-key'];
      return key && key !== 'invalid' ? json(res, 200, { ok: true }) : json(res, 401, { message: 'Invalid API key' });
    }
    if (path === '/__subscriptions') {
      const key = req.headers['x-mock-key'];
      if (!key || key === 'invalid') return json(res, 401, { message: 'Invalid API key' });
      return json(res, 200, { subscriptions: SUBSCRIPTIONS });
    }
    if (path === '/provider-a/v1/post' && req.method === 'GET') return handleProvider(req, res, 'a', payloads.a_post, url.searchParams.get('code'));
    if (path === '/provider-a/v1/profile' && req.method === 'GET') return handleProvider(req, res, 'a', payloads.a_profile, url.searchParams.get('username'));
    const b = path.match(/^\/provider-b\/posts\/([^/]+)$/);
    if (b && req.method === 'GET') return handleProvider(req, res, 'b', payloads.b_post, decodeURIComponent(b[1]));
    if (path === '/provider-c/profile' && req.method === 'GET') return handleProvider(req, res, 'c', payloads.c_profile, url.searchParams.get('user'));
    if (path === '/provider-d/lookup' && req.method === 'POST') {
      const body = await readBody(req);
      return handleProvider(req, res, 'd', payloads.d_post, typeof body.shortcode === 'string' ? body.shortcode : null);
    }
    if (path === '/provider-t/video' && req.method === 'GET') return handleProvider(req, res, 't', payloads.t_video, url.searchParams.get('id'));
    return json(res, 404, { message: 'no such mock route' });
  } catch (error) {
    return json(res, 500, { message: String(error) });
  }
});

server.listen(PORT, () => console.log(`mock upstreams listening on http://localhost:${PORT}`));
