import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

// Actual native component logic with React/focus/native/Auth adapters. No live
// accounts, media, device APIs or application environment files are accessed.
const source = ts.transpileModule(await readFile(new globalThis.URL('../src/components/received-moment.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const origin = 'https://api.example.invalid';
const epoch = Date.parse('2026-10-23T06:00:00Z');
const leaseId = '11111111-1111-4111-8111-111111111111';
const postId = '22222222-2222-4222-8222-222222222222';
const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const deferred = () => { let resolve, reject; const promise = new Promise((done, fail) => { resolve = done; reject = fail; }); return { promise, resolve, reject }; };
class SharingError extends Error { constructor(message, code = 'unavailable') { super(message); this.code = code; } }
function fakeClock() {
  let now = 0, sequence = 0;
  const tasks = new Map();
  const add = (fn, delay, interval = 0) => { const id = ++sequence; tasks.set(id, { fn, at: now + Math.max(0, Number(delay) || 0), interval }); return id; };
  return {
    now: () => now,
    setTimeout: (fn, delay) => add(fn, delay), setInterval: (fn, delay) => add(fn, delay, delay), clear: id => tasks.delete(id),
    count: () => tasks.size,
    async advance(ms) {
      const end = now + ms; let count = 0;
      while (true) {
        const next = [...tasks].filter(([, task]) => task.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!next) break;
        assert(++count < 10_000, 'Unexpected unbounded timer loop');
        const [id, task] = next; now = task.at;
        if (task.interval) task.at += task.interval; else tasks.delete(id);
        task.fn(); await flush();
      }
      now = end; await flush();
    },
  };
}
function find(node, predicate) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const child of node) { const match = find(child, predicate); if (match) return match; } return; }
  return predicate(node) ? node : find(node.props?.children, predicate);
}
const text = value => Array.isArray(value) ? value.map(text).join('') : typeof value === 'string' || typeof value === 'number' ? String(value) : '';
function harness(t, { request, skew = 0, signedIn = true, platform = 'android', protection = {}, kind = 'photo', videoStatus = 'readyToPlay', imageReady = true, captureStatus = 'clear', status, photoLoad, ownerPreview = false } = {}) {
  const players = [], playbackEvents = [];
  const photoCalls = [];
  let videoChild = null;
  let loadedImageSource = null;
  const statusCalls = [];
  const time = fakeClock(), calls = [], subscribers = new Set(), appListeners = new Map(), hooks = [];
  const captureListeners = new Set();
  let captureState = captureStatus;
  const captureAllowed = () => platform !== 'android' || captureState === 'clear' || captureState === 'unsupported';
  let session = signedIn ? { user: { id: 'account-a' }, access_token: 'fixture-token-a' } : null;
  let cursor = 0, tree, component, mounted = true, focused = true, renderPending = false, effectsPaused = false;
  const pendingEffects = new Map();
  const scheduleRender = () => {
    if (renderPending || !mounted) return;
    renderPending = true;
    globalThis.queueMicrotask(() => { if (!mounted) return; renderPending = false; render(); });
  };
  const same = (a, b) => a?.length === b?.length && a.every((value, i) => Object.is(value, b[i]));
  const effect = (fn, deps, kind = 'ordinary') => {
    const index = cursor++, previous = hooks[index];
    if (!previous || !same(previous.deps, deps)) {
      hooks[index] = { deps, cleanup: previous?.cleanup, kind, fn, active: previous?.active };
      pendingEffects.set(index, fn);
    }
  };
  const runEffects = () => {
    for (const [index, fn] of pendingEffects) {
      const hook = hooks[index];
      hook.cleanup?.(); hook.cleanup = undefined;
      if (hook.kind !== 'focus' || focused) { hook.cleanup = fn(); hook.active = true; }
    }
    pendingEffects.clear();
  };
  const render = () => {
    cursor = 0; tree = component({ postId, kind, ownerPreview });
    renderVideo();
    const image = find(tree, node => node.type === 'Image');
    const imageKey = image ? JSON.stringify(image.props.source) : null;
    if (!image) loadedImageSource = null;
    if (image && imageReady && imageKey !== loadedImageSource) {
      loadedImageSource = imageKey;
      globalThis.queueMicrotask(() => image.props.onLoad?.());
    }
    if (!effectsPaused) runEffects();
  };
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in hooks)) hooks[index] = { state: initial };
      return [hooks[index].state, value => {
        if (!mounted) return;
        hooks[index].state = typeof value === 'function' ? value(hooks[index].state) : value;
        scheduleRender();
      }];
    },
    useRef(initial) { const index = cursor++; return hooks[index] ??= { current: initial }; },
    useEffect: effect,
    useCallback(fn, deps) { const index = cursor++; if (!hooks[index] || !same(hooks[index].deps, deps)) hooks[index] = { fn, deps }; return hooks[index].fn; },
  };
  const destroyVideo = () => {
    if (!videoChild) return;
    for (const layout of videoChild.layouts ?? []) layout?.cleanup?.();
    // Match Expo's useVideoPlayer: its passive auto-release is registered
    // before the consuming component's own passive effect cleanup.
    for (const cleanup of videoChild.passiveCleanups) cleanup();
    videoChild = null;
  };
  const makePlayer = (source, setup) => {
    let currentTime = 0, released = false, playing = false;
    const listeners = new Map();
    const event = name => playbackEvents.push({ name, at: time.now(), player: players.length });
    const player = {
      source, status: videoStatus, throwPositionRead: false,
      get currentTime() { if (released || player.throwPositionRead) throw new Error('Position unavailable'); return currentTime; },
      set currentTime(value) { if (released) throw new Error('Released player'); currentTime = value; },
      get released() { return released; }, get playing() { return playing; },
      pause() { if (released) throw new Error('Released player'); event('pause'); playing = false; },
      play() { if (released) throw new Error('Released player'); event('play'); playing = true; },
      release() { event('release'); released = true; playing = false; },
      addListener(name, callback) {
        const list = listeners.get(name) ?? new Set(); list.add(callback); listeners.set(name, list);
        return { remove: () => list.delete(callback) };
      },
      emit(name, payload) { if (name === 'statusChange') player.status = payload.status; for (const callback of [...listeners.get(name) ?? []]) callback(payload); },
    };
    setup?.(player); players.push(player); event('create');
    return player;
  };
  const useVideoPlayer = (source, setup) => {
    assert(videoChild, 'A video player must belong to the rendered video child');
    const key = JSON.stringify(source);
    if (videoChild.sourceKey !== key) {
      for (const layout of videoChild.layouts ?? []) layout?.cleanup?.();
      for (const cleanup of videoChild.passiveCleanups) cleanup();
      const player = makePlayer(source, setup);
      videoChild.player = player; videoChild.sourceKey = key;
      videoChild.layouts = []; videoChild.callbacks = []; videoChild.passiveDeps = undefined;
      videoChild.passiveCleanups = [() => player.release()];
    }
    return videoChild.player;
  };
  const renderVideo = () => {
    const node = find(tree, candidate => typeof candidate.type === 'function' && candidate.type.name === 'ReceivedVideo');
    if (!node) { destroyVideo(); return; }
    videoChild ??= { passiveCleanups: [], layouts: [], callbacks: [] };
    const previousEffect = react.useEffect, previousLayoutEffect = react.useLayoutEffect, previousCallback = react.useCallback;
    const effects = [];
    const layoutEffects = [];
    let layoutIndex = 0, callbackIndex = 0;
    react.useLayoutEffect = (fn, deps) => {
      const index = layoutIndex++, previous = videoChild.layouts[index];
      if (!previous || !same(previous.deps, deps)) { videoChild.layouts[index] = { deps, cleanup: previous?.cleanup }; layoutEffects.push([index, fn]); }
    };
    react.useCallback = (fn, deps) => {
      const index = callbackIndex++;
      if (!videoChild.callbacks[index] || !same(videoChild.callbacks[index].deps, deps)) videoChild.callbacks[index] = { fn, deps };
      return videoChild.callbacks[index].fn;
    };
    react.useEffect = (fn, deps) => {
      if (!same(videoChild.passiveDeps, deps)) { videoChild.passiveDeps = deps; effects.push(fn); }
    };
    try { videoChild.tree = node.type(node.props); }
    finally { react.useEffect = previousEffect; react.useLayoutEffect = previousLayoutEffect; react.useCallback = previousCallback; }
    for (const [index, effect] of layoutEffects) { const layout = videoChild.layouts[index]; layout.cleanup?.(); layout.cleanup = effect(); }
    for (const effect of effects) { const cleanup = effect(); if (cleanup) videoChild.passiveCleanups.push(cleanup); }
  };
  const AppState = { currentState: 'active', addEventListener(name, listener) {
    // iOS RCTAppState rejects Android focus/blur events at runtime.
    if (platform === 'ios') assert(['change', 'memoryWarning'].includes(name), `Unsupported iOS AppState event: ${name}`);
    const listeners = appListeners.get(name) ?? new Set(); listeners.add(listener); appListeners.set(name, listeners);
    return { remove: () => listeners.delete(listener) };
  } };
  const client = { auth: {
    getSession: async () => ({ data: { session } }),
    onAuthStateChange(listener) { subscribers.add(listener); return { data: { subscription: { unsubscribe: () => subscribers.delete(listener) } } }; },
  } };
  const grant = (patch = {}) => ({ leaseId, mediaUrl: `${origin}/api/view/${ownerPreview ? 'owner/media' : 'media'}/${leaseId}`, grantedMs: 2000, remainingMs: ownerPreview ? 10000 : 8000, expiresAt: new Date(epoch + time.now() + 2000).toISOString(), ...patch });
  const jsx = (type, props) => ({ type, props });
  const imports = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '@expo/vector-icons/Feather': { default: 'Feather' },
    'expo-screen-capture': { ...Object.fromEntries(['preventScreenCaptureAsync', 'allowScreenCaptureAsync', 'enableAppSwitcherProtectionAsync', 'disableAppSwitcherProtectionAsync'].map(key => [key, async () => {}])), ...protection },
    'expo-router': { useFocusEffect: callback => effect(callback, [callback], 'focus') },
    'expo-video': { useVideoPlayer, VideoView: 'VideoView' },
    'react-native': { AppState, Image: 'Image', View: 'View', Text: 'Text', Pressable: 'Pressable', Platform: { OS: platform }, StyleSheet: { create: styles => styles, absoluteFill: {} } },
    '../lib/sharing-client': {
      SharingError, newIdempotencyKey: randomUUID, getSharingClient: async () => client, resolveApiUrl: path => `${origin}${path}`,
      apiRequest: async (path, options) => {
        if (path === (ownerPreview ? '/api/view/owner/status' : '/api/view/direct/status')) {
          statusCalls.push({ ...options, account: session?.user.id });
          return status ? status(statusCalls.at(-1), statusCalls.length) : { remainingMs: 10_000, kind, state: 'available' };
        }
        assert.equal(path, ownerPreview ? '/api/view/owner/lease' : '/api/view/direct');
        const entry = { ...options, account: session?.user.id, token: session?.access_token }; calls.push(entry);
        return request ? request(entry, calls.length, { time, grant }) : grant();
      },
    },
    '../lib/capture-guard': {
      captureGuard: { subscribe(listener) { captureListeners.add(listener); return () => captureListeners.delete(listener); } },
      captureGuardAllowsReveal: captureAllowed,
    },
    '../lib/private-photo': { loadPrivatePhoto(options) {
      photoCalls.push(options);
      return photoLoad ? photoLoad(options, photoCalls.length) : Promise.resolve(`data:image/jpeg;base64,${Buffer.from(`generated fixture ${photoCalls.length}`).toString('base64')}`);
    } },
    './ui': { colors: {}, tokens: { font: { display: 'fixture-font' } } },
  };
  class ClientDate extends Date { static now() { return epoch + time.now() + skew; } }
  const exported = {};
  vm.runInNewContext(source, {
    exports: exported, require: name => { assert(Object.hasOwn(imports, name), `Unexpected import ${name}`); return imports[name]; },
    URL: globalThis.URL, Date: ClientDate, performance: { now: time.now }, AbortController: globalThis.AbortController,
    setTimeout: time.setTimeout, clearTimeout: time.clear, setInterval: time.setInterval, clearInterval: time.clear,
  });
  component = exported.ReceivedMoment;
  render();
  const unfocus = () => { focused = false; for (const hook of hooks) if (hook?.kind === 'focus' && hook.active) { hook.active = false; hook.cleanup?.(); hook.cleanup = undefined; } };
  const refocus = () => { focused = true; for (const hook of hooks) if (hook?.kind === 'focus' && !hook.active) { hook.active = true; hook.cleanup = hook.fn(); } };
  const unmount = () => { if (!mounted) return; destroyVideo(); mounted = false; for (const hook of hooks) hook?.cleanup?.(); };
  t.after(unmount);
  return {
    time, calls, statusCalls, photoCalls, grant, ready: flush, unmount, unfocus, refocus, players, playbackEvents,
    pauseEffects() { effectsPaused = true; },
    flushEffects() { effectsPaused = false; runEffects(); },
    capture(status, notify = true) { captureState = status; if (notify) for (const listener of captureListeners) listener(); },
    captureListenerCount: () => captureListeners.size,
    press() { const card = find(tree, node => Boolean(node.props?.onResponderGrant)); if (card.props.onStartShouldSetResponder()) card.props.onResponderGrant({ nativeEvent: { touches: [{}] } }); },
    release() { find(tree, node => Boolean(node.props?.onResponderRelease)).props.onResponderRelease(); },
    once() { const button = find(tree, node => node.type === 'Pressable' && node.props.onPress); if (!button.props.disabled) button.props.onPress(); },
    blur() { for (const callback of appListeners.get('blur') ?? []) callback(); },
    background() { AppState.currentState = 'background'; for (const callback of appListeners.get('change') ?? []) callback('background'); },
    inactive() { AppState.currentState = 'inactive'; for (const callback of appListeners.get('change') ?? []) callback('inactive'); },
    account(id) { session = id ? { user: { id }, access_token: `fixture-token-${id === 'account-a' ? 'a' : 'b'}` } : null; for (const callback of subscribers) callback(session ? 'SIGNED_IN' : 'SIGNED_OUT', session); },
    image: () => find(tree, node => node.type === 'Image'),
    imageVisible: () => {
      const visible = (node, hidden = false) => {
        if (!node || typeof node !== 'object') return false;
        if (Array.isArray(node)) return node.some(child => visible(child, hidden));
        const styles = [node.props?.style].flat(Infinity).filter(Boolean);
        hidden ||= styles.some(style => style.opacity === 0 || style.display === 'none');
        if (node.type === 'Image') return !hidden;
        return visible(node.props?.children, hidden);
      };
      return visible(tree);
    },
    video: () => videoChild?.tree,
    videoProps: () => find(tree, node => typeof node.type === 'function' && node.type.name === 'ReceivedVideo')?.props,
    rawImage: () => find(tree, node => node.type === 'Image'),
    remaining: () => { const node = find(tree, node => node.type === 'Text' && text(node.props.children).endsWith('s left')); return node ? Number.parseFloat(text(node.props.children)) : null; },
    retryStatus() { find(tree, node => node.type === 'Pressable' && find(node.props.children, child => child.type === 'Text' && child.props.children === 'Check viewing time again')).props.onPress(); },
    message: () => find(tree, node => node.props?.accessibilityLiveRegion === 'polite').props.children,
  };
}

