// End-to-end acceptance run against a live local stack:
//   docker compose up -d && npm run migrate && npm run build
//   npm run mock & npm run start:control & npm run start:gateway &
//   npm run e2e
// Uses only the synthetic mock marketplace. Exits non-zero on any failure.

import 'dotenv/config';
import Redis from 'ioredis';

const CONTROL = process.env.E2E_CONTROL_URL ?? 'http://127.0.0.1:3000';
const GATEWAY = process.env.E2E_GATEWAY_URL ?? 'http://127.0.0.1:3001';
const MOCK = process.env.ARK3_MOCK_UPSTREAM_URL ?? 'http://localhost:4010';
const MOCK_SECRET = 'demo-mock-key-7f3a9c';
const redis = new Redis(process.env.REDIS_URL);

let passed = 0;
const failures = [];
const transcript = []; // every response body, to scan for leaked secrets
function check(name, condition, detail) {
  if (condition) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL ${name}${detail !== undefined ? `\n       ${JSON.stringify(detail)}` : ''}`);
  }
}

class Client {
  cookie = '';
  async req(method, path, body) {
    const res = await fetch(`${CONTROL}${path}`, {
      method,
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), 'x-ark3-csrf': '1', cookie: this.cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (method === 'DELETE' && res.status !== 200) throw new Error(`DELETE ${path} returned ${res.status}`);
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0];
    const text = await res.text();
    transcript.push(text);
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
  get = (p) => this.req('GET', p);
  post = (p, b = {}) => this.req('POST', p, b);
  patch = (p, b) => this.req('PATCH', p, b);
  del = (p) => this.req('DELETE', p);
}

async function gw(path, key, body) {
  const res = await fetch(`${GATEWAY}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  transcript.push(text);
  return { status: res.status, body: JSON.parse(text) };
}

const mock = (provider, mode, latencyMs = 0) =>
  fetch(`${MOCK}/__control`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider, mode, latencyMs }) });
const calls = async () => (await fetch(`${MOCK}/__calls`)).json();
const allOk = () => Promise.all(['a', 'b', 'c', 'd', 't'].map((p) => mock(p, 'ok')));
async function resetRoutingState() {
  for (const pattern of ['cb:*', 'cd:*', 'pref:*', 'm:*']) {
    const keys = await redis.keys(pattern);
    if (keys.length) await redis.del(...keys);
  }
}

async function publishAll(c, groupId) {
  const proposal = (await c.post(`/control/groups/${groupId}/functions/propose`)).body;
  const published = {};
  for (const p of proposal.proposals) {
    const draft = await c.post(`/control/groups/${groupId}/functions`, {
      operation: p.operation,
      groupSourceIds: p.candidates.filter((x) => x.valid).map((x) => x.groupSourceId),
    });
    const fnId = draft.body.function.id;
    const pub = await c.post(`/control/groups/${groupId}/functions/${fnId}/publish`);
    published[p.functionSlug] = pub.body;
  }
  return { proposal, published };
}

