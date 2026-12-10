import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

// Execute production screens, resource/epoch fences and native event handlers.
// Auth, rendering and HTTP use generated in-memory fixtures, never user data.
const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const source = compile('../src/components/profile-access.tsx');
const socialSource = compile('../src/components/social.tsx');
const clientSource = compile('../src/lib/social-client.ts');
const safetySource = compile('../src/components/safety.tsx');
const flush = async () => { for (let n = 0; n < 40; n++) await Promise.resolve(); };
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
function find(node, predicate) {
  if (!node || typeof node !== 'object') return undefined;
  if (Array.isArray(node)) { for (const child of node) { const value = find(child, predicate); if (value) return value; } return undefined; }
  return predicate(node) ? node : find(node.props?.children, predicate);
}
const textContent = node => node == null || typeof node === 'boolean' ? '' : typeof node !== 'object' ? String(node) : Array.isArray(node) ? node.map(textContent).join('') : textContent(node.props?.children);
const card = (slot = '1', state = 'available', postId = 'fixture-post') => ({ slot, state, kind: 'photo', createdAt: '2026-11-19', ...(['pending', 'available', 'exhausted'].includes(state) ? { postId } : {}), ...(['available', 'exhausted'].includes(state) ? { remainingMs: state === 'exhausted' ? 0 : 6000 } : {}) });
const profile = (items = [card()]) => ({ username: 'fixture_owner', ownerAccountId: 'fixture-owner-account', momentCount: items.length, items });