for (const interruption of ['release', 'blur', 'background', 'unfocus', 'unmount']) {
  test(`${interruption} aborts a pending direct grant and rejects its late media`, async t => {
    const pending = deferred(); const h = harness(t, { request: () => pending.promise });
    await h.ready(); h.press(); await flush();
    assert.equal(h.calls.length, 1);
    h[interruption](); await flush();
    assert(h.calls[0].signal.aborted);
    pending.resolve(h.grant()); await flush();
    assert(!h.image());
    await h.time.advance(5000);
    assert.equal(h.calls.length, 1);
    assert.equal(h.time.count(), 0);
  });
}

for (const platform of ['android', 'ios']) {
  test(`${platform} keeps photos covered until memory loading and Image decoding finish, with no network Image source`, async t => {
    const pending = deferred(); const h = harness(t, { platform, imageReady: false, photoLoad: () => pending.promise });
    await h.ready(); assert.equal(h.photoCalls.length, 0);
    h.press(); await flush();
    assert.equal(h.photoCalls.length, 1); assert(!h.image()); assert(!h.imageVisible());
    assert.equal(h.photoCalls[0].uri, `${origin}/api/view/media/${leaseId}`);
    assert.equal(h.photoCalls[0].expectedOrigin, `${origin}/`);
    const dataUri = 'data:image/jpeg;base64,/9j/';
    pending.resolve(dataUri); await flush();
    assert.equal(h.image().props.source.uri, dataUri);
    assert.deepEqual(Object.keys(h.image().props.source), ['uri'], 'Bearer and HTTP URL never enter the native Image source');
    assert(!h.imageVisible(), 'Memory transfer is separate from native Image decoding');
    h.image().props.onLoad(); await flush(); assert(h.imageVisible());
    h.release(); assert(h.photoCalls[0].signal.aborted, 'Release aborts before React cleanup'); await flush(); assert(!h.image());
  });
}

