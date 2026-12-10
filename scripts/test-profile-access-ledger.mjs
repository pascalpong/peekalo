import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import test from 'node:test';
import EmbeddedPostgres from 'embedded-postgres';

// Real disposable PostgreSQL, generated actors only. No dotenv/hosted access.
const root = fileURLToPath(new URL('../', import.meta.url));
await mkdir(join(root, '.cache'), { recursive: true });
const directory = await mkdtemp(join(root, '.cache/profile-access-'));
const port = await new Promise((resolve, reject) => {
  const server = createServer(); server.on('error', reject);
  server.listen(0, '127.0.0.1', () => { const port = server.address().port; server.close(error => error ? reject(error) : resolve(port)); });
});
const postgres = new EmbeddedPostgres({ databaseDir: join(directory, 'data'), port, user: 'postgres', password: randomUUID(), persistent: true,
  postgresFlags: ['-h', '127.0.0.1', '-k', '/tmp'], onLog() {}, onError() {} });
const clients = new Set();
async function connect() {
  const db = postgres.getPgClient('postgres', '127.0.0.1'); await db.connect(); clients.add(db);
  await db.query("set statement_timeout='5s'; set lock_timeout='4s'"); return db;
}
const value = async (db, sql, args = []) => (await db.query(sql, args)).rows[0]?.value;
const fail = (action, message = 'unavailable') => assert.rejects(action, { message });
async function account(db) {
  const id = randomUUID(), username = `test_${id.replaceAll('-', '').slice(0, 16)}`;
  await db.query('insert into auth.users(id) values($1)', [id]);
  await db.query("insert into peekalo_profiles(id,username,review_state) values($1,$2,'approved')", [id, username]);
  return { id, username };
}
async function fixture(db) {
  const owner = await account(db), alice = await account(db), bob = await account(db), stranger = await account(db), posts = [];
  for (let i = 0; i < 3; i++) {
    const post = randomUUID(); posts.push(post);
    await db.query("insert into peekalo_posts(id,owner_id,upload_key,kind,status,storage_path,created_at) values($1,$2,$3,$4,'ready','generated-only/fixture.jpg',clock_timestamp()+$5*interval '1 second')", [post, owner.id, randomUUID(), i === 1 ? 'video' : 'photo', i]);
  }
  return { owner, alice, bob, stranger, posts };
}
const grant = async (db, owner, post, recipient, accept = true) => {
  await value(db, 'select peekalo_grant($1,$2,$3) as value', [owner.id, post, recipient.username]);
  if (accept) await value(db, 'select peekalo_accept($1,$2) as value', [recipient.id, post]);
};
const profile = (db, viewer, owner) => value(db, 'select peekalo_profile_access($1,$2) as value', [viewer.id, owner.username]);
const counts = (db, actor) => value(db, 'select peekalo_profile_counts($1) as value', [actor.id]);
const preview = (db, actor, post, session = randomUUID(), request = randomUUID()) => value(db, 'select peekalo_owner_preview_lease($1,$2,$3,$4) as value', [actor.id, post, session, request]);
const media = (db, actor, lease) => value(db, 'select peekalo_owner_preview_media($1,$2) as value', [actor.id, lease]);
async function snapshot(db) {
  return value(db, `select jsonb_build_object('posts',(select jsonb_agg(to_jsonb(p) order by id) from peekalo_posts p),
  'budgets',(select jsonb_agg(to_jsonb(b) order by post_id,identity) from peekalo_budgets b),
  'links',(select jsonb_agg(to_jsonb(l) order by id) from peekalo_links l),'grants',(select jsonb_agg(to_jsonb(g) order by post_id,recipient_id) from peekalo_grants g)) as value`);
}
try {
  await postgres.initialise(); await postgres.start(); const db = await connect();
  await db.query('create schema auth; create table auth.users(id uuid primary key); create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint); create role anon; create role authenticated; create role service_role;');
  for (const name of (await readdir(join(root, 'supabase/migrations'))).filter(name => name.endsWith('.sql')).sort()) await db.query(await readFile(join(root, 'supabase/migrations', name), 'utf8'));

  await test('Alice has cards 1/3, Bob card 2, ungranted visitors only opaque slots; pending media remains separate', async () => {
    const f = await fixture(db);
    await grant(db, f.owner, f.posts[0], f.alice); await grant(db, f.owner, f.posts[2], f.alice);
    await grant(db, f.owner, f.posts[1], f.bob, false);
    const a = await profile(db, f.alice, f.owner), b = await profile(db, f.bob, f.owner), stranger = await profile(db, f.stranger, f.owner);
    assert.equal(a.ownerAccountId, f.owner.id); assert.equal(b.ownerAccountId, f.owner.id); assert.equal(stranger.ownerAccountId, f.owner.id);
    assert.equal(a.momentCount, 3); assert.deepEqual(a.items.map(i => i.state), ['available', 'locked', 'available']);
    assert.deepEqual(new Set(a.items.map(i => i.postId).filter(Boolean)), new Set([f.posts[0], f.posts[2]]));
    assert.deepEqual(b.items.map(i => i.state), ['locked', 'pending', 'locked']); assert.equal(b.items[1].postId, f.posts[1]); assert.equal(b.items[1].remainingMs, undefined);
    assert(stranger.items.every(i => Object.keys(i).sort().join(',') === 'createdAt,kind,slot,state' && i.state === 'locked'));
    await fail(() => value(db, 'select peekalo_lease($1,$2,$3,null,$4) as value', [`a:${f.bob.id}`, randomUUID(), randomUUID(), f.posts[1]]));
    await value(db, 'select peekalo_accept($1,$2) as value', [f.bob.id, f.posts[1]]);
    assert.equal((await profile(db, f.bob, f.owner)).items[1].state, 'available');
    await fail(() => value(db, 'select peekalo_lease($1,$2,$3,null,$4) as value', [`a:${f.bob.id}`, randomUUID(), randomUUID(), f.posts[0]]));
    const lease = await value(db, 'select peekalo_lease($1,$2,$3,null,$4) as value', [`a:${f.alice.id}`, randomUUID(), randomUUID(), f.posts[0]]);
    assert.equal(lease.remainingMs, 8000); assert.equal((await profile(db, f.alice, f.owner)).items.find(i => i.postId === f.posts[0]).remainingMs, 8000);
  });

  await test('public projections and profile/count/refresh reads expose no private capabilities and mutate no ledger or slot', async () => {
    const f = await fixture(db); await grant(db, f.owner, f.posts[0], f.alice);
    const link = randomUUID(); await db.query('insert into peekalo_links(post_id,nonce,token_hash) values($1,$2,$3)', [f.posts[0], randomUUID(), link]);
    const before = await snapshot(db);
    for (let i = 0; i < 3; i++) { await profile(db, f.alice, f.owner); await counts(db, f.owner); }
    const publicProfile = await value(db, 'select peekalo_public_profile($1) as value', [f.owner.username]);
    assert.deepEqual(Object.keys(publicProfile).sort(), ['items', 'username']);
    assert(publicProfile.items.every(i => Object.keys(i).sort().join(',') === 'createdAt,kind'));
    assert(!JSON.stringify(publicProfile).includes(link)); assert(!JSON.stringify(publicProfile).includes(f.owner.id));
    assert(!f.posts.some(id => JSON.stringify(publicProfile).includes(id)));
    assert.deepEqual(await snapshot(db), before); assert.equal((await value(db, 'select peekalo_own_posts($1) as value', [f.owner.id])).activeCount, 3);
  });

  await test('private counts deduplicate accepted ready relationships including exhaustion; pending/revoke/block/delete/takedown exclude', async () => {
    const f = await fixture(db);
    await grant(db, f.owner, f.posts[0], f.alice); await grant(db, f.owner, f.posts[2], f.alice); await grant(db, f.owner, f.posts[1], f.bob, false);
    await db.query('insert into peekalo_budgets(post_id,identity,spent_ms) values($1,$2,10000)', [f.posts[0], `a:${f.alice.id}`]);
    assert.deepEqual(await counts(db, f.owner), { audienceCount: 1, sharedByCount: 0 }); assert.equal((await counts(db, f.alice)).sharedByCount, 1);
    assert.equal((await profile(db, f.alice, f.owner)).items.find(i => i.postId === f.posts[0]).state, 'exhausted');
    await value(db, 'select peekalo_accept($1,$2) as value', [f.bob.id, f.posts[1]]); assert.equal((await counts(db, f.owner)).audienceCount, 2);
    await value(db, 'select peekalo_revoke_recipient($1,$2,$3) as value', [f.owner.id, f.posts[0], f.alice.id]);
    assert.equal((await counts(db, f.owner)).audienceCount, 2);
    const revoked = (await profile(db, f.alice, f.owner)).items.find(i => i.state === 'revoked'); assert.equal(revoked.postId, undefined); assert.equal(revoked.remainingMs, undefined);
    await value(db, 'select peekalo_delete_post($1,$2) as value', [f.owner.id, f.posts[2]]); assert.equal((await counts(db, f.owner)).audienceCount, 1);
    await value(db, 'select peekalo_block($1,null,true,$2) as value', [f.bob.id, f.owner.id]); assert.equal((await counts(db, f.owner)).audienceCount, 0); await fail(() => profile(db, f.bob, f.owner));
    await grant(db, f.owner, f.posts[0], f.alice); assert.equal((await profile(db, f.alice, f.owner)).items.find(i => i.postId === f.posts[0]).remainingMs, 0);
    await db.query("update peekalo_posts set status='taken_down' where id=$1", [f.posts[0]]); assert.equal((await counts(db, f.owner)).audienceCount, 0);
  });

  await test('unpublished/suspended/deleting accounts never appear in counts or profile discovery', async () => {
    for (const restriction of ['pending', 'suspended', 'deleting']) {
      const f = await fixture(db); await grant(db, f.owner, f.posts[0], f.alice);
      if (restriction === 'pending') await db.query("update peekalo_profiles set review_state='pending' where id=$1", [f.alice.id]);
      if (restriction === 'suspended') await db.query("insert into peekalo_suspended_accounts(account_id,reason) values($1,'Generated test')", [f.alice.id]);
      if (restriction === 'deleting') await value(db, 'select peekalo_begin_deletion($1) as value', [f.alice.id]);
      assert.equal((await counts(db, f.owner)).audienceCount, 0); await fail(() => profile(db, f.alice, f.owner));
      if (restriction === 'pending') assert.deepEqual(await counts(db, f.alice), { audienceCount: 0, sharedByCount: 0 });
      else await fail(() => counts(db, f.alice));
    }
  });

  await test('private owner identity pins safety actions through username rename and reuse without publishing account IDs', async () => {
    const f = await fixture(db), captured = await profile(db, f.alice, f.owner);
    await db.query('update peekalo_profiles set username=$2 where id=$1', [f.owner.id, `renamed_${randomUUID().slice(0, 8)}`]);
    await db.query('update peekalo_profiles set username=$2 where id=$1', [f.stranger.id, f.owner.username]);
    assert.equal((await profile(db, f.alice, f.owner)).ownerAccountId, f.stranger.id);
    await value(db, 'select peekalo_block($1,null,true,$2) as value', [f.alice.id, captured.ownerAccountId]);
    assert.equal(await value(db, 'select peekalo_accounts_blocked($1,$2) as value', [f.alice.id, f.owner.id]), true);
    assert.equal(await value(db, 'select peekalo_accounts_blocked($1,$2) as value', [f.alice.id, f.stranger.id]), false);
    assert.equal((await profile(db, f.alice, f.owner)).ownerAccountId, f.stranger.id);
  });

  await test('three active reservations include processing; deletion frees admission, upload retry and regrant preserve moment ledger', async () => {
    const owner = await account(db), alice = await account(db), keys = [randomUUID(), randomUUID(), randomUUID()];
    const posts = [];
    for (const key of keys) posts.push(await value(db, "select peekalo_reserve_post($1,$2,'photo',3) as value", [owner.id, key]));
    await db.query("update peekalo_posts set status='moderation_pending' where id=$1", [posts[0].id]);
    await fail(() => value(db, "select peekalo_reserve_post($1,$2,'photo',3) as value", [owner.id, randomUUID()]), 'quota');
    assert.equal((await value(db, "select peekalo_reserve_post($1,$2,'photo',3) as value", [owner.id, keys[1]])).id, posts[1].id);
    assert.equal((await profile(db, alice, owner)).items.length, 0);
    await value(db, 'select peekalo_delete_post($1,$2) as value', [owner.id, posts[0].id]);
    const fresh = await value(db, "select peekalo_reserve_post($1,$2,'photo',3) as value", [owner.id, randomUUID()]); assert(fresh.id);
    assert.equal((await value(db, 'select peekalo_own_posts($1) as value', [owner.id])).activeCount, 3);
  });

  await test('owner preview is authenticated owner-only, short-lived and idempotent, with no recipient/link/admission changes', async () => {
    const f = await fixture(db); await grant(db, f.owner, f.posts[0], f.alice);
    const session = randomUUID(), request = randomUUID(), before = await snapshot(db);
    await fail(() => preview(db, f.alice, f.posts[0])); await fail(() => preview(db, { id: null }, f.posts[0]));
    const item = await preview(db, f.owner, f.posts[0], session, request); assert.equal(item.grantedMs, 2000); assert.equal(item.remainingMs, 10000);
    assert.deepEqual(await preview(db, f.owner, f.posts[0], session, request), item);
    await fail(() => preview(db, f.owner, f.posts[1], session, request), 'conflict'); await fail(() => media(db, f.alice, item.leaseId));
    assert.equal((await media(db, f.owner, item.leaseId)).path, 'generated-only/fixture.jpg');
    await db.query("update peekalo_owner_preview_leases set expires_at=clock_timestamp()-interval '2 days' where id=$1", [item.leaseId]);
    await fail(() => media(db, f.owner, item.leaseId), 'expired');
    assert.equal((await preview(db, f.owner, f.posts[0], session, request)).leaseId, item.leaseId);
    await fail(() => media(db, f.owner, item.leaseId), 'expired'); assert.deepEqual(await snapshot(db), before);
    for (let i = 0; i < 8; i++) await preview(db, f.owner, f.posts[0]);
    await fail(() => preview(db, f.owner, f.posts[0]), 'rate_limited');
  });

  await test('owner preview rejects stale delivery after delete, takedown, suspension and account deletion', async () => {
    for (const restriction of ['delete', 'taken_down', 'suspend', 'account_delete']) {
      const f = await fixture(db), item = await preview(db, f.owner, f.posts[0]);
      if (restriction === 'delete') await value(db, 'select peekalo_delete_post($1,$2) as value', [f.owner.id, f.posts[0]]);
      if (restriction === 'taken_down') await db.query("update peekalo_posts set status='taken_down' where id=$1", [f.posts[0]]);
      if (restriction === 'suspend') await db.query("insert into peekalo_suspended_accounts(account_id,reason) values($1,'Generated test')", [f.owner.id]);
      if (restriction === 'account_delete') await value(db, 'select peekalo_begin_deletion($1) as value', [f.owner.id]);
      await fail(() => media(db, f.owner, item.leaseId)); await fail(() => preview(db, f.owner, f.posts[0]));
    }
  });

  await test('renewing a hold preserves its first media URL; another hold cannot reopen that expired source', async () => {
    const f = await fixture(db), session = randomUUID();
    const first = await preview(db, f.owner, f.posts[1], session);
    await db.query("update peekalo_owner_preview_leases set expires_at=clock_timestamp()-interval '1 second' where id=$1", [first.leaseId]);
    await fail(() => media(db, f.owner, first.leaseId), 'expired');
    const renewed = await preview(db, f.owner, f.posts[1], session);
    assert.equal((await media(db, f.owner, first.leaseId)).expiresAt, renewed.expiresAt);
    await db.query("update peekalo_owner_preview_leases set expires_at=clock_timestamp()-interval '1 second' where owner_id=$1", [f.owner.id]);
    await preview(db, f.owner, f.posts[1], randomUUID());
    await fail(() => media(db, f.owner, first.leaseId), 'expired');
  });

  await test('routed conversation metadata requires current membership without granting media rights', async () => {
    const f = await fixture(db);
    await db.query("insert into peekalo_policy_acceptances(account_id,terms_version,privacy_version) values($1,'2026-10-29-draft','2026-10-29-draft')", [f.owner.id]);
    const c = await value(db, 'select peekalo_social_start($1,$2,$3) as value', [f.owner.id, f.alice.id, randomUUID()]);
    const read = actor => value(db, 'select peekalo_social_get_conversation($1,$2) as value', [actor.id, c.conversationId]);
    assert.equal((await read(f.alice)).requestState, 'pending'); assert.equal((await read(f.owner)).peerAccountId, f.alice.id);
    await fail(() => read(f.stranger)); assert((await profile(db, f.alice, f.owner)).items.every(i => i.state === 'locked'));
    await value(db, 'select peekalo_block($1,null,true,$2) as value', [f.alice.id, f.owner.id]);
    await fail(() => read(f.alice)); await fail(() => read(f.owner));
  });

  await test('stable recipient grants cannot follow a reused username and preserve per-card media acceptance', async () => {
    const f = await fixture(db), old = f.alice.username;
    await db.query('update peekalo_profiles set username=$2 where id=$1', [f.alice.id, `renamed_${randomUUID().slice(0, 8)}`]);
    await db.query('update peekalo_profiles set username=$2 where id=$1', [f.bob.id, old]);
    const granted = await value(db, 'select peekalo_grant_account($1,$2,$3) as value', [f.owner.id, f.posts[0], f.alice.id]);
    assert.equal(granted.accountId, f.alice.id); assert.equal(granted.requestState, 'pending');
    assert.equal((await profile(db, f.alice, f.owner)).items.find(i => i.postId === f.posts[0]).state, 'pending');
    assert((await profile(db, f.bob, f.owner)).items.every(i => i.state === 'locked'));
    await fail(() => value(db, 'select peekalo_grant_account($1,$2,$3) as value', [f.stranger.id, f.posts[1], f.alice.id]));
    await value(db, 'select peekalo_block($1,null,true,$2) as value', [f.alice.id, f.owner.id]);
    await fail(() => value(db, 'select peekalo_grant_account($1,$2,$3) as value', [f.owner.id, f.posts[0], f.alice.id]), 'blocked');
  });

  await test('profile and chat reference the same account/moment budget and never add active slots or forward rights', async () => {
    const f = await fixture(db); await grant(db, f.owner, f.posts[0], f.alice);
    for (const actor of [f.owner, f.alice]) await db.query("insert into peekalo_policy_acceptances(account_id,terms_version,privacy_version) values($1,'2026-10-29-draft','2026-10-29-draft')", [actor.id]);
    const c = await value(db, 'select peekalo_social_start($1,$2,$3) as value', [f.owner.id, f.alice.id, randomUUID()]);
    await value(db, "select peekalo_social_request($1,$2,'accept') as value", [f.alice.id, c.conversationId]);
    await value(db, 'select peekalo_lease($1,$2,$3,null,$4) as value', [`a:${f.alice.id}`, randomUUID(), randomUUID(), f.posts[0]]);
    for (let i = 0; i < 2; i++) await value(db, 'select peekalo_social_send($1,$2,$3,null,$4) as value', [f.owner.id, c.conversationId, randomUUID(), f.posts[0]]);
    const cards = await value(db, 'select peekalo_social_messages($1,$2) as value', [f.alice.id, c.conversationId]);
    assert.equal(cards.items.length, 2); assert(cards.items.every(i => i.postId === f.posts[0]));
    assert.equal((await profile(db, f.alice, f.owner)).items.find(i => i.postId === f.posts[0]).remainingMs, 8000);
    const status = await value(db, 'select peekalo_view_status($1,null,$2) as value', [`a:${f.alice.id}`, f.posts[0]]); assert.equal(status.remainingMs, 8000);
    await value(db, 'select peekalo_revoke_recipient($1,$2,$3) as value', [f.owner.id, f.posts[0], f.alice.id]);
    await value(db, 'select peekalo_grant_account($1,$2,$3) as value', [f.owner.id, f.posts[0], f.alice.id]);
    assert.equal((await profile(db, f.alice, f.owner)).items.find(i => i.postId === f.posts[0]).remainingMs, 8000);
    assert.equal((await value(db, 'select peekalo_own_posts($1) as value', [f.owner.id])).activeCount, 3);
    assert.equal(await value(db, 'select spent_ms as value from peekalo_budgets where post_id=$1 and identity=$2', [f.posts[0], `a:${f.alice.id}`]), 2000);
    assert((await profile(db, f.bob, f.owner)).items.every(i => i.state === 'locked'));
  });

  await test('all profile/private-preview SQL entries are service-only; owner preview storage cannot be read directly', async () => {
    for (const role of ['anon', 'authenticated']) {
      for (const fn of ['peekalo_profile_access(uuid,text)', 'peekalo_profile_counts(uuid)', 'peekalo_owner_preview_status(uuid,uuid)', 'peekalo_owner_preview_lease(uuid,uuid,uuid,uuid)', 'peekalo_owner_preview_media(uuid,uuid)', 'peekalo_social_get_conversation(uuid,uuid)', 'peekalo_grant_account(uuid,uuid,uuid)']) {
        assert.equal(await value(db, 'select has_function_privilege($1,$2,\'execute\') as value', [role, fn]), false);
        assert.equal(await value(db, "select has_function_privilege('service_role',$1,'execute') as value", [fn]), true);
      }
    }
    for (const role of ['anon', 'authenticated', 'service_role']) assert.equal(await value(db, "select has_table_privilege($1,'peekalo_owner_preview_leases','select') as value", [role]), false);
  });

  await test('owner preview request tombstones follow physical post/account cleanup and retain no independent media access', async () => {
    const f = await fixture(db), item = await preview(db, f.owner, f.posts[0]);
    await db.query('delete from peekalo_posts where id=$1', [f.posts[0]]);
    assert.equal(await value(db, 'select count(*)::integer as value from peekalo_owner_preview_leases where id=$1', [item.leaseId]), 0);
    await fail(() => media(db, f.owner, item.leaseId));
    const other = await preview(db, f.owner, f.posts[1]);
    await db.query('delete from auth.users where id=$1', [f.owner.id]);
    assert.equal(await value(db, 'select count(*)::integer as value from peekalo_owner_preview_leases where id=$1', [other.leaseId]), 0);
    await fail(() => media(db, f.owner, other.leaseId));
  });
} finally {
  await Promise.allSettled([...clients].map(client => client.end())); await postgres.stop(); await rm(directory, { recursive: true, force: true });
}
