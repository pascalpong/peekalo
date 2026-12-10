import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = ts.transpileModule(readFileSync(new URL('../src/lib/moment-send.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { resolve, reject, promise }; };
const flush = async () => { for (let i = 0; i < 15; i++) await Promise.resolve(); };
class SharingError extends Error { constructor(message, code = 'unavailable') { super(message); this.code = code; } }
function harness() {
  const calls = []; let key = 0;
  const exports = {};
  vm.runInNewContext(source, { exports, require(name) { assert.equal(name, './sharing-client'); return {
    SharingError, newIdempotencyKey: () => `generated-key-${++key}`,
    apiRequest(path, options) { const pending = deferred(); calls.push({ path, ...options, ...pending }); return pending.promise; },
  }; } });
  const send = exports.createMomentConversationSend();
  return { calls, send: (options = {}) => send.send({ accountId: 'owner', postId: 'post', recipientAccountId: 'peer', signal: new AbortController().signal, ...options }) };
}
const conversation = (overrides = {}) => ({ conversationId: 'conversation', peerAccountId: 'peer', peerUsername: 'generated_peer', requestState: 'accepted', incoming: false, createdAt: '2026-11-20', ...overrides });
const message = (overrides = {}) => ({ messageId: 'message', conversationId: 'conversation', authorAccountId: 'owner', kind: 'moment', postId: 'post', ...overrides });

test('explicit owner reference send targets stable account and original moment without grant, acceptance or upload calls', async () => {
  const h = harness(), result = h.send();
  assert.equal(h.calls[0].path, '/api/social/conversations'); assert.equal(h.calls[0].body.accountId, 'peer'); assert.equal(h.calls[0].body.username, undefined);
  h.calls[0].resolve(conversation()); await flush();
  assert.equal(h.calls[1].path, '/api/social/conversations/conversation/messages'); assert.equal(h.calls[1].body.postId, 'post');
  assert.notEqual(h.calls[0].body.requestKey, h.calls[1].body.requestKey);
  h.calls[1].resolve(message()); assert.equal((await result).conversationId, 'conversation');
  assert(h.calls.every(call => call.expectedAccountId === 'owner')); assert.equal(h.calls.length, 2);
});

test('ambiguous creation/message responses retain separate keys per account/moment/recipient across other edited targets', async () => {
  const h = harness(), first = h.send(), creationKey = h.calls[0].body.requestKey;
  h.calls[0].reject(new SharingError('Generated disconnect')); await assert.rejects(first);
  const other = h.send({ recipientAccountId: 'other' }); assert.notEqual(h.calls.at(-1).body.requestKey, creationKey);
  h.calls.at(-1).reject(new SharingError('Generated disconnect')); await assert.rejects(other);
  const retry = h.send(); assert.equal(h.calls.at(-1).body.requestKey, creationKey);
  h.calls.at(-1).resolve(conversation()); await flush(); const messageKey = h.calls.at(-1).body.requestKey;
  h.calls.at(-1).reject(new SharingError('Generated unknown committed reply')); await assert.rejects(retry);
  const last = h.send(); assert.equal(h.calls.at(-1).body.requestKey, creationKey);
  h.calls.at(-1).resolve(conversation()); await flush(); assert.equal(h.calls.at(-1).body.requestKey, messageKey);
  h.calls.at(-1).resolve(message()); await last;
  const deliberate = h.send(); assert.notEqual(h.calls.at(-1).body.requestKey, creationKey);
  h.calls.at(-1).reject(new SharingError('Generated disconnect')); await assert.rejects(deliberate);
});

test('pending incoming and declined conversations never auto-accept or send an opener', async () => {
  for (const state of [{ requestState: 'pending', incoming: true }, { requestState: 'declined', incoming: false }]) {
    const h = harness(), result = h.send(); h.calls[0].resolve(conversation(state)); await assert.rejects(result);
    assert.equal(h.calls.length, 1);
  }
});

test('outgoing pending conversation may send one opener; backend request_pending remains a retryable same intent', async () => {
  const h = harness(), result = h.send(); h.calls[0].resolve(conversation({ requestState: 'pending' })); await flush();
  const key = h.calls[1].body.requestKey; h.calls[1].reject(new SharingError('Await acceptance', 'request_pending')); await assert.rejects(result);
  const retry = h.send(); h.calls.at(-1).resolve(conversation()); await flush(); assert.equal(h.calls.at(-1).body.requestKey, key);
  h.calls.at(-1).resolve(message()); await retry;
});

test('a substituted conversation target or unconfirmed message cannot be reported as success', async () => {
  const h = harness(), first = h.send(); h.calls[0].resolve(conversation({ peerAccountId: 'wrong-account' })); await assert.rejects(first); assert.equal(h.calls.length, 1);
  const second = h.send(); h.calls.at(-1).resolve(conversation()); await flush(); h.calls.at(-1).resolve(message({ postId: null })); await assert.rejects(second);
});

test('lifecycle cancellation fences late creation and message replies, retaining ambiguous keys without new writes', async () => {
  const h = harness(), controller = new AbortController(); controller.abort(); await assert.rejects(h.send({ signal: controller.signal })); assert.equal(h.calls.length, 0);
  const active = new AbortController(), first = h.send({ signal: active.signal }), key = h.calls[0].body.requestKey;
  active.abort(); h.calls[0].resolve(conversation()); await assert.rejects(first); assert.equal(h.calls.length, 1);
  const retryController = new AbortController(), retry = h.send({ signal: retryController.signal }); assert.equal(h.calls.at(-1).body.requestKey, key);
  h.calls.at(-1).resolve(conversation()); await flush(); retryController.abort(); h.calls.at(-1).resolve(message()); await assert.rejects(retry);
  const newIdentity = h.send({ accountId: 'other-owner' }); assert.equal(h.calls.at(-1).expectedAccountId, 'other-owner'); assert.notEqual(h.calls.at(-1).body.requestKey, key);
  h.calls.at(-1).reject(new SharingError('Stop')); await assert.rejects(newIdentity);
});

test('concurrent duplicate taps make a single mutation chain', async () => {
  const h = harness(), first = h.send(); await assert.rejects(h.send(), error => error.code === 'busy'); assert.equal(h.calls.length, 1);
  h.calls[0].resolve(conversation()); await flush(); h.calls[1].resolve(message()); await first;
});