for (const interruption of ['release', 'blur', 'background', 'unfocus', 'unmount', 'account']) {
  test(`${interruption} synchronously aborts memory photo loading and rejects its late result`, async t => {
    const pending = deferred(); const h = harness(t, { photoLoad: () => pending.promise });
    await h.ready(); h.press(); await flush();
    assert.equal(h.photoCalls.length, 1); assert(!h.image());
    if (interruption === 'account') h.account('account-b'); else h[interruption]();
    assert(h.photoCalls[0].signal.aborted, 'Do not wait for React effect cleanup to cancel private body/read work');
    pending.resolve('data:image/jpeg;base64,/9j/'); await flush();
    assert(!h.image()); assert(!h.imageVisible());
  });
}

for (const interruption of ['release', 'account']) {
  for (const result of ['resolve', 'reject']) {
    test(`late memory-photo ${result} after ${interruption} cannot replace or stop the next hold`, async t => {
      const old = deferred();
      const currentData = 'data:image/jpeg;base64,/9j/';
      const h = harness(t, { photoLoad: (_options, count) => count === 1 ? old.promise : Promise.resolve(currentData) });
      await h.ready(); h.press(); await flush(); assert.equal(h.photoCalls.length, 1);
      if (interruption === 'account') h.account('account-b'); else h.release();
      await flush(); h.press(); await flush();
      assert.equal(h.photoCalls.length, 2); assert(h.imageVisible());
      assert(h.photoCalls[0].signal.aborted); assert(!h.photoCalls[1].signal.aborted);
      if (result === 'resolve') old.resolve('data:image/jpeg;base64,AAAA'); else old.reject(new Error('old private transfer failure'));
      await flush();
      assert.equal(h.image().props.source.uri, currentData); assert(h.imageVisible());
      assert(!h.photoCalls[1].signal.aborted); assert.match(h.message(), /Revealed/);
    });
  }
}

