import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

// Exercise the actual public-film component and its effect. Browser adapters
// model visibility, user preferences and asynchronous media events; no network,
// user content, real account configuration or third-party service is accessed.
const source = ts.transpileModule(await readFile(new URL('../apps/site/components/hero-video.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
function deferred() {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
class BrowserTarget extends globalThis.EventTarget {
  listeners = new Map();
  addEventListener(type, listener, options) {
    const group = this.listeners.get(type) ?? new Set();
    group.add(listener); this.listeners.set(type, group);
    super.addEventListener(type, listener, options);
  }
  removeEventListener(type, listener, options) {
    this.listeners.get(type)?.delete(listener);
    super.removeEventListener(type, listener, options);
  }
  fire(type) { this.dispatchEvent(new globalThis.Event(type)); }
  listenerCount() { return [...this.listeners.values()].reduce((count, group) => count + group.size, 0); }
}
function walk(node, predicate) {
  if (!node || typeof node !== 'object') return undefined;
  if (Array.isArray(node)) {
    for (const child of node) { const match = walk(child, predicate); if (match) return match; }
    return undefined;
  }
  return predicate(node) ? node : walk(node.props?.children, predicate);
}
function harness(t, { reduced = false, saveData = false, playResults = [] } = {}) {
  const document = Object.assign(new BrowserTarget(), { hidden: false });
  const preference = Object.assign(new BrowserTarget(), { matches: reduced });
  const connection = Object.assign(new BrowserTarget(), { saveData });
  const window = { matchMedia: query => {
    assert.equal(query, '(prefers-reduced-motion: reduce)'); return preference;
  } };
  const attributes = new Map();
  const video = Object.assign(new BrowserTarget(), {
    paused: true, playCalls: 0, pauseCalls: 0, loadCalls: 0, sourceWrites: 0,
    hasAttribute: name => attributes.has(name),
    removeAttribute: name => attributes.delete(name),
    play() {
      this.playCalls++;
      this.paused = false;
      const result = playResults.shift();
      if (result === 'reject') { this.paused = true; return Promise.reject(new Error('Autoplay not allowed')); }
      if (result?.promise) return result.promise;
      const playback = Promise.resolve();
      void playback.then(() => { if (!this.paused) this.fire('playing'); });
      return playback;
    },
    pause() {
      this.pauseCalls++;
      const changed = !this.paused;
      this.paused = true;
      if (changed) this.fire('pause');
    },
    load() { this.loadCalls++; },
  });
  Object.defineProperty(video, 'src', {
    get: () => attributes.get('src'),
    set: value => { attributes.set('src', value); video.sourceWrites++; },
  });
  const container = {};
  const observers = [];
  class IntersectionObserver {
    constructor(callback, options) { this.callback = callback; this.options = options; observers.push(this); }
    observe(node) { assert.equal(node, container); }
    disconnect() { this.disconnected = true; }
    emit(ratio, isIntersecting = ratio > 0) {
      if (!this.disconnected) this.callback([{ isIntersecting, intersectionRatio: ratio }]);
    }
  }
  const cells = [], effects = [], cleanups = [];
  let cursor = 0, tree, mounted = true, component;
  const same = (a, b) => a?.length === b?.length && a.every((value, i) => Object.is(value, b[i]));
  const render = () => {
    cursor = 0;
    tree = component({ src: '/public-fixture-film.mp4', poster: '/public-fixture-poster.webp' });
    walk(tree, node => node.type === 'div' && node.props.ref).props.ref.current = container;
    walk(tree, node => node.type === 'video').props.ref.current = video;
  };
  const react = {
    useRef(initial) { const index = cursor++; return cells[index] ??= { current: initial }; },
    useState(initial) {
      const index = cursor++;
      if (!(index in cells)) cells[index] = initial;
      return [cells[index], value => {
        assert(mounted, 'A completed media event must not update an unmounted component');
        cells[index] = typeof value === 'function' ? value(cells[index]) : value;
        render();
      }];
    },
    useEffect(effect, deps) {
      const index = cursor++;
      if (!cells[index] || !same(cells[index], deps)) { cells[index] = deps; effects.push(effect); }
    },
  };
  const jsx = (type, props) => ({ type, props });
  const imports = {
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx },
    './hero-video.module.css': { default: { root: 'root', poster: 'poster', video: 'video', visible: 'visible', control: 'control' } },
  };
  const exported = {};
  vm.runInNewContext(source, {
    exports: exported, window, document, navigator: { connection }, IntersectionObserver,
    require: name => { assert(Object.hasOwn(imports, name), `Unexpected import ${name}`); return imports[name]; },
  });
  component = exported.HeroVideo;
  render();
  while (effects.length) {
    const cleanup = effects.shift()();
    if (cleanup) cleanups.push(cleanup);
  }
  const unmount = () => {
    if (!mounted) return;
    mounted = false;
    for (const cleanup of cleanups.splice(0)) cleanup();
  };
  t.after(unmount);
  const control = () => walk(tree, node => node.type === 'button');
  return {
    video, document, preference, connection, observers, unmount,
    control,
    visible: () => walk(tree, node => node.type === 'video').props.className.split(' ').includes('visible'),
    click() { assert(!control().props.disabled, 'Disabled controls cannot be activated'); control().props.onClick(); },
    enter(ratio = 0.8, isIntersecting) { observers[0].emit(ratio, isIntersecting); },
    hide() { document.hidden = true; document.fire('visibilitychange'); },
    show() { document.hidden = false; document.fire('visibilitychange'); },
    reduce(value) { preference.matches = value; preference.fire('change'); },
    saver(value) { connection.saveData = value; connection.fire('change'); },
  };
}

test('public film is not requested below the viewport or for a barely visible sliver', async t => {
  const h = harness(t);
  assert.equal(h.video.src, undefined);
  assert.equal(h.video.playCalls, 0);
  h.enter(0); h.enter(0.05); h.enter(1, false);
  assert.equal(h.video.src, undefined);
  assert.equal(h.video.playCalls, 0);
  h.enter(0.15);
  assert.equal(h.video.src, '/public-fixture-film.mp4');
  await flush();
  assert.equal(h.video.playCalls, 1);
  assert(h.visible());
});

test('leaving the viewport pauses and returning resumes without reattaching the source', async t => {
  const h = harness(t);
  h.enter(); await flush();
  assert(!h.video.paused);
  h.enter(0);
  assert(h.video.paused);
  h.enter(); await flush();
  assert(!h.video.paused);
  assert.equal(h.video.playCalls, 2);
  assert.equal(h.video.sourceWrites, 1);
});

test('a hidden document pauses playback and visibility restoration resumes automatic motion', async t => {
  const h = harness(t);
  h.enter(); await flush(); h.hide();
  assert(h.video.paused);
  h.enter();
  assert.equal(h.video.playCalls, 1, 'Intersection callbacks cannot restart a hidden page');
  h.show(); await flush();
  assert.equal(h.video.playCalls, 2);
  assert(!h.video.paused);
});

test('an explicit pause survives viewport and page visibility changes until the user plays', async t => {
  const h = harness(t);
  h.enter(); await flush(); h.click();
  assert(h.video.paused);
  h.enter(0); h.hide(); h.enter(); h.show(); await flush();
  assert.equal(h.video.playCalls, 1);
  assert.match(h.control().props['aria-label'], /^Play/);
  h.click(); await flush();
  assert.equal(h.video.playCalls, 2);
  assert(!h.video.paused);
});

test('a browser or OS pause is respected instead of automatically restarting', async t => {
  const h = harness(t);
  h.enter(); await flush(); h.video.pause();
  assert.match(h.control().props['aria-label'], /^Play/);
  h.enter(0); h.enter(); h.hide(); h.show(); await flush();
  assert.equal(h.video.playCalls, 1);
  assert(h.video.paused);
  h.click(); await flush();
  assert.equal(h.video.playCalls, 2);
  assert(!h.video.paused);
});

for (const setting of ['reduced', 'saveData']) {
  test(`${setting} keeps the poster and avoids video requests until deliberate play`, async t => {
    const h = harness(t, { [setting]: true });
    h.enter(); await flush();
    assert.equal(h.video.src, undefined);
    assert.equal(h.video.playCalls, 0);
    assert(!h.visible());
    h.click(); await flush();
    assert.equal(h.video.playCalls, 1);
    assert(h.visible());
    h.enter(0);
    assert(h.video.paused, 'Manual opt-in still respects viewport visibility');
  });
}

test('live preference changes pause automatic playback and restore the poster', async t => {
  const h = harness(t);
  h.enter(); await flush(); h.reduce(true);
  assert(h.video.paused); assert(!h.visible());
  h.reduce(false); await flush();
  assert(!h.video.paused); assert(h.visible());
  h.saver(true);
  assert(h.video.paused); assert(!h.visible());
  h.saver(false); await flush();
  assert(!h.video.paused); assert(h.visible());
});

test('autoplay rejection retains the poster and can recover through explicit play', async t => {
  const h = harness(t, { playResults: ['reject'] });
  h.enter(); await flush();
  assert(!h.visible());
  assert.match(h.control().props['aria-label'], /^Play/);
  h.enter(0); h.enter(); await flush();
  assert.equal(h.video.playCalls, 1, 'A rejected automatic attempt does not retry on every intersection');
  h.click(); await flush();
  assert.equal(h.video.playCalls, 2);
  assert(h.visible());
});

test('a stale rejected play cannot stop a newer successful viewport attempt', async t => {
  const pending = deferred();
  const h = harness(t, { playResults: [pending] });
  h.enter(); h.enter(0); h.enter(); await flush();
  assert(h.visible());
  pending.reject(new Error('Old request rejected after the new one started'));
  await flush();
  assert(h.visible());
  assert.match(h.control().props['aria-label'], /^Pause/);
  assert(!h.video.paused);
});

test('late playing while the page is hidden is immediately paused without exposing motion', async t => {
  const pending = deferred();
  const h = harness(t, { playResults: [pending] });
  h.enter(); h.hide();
  h.video.paused = false;
  h.video.fire('playing');
  assert(h.video.paused);
  assert(!h.visible());
  pending.resolve(); await flush();
  assert(h.video.paused);
});

test('a media failure falls back to the poster and does not restart on visibility changes', async t => {
  const h = harness(t);
  h.enter(); await flush(); h.video.fire('error');
  assert(!h.visible());
  assert(h.control().props.disabled);
  h.enter(0); h.enter(); h.hide(); h.show(); await flush();
  assert.equal(h.video.playCalls, 1);
  assert(h.video.paused);
});

test('cleanup pauses, releases the source, disconnects observers and ignores late events', async t => {
  const pending = deferred();
  const h = harness(t, { playResults: [pending] });
  h.enter(); h.unmount();
  assert(h.video.paused);
  assert.equal(h.video.src, undefined);
  assert.equal(h.video.loadCalls, 1);
  assert(h.observers[0].disconnected);
  for (const target of [h.video, h.document, h.preference, h.connection]) assert.equal(target.listenerCount(), 0);
  pending.reject(new Error('Pending play settled after unmount'));
  h.video.fire('playing'); h.video.fire('pause'); h.video.fire('error');
  h.show(); h.reduce(true); h.saver(true); await flush();
  assert.equal(h.video.playCalls, 1);
});