function harness(t, name = 'VisitorProfileContent', props = {}, { bootstrap, getSession } = {}) {
  const cells = [], requests = [], listeners = new Set(), appListeners = new Set(), ticks = new Set(), effects = [], navigations = [];
  let cursor = 0, tree, focusCallback, cleanup, mounted = true, signal, removed = 0;
  let session = { user: { id: 'fixture-viewer' } };
  const initial = { username: 'fixture_owner', accountId: 'fixture-viewer', activeCount: 3, ...props };
  let component;
  const same = (a, b) => a?.length === b?.length && a.every((v, i) => Object.is(v, b[i]));
  function render() { cursor = 0; tree = component(initial); while (effects.length) effects.shift()(); }
  const react = {
    useState(value) { const index = cursor++; if (!(index in cells)) cells[index] = value; return [cells[index], update => { assert(mounted, 'Late profile completion after unmount'); cells[index] = typeof update === 'function' ? update(cells[index]) : update; render(); }]; },
    useRef(value) { const index = cursor++; return cells[index] ??= { current: value }; },
    useCallback(fn, deps) { const index = cursor++; if (!cells[index] || !same(cells[index].deps, deps)) cells[index] = { fn, deps }; return cells[index].fn; },
    useEffect(fn, deps) { const index = cursor++; if (!cells[index] || !same(cells[index].deps, deps)) { const previous = cells[index]?.cleanup; cells[index] = { deps }; effects.push(() => { previous?.(); cells[index].cleanup = fn(); }); } },
  };
  const client = {
    channel() { return { on(_event, _filter, callback) { signal = callback; return this; }, subscribe() { return this; } }; }, removeChannel() { removed++; },
    auth: { getSession: () => getSession ? getSession(session) : Promise.resolve({ data: { session } }), onAuthStateChange(callback) { listeners.add(callback); return { data: { subscription: { unsubscribe() { listeners.delete(callback); } } } }; } },
  };
  const apiRequest = (path, options = {}) => { const pending = deferred(); requests.push({ path, ...options, ...pending }); return pending.promise; };
  const jsx = (type, props) => ({ type, props });
  const adapters = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'expo-router': { router: Object.fromEntries(['navigate', 'push', 'replace'].map(method => [method, value => navigations.push({ method, value })])), useFocusEffect(callback) { focusCallback = callback; } },
    'react-native': { ActivityIndicator: 'ActivityIndicator', Pressable: 'Pressable', Text: 'Text', TextInput: 'TextInput', View: 'View', StyleSheet: { create: value => value }, AppState: { currentState: 'active', addEventListener(_event, callback) { appListeners.add(callback); return { remove() { appListeners.delete(callback); } }; } } },
    '@expo/vector-icons/Feather': { default: 'Feather' },
    'expo-linking': { openURL: async () => {} },
    '../lib/sharing-client': { apiRequest, getSharingClient: () => bootstrap ? bootstrap.promise : Promise.resolve(client), newIdempotencyKey: () => 'fixture-key' },
    './received-moment': { ReceivedMoment: 'ReceivedMoment' }, './safety': { SafetyPanel: 'SafetyPanel' },
    './ui': { colors: {}, tokens: { space: {}, radius: {}, type: {}, font: {} }, typography: {}, Eyebrow: 'Eyebrow', Eyes: 'Eyes', Screen: 'Screen' },
  };
  function load(source, imports) {
    const exported = {};
    vm.runInNewContext(source, { exports: exported, AbortController, URLSearchParams, WeakMap, Set, Map, setInterval(callback) { ticks.add(callback); return callback; }, clearInterval(callback) { ticks.delete(callback); }, require(name) { assert(Object.hasOwn(imports, name), `Unexpected import ${name}`); return imports[name]; } });
    return exported;
  }
  const resource = load(clientSource, { './sharing-client': { apiRequest } });
  const social = load(socialSource, { ...adapters, '../lib/social-client': resource });
  component = name === 'SafetyPanel' ? load(safetySource, { ...adapters, '../lib/sharing-client': { apiRequest, SharingError: Error } })[name] : load(source, { ...adapters, './social': social })[name];
  render(); cleanup = focusCallback?.();
  function blur() { cleanup?.(); cleanup = undefined; }
  function close() { if (!mounted) return; blur(); for (const cell of cells) cell?.cleanup?.(); mounted = false; }
  t.after(close);
  return {
    requests, navigations, client,
    async load(data = profile(), epoch = '1') {
      await flush(); assert.equal(requests.at(-1).path, '/api/social/epoch'); requests.at(-1).resolve({ epoch });
      await flush(); assert.notEqual(requests.at(-1).path, '/api/social/epoch'); requests.at(-1).resolve(data);
      await flush(); assert.equal(requests.at(-1).path, '/api/social/epoch'); requests.at(-1).resolve({ epoch }); await flush();
    },
    press(label) { const found = find(tree, node => typeof node.props?.onPress === 'function' && (node.props?.label === label || node.props?.accessibilityLabel === label || textContent(node) === label)); assert(found, `Missing ${label}`); assert(!found.props.disabled, `Disabled ${label}`); found.props.onPress(); },
    input(label, value) { const found = find(tree, node => node.props?.accessibilityLabel === label && node.props?.onChangeText); assert(found, `Missing ${label}`); found.props.onChangeText(value); },
    text: () => textContent(tree), has: label => !!find(tree, node => node.props?.label === label || node.props?.accessibilityLabel === label),
    viewer: () => find(tree, node => node.type === 'ReceivedMoment')?.props,
    comments: () => find(tree, node => node.type === social.MomentComments)?.props,
    safety: () => find(tree, node => node.type === 'SafetyPanel')?.props,
    content: () => find(tree, node => node.type?.name === 'VisitorProfileContent')?.props,
    signal() { signal?.({}); }, tick() { for (const callback of ticks) callback(); },
    background() { for (const callback of appListeners) callback('background'); }, foreground() { for (const callback of appListeners) callback('active'); },
    auth(id) { session = id ? { user: { id } } : null; for (const callback of listeners) callback(id ? 'SIGNED_IN' : 'SIGNED_OUT', session); },
    node: predicate => find(tree, predicate), blur, close, removed: () => removed, listeners: () => listeners.size,
    async refocus(next = {}) { blur(); Object.assign(initial, next); render(); cleanup = focusCallback(); await flush(); },
  };
}