test('memory photo transport failure stays covered and requires a deliberate new hold', async t => {
  const h = harness(t, { photoLoad: () => Promise.reject(new Error('native private detail')) });
  await h.ready(); h.press(); await flush();
  assert(!h.image()); assert(!h.imageVisible()); assert(h.photoCalls[0].signal.aborted);
  assert.match(h.message(), /couldn’t load/); assert(!h.message().includes('native private detail'));
  await h.time.advance(5000); assert.equal(h.calls.length, 1);
});

test('release between source commit and its passive effect prevents any obsolete bearer photo fetch', async t => {
  const h = harness(t);
  await h.ready(); h.pauseEffects(); h.press(); await flush();
  assert.equal(h.calls.length, 1); assert.equal(h.photoCalls.length, 0);
  h.release(); h.flushEffects(); await flush();
  assert.equal(h.photoCalls.length, 0); assert(!h.image());
});

test('an account change hides active media and the next account cannot reuse the old bearer or cached lease', async t => {
  const h = harness(t);
  await h.ready(); h.press(); await flush();
  assert.equal(h.photoCalls.at(-1).authorization, 'Bearer fixture-token-a');
  assert.match(h.image().props.source.uri, /^data:image\/jpeg;base64,/);
  assert.deepEqual(Object.keys(h.image().props.source), ['uri']);
  h.account('account-b'); await flush();
  assert(!h.image());
  h.press(); await flush();
  assert.equal(h.calls.length, 2, 'Another account requires a fresh server grant');
  assert.equal(h.calls[1].account, 'account-b');
  assert.equal(h.photoCalls.at(-1).authorization, 'Bearer fixture-token-b');
  assert.deepEqual(Object.keys(h.image().props.source), ['uri']);
});

test('switching account while a grant is pending aborts it and ignores the old account reply', async t => {
  const pending = deferred(); const h = harness(t, { request: () => pending.promise });
  await h.ready(); h.press(); await flush();
  h.account('account-b'); await flush();
  assert(h.calls[0].signal.aborted);
  pending.resolve(h.grant()); await flush();
  assert(!h.image());
  assert.equal(h.time.count(), 0);
});

test('signing out hides media and cannot start another authenticated grant', async t => {
  const h = harness(t);
  await h.ready(); h.press(); await flush();
  assert(h.image());
  h.account(null); await flush();
  assert(!h.image());
  h.press(); await flush();
  assert.equal(h.calls.length, 1);
});

test('release discards unspent cached entitlement and an early rehold waits hidden for a new grant', async t => {
  const h = harness(t, { request: (_entry, number, { time, grant }) => {
    if (number === 1) return grant();
    if (time.now() < 1250) throw new SharingError('Wait', 'renew_later');
    return grant({ remainingMs: 6000, expiresAt: new Date(epoch + 4000).toISOString() });
  } });
  await h.ready(); h.press(); await flush(); await h.time.advance(100); h.release(); await flush();
  assert(!h.image()); assert.equal(h.remaining(), 8);
  h.press(); await flush();
  assert(!h.image(), 'A rehold cannot redisplay the cached prepaid response');
  await h.time.advance(1800);
  assert(h.image());
  assert(h.calls.length > 2);
});

test('native lease validation rejects malformed timing, budgets and delivery URLs before mounting media', async t => {
  const wrongLease = '33333333-3333-4333-8333-333333333333';
  for (const patch of [
    { grantedMs: 0 }, { grantedMs: 2001 }, { grantedMs: Number.NaN }, { remainingMs: -1 }, { remainingMs: 10_001 }, { remainingMs: Infinity },
    { expiresAt: 'invalid' }, { mediaUrl: `https://untrusted.example.invalid/api/view/media/${leaseId}` },
    { mediaUrl: `${origin}/api/profile` }, { mediaUrl: `${origin}/api/view/media/${wrongLease}` },
    { mediaUrl: `${origin}/api/view/media/${leaseId}?token=fixture` }, { mediaUrl: `${origin}/api/view/media/${leaseId}#fixture` },
  ]) {
    const h = harness(t, { request: (_entry, _number, { grant }) => grant(patch) });
    await h.ready(); h.press(); await flush();
    assert(!h.image(), `Invalid lease must not reveal: ${Object.keys(patch).join(',')}`);
    assert.equal(h.time.count(), 0);
    h.unmount();
  }
});