async function main() {
  await fetch(`${MOCK}/__reset`, { method: 'POST' });
  await resetRoutingState();
  const stamp = Date.now();

  console.log('\nAccount and connection');
  const u1 = new Client();
  const signup = await u1.post('/auth/signup', { email: `e2e-${stamp}@example.com`, password: 'correct horse battery' });
  check('signup issues a public user id and no gateway key (keys are per group)', signup.status === 201 && /^[a-z0-9]{12}$/.test(signup.body.user.publicId) && !signup.body.gatewayKey, signup.body);
  const ns = signup.body.user.publicId;
  const allKey = await u1.post('/control/keys', { name: 'All groups', groups: 'all' });
  const key1 = allKey.body.secret;
  const keyResponseIndex = transcript.length - 1;

  const platforms = (await u1.get('/control/platforms')).body.platforms;
  const byM = Object.fromEntries(platforms.map((p) => [p.marketplace, p]));
  check('Zyla and API.market are available; APILayer is not offered', byM.zyla.available && byM.apimarket.available && !byM.apilayer && !byM.datalayer);
  check('RapidAPI discovery capability is shown honestly as unknown', byM.rapidapi.discovery === 'unknown');
  check('direct HTTPS connections are not offered', !byM.direct && (await u1.post('/control/connections', { marketplace: 'direct', label: 'x', secret: 'abcdefgh' })).status === 400);
  check('cannot connect a platform ark3 doesn’t support', (await u1.post('/control/connections', { marketplace: 'apilayer', label: 'x', secret: 'abcdefgh' })).status === 400);
  check('an invalid credential is rejected', (await u1.post('/control/connections', { marketplace: 'mock', label: 'bad', secret: 'invalid' })).status === 422);

  const conn = await u1.post('/control/connections', { marketplace: 'mock', label: 'My mock account', secret: MOCK_SECRET });
  check('mock connection is verified active', conn.body.connection?.status === 'active', conn.body);
  const refresh = await u1.post(`/control/connections/${conn.body.connection.id}/refresh`);
  check('discovery imports only the subscriptions this key holds', refresh.body.imported === 6, refresh.body);
  const list = (await u1.get('/control/connections')).body.connections[0];
  check('credential is masked', list.secret === `••••${MOCK_SECRET.slice(-4)}` && !JSON.stringify(list).includes(MOCK_SECRET));
  const ep = Object.fromEntries(list.endpoints.map((e) => [e.name.split(' - ')[0].replace('Provider ', '') + (e.name.includes('Profile') ? '.profile' : e.name.includes('TikTok') ? '.video' : '.post'), e.id]));

  console.log('\nOnboarding: normalise, example payload, draft test, group key');
  const onb = await u1.get('/control/onboarding');
  check('onboarding status counts connections', onb.body.connections === 1 && onb.body.groups === 0, onb.body);
  const og = await u1.post('/control/groups', { displayName: 'Onboarding demo', endpointIds: [ep['A.post'], ep['B.post']] });
  const ogId = og.body.group.id;
  const ogDetail = (await u1.get(`/control/groups/${ogId}`)).body;
  const srcA = ogDetail.sources.find((x) => x.supplier === 'Mock Provider A');
  const srcB = ogDetail.sources.find((x) => x.supplier === 'Mock Provider B');
  const c0n = await calls();
  const noConsent = await u1.post(`/control/groups/${ogId}/sources/${srcA.id}/normalise`, { consent: false });
  check('normalising needs explicit consent before any upstream call', noConsent.status === 422 && noConsent.body.error.code === 'consent_required' && (await calls()).a === c0n.a, noConsent.body);
  const norm = await u1.post(`/control/groups/${ogId}/sources/${srcA.id}/normalise`, { consent: true });
  check('a consented sample call makes exactly one upstream request', (await calls()).a === c0n.a + 1);
  check('normalisation returns a validated draft mapping', norm.status === 200 && norm.body.valid && norm.body.operation?.slug === 'instagram.get_post', norm.body);
  check('provenance records where the mapping came from', ['ai', 'template'].includes(norm.body.provenance?.kind) && norm.body.provenance?.sampleSource === 'live_call');
  const pasted = await u1.post(`/control/groups/${ogId}/sources/${srcB.id}/normalise`, {
    sampleResponse: { data: { code: 'fixture001', text: 'x', like_count: 1, user: { handle: 'u' } } },
  });
  check('a pasted sample works without any upstream call', pasted.status === 200 && pasted.body.provenance?.sampleSource === 'pasted' && (await calls()).b === c0n.b, pasted.body);
  const badExample = await u1.post(`/control/groups/${ogId}/functions`, { operation: 'instagram.get_post', groupSourceIds: [srcA.id], exampleInput: { shortcode: 'no spaces!' } });
  check('an invalid example payload is rejected', badExample.status === 400 && badExample.body.error.code === 'invalid_example');
  const draft = await u1.post(`/control/groups/${ogId}/functions`, { operation: 'instagram.get_post', groupSourceIds: [srcA.id, srcB.id], exampleInput: { shortcode: 'example123' } });
  const dfn = draft.body.function.id;
  const draftTest = await u1.post(`/control/groups/${ogId}/functions/${dfn}/test`, { input: { shortcode: 'example123' }, draft: true });
  check('a draft can be tested before publishing', draftTest.status === 200 && draftTest.body.status === 200, draftTest.body);
  const unpub = await gw(`/${ns}/onboarding-demo/get_post`, key1, { shortcode: 'example123' });
  check('the draft is not reachable through the gateway yet', unpub.status === 404);
  const testCall = await fetch(`${GATEWAY}/${ns}/onboarding-demo/get_post`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key1}`, 'content-type': 'application/json', 'x-ark3-test': 'true' },
    body: JSON.stringify({ shortcode: 'example123' }),
  });
  check('X-Ark3-Test lets the group key call a draft, marked as a test', testCall.status === 200 && testCall.headers.get('x-ark3-test') === 'true');
  const pingOk = await fetch(`${GATEWAY}/${ns}/onboarding-demo`, { headers: { authorization: `Bearer ${key1}` } });
  const pingBody = await pingOk.json();
  check('connection check: GET on the group endpoint authenticates without any upstream call', pingOk.status === 200 && pingBody.ok === true);
  const pingBad = await fetch(`${GATEWAY}/${ns}/onboarding-demo`, { headers: { authorization: 'Bearer ark3_' + 'x'.repeat(40) } });
  check('connection check rejects a bad key', pingBad.status === 401);
  const pinged = (await u1.get(`/control/groups/${ogId}`)).body.group;
  check('the dashboard sees the connection check', Boolean(pinged.last_ping_at));
  const edited = await u1.patch(`/control/groups/${ogId}/functions/${dfn}`, { exampleInput: { shortcode: 'edited123' } });
  check('the example payload is editable', edited.body.function?.example_input?.shortcode === 'edited123', edited.body.function);
  const gkey = await u1.post('/control/keys', { name: 'Onboarding demo key', groups: [ogId] });
  await u1.post(`/control/groups/${ogId}/functions/${dfn}/publish`);
  const live = await gw(`/${ns}/onboarding-demo/get_post`, gkey.body.secret, { shortcode: 'edited123' });
  check('after publishing, the group key calls the function', live.status === 200 && live.body.data?.shortcode === 'edited123', live.body);
  await u1.del(`/control/groups/${ogId}`);
  await resetRoutingState();

  console.log('\nGroups and functions');
  const g1 =await u1.post('/control/groups', { displayName: 'Instagram APIs', endpointIds: [ep['A.post'], ep['A.profile'], ep['B.post'], ep['C.profile']] });
  check('group gets a URL slug from its name', g1.body.group?.slug === 'instagram-apis', g1.body);
  check('duplicate slug is rejected', (await u1.post('/control/groups', { displayName: 'Instagram APIs' })).status === 409);
  const g1id = g1.body.group.id;
  await u1.patch(`/control/groups/${g1id}`, { policy: { mode: 'priority' } });

  const { proposal } = await publishAll(u1, g1id);
  const postProp = proposal.proposals.find((p) => p.functionSlug === 'get_post');
  const profProp = proposal.proposals.find((p) => p.functionSlug === 'get_profile');
  check('get_post is proposed from A and B only', postProp && postProp.candidates.map((c) => c.provider).sort().join() === 'Mock Provider A,Mock Provider B', postProp);
  check('get_profile is proposed from A and C only', profProp && profProp.candidates.map((c) => c.provider).sort().join() === 'Mock Provider A,Mock Provider C', profProp);

  const g2 = await u1.post('/control/groups', { displayName: 'Instagram Backup', endpointIds: [ep['D.post']] });
  await publishAll(u1, g2.body.group.id);
  const g3 = await u1.post('/control/groups', { displayName: 'TikTok APIs', endpointIds: [ep['T.video']] });
  await publishAll(u1, g3.body.group.id);
  const detail = (await u1.get(`/control/groups/${g2.body.group.id}`)).body;
  check('single-provider group shows insufficient redundancy', detail.health.functions[0]?.redundancyWarning === true, detail.health);

  const POST = `/${ns}/instagram-apis/get_post`;
  console.log('\nGateway routing');
  let r = await gw(POST, key1, { shortcode: 'example123' });
  check('valid request returns a canonical response', r.status === 200 && r.body.data.shortcode === 'example123' && r.body.meta.schema_version === '1.0', r.body);
  check('missing optional fields stay null', r.body.data.comment_count === null || typeof r.body.data.comment_count === 'number');
  check('response never includes raw upstream headers or credentials', !JSON.stringify(r.body).includes(MOCK_SECRET));
  const tik = await gw(`/${ns}/tiktok-apis/get_video`, key1, { video_id: '7000000000000000001' });
  check('TikTok group serves its own function', tik.status === 200 && tik.body.data.id === '7000000000000000001', tik.body);

  await mock('a', 'timeout');
  r = await gw(POST, key1, { shortcode: 'example123' });
  check('provider A timeout -> B succeeds within the deadline', r.status === 200 && r.body.meta.provider === 'Mock Provider B' && r.body.meta.attempts === 2, r.body);
  await allOk();
  await resetRoutingState();

  await mock('a', 'invalid_200');
  r = await gw(POST, key1, { shortcode: 'example123' });
  check('malformed HTTP 200 triggers fallback', r.status === 200 && r.body.meta.attempts === 2, r.body);
  await mock('a', 'wrong_identity');
  r = await gw(POST, key1, { shortcode: 'example123' });
  check('wrong identity triggers fallback', r.status === 200 && r.body.data.shortcode === 'example123' && r.body.meta.attempts === 2, r.body);
  await allOk();
  await resetRoutingState();

  console.log('\nGroup isolation');
  await mock('a', 'error_500');
  await mock('b', 'error_500');
  const before = await calls();
  r = await gw(POST, key1, { shortcode: 'example123' });
  const after = await calls();
  check('all candidates failing returns a stable error body', r.status === 502 && r.body.error?.code === 'upstream_failed' && r.body.error.request_id && r.body.error.retryable === true, r.body);
  check('outage never crosses into another group with a healthy equivalent (D not called)', after.d === before.d && after.c === before.c, { before, after });
  const backup = await gw(`/${ns}/instagram-backup/get_post`, key1, { shortcode: 'example123' });
  check('the other Instagram group still serves from its own source', backup.status === 200 && backup.body.meta.provider === 'Mock Provider D', backup.body);
  await allOk();
  await resetRoutingState();

  console.log('\nInput, auth and scope (all before any upstream call)');
  let c0 = await calls();
  r = await gw(POST, key1, { shortcode: 'not valid!' });
  check('invalid input returns 400', r.status === 400 && r.body.error.code === 'invalid_input', r.body);
  r = await gw(POST, key1, { shortcode: 'example123', extra: 1 });
  check('extra fields are rejected', r.status === 400);
  r = await gw(POST, undefined, { shortcode: 'example123' });
  check('missing key returns 401', r.status === 401);
  r = await gw(POST, 'ark3_' + 'x'.repeat(40), { shortcode: 'example123' });
  check('unknown key returns 401', r.status === 401);

  const u2 = new Client();
  const s2 = await u2.post('/auth/signup', { email: `e2e-other-${stamp}@example.com`, password: 'another long password' });
  const otherKey = (await u2.post('/control/keys', { name: 'k', groups: 'all' })).body.secret;
  r = await gw(POST, otherKey, { shortcode: 'example123' });
  check("another tenant's key is refused for this namespace", r.status === 403 && r.body.error.code === 'namespace_forbidden', r.body);
  check("another tenant cannot read this tenant's groups", (await u2.get(`/control/groups/${g1id}`)).status === 404);
  check("another tenant cannot test this tenant's connection", (await u2.post(`/control/connections/${conn.body.connection.id}/test`)).status === 404);

  const scoped = await u1.post('/control/keys', { name: 'TikTok only', groups: [g3.body.group.id] });
  r = await gw(POST, scoped.body.secret, { shortcode: 'example123' });
  check('a group-scoped key cannot call another group', r.status === 403 && r.body.error.code === 'group_forbidden', r.body);
  r = await gw(`/${ns}/tiktok-apis/get_video`, scoped.body.secret, { video_id: '7000000000000000001' });
  check('a group-scoped key can call its group', r.status === 200);
  await u1.post(`/control/keys/${scoped.body.key.id}/revoke`);
  r = await gw(`/${ns}/tiktok-apis/get_video`, scoped.body.secret, { video_id: '7000000000000000001' });
  check('a revoked key is rejected', r.status === 401);
  r = await gw(`/${ns}/no-such-group/get_post`, key1, { shortcode: 'example123' });
  check('unknown group returns 404 after auth', r.status === 404 && r.body.error.code === 'group_not_found');
  r = await gw(`/${ns}/tiktok-apis/get_post`, key1, { shortcode: 'example123' });
  check('a function from another group is not resolvable here', r.status === 404 && r.body.error.code === 'function_not_found');
  let c1 = await calls();
  // The two successful TikTok calls above are the only upstream traffic.
  check('none of the refused requests reached an upstream', c1.a === c0.a && c1.b === c0.b && c1.d === c0.d && c1.t === c0.t + 1, { c0, c1 });

  console.log('\nRate limiting and quotas');
  await mock('a', 'rate_limit_429');
  r = await gw(POST, key1, { shortcode: 'example123' });
  check('upstream 429 switches to an independently entitled provider', r.status === 200 && r.body.meta.provider === 'Mock Provider B', r.body);
  await mock('a', 'ok');
  c0 = await calls();
  r = await gw(POST, key1, { shortcode: 'example123' });
  c1 = await calls();
  check('Retry-After cooldown is respected (A not called)', c1.a === c0.a && r.status === 200, { c0, c1 });
  await resetRoutingState();

  console.log('\nStable URLs and source removal');
  await u1.patch(`/control/groups/${g1id}`, { displayName: 'Instagram (renamed)' });
  r = await gw(POST, key1, { shortcode: 'example123' });
  check('renaming the group keeps the URL working', r.status === 200);
  check('changing a published slug is refused', (await u1.patch(`/control/groups/${g1id}`, { slug: 'new-slug' })).status === 422);

  const g1detail = (await u1.get(`/control/groups/${g1id}`)).body;
  const bSource = g1detail.sources.find((s) => s.supplier === 'Mock Provider B');
  await u1.del(`/control/groups/${g1id}/sources/${bSource.id}`);
  await mock('a', 'error_500');
  c0 = await calls();
  r = await gw(POST, key1, { shortcode: 'example123' });
  c1 = await calls();
  check('a removed source receives no new dispatches', c1.b === c0.b && r.status === 502, { c0, c1, body: r.body });
  await allOk();
  await resetRoutingState();

  console.log('\nRollback');
  const fnPost = g1detail.functions.find((f) => f.slug === 'get_post');
  const fdetail = (await u1.get(`/control/groups/${g1id}/functions/${fnPost.id}`)).body;
  check('function detail has a copyable cURL and schemas', fdetail.curl.includes(POST) && fdetail.operation.output.properties.author);
  const disabled = await u1.patch(`/control/groups/${g1id}/functions/${fnPost.id}`, { candidates: [{ id: fdetail.candidates[0].id, enabled: false }] });
  check('candidate can be disabled', disabled.body.candidates.find((c) => c.id === fdetail.candidates[0].id)?.enabled === false);
  const rb = await u1.post(`/control/groups/${g1id}/functions/${fnPost.id}/rollback`, { configVersion: 1 });
  check('rollback restores the previous config', rb.status === 200 && rb.body.candidates.every((c) => c.enabled), rb.body);

  console.log('\nTraces and analytics');
  const reqs = (await u1.get(`/control/requests?groupId=${g1id}&limit=5`)).body;
  check('request list is cursor-paginated', reqs.requests.length === 5 && reqs.nextCursor, reqs);
  const page2 = (await u1.get(`/control/requests?groupId=${g1id}&limit=5&cursor=${reqs.nextCursor}`)).body;
  check('second page continues without overlap', page2.requests.length > 0 && !page2.requests.some((x) => reqs.requests.find((y) => y.id === x.id)));
  const recovered = (await u1.get('/control/requests?limit=100')).body.requests.find((x) => x.recovered);
  const trace = (await u1.get(`/control/requests/${recovered.request_id}`)).body;
  check('a recovered trace shows each upstream attempt', trace.attempts.length >= 2 && trace.attempts[0].outcome === 'failed' && trace.attempts.at(-1).outcome === 'valid', trace);
  const an = (await u1.get('/control/analytics?range=24h')).body;
  check('analytics distinguishes logical requests from upstream attempts', an.summary.upstream_attempts > an.summary.logical_requests && an.summary.recovered > 0, an.summary);
  check('analytics breaks down by group', an.groups.length >= 3);

  console.log('\nDeletion and revocation');
  await u1.del(`/control/groups/${g3.body.group.id}`);
  r = await gw(`/${ns}/tiktok-apis/get_video`, key1, { video_id: '7000000000000000001' });
  check('a deleted group URL returns 404', r.status === 404);
  check('a deleted group frees its slug', (await u1.post('/control/groups', { displayName: 'TikTok APIs' })).status === 201);
  await u1.del(`/control/connections/${conn.body.connection.id}`);
  c0 = await calls();
  r = await gw(POST, key1, { shortcode: 'example123' });
  c1 = await calls();
  check('revoking a connection disables its sources in every group', r.status === 503 && c1.a === c0.a && c1.b === c0.b, { status: r.status, body: r.body });
  r = await gw(`/${ns}/instagram-backup/get_post`, key1, { shortcode: 'example123' });
  check('...including other groups', r.status === 503);

  console.log('\nSecrets');
  const auditLog = await u1.get('/control/audit');
  check('the upstream credential never appears in any API response', !transcript.some((t) => t.includes(MOCK_SECRET)) && !JSON.stringify(auditLog.body).includes(MOCK_SECRET));
  check('no gateway key appears in later responses', !transcript.slice(keyResponseIndex + 1).some((t) => t.includes(key1)));

  console.log(`\n${passed} passed, ${failures.length} failed`);
  await redis.quit();
  if (failures.length) process.exit(1);
}

main().catch(async (error) => {
  console.error(error);
  await redis.quit();
  process.exit(1);
});