test('visitor browsing is an epoch-fenced read and locked/revoked cards never mount media or expose a post target', async t => {
  const h = harness(t); await h.load(profile([card('1', 'locked'), card('2', 'revoked')]));
  assert(h.requests.every(item => item.path.endsWith('/epoch') || item.path.endsWith('/access')));
  assert(h.requests.every(item => item.expectedAccountId === 'fixture-viewer'));
  h.press('Photo moment 1: Locked'); assert.equal(h.viewer(), undefined); assert(h.text().includes('Ask the owner'));
  h.press('Photo moment 2: Access revoked'); assert.equal(h.viewer(), undefined); assert(h.text().includes('owner revoked'));
  h.press('Report or block account'); assert.equal(h.safety().target.username, 'fixture_owner'); assert.equal(h.safety().target.accountId, 'fixture-owner-account'); assert.equal(h.safety().target.postId, undefined);
});

test('accepted and exhausted cards reuse original postId and comments without obtaining a lease on selection', async t => {
  const h = harness(t); await h.load(profile([card('1'), card('2', 'exhausted', 'fixture-exhausted')]));
  const count = h.requests.length; h.press('Photo moment 1: Hidden · 6.0s left');
  assert.equal(h.viewer().postId, 'fixture-post'); assert.equal(h.comments().postId, 'fixture-post'); assert.equal(h.requests.length, count);
  h.press('Back to moments'); h.press('Photo moment 2: Viewing time used up');
  assert.equal(h.viewer().postId, 'fixture-exhausted'); assert.equal(h.comments().postId, 'fixture-exhausted'); assert.equal(h.requests.length, count);
});

test('pending media acceptance is explicit and only a fresh authorized projection can open the viewer', async t => {
  const h = harness(t); await h.load(profile([card('1', 'pending')])); h.press('Photo moment 1: Accept access request');
  assert.equal(h.viewer(), undefined); h.press('Accept moment access'); assert.equal(h.requests.at(-1).path, '/api/inbox/fixture-post/accept');
  assert.equal(h.requests.at(-1).expectedAccountId, 'fixture-viewer'); h.requests.at(-1).resolve({ requestState: 'accepted' }); await flush();
  assert.equal(h.viewer(), undefined); await h.load(profile([card()])); assert.equal(h.viewer().postId, 'fixture-post');
});

test('an uncertain acceptance remains pending until the server confirms current rights', async t => {
  const h = harness(t); await h.load(profile([card('1', 'pending')])); h.press('Photo moment 1: Accept access request'); h.press('Accept moment access');
  h.requests.at(-1).resolve({ requestState: 'pending' }); await flush(); await h.load(profile([card('1', 'pending')]));
  assert.equal(h.viewer(), undefined); assert(h.has('Accept moment access'));
});

for (const interruption of ['background', 'close']) test(`late acceptance after ${interruption} cannot reopen a protected viewer`, async t => {
  const h = harness(t); await h.load(profile([card('1', 'pending')])); h.press('Photo moment 1: Accept access request'); h.press('Accept moment access');
  const pending = h.requests.at(-1); h[interruption](); assert.equal(pending.signal.aborted, true); const count = h.requests.length;
  pending.resolve({ requestState: 'accepted' }); await flush(); assert.equal(h.viewer(), undefined); assert.equal(h.requests.length, count);
});

test('sign-out immediately clears permissions and discards a delayed acceptance even if its transport ignores abort', async t => {
  const h = harness(t); await h.load(profile([card('1', 'pending')])); h.press('Photo moment 1: Accept access request'); h.press('Accept moment access');
  const pending = h.requests.at(-1); h.auth(null); assert.equal(pending.signal.aborted, true); pending.resolve({ requestState: 'accepted' }); await flush();
  assert.equal(h.viewer(), undefined); assert.equal(h.has('Accept moment access'), false);
});