test('a slow response with a phone clock behind cannot extend the two-second grant from request send time', async t => {
  const pending = deferred(); const h = harness(t, { skew: -60_000, request: () => pending.promise });
  await h.ready(); h.press(); await flush();
  await h.time.advance(1200);
  pending.resolve(h.grant({ remainingMs: 0, expiresAt: new Date(epoch + 2000).toISOString() })); await flush();
  assert(h.image());
  await h.time.advance(801);
  assert(!h.image(), 'The original two-second slice expires even though the phone wall clock lags');
  assert.equal(h.remaining(), 0);
});

test('repeated renew_later responses terminate after a bounded wait without exposing media', async t => {
  const h = harness(t, { request: () => { throw new SharingError('Wait', 'renew_later'); } });
  await h.ready(); h.press(); await flush();
  await h.time.advance(3500);
  assert(!h.image());
  assert.equal(h.time.count(), 0);
  const ended = h.calls.length;
  assert(ended > 1 && ended <= 65);
  await h.time.advance(5000);
  assert.equal(h.calls.length, ended);
});

test('the one-second accessibility interval begins after a successful delayed grant, not during startup', async t => {
  const pending = deferred(); const h = harness(t, { request: () => pending.promise });
  await h.ready(); h.once(); await flush();
  await h.time.advance(1100);
  pending.resolve(h.grant({ expiresAt: new Date(epoch + 2000).toISOString() })); await flush();
  assert(h.image(), 'The valid delayed response still permits its remaining authorized interval');
  await h.time.advance(901);
  assert(!h.image(), 'Server expiry can shorten the accessible interval');
  assert.equal(h.calls.length, 1);
});

test('the one-second accessibility action stops after one visible second without renewing', async t => {
  const h = harness(t);
  await h.ready(); h.once(); await flush();
  assert(h.image());
  await h.time.advance(1001);
  assert(!h.image()); assert.equal(h.remaining(), 8);
  assert.equal(h.calls.length, 1);
});

test('a signed-out recipient cannot request direct media', async t => {
  const h = harness(t, { signedIn: false });
  await h.ready(); h.press(); await flush();
  assert(!h.image()); assert.equal(h.calls.length, 0);
});

test('a continuous native hold exhausts five two-second slices without exceeding ten seconds', async t => {
  let remaining = 10_000, activeUntil = 0;
  const h = harness(t, { request: (_entry, _number, { time, grant }) => {
    assert(remaining > 0, 'An exhausted recipient must not request another slice');
    const duration = Math.min(2000, remaining); remaining -= duration;
    activeUntil = Math.max(time.now(), activeUntil) + duration;
    return grant({ grantedMs: duration, remainingMs: remaining, expiresAt: new Date(epoch + activeUntil).toISOString() });
  } });
  await h.ready(); h.press(); await flush();
  assert(h.image());
  await h.time.advance(10_001);
  assert(!h.image()); assert.equal(h.remaining(), 0);
  assert.equal(h.calls.length, 5); assert.equal(h.time.count(), 0);
  h.press(); await flush();
  assert.equal(h.calls.length, 5);
});

test('native expiry covers media during a pending renewal and starts no parallel grant', async t => {
  const pending = deferred();
  const h = harness(t, { request: (_entry, number, { grant }) => number === 1 ? grant() : pending.promise });
  await h.ready(); h.press(); await flush();
  await h.time.advance(2001);
  assert(!h.imageVisible()); assert.equal(h.calls.length, 2);
  pending.resolve(h.grant({ remainingMs: 6000, expiresAt: new Date(epoch + 4000).toISOString() })); await flush();
  assert(h.image()); assert.equal(h.calls.length, 2);
  h.release(); await flush();
  assert(!h.image()); assert.equal(h.time.count(), 0);
});

test('a deferred old protection acquisition cannot disable a newly focused recipient', async t => {
  const first = deferred(), second = deferred(), events = [], keys = new Set();
  let acquisitions = 0;
  const h = harness(t, { protection: {
    preventScreenCaptureAsync: async key => {
      events.push(['prevent', key]); keys.add(key);
      await (++acquisitions === 1 ? first.promise : second.promise);
    },
    allowScreenCaptureAsync: async key => { events.push(['allow', key]); keys.delete(key); },
  } });
  await flush();
  assert.equal(events.length, 1);
  h.unfocus(); await flush(); h.refocus(); await flush();
  assert.equal(events.length, 1, 'Old cleanup and new acquisition must wait behind the pending native transition');
  h.press(); await flush(); assert.equal(h.calls.length, 0);
  first.resolve(); await flush();
  assert.deepEqual(events.map(event => event[0]), ['prevent', 'allow', 'prevent']);
  const firstKey = events[0][1], secondKey = events[2][1];
  assert.notEqual(firstKey, secondKey, 'Each focus owns an independent Expo capture key');
  assert.deepEqual([...keys], [secondKey]);
  h.press(); await flush(); assert.equal(h.calls.length, 0, 'Media waits for the new focus native protection to finish');
  second.resolve(); await flush();
  h.press(); await flush(); assert(h.image());
  assert.deepEqual([...keys], [secondKey], 'A stale startup must not release the current focus key');
  h.unmount(); await flush();
  assert.deepEqual(events.map(event => event[0]), ['prevent', 'allow', 'prevent', 'allow']);
  assert.equal(keys.size, 0);
});

test('iOS inactive interruption hides a revealed photo using the supported change event', async t => {
  const h = harness(t, { platform: 'ios' });
  await h.ready(); h.press(); await flush();
  assert(h.image());
  h.inactive(); await flush();
  assert.equal(h.imageVisible(), false, 'The iOS inactive change covers media without another lease or network reply');
});

