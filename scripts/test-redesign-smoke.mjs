/** Supervised generated-fixture regression for the isolated Peekalo smoke project.
 * Credentials must be supplied explicitly. Never load private manifests or env files.
 * Writes use a loopback fixture gateway; hosted policy and signup remain closed.
 * HTTP/software evidence cannot establish ordinary Android, policy or device readiness.
 */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { fixtureOperator } from './safety-fixture-operator.mjs';

const backend = 'https://nwenucmobynjujhecfgx.supabase.co';
const hosted = 'https://peekalo-app-smoke.onrender.com';
const root = fileURLToPath(new URL('../', import.meta.url));
const run = promisify(execFile);
const require = createRequire(new URL('../apps/web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');
const sharp = require('sharp');
const namespace = `rds_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
const expectedEmails = new Set(), users = new Map(), uncertainOwners = new Set();
let db, local, directory, reviewerId;
let assertions = 0, stage = 'configuration', failure = false;
let lastAssertion = 'Not started', lastHTTPStatus = null, lastEndpointFamily = 'configuration', diagnostics;
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const check = (condition, label) => { lastAssertion = label; assert(condition, label); assertions++; };
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

function configuration() {
  check(process.env.PEEKALO_TEST_REDESIGN_SMOKE === '1', 'Explicit smoke opt-in required');
  check(process.env.SUPABASE_URL === backend && process.env.PUBLIC_APP_URL === hosted, 'Exact isolated smoke target required');
  for (const key of ['SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'PEEKALO_TEST_OPERATOR_TOKEN']) check(Boolean(process.env[key]), 'Explicit test credentials required');
  const target = new URL(process.env.PEEKALO_TEST_API_BASE_URL ?? '');
  check(target.protocol === 'http:' && target.hostname === '127.0.0.1' && Boolean(target.port)
    && !target.username && !target.password && target.pathname === '/' && !target.search && !target.hash,
  'Fixture write gateway must be an explicit loopback origin');
  local = target.origin;
}

// Bound SDK network calls as well as their bodies; never expose provider errors.
async function privateFetch(input, init = {}) {
  return fetch(input, { ...init, redirect: 'error', signal: init.signal
    ? AbortSignal.any([init.signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000) });
}
function endpointFamily(path) {
  if (path.startsWith('/api/posts/')) return path.endsWith('/recipients') ? '/api/posts/recipients' : path.endsWith('/link') ? '/api/posts/link' : '/api/posts/item';
  if (path.startsWith('/api/profile/') && path !== '/api/profile/me/counts') return path.endsWith('/access') ? '/api/profile/access' : '/api/profile/public';
  if (path.startsWith('/api/social/conversations/')) return '/api/social/conversations/thread';
  if (path.startsWith('/api/operator/media/')) return '/api/operator/media';
  if (path.startsWith('/api/view/owner/media/')) return '/api/view/owner/media';
  if (path.startsWith('/api/view/media/')) return '/api/view/media';
  if (path.startsWith('/api/inbox/')) return '/api/inbox/accept';
  return new Set(['/api/health', '/api/profile', '/api/profile/me/counts', '/api/operator/profile', '/api/operator/decision',
    '/api/account/terms', '/api/account/privacy', '/api/posts', '/api/social/conversations', '/api/safety/blocks',
    '/api/view/direct', '/api/view/direct/status', '/api/view/owner/lease', '/api/view/preview', '/api/view/status',
    '/api/view/lease', '/s/view']).has(path) ? path : 'fixture-other';
}
async function api(path, { token, value, form, cookie, key, method = value === undefined && !form ? 'GET' : 'POST', headers = {}, write = false } = {}) {
  check(typeof path === 'string' && path.startsWith('/') && !path.startsWith('//'), 'Relative fixture endpoint required');
  lastEndpointFamily = endpointFamily(path); lastHTTPStatus = null;
  const response = await fetch(`${write ? local : hosted}${path}`, {
    method, redirect: 'error', signal: AbortSignal.timeout(form ? 150_000 : 30_000),
    headers: { Origin: hosted, 'Sec-Fetch-Site': 'same-origin', ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}), ...(key ? { 'Idempotency-Key': key } : {}),
      ...(value !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: form ?? (value === undefined ? undefined : JSON.stringify(value)),
  });
  lastHTTPStatus = response.status;
  check(response.headers.get('cache-control')?.includes('no-store'), 'Fixture response must be no-store');
  const data = response.headers.get('content-type')?.includes('application/json')
    ? await response.json() : Buffer.from(await response.arrayBuffer());
  return { status: response.status, data, headers: response.headers, cookie: response.headers.get('set-cookie')?.split(';')[0] };
}
async function ok(path, params = {}, expected = 200) {
  const result = await api(path, params);
  check(result.status === expected, 'Fixture endpoint returned expected status');
  return result.data;
}
const write = (path, actor, value, method, expected = 200, extra = {}) => ok(path,
  { token: typeof actor === 'string' ? actor : actor.token, value, method, write: true, ...extra }, expected);
const access = (viewer, owner) => ok(`/api/profile/${owner.username}/access`, { token: viewer.token });

async function makeActor(role, operator) {
  const username = `${namespace}_${role}`, email = `${username}@example.invalid`, password = `${randomUUID()}aA1!`;
  expectedEmails.add(email);
  const made = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (made.data?.user?.id) users.set(made.data.user.id, email);
  check(!made.error && made.data.user && made.data.user.email === email, 'Generated actor created');
  check(made.data.user.id !== reviewerId, 'Fixture reviewer is independent');
  const client = createClient(backend, process.env.SUPABASE_ANON_KEY, { ...options, global: { fetch: privateFetch } });
  let signed;
  try { signed = await client.auth.signInWithPassword({ email, password }); }
  finally { client.auth.stopAutoRefresh(); }
  check(!signed.error && signed.data.session, 'Generated actor signed in');
  const actor = { id: made.data.user.id, username, token: signed.data.session.access_token };
  await write('/api/profile', actor, { username });
  await write('/api/operator/profile', operator, { username, action: 'approve', reason: 'Labelled generated smoke fixture identity' });
  await write('/api/account/terms', actor, { termsVersion: '2026-10-29-draft', privacyVersion: '2026-10-29-draft' });
  return actor;
}

async function generatedMedia() {
  await mkdir(join(root, '.cache'), { recursive: true });
  directory = await mkdtemp(join(root, '.cache/redesign-smoke-'));
  const image = index => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="180" height="320"><rect width="180" height="320" fill="#292a2c"/><rect x="20" y="80" width="140" height="140" fill="#adaeb2"/><text x="90" y="40" text-anchor="middle" fill="white" font-size="10">GENERATED SMOKE TEST</text><text x="90" y="278" text-anchor="middle" fill="white" font-size="15">FIXTURE ${index}</text></svg>`)).jpeg().toBuffer();
  const photo = await image(1), third = await image(3), poster = join(directory, 'generated.jpg'), video = join(directory, 'generated.mp4');
  await writeFile(poster, await image(2), { mode: 0o600 });
  await run(process.env.FFMPEG_PATH || 'ffmpeg', ['-nostdin', '-y', '-v', 'error', '-loop', '1', '-i', poster,
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '1', '-c:v', 'libx264', '-threads', '1',
    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', video], { timeout: 30_000, maxBuffer: 1024 * 1024 });
  return [{ kind: 'photo', bytes: photo }, { kind: 'video', bytes: await readFile(video) }, { kind: 'photo', bytes: third }];
}
async function upload(owner, fixture, key = randomUUID(), expected = 200) {
  const form = new FormData();
  form.set('kind', fixture.kind);
  form.set('file', new Blob([fixture.bytes], { type: fixture.kind === 'photo' ? 'image/jpeg' : 'video/mp4' }), `generated.${fixture.kind === 'photo' ? 'jpg' : 'mp4'}`);
  let result;
  try { result = await api('/api/posts', { token: owner.token, form, key, write: true }); }
  catch { uncertainOwners.add(owner.id); throw new Error('Generated upload outcome unavailable'); }
  if (result.status >= 500) uncertainOwners.add(owner.id);
  check(result.status === expected, 'Generated upload admission status');
  if (expected === 200) check(result.data.status === 'moderation_pending' || result.data.status === 'ready', 'Generated upload retains independent moderation');
  return result.data;
}
async function deliver(mediaUrl, { token, cookie, video = false, owner = false } = {}) {
  const target = new URL(mediaUrl);
  check(target.origin === hosted && !target.search && !target.hash
    && new RegExp(`^/api/view/${owner ? 'owner/' : ''}media/[0-9a-f-]{36}$`).test(target.pathname), 'Protected delivery uses exact hosted origin');
  const result = await api(target.pathname, { token, cookie, headers: video ? { Range: 'bytes=0-32767' } : {} });
  check(result.status === (video ? 206 : 200) && Buffer.isBuffer(result.data) && result.data.length > 100, 'Authorized generated media delivered');
  if (video) check(result.data.length <= 32768 && result.headers.has('content-range'), 'Generated video has a bounded protected range');
}
async function afterExpiry(lease) {
  const delay = Date.parse(lease.expiresAt) - Date.now() + 120;
  check(Number.isFinite(delay) && delay < 5000, 'Fixture lease expiry is bounded');
  if (delay > 0) await sleep(delay);
}
async function unclaimed(postId, token) {
  const ledger = await db.from('peekalo_links').select('claimed_identity').eq('post_id', postId).eq('token_hash', createHash('sha256').update(token).digest('hex')).single();
  check(!ledger.error && ledger.data?.claimed_identity === null, 'Generated link stays unclaimed before deliberate reveal');
}
async function linkRegression(owner, post, exhaust) {
  const made = await write(`/api/posts/${post.postId}/link`, owner, undefined, 'POST', 200, { key: randomUUID() });
  const url = new URL(made.url), token = url.hash.slice(1);
  check(url.origin === hosted && url.pathname === '/s/view' && token.length > 20, 'Generated link uses exact hosted viewer');
  const unfurl = await api(url.pathname, { headers: { 'User-Agent': 'Peekalo-generated-unfurl-test' } });
  check(unfurl.status === 200 && Buffer.isBuffer(unfurl.data) && !unfurl.data.toString().includes(token), 'Unfurl returns no link capability');
  await unclaimed(post.postId, token);
  for (let i = 0; i < 2; i++) check((await ok('/api/view/preview', { value: { token } })).available === true, 'Repeated generated preview remains available');
  const before = await api('/api/view/status', { value: { token } });
  check(before.status === 200 && before.data.remainingMs === 10000 && !before.cookie, 'Unclaimed status neither claims nor spends');
  await unclaimed(post.postId, token);
  const sessionId = randomUUID();
  let lease = await api('/api/view/lease', { value: { token, sessionId, requestId: randomUUID() } });
  check(lease.status === 200 && lease.cookie?.startsWith('peekalo_guest=') && lease.data.remainingMs === 8000, 'First deliberate guest reveal claims one paid slice');
  const cookie = lease.cookie;
  await deliver(lease.data.mediaUrl, { cookie, video: post.kind === 'video' });
  check((await api('/api/view/status', { value: { token } })).status === 410, 'Cookie reset cannot reopen a claimed link');
  check((await api('/api/view/lease', { value: { token, sessionId: randomUUID(), requestId: randomUUID() } })).status === 410, 'Second guest cannot claim the generated link');
  const target = new URL(lease.data.mediaUrl);
  await afterExpiry(lease.data);
  const expired = await api(target.pathname, { cookie, headers: post.kind === 'video' ? { Range: 'bytes=0-32767' } : {} });
  check(![200, 206].includes(expired.status), 'Expired guest lease denies further media');
  check((await ok('/api/view/status', { value: { token }, cookie })).remainingMs === 8000, 'Release interval keeps cumulative guest spend');
  const holds = exhaust ? 5 : 2;
  for (let hold = 2; hold <= holds; hold++) {
    lease = await api('/api/view/lease', { cookie, value: { token, sessionId, requestId: randomUUID() } });
    check(lease.status === 200 && lease.data.remainingMs === 10000 - hold * 2000, 'Repeated guest holds share one cumulative allowance');
    if (hold < holds) await afterExpiry(lease.data);
  }
  if (exhaust) {
    await afterExpiry(lease.data);
    check((await ok('/api/view/status', { value: { token }, cookie })).remainingMs === 0, 'Generated photo exhausts its ten-second total');
    check((await api('/api/view/lease', { cookie, value: { token, sessionId, requestId: randomUUID() } })).status === 410, 'Exhaustion refuses further holds');
  }
  await write(`/api/posts/${post.postId}/link`, owner, undefined, 'DELETE');
  check(![200, 206].includes((await api(new URL(lease.data.mediaUrl).pathname, { cookie,
    headers: post.kind === 'video' ? { Range: 'bytes=0-32767' } : {} })).status), 'Owner revocation denies issued media');
  check((await api('/api/view/lease', { cookie, value: { token, sessionId, requestId: randomUUID() } })).status !== 200, 'Owner revocation denies a new guest lease');
}

async function objectsFor(id) {
  check(users.has(id) && /^[0-9a-f-]{36}$/i.test(id), 'Cleanup requires an actor created by this run');
  const result = []; let visits = 0;
  async function visit(prefix, depth) {
    check(prefix === id || prefix.startsWith(`${id}/`), 'Cleanup stays inside generated owner prefix');
    check(depth <= 8 && ++visits <= 100, 'Generated object traversal is bounded');
    for (let page = 0; page < 20; page++) {
      const listing = await db.storage.from('peekalo-captures').list(prefix, { limit: 100, offset: page * 100, sortBy: { column: 'name', order: 'asc' } });
      check(!listing.error && Array.isArray(listing.data), 'Generated object listing succeeded');
      for (const item of listing.data) {
        check(typeof item.name === 'string' && item.name.length > 0 && item.name !== '.' && item.name !== '..' && !/[\\/]/.test(item.name), 'Generated object path is scoped');
        const path = `${prefix}/${item.name}`;
        if (item.id === null) await visit(path, depth + 1);
        else {
          check(typeof item.id === 'string' && item.id.length > 0, 'Generated object identity is known');
          result.push(path); check(result.length <= 5000, 'Generated object count is bounded');
        }
      }
      if (listing.data.length < 100) return;
    }
    throw new Error('Generated object pagination exceeded bound');
  }
  await visit(id, 0); return result;
}
async function cleanup() {
  let failed = false, removed = 0;
  // Discover only exact attempted unique emails, including an account whose
  // create reply was lost. No pre-existing reviewer or fixture can match them.
  if (expectedEmails.size) {
    try {
      let complete = false;
      for (let page = 1; page <= 20; page++) {
        const listing = await db.auth.admin.listUsers({ page, perPage: 1000 });
        check(!listing.error && Array.isArray(listing.data?.users), 'Generated actor reconciliation succeeded');
        for (const user of listing.data.users) if (expectedEmails.has(user.email)) users.set(user.id, user.email);
        if (listing.data.users.length < 1000) { complete = true; break; }
      }
      check(complete, 'Generated actor reconciliation is bounded');
    } catch { failed = true; }
  }
  for (const [id, email] of [...users].reverse()) {
    try {
      check(id !== reviewerId && expectedEmails.has(email) && email.startsWith(`${namespace}_`) && email.endsWith('@example.invalid'), 'Cleanup excludes pre-existing actors');
      check(!uncertainOwners.has(id), 'Ambiguous upload retains its owner for writer reconciliation');
      const current = await db.auth.admin.getUserById(id);
      check(!current.error && current.data?.user?.email === email, 'Generated actor identity rechecked');
      const objects = await objectsFor(id);
      for (let offset = 0; offset < objects.length; offset += 100) {
        const deleted = await db.storage.from('peekalo-captures').remove(objects.slice(offset, offset + 100));
        check(!deleted.error, 'Generated objects removed');
      }
      check((await objectsFor(id)).length === 0, 'Generated object cleanup verified');
      const deleted = await db.auth.admin.deleteUser(id);
      check(!deleted.error, 'Generated actor removed after object cleanup'); removed++;
    } catch { failed = true; }
  }
  if (directory) try { await rm(directory, { recursive: true, force: true }); } catch { failed = true; }
  console.log(JSON.stringify({ cleanup: failed ? 'incomplete' : 'passed', generatedAccountsRemoved: removed,
    generatedAccountsRetained: users.size - removed, reviewerAndPreexistingAccountsChanged: false }));
  return !failed;
}

try {
  configuration();
  db = createClient(backend, process.env.SUPABASE_SERVICE_ROLE_KEY, { ...options, global: { fetch: privateFetch } });
  stage = 'closed-hosted-preflight';
  check((await ok('/api/health')).ready === true, 'Hosted application readiness is healthy');
  check((await ok('/api/health', { write: true })).ready === true, 'Loopback fixture gateway readiness is healthy');
  const settingsResponse = await privateFetch(`${backend}/auth/v1/settings`, { headers: { apikey: process.env.SUPABASE_ANON_KEY } });
  const settings = await settingsResponse.json();
  check(settingsResponse.ok && settings.disable_signup === true && settings.external
    && Object.entries(settings.external).filter(([, enabled]) => enabled).every(([provider]) => provider === 'email'), 'Hosted signup and alternate providers remain closed');
  const operator = await fixtureOperator(db, [], namespace);
  const reviewer = await db.auth.getUser(operator);
  check(!reviewer.error && reviewer.data.user && reviewer.data.user.email?.endsWith('@example.invalid'), 'Explicit designated generated reviewer authenticated');
  reviewerId = reviewer.data.user.id;
  stage = 'generated-actors';
  const owner = await makeActor('o', operator), alice = await makeActor('a', operator), bob = await makeActor('b', operator), stranger = await makeActor('x', operator);
  const policy = await ok('/api/account/privacy', { token: owner.token });
  check(policy.policyReady === false && policy.accepted === true, 'Hosted participant policy stays closed while fixture acceptance is separate');
  const closed = await api('/api/posts', { token: owner.token, value: {}, key: randomUUID() });
  check(closed.status === 503 && closed.data.error === 'policy_unavailable', 'Ordinary hosted upload remains closed');
  stage = 'generated-capture-review';
  const fixtures = await generatedMedia(), posts = [];
  for (const [index, fixture] of fixtures.entries()) {
    const key = randomUUID(), post = await upload(owner, fixture, key);
    if (index === 0) {
      const retry = await upload(owner, fixture, key);
      check(retry.postId === post.postId, 'Generated upload retry reuses the same moment');
    }
    const inspected = await api(`/api/operator/media/${post.postId}`, { token: operator, write: true, headers: fixture.kind === 'video' ? { Range: 'bytes=0-32767' } : {} });
    check([200, 206].includes(inspected.status) && Buffer.isBuffer(inspected.data) && inspected.data.length > 100, 'Independent reviewer inspects only labelled new fixture');
    await write('/api/operator/decision', operator, { postId: post.postId, action: 'approve', reason: 'Separate review of labelled generated smoke media' });
    posts.push({ postId: post.postId, kind: fixture.kind });
  }
  await upload(owner, fixtures[0], randomUUID(), 409);
  stage = 'asymmetric-profile-and-chat';
  for (const [post, recipient] of [[posts[0], alice], [posts[2], alice], [posts[1], bob]]) await write(`/api/posts/${post.postId}/recipients`, owner, { accountId: recipient.id });
  check((await access(alice, owner)).items.filter(item => item.state === 'pending').length === 2
    && (await access(bob, owner)).items.filter(item => item.state === 'pending').length === 1, 'Asymmetric owner grants remain independently pending');
  const locked = await access(stranger, owner);
  check(locked.items.length === 3 && locked.items.every(item => item.state === 'locked' && !item.postId), 'Ungranteds see only opaque cards');
  const conversation = await write('/api/social/conversations', owner, { accountId: alice.id, requestKey: randomUUID() });
  await write(`/api/social/conversations/${conversation.conversationId}/messages`, owner, { postId: posts[0].postId, requestKey: randomUUID() });
  await write(`/api/social/conversations/${conversation.conversationId}/respond`, alice, { accept: true });
  check((await access(alice, owner)).items.filter(item => item.state === 'pending').length === 2, 'Conversation acceptance never accepts media grants');
  check((await ok(`/api/social/conversations/${conversation.conversationId}/messages`, { token: alice.token })).items.every(item => item.postId === null), 'Pending media identifiers stay hidden in conversations');
  for (const [post, recipient] of [[posts[0], alice], [posts[2], alice], [posts[1], bob]]) await write(`/api/inbox/${post.postId}/accept`, recipient, {});
  check((await access(alice, owner)).items.filter(item => item.state === 'available').length === 2
    && (await access(bob, owner)).items.filter(item => item.state === 'available').length === 1, 'Only separately accepted cards become available');
  const publicProfile = await ok(`/api/profile/${owner.username}`);
  check(publicProfile.items.every(item => Object.keys(item).sort().join(',') === 'createdAt,kind') && !publicProfile.ownerAccountId, 'Public profile excludes privileged identities and rights');
  check((await ok('/api/profile/me/counts', { token: owner.token })).audienceCount === 2, 'Private access counts deduplicate recipients');
  await ok('/api/view/direct', { token: bob.token, value: { postId: posts[0].postId, sessionId: randomUUID(), requestId: randomUUID() } }, 404);
  stage = 'hosted-private-delivery';
  const lease = await ok('/api/view/direct', { token: alice.token, value: { postId: posts[0].postId, sessionId: randomUUID(), requestId: randomUUID() } });
  check(lease.remainingMs === 8000, 'Hosted direct reveal prepays its original allowance');
  await deliver(lease.mediaUrl, { token: alice.token });
  check((await access(alice, owner)).items.find(item => item.postId === posts[0].postId).remainingMs === 8000, 'Profile preserves the authoritative allowance');
  check((await ok(`/api/social/conversations/${conversation.conversationId}/messages`, { token: alice.token })).items[0].postId === posts[0].postId, 'Conversation references the same original moment');
  check((await ok('/api/view/direct/status', { token: alice.token, value: { postId: posts[0].postId } })).remainingMs === 8000, 'Conversation and profile share the same remaining time');
  await write(`/api/posts/${posts[0].postId}/recipients`, owner, { accountId: alice.id }, 'DELETE');
  check((await access(alice, owner)).items.some(item => item.state === 'revoked' && !item.postId), 'Revoked cards lose privileged identifiers');
  await write(`/api/posts/${posts[0].postId}/recipients`, owner, { accountId: alice.id });
  check((await access(alice, owner)).items.find(item => item.postId === posts[0].postId).remainingMs === 8000, 'Regrant never resets viewing time');
  const preview = await ok('/api/view/owner/lease', { token: owner.token, value: { postId: posts[0].postId, sessionId: randomUUID(), requestId: randomUUID() } });
  await deliver(preview.mediaUrl, { token: owner.token, owner: true });
  await ok('/api/view/owner/lease', { token: alice.token, value: { postId: posts[0].postId, sessionId: randomUUID(), requestId: randomUUID() } }, 404);
  check((await ok('/api/view/direct/status', { token: alice.token, value: { postId: posts[0].postId } })).remainingMs === 8000, 'Owner preview never spends recipient time');
  stage = 'hosted-single-use-links';
  await linkRegression(owner, posts[0], true);
  await linkRegression(owner, posts[1], false);
  stage = 'deletion-block-and-slots';
  check((await ok('/api/posts', { token: owner.token })).activeCount === 3, 'References and previews create no extra active moments');
  await write(`/api/posts/${posts[2].postId}`, owner, undefined, 'DELETE');
  const slots = await ok('/api/posts', { token: owner.token });
  check(slots.activeCount === 2 && slots.availableSlots === 1, 'Deleting one moment frees one active slot');
  await write('/api/safety/blocks', bob, { accountId: owner.id });
  await ok(`/api/profile/${owner.username}/access`, { token: bob.token }, 404);
  check((await ok('/api/profile/me/counts', { token: owner.token })).audienceCount === 1, 'Block invalidates the private access relationship');
  stage = 'complete';
} catch { failure = true; diagnostics = { lastAssertion, endpointFamily: lastEndpointFamily, httpStatus: lastHTTPStatus }; }
finally {
  if (db && !await cleanup()) failure = true;
  console.log(JSON.stringify({ result: failure ? 'failed' : 'passed', stage, assertions,
    ...(diagnostics ? { diagnostics } : {}),
    scope: 'supervised generated fixtures; no ordinary Android, policy or physical-device evidence' }));
  if (failure) process.exitCode = 1;
}