test('revoke invalidation masks an open card before reading, then removes both viewer and comments', async t => {
  const h = harness(t); await h.load(); h.press('Photo moment 1: Hidden · 6.0s left'); assert(h.viewer()); h.signal();
  assert.equal(h.viewer(), undefined); await h.load(profile([card('1', 'revoked')])); assert.equal(h.comments(), undefined);
  assert(h.has('Photo moment 1: Access revoked'));
});

test('deletion/reordering cannot assign a newly numbered card to a previous selection', async t => {
  const h = harness(t); await h.load(profile([card('1'), card('2', 'available', 'fixture-other')])); h.press('Photo moment 1: Hidden · 6.0s left');
  h.signal(); await h.load(profile([card('1', 'available', 'fixture-other')])); assert.equal(h.viewer(), undefined);
  // Regranting/reintroducing the old ID cannot silently reopen it either.
  h.signal(); await h.load(profile([card('1'), card('2', 'available', 'fixture-other')])); assert.equal(h.viewer(), undefined);
});

test('stale rights arriving across a restriction epoch change are discarded', async t => {
  const h = harness(t); await flush(); h.requests.at(-1).resolve({ epoch: 'before' }); await flush();
  h.requests.at(-1).resolve(profile()); await flush(); h.requests.at(-1).resolve({ epoch: 'after' }); await flush();
  assert.equal(h.has('Photo moment 1: Hidden · 6.0s left'), false); assert.equal(h.viewer(), undefined);
});

test('background clears selection, aborts a pending refresh and requires fresh permissions on return', async t => {
  const h = harness(t); await h.load(); h.press('Photo moment 1: Hidden · 6.0s left'); h.tick(); await flush();
  const stale = h.requests.at(-1); h.background(); assert.equal(stale.signal.aborted, true); stale.resolve({ epoch: '1' }); await flush(); assert.equal(h.viewer(), undefined);
  h.foreground(); await h.load(); assert.equal(h.viewer(), undefined); assert(h.has('Photo moment 1: Hidden · 6.0s left'));
});

test('opening safety removes media first; comment safety also masks its sibling viewer', async t => {
  const h = harness(t); await h.load(); h.press('Photo moment 1: Hidden · 6.0s left');
  h.comments().onSafetyChange(true); assert.equal(h.viewer(), undefined); h.comments().onSafetyChange(false); assert(h.viewer());
  h.press('Report or block account'); assert.equal(h.viewer(), undefined); assert.equal(h.comments(), undefined); assert.equal(h.safety().target.postId, 'fixture-post');
  h.safety().onClose(); assert.equal(h.viewer(), undefined);
});

test('profile safety pins the account across username reuse and cannot start from stale metadata during refresh', async t => {
  const h = harness(t); await h.load(profile([card('1', 'locked')])); h.signal();
  assert.equal(h.node(node => node.props?.label === 'Report or block account').props.disabled, true);
  await h.load(profile([card('1', 'locked')])); h.press('Report or block account'); const target = h.safety().target;
  h.signal(); await h.load({ ...profile([card('1', 'locked')]), ownerAccountId: 'fixture-new-owner' });
  assert.equal(h.safety().target.accountId, target.accountId); assert.equal(target.accountId, 'fixture-owner-account');
  h.safety().onClose(); h.press('Report or block account'); assert.equal(h.safety().target.accountId, 'fixture-new-owner');
});

test('private relationship counts are read for only the current owner and disappear immediately on sign-out', async t => {
  const h = harness(t, 'ProfileAccessStats'); await h.load({ audienceCount: 2, sharedByCount: 1 });
  assert.equal(h.requests[1].path, '/api/profile/me/counts'); assert(h.requests.every(item => item.expectedAccountId === 'fixture-viewer'));
  assert(h.text().includes('Given access')); assert(h.text().includes('Private accepted access')); h.tick(); await flush();
  const pending = h.requests.at(-1); h.auth(null); assert.equal(pending.signal.aborted, true); pending.resolve({ epoch: '1' }); await flush();
  assert.equal(h.node(node => node.type === 'Text' && node.props.children === 2), undefined);
});