test('iOS serializes old app-switcher cleanup before enabling the next focus', async t => {
  const oldEnable = deferred(), oldDisable = deferred(), events = [];
  let enables = 0, disables = 0, switcherProtected = false;
  const h = harness(t, { platform: 'ios', protection: {
    preventScreenCaptureAsync: async key => { events.push(['prevent', key]); },
    allowScreenCaptureAsync: async key => { events.push(['allow', key]); },
    enableAppSwitcherProtectionAsync: async () => {
      events.push(['enable']);
      if (++enables === 1) await oldEnable.promise;
      switcherProtected = true;
    },
    disableAppSwitcherProtectionAsync: async () => {
      events.push(['disable']);
      if (++disables === 1) await oldDisable.promise;
      switcherProtected = false;
    },
  } });
  await flush();
  assert.deepEqual(events.map(event => event[0]), ['prevent', 'enable']);
  h.unfocus(); await flush(); h.refocus(); await flush();
  assert.deepEqual(events.map(event => event[0]), ['prevent', 'enable']);
  oldEnable.resolve(); await flush();
  assert.deepEqual(events.map(event => event[0]), ['prevent', 'enable', 'allow', 'disable']);
  h.press(); await flush(); assert.equal(h.calls.length, 0, 'The next focus cannot reveal during old global cleanup');
  oldDisable.resolve(); await flush();
  assert.deepEqual(events.map(event => event[0]), ['prevent', 'enable', 'allow', 'disable', 'prevent', 'enable']);
  assert.equal(switcherProtected, true);
  h.press(); await flush(); assert(h.image());
  await flush(); assert.equal(switcherProtected, true, 'No late old disable may follow the new enable');
  h.unmount(); await flush();
  assert.deepEqual(events.map(event => event[0]), ['prevent', 'enable', 'allow', 'disable', 'prevent', 'enable', 'allow', 'disable']);
  assert.equal(switcherProtected, false);
});

for (const interruption of ['release', 'blur', 'background', 'unfocus', 'unmount']) {
  test(`video ${interruption} pauses audio synchronously before native auto-release`, async t => {
    const h = harness(t, { kind: 'video' });
    await h.ready(); h.press(); await flush();
    const player = h.players[0];
    assert(player.playing); assert(h.video());
    assert.equal(player.source.useCaching, false);
    assert.equal(player.source.headers.Authorization, 'Bearer fixture-token-a');
    player.currentTime = 0.765;
    const before = h.playbackEvents.length;
    h[interruption]();
    assert.equal(player.playing, false, 'The handler must pause before React performs its later render/unmount');
    assert(h.playbackEvents.slice(before).some(event => event.name === 'pause'));
    await flush();
    assert(!h.video());
    const names = h.playbackEvents.map(event => event.name);
    assert(names.indexOf('pause') < names.indexOf('release'), 'Position/pause must run before Expo releases the shared object');
  });
}

test('video release still pauses when reading the native playback position throws', async t => {
  const h = harness(t, { kind: 'video' });
  await h.ready(); h.press(); await flush();
  const player = h.players[0]; player.throwPositionRead = true;
  h.release();
  assert.equal(player.playing, false);
  await flush(); assert(!h.video());
});

test('video ordinary renewal retains the player, source and playback position', async t => {
  const nextLease = '33333333-3333-4333-8333-333333333333';
  const h = harness(t, { kind: 'video', request: (_entry, number, { grant }) => number === 1 ? grant() : grant({
    leaseId: nextLease, mediaUrl: `${origin}/api/view/media/${nextLease}`, remainingMs: 6000, expiresAt: new Date(epoch + 4000).toISOString(),
  }) });
  await h.ready(); h.press(); await flush();
  const player = h.players[0]; player.currentTime = 1.4;
  await h.time.advance(1401);
  assert.equal(h.calls.length, 2); assert.equal(h.players.length, 1);
  assert.equal(h.video().props.player, player); assert.equal(player.currentTime, 1.4);
  assert(player.playing); assert.equal(player.source.uri, `${origin}/api/view/media/${leaseId}`);
});

test('video rehold resumes the exact captured position before old-player release', async t => {
  const nextLease = '33333333-3333-4333-8333-333333333333';
  const h = harness(t, { kind: 'video', request: (_entry, number, { grant }) => number === 1 ? grant() : grant({
    leaseId: nextLease, mediaUrl: `${origin}/api/view/media/${nextLease}`, remainingMs: 6000,
  }) });
  await h.ready(); h.press(); await flush();
  h.players[0].currentTime = 0.456;
  h.release(); await flush();
  assert(h.players[0].released);
  await h.time.advance(2100); h.press(); await flush();
  assert.equal(h.players.length, 2);
  assert.equal(h.players[1].currentTime, 0.456, 'The last fractional playback position must survive cleanup ordering');
  assert(h.players[1].playing);
});

test('video expiry pauses audio while renewal is pending and a later grant resumes from that position', async t => {
  const pending = deferred();
  const h = harness(t, { kind: 'video', request: (_entry, number, { grant }) => number === 1 ? grant() : pending.promise });
  await h.ready(); h.press(); await flush();
  h.players[0].currentTime = 0.987;
  await h.time.advance(2001);
  assert(h.video(), 'Keep the loading player mounted across a lease gap'); assert(!h.players[0].playing);
  assert.equal(h.videoProps().reveal, null);
  const pause = h.playbackEvents.find(event => event.name === 'pause');
  assert(pause && pause.at <= 2000, 'Audio must stop at the active monotonic deadline');
  pending.resolve(h.grant({ remainingMs: 6000, expiresAt: new Date(epoch + 4000).toISOString() })); await flush();
  assert(h.video()); assert.equal(h.players.length, 1); assert.equal(h.players[0].currentTime, 0.987);
  assert(h.players[0].playing);
});

