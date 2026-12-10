import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const compile = async path => ts.transpileModule(await readFile(new URL(path, import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const [handlerSource, sharingSource] = await Promise.all([compile('../apps/web/lib/server/handlers.ts'), compile('../apps/web/lib/server/sharing.ts')]);
function load(source, imports) {
  const module = { exports: {} };
  new Function('require', 'module', 'exports', source)(name => { assert(Object.hasOwn(imports, name), name); return imports[name]; }, module, module.exports);
  return module.exports;
}
const sharing = load(sharingSource, { 'node:crypto': crypto, '@supabase/supabase-js': { createClient() { throw new Error('Unexpected connection'); } } });
const owner = '11111111-1111-4111-8111-111111111111', post = '22222222-2222-4222-8222-222222222222';
const session = '33333333-3333-4333-8333-333333333333', requestId = '44444444-4444-4444-8444-444444444444', leaseId = '55555555-5555-4555-8555-555555555555';
function fixture({ rpc = async () => ({}), account = async () => owner, bytes = Buffer.from('generated-photo') } = {}) {
  const calls = [];
  const handlers = load(handlerSource, {
    '@peekalo/contracts': { ACTIVE_MEDIA_LIMIT: 3 },
    './sharing': { ...sharing, account, endpoint: fn => sharing.endpoint(fn, async () => {}), configuration: () => ({ appUrl: 'https://app.invalid' }),
      rpc: async (name, args) => { calls.push({ name, args }); return rpc(name, args); } },
    './processing': {}, './upload-admission': {}, './private-media-cache': { privateMediaCache: { get: () => bytes } },
  });
  const request = (path, body) => new globalThis.Request(`https://app.invalid${path}`, { method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer generated-only' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { handlers, request, calls };
}
function privateResponse(result) {
  assert.match(result.headers.get('cache-control'), /private.*no-store/); assert.equal(result.headers.get('set-cookie'), null);
  assert.equal(result.headers.get('referrer-policy'), 'no-referrer');
}

test('visitor access and private counts derive actor exclusively from authentication and never invoke reveal/claim writes', async () => {
  const f = fixture({ rpc: async name => name === 'peekalo_profile_counts' ? { audienceCount: 2, sharedByCount: 1 } : { username: 'generated', ownerAccountId: post, momentCount: 0, items: [] } });
  const access = await f.handlers.visitorProfile('generated')(f.request(`/api/profile/generated/access?viewer=${post}`));
  assert.equal(access.status, 200); assert.equal((await access.json()).ownerAccountId, post); privateResponse(access);
  const counts = await f.handlers.profileAccessCounts(f.request(`/api/profile/me/counts?actor=${post}`));
  assert.deepEqual(await counts.json(), { audienceCount: 2, sharedByCount: 1 }); privateResponse(counts);
  assert.deepEqual(f.calls, [{ name: 'peekalo_profile_access', args: { p_viewer: owner, p_username: 'generated' } }, { name: 'peekalo_profile_counts', args: { p_actor: owner } }]);
  for (const invalid of ['demo', 'INVALID', '../../leak']) assert.equal((await f.handlers.visitorProfile(invalid)(f.request('/api/profile/x/access'))).status, 404);
  assert.equal(f.calls.length, 2);
});

test('unauthenticated profile/count/preview calls fail before any privileged RPC', async () => {
  const f = fixture({ account: async () => { throw new sharing.ApiError(401, 'sign_in_required'); } });
  const operations = [() => f.handlers.visitorProfile('generated')(f.request('/api/profile/generated/access')),
    () => f.handlers.profileAccessCounts(f.request('/api/profile/me/counts')),
    () => f.handlers.ownerPreviewStatus(f.request('/api/view/owner/status', { postId: post })),
    () => f.handlers.ownerPreviewLease(f.request('/api/view/owner/lease', { postId: post, sessionId: session, requestId })),
    () => f.handlers.media(leaseId, true)(f.request(`/api/view/owner/media/${leaseId}`))];
  for (const operation of operations) { const result = await operation(); assert.equal(result.status, 401); privateResponse(result); }
  assert.deepEqual(f.calls, []);
});

test('owner status/lease are isolated from recipient budgets and validate IDs; capabilities remain the owner delivery path', async () => {
  const f = fixture({ rpc: async name => name === 'peekalo_owner_preview_status' ? { kind: 'photo', state: 'available', remainingMs: 10000 }
    : { leaseId, grantedMs: 2000, remainingMs: 10000, expiresAt: new Date(Date.now() + 2000).toISOString() } });
  const status = await f.handlers.ownerPreviewStatus(f.request('/api/view/owner/status', { postId: post, owner: session }));
  assert.equal(status.status, 200); privateResponse(status);
  const result = await f.handlers.ownerPreviewLease(f.request('/api/view/owner/lease', { postId: post, sessionId: session, requestId, owner: session }));
  assert.equal(result.status, 200); assert.equal((await result.json()).mediaUrl, `https://app.invalid/api/view/owner/media/${leaseId}`); privateResponse(result);
  assert.deepEqual(f.calls, [{ name: 'peekalo_owner_preview_status', args: { p_owner: owner, p_post: post } }, { name: 'peekalo_owner_preview_lease', args: { p_owner: owner, p_post: post, p_session: session, p_request: requestId } }]);
  const invalid = await f.handlers.ownerPreviewLease(f.request('/api/view/owner/lease', { postId: post, sessionId: 'bad', requestId }));
  assert.equal(invalid.status, 400); assert.equal(f.calls.length, 2);
});

test('owner cached photo rechecks authorization before bytes and uses only owner RPC; revocation during IO fails closed', async () => {
  for (const revoke of [false, true]) {
    let reads = 0;
    const f = fixture({ rpc: async (name, args) => {
      assert.equal(name, 'peekalo_owner_preview_media'); assert.deepEqual(args, { p_owner: owner, p_lease: leaseId });
      reads++; if (revoke && reads === 2) throw new sharing.ApiError(404, 'unavailable');
      return { path: 'generated-only/fixture.jpg', kind: 'photo', expiresAt: new Date(Date.now() + 2000).toISOString() };
    } });
    const result = await f.handlers.media(leaseId, true)(f.request(`/api/view/owner/media/${leaseId}`)); privateResponse(result);
    assert.equal(reads, 2);
    if (revoke) { assert.equal(result.status, 404); assert.deepEqual(await result.json(), { error: 'unavailable' }); }
    else { assert.equal(result.status, 200); assert.equal(await result.text(), 'generated-photo'); }
  }
});

test('owner preview endpoints remain in existing distributed media abuse lane', () => {
  for (const path of ['/api/view/owner/status', '/api/view/owner/lease', `/api/view/owner/media/${leaseId}`]) assert.equal(sharing.abuseLane(new globalThis.Request(`https://app.invalid${path}`)), 'media');
});