test('private count responses cannot repopulate numbers after background or denied reauthorization', async t => {
  const h = harness(t, 'ProfileAccessStats'); await h.load({ audienceCount: 2, sharedByCount: 1 }); h.background();
  assert.equal(h.node(node => node.type === 'Text' && node.props.children === 2), undefined); h.foreground(); await flush(); h.requests.at(-1).reject(new Error('generated unavailable')); await flush();
  assert(h.text().includes('Private access counts are unavailable.')); assert.equal(h.node(node => node.type === 'Text' && node.props.children === 2), undefined);
});

test('exact username lookup validates, normalizes and routes self to owner profile without granting rights', t => {
  const h = harness(t, 'AccountLookup', { ownUsername: 'fixture_self' }); h.input('Find account username', 'bad!'); h.press('Open profile'); assert.equal(h.navigations.length, 0);
  h.input('Find account username', ' @FIXTURE_SELF '); h.press('Open profile'); assert.equal(h.navigations.at(-1).value, '/profile');
  h.input('Find account username', '@fixture_owner'); h.press('Open profile'); assert.equal(h.navigations.at(-1).value.pathname, '/u/[username]'); assert.equal(h.navigations.at(-1).value.params.username, 'fixture_owner'); assert.equal(h.requests.length, 0);
});

test('visitor bootstrap redirects a discovered own username before mounting visitor permissions', async t => {
  const h = harness(t, 'VisitorProfileScreen'); await flush(); assert.equal(h.requests.at(-1).path, '/api/profile');
  h.requests.at(-1).resolve({ username: 'fixture_owner' }); await flush(); assert.equal(h.navigations.at(-1).method, 'replace'); assert.equal(h.navigations.at(-1).value, '/profile'); assert.equal(h.content(), undefined);
});

test('visitor bootstrap pins account identity and aborts old own-profile replies during account changes', async t => {
  const h = harness(t, 'VisitorProfileScreen'); await flush(); const old = h.requests.at(-1); h.auth('fixture-second'); assert.equal(old.signal.aborted, true);
  old.resolve({ username: 'fixture_other' }); await flush(); const current = h.requests.at(-1); assert.equal(current.expectedAccountId, 'fixture-second'); current.resolve({ username: 'fixture_second' }); await flush();
  assert.equal(h.content().accountId, 'fixture-second');
});

test('username route changes abort old bootstrap replies; old response cannot navigate as self', async t => {
  const h = harness(t, 'VisitorProfileScreen'); await flush(); const stale = h.requests.at(-1); await h.refocus({ username: 'fixture_new' });
  assert.equal(stale.signal.aborted, true); stale.resolve({ username: 'fixture_owner' }); await flush(); assert.equal(h.navigations.length, 0);
  h.requests.at(-1).resolve({ username: 'fixture_self' }); await flush(); assert.equal(h.content().username, 'fixture_new');
});

test('late visitor account bootstrap after unmount cannot install listeners or issue reads', async t => {
  const bootstrap = deferred(); const h = harness(t, 'VisitorProfileScreen', {}, { bootstrap }); h.close(); bootstrap.resolve(h.client); await flush(); assert.equal(h.listeners(), 0); assert.equal(h.requests.length, 0);
});

test('locked-profile safety submits an account-only report and never invents a moment target', async t => {
  const h = harness(t, 'SafetyPanel', { target: { username: 'fixture_owner' }, backLabel: 'Back to profile', onClose() {}, onBlocked() {} });
  assert.equal(h.has('Report this moment'), false); assert(h.has('Back to profile')); h.press('Submit report');
  assert.equal(h.requests.at(-1).body.username, 'fixture_owner'); assert.equal(h.requests.at(-1).body.postId, undefined);
  h.requests.at(-1).resolve({ reportId: 'fixture-report' }); await flush(); assert(h.text().includes('Report received'));
});