test('video account changes clear the previous account playback position after synchronous pause', async t => {
  const h = harness(t, { kind: 'video' });
  await h.ready(); h.press(); await flush();
  h.players[0].currentTime = 1.234;
  h.account('account-b');
  assert(!h.players[0].playing);
  await flush(); assert(!h.video());
  h.press(); await flush();
  assert.equal(h.players[1].currentTime, 0);
  assert.equal(h.players[1].source.headers.Authorization, 'Bearer fixture-token-b');
});

test('a slow video keeps one source across a lease gap and readiness cannot play without an active lease', async t => {
  const pending = deferred();
  const h = harness(t, { kind: 'video', videoStatus: 'loading', request: (_entry, number, { grant }) => number === 1 ? grant() : pending.promise });
  await h.ready(); h.press(); await flush();
  const player = h.players[0], source = player.source;
  assert(!player.playing, 'Downloading media must not start audio');
  await h.time.advance(2001);
  assert.equal(h.players.length, 1); assert(!player.released);
  assert.equal(h.videoProps().reveal, null);
  player.emit('statusChange', { status: 'readyToPlay' }); await flush();
  assert(!player.playing, 'Readiness during a renewal gap cannot resume playback');
  pending.resolve(h.grant({ remainingMs: 6000, expiresAt: new Date(epoch + 4000).toISOString() })); await flush();
  assert.equal(h.players.length, 1); assert.equal(player.source, source);
  assert(player.playing, 'The same ready player resumes only after a valid grant');
  h.release(); assert(!player.playing); await flush(); assert(player.released);
});

for (const kind of ['photo', 'video']) {
  test(`a stalled ${kind} loader stops after two prepaid slices and preserves six seconds for an explicit retry`, async t => {
    let remaining = 10_000, until = 0;
    const h = harness(t, { kind, videoStatus: 'loading', imageReady: false, request: (_entry, _number, { grant, time }) => {
      remaining -= 2000; until = Math.max(until, time.now()) + 2000;
      return grant({ remainingMs: remaining, expiresAt: new Date(epoch + until).toISOString() });
    } });
    await h.ready(); h.press(); await flush();
    assert(!h.imageVisible());
    await h.time.advance(10_000);
    assert.equal(h.calls.length, 2, 'Loading cannot silently spend the entire viewing allowance');
    assert.equal(h.remaining(), 6, 'Spent loading slices are not refunded');
    assert(!h.rawImage()); assert(!h.video()); assert.equal(h.time.count(), 0);
    assert.match(h.message(), /load|try again/i);
    if (kind === 'video') { assert.equal(h.players.length, 1); assert(!h.players[0].playing); }
  });
}

for (const interruption of ['release', 'account']) {
  test(`late video ready/error callbacks after ${interruption} cannot affect a new hold`, async t => {
    const h = harness(t, { kind: 'video', videoStatus: 'loading' });
    await h.ready(); h.press(); await flush();
    const old = h.videoProps();
    if (interruption === 'account') h.account('account-b'); else h.release();
    await flush(); h.press(); await flush();
    const current = h.players.at(-1);
    old.onReady(true); old.onError(); await flush();
    assert(h.video(), 'An obsolete load error must not terminate the new hold');
    assert(!current.playing, 'An obsolete ready callback must not reveal or start the new source');
    current.emit('statusChange', { status: 'readyToPlay' }); await flush();
    assert(current.playing);
  });
}

test('a stale photo load cannot reveal the next account image or stop its current hold', async t => {
  const h = harness(t, { imageReady: false });
  await h.ready(); h.press(); await flush();
  const old = h.rawImage().props;
  h.account('account-b'); await flush(); h.press(); await flush();
  old.onLoad(); old.onError(); await flush();
  assert(h.rawImage()); assert(!h.imageVisible());
  h.rawImage().props.onLoad(); await flush();
  assert(h.imageVisible());
  assert.equal(h.photoCalls.at(-1).authorization, 'Bearer fixture-token-b');
  assert.deepEqual(Object.keys(h.rawImage().props.source), ['uri']);
});

test('video readiness loss pauses immediately and readiness recovery requires a live lease', async t => {
  const h = harness(t, { kind: 'video' });
  await h.ready(); h.press(); await flush();
  const player = h.players[0];
  assert(player.playing);
  player.emit('statusChange', { status: 'loading' });
  assert(!player.playing, 'Buffering must pause synchronously');
  await flush();
  player.emit('statusChange', { status: 'readyToPlay' }); await flush();
  assert(player.playing);
  h.release();
  player.emit('statusChange', { status: 'readyToPlay' });
  assert(!player.playing, 'A queued native ready event after release cannot restart audio before React cleanup');
  await flush(); assert(!h.video());
});

for (const interruption of ['blur', 'unfocus', 'account']) {
  test(`a queued ready event after ${interruption} cannot restart video audio before cleanup`, async t => {
    const h = harness(t, { kind: 'video' });
    await h.ready(); h.press(); await flush();
    const player = h.players[0];
    if (interruption === 'account') h.account(null); else h[interruption]();
    assert(!player.playing);
    player.emit('statusChange', { status: 'readyToPlay' });
    assert(!player.playing);
    await flush(); assert(!h.video());
  });
}

for (const status of ['pending', 'recording', 'unavailable']) {
  test(`capture guard ${status} stops active video synchronously before native media release`, async t => {
    const h = harness(t, { kind: 'video' }); await h.ready(); h.press(); await flush();
    const player = h.players[0]; assert(player.playing);
    h.capture(status);
    assert.equal(player.playing, false, 'Pause must precede React render and native auto-release');
    await flush(); assert.equal(h.video(), undefined); assert.equal(h.calls[0].signal.aborted, true);
    const events = h.playbackEvents.map(event => event.name);
    assert(events.indexOf('pause') < events.indexOf('release'));
    const count = h.calls.length;
    h.press(); h.once(); await flush(); assert.equal(h.calls.length, count, 'Blocked input must not consume another lease');
    h.capture('clear'); await flush(); assert.equal(h.video(), undefined); assert.equal(h.calls.length, count);
  });

  test(`capture guard ${status} aborts pending grant and rejects late photo readiness`, async t => {
    const pending = deferred(), h = harness(t, { request: () => pending.promise });
    await h.ready(); h.press(); await flush(); assert.equal(h.calls.length, 1);
    h.capture(status); assert.equal(h.calls[0].signal.aborted, true);
    pending.resolve(h.grant()); await flush(); assert.equal(h.image(), undefined);
    h.capture('clear'); await flush(); assert.equal(h.image(), undefined); assert.equal(h.calls.length, 1);
  });
}

test('recording guard covers an active photo and clears its transport without reopening on clear', async t => {
  const h = harness(t); await h.ready(); h.press(); await flush(); assert.equal(h.imageVisible(), true);
  h.capture('recording'); await flush(); assert.equal(h.image(), undefined);
  h.capture('clear'); await flush(); assert.equal(h.image(), undefined); assert.equal(h.calls.length, 1);
});

test('synchronous guard reads reject queued start/readiness before subscriber notification', async t => {
  const h = harness(t, { kind: 'video', videoStatus: 'loading' }); await h.ready();
  h.capture('recording', false); h.press(); h.once(); await flush(); assert.equal(h.calls.length, 0);
  h.capture('clear'); h.press(); await flush();
  const player = h.players[0]; assert(player); assert.equal(player.playing, false);
  h.capture('recording', false); player.emit('statusChange', { status: 'readyToPlay' }); await flush();
  assert.equal(player.playing, false, 'Queued native readiness cannot bypass the current guard state');
  h.capture('recording'); await flush(); assert.equal(h.video(), undefined);
});

test('initial blocked capture state never requests media and cleanup removes its subscription', async t => {
  const h = harness(t, { captureStatus: 'unavailable' }); await h.ready();
  assert.equal(h.captureListenerCount(), 1); h.press(); h.once(); await flush(); assert.equal(h.calls.length, 0);
  h.unfocus(); assert.equal(h.captureListenerCount(), 0); h.refocus(); await flush(); assert.equal(h.captureListenerCount(), 1);
  h.unmount(); assert.equal(h.captureListenerCount(), 0);
});

test('iOS recipient keeps its existing per-view path without Android guard subscriptions', async t => {
  const h = harness(t, { platform: 'ios', captureStatus: 'pending' }); await h.ready();
  assert.equal(h.captureListenerCount(), 0); h.press(); await flush(); assert.equal(h.calls.length, 1);
  assert.equal(h.imageVisible(), true);
});


test('initial remaining allowance is unknown until a read-only status succeeds', async t => {
  const pending = deferred(); const h = harness(t, { status: () => pending.promise });
  await h.ready();
  assert.equal(h.remaining(), null); h.press(); await flush(); assert.equal(h.calls.length, 0);
  pending.resolve({ remainingMs: 2000, kind: 'photo', state: 'available' }); await flush();
  assert.equal(h.remaining(), 2); assert.equal(h.calls.length, 0);
  h.press(); await flush(); assert.equal(h.calls.length, 1);
});

test('already exhausted status never invents a fresh balance or starts a lease', async t => {
  const h = harness(t, { status: () => ({ remainingMs: 0, kind: 'photo', state: 'exhausted' }) });
  await h.ready(); assert.equal(h.remaining(), 0); h.press(); h.once(); await flush();
  assert.equal(h.calls.length, 0); assert.match(h.message(), /used up/);
});

test('status failure stays unknown and can retry without revealing or charging', async t => {
  const h = harness(t, { status: (_entry, count) => count === 1 ? Promise.reject(new SharingError('Offline')) : { remainingMs: 4000, kind: 'photo', state: 'available' } });
  await h.ready(); assert.equal(h.remaining(), null); h.press(); await flush(); assert.equal(h.calls.length, 0);
  h.retryStatus(); await flush(); assert.equal(h.remaining(), 4); assert.equal(h.calls.length, 0);
});

test('account switch invalidates a late balance from the previous viewer', async t => {
  const pending = deferred(); const h = harness(t, { status: entry => entry.account === 'account-a' ? pending.promise : { remainingMs: 0, kind: 'photo', state: 'exhausted' } });
  await h.ready(); h.account('account-b'); await flush();
  pending.resolve({ remainingMs: 10_000, kind: 'photo', state: 'available' }); await flush();
  assert.equal(h.remaining(), 0); h.press(); await flush(); assert.equal(h.calls.length, 0);
});


test('owner preview rotates delivery sessions per hold, caps a hold at ten seconds and spends no recipient allowance', async t => {
  const h = harness(t, { ownerPreview: true }); await h.ready();
  assert.equal(h.calls.length, 0); h.press(); await h.ready(); assert(h.imageVisible());
  assert.equal(h.photoCalls[0].ownerPreview, true); const first = h.calls[0].body.sessionId;
  await h.time.advance(10_000); assert(!h.image()); assert(h.calls.every(call => call.body.sessionId === first));
  h.press(); await h.ready(); assert(h.imageVisible()); assert.notEqual(h.calls.at(-1).body.sessionId, first);
  h.release(); await h.ready(); assert(!h.image());
});

for (const interruption of ['background', 'account', 'unfocus']) {
  test(`owner preview hides and cancels delivery on ${interruption}`, async t => {
    const h = harness(t, { ownerPreview: true, kind: 'video' }); await h.ready(); h.press(); await h.ready();
    if (interruption === 'account') h.account('account-b'); else h[interruption]();
    await h.ready(); assert.equal(h.video(), undefined); assert(h.players.every(player => !player.playing));
  });
}
