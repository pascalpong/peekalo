import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

// Run the real decorative stage effect with deterministic browser events and
// animation frames. The child reveal control remains an opaque, untouched node.
const source = ts.transpileModule(await readFile(new URL('../apps/site/components/cinematic-stage.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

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
  fire(type, fields = {}) { this.dispatchEvent(Object.assign(new globalThis.Event(type), fields)); }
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
function harness(t, { reduced = false } = {}) {
  const document = Object.assign(new BrowserTarget(), { hidden: false });
  const preference = Object.assign(new BrowserTarget(), { matches: reduced });
  const window = Object.assign(new BrowserTarget(), { innerHeight: 800, matchMedia: query => {
    assert.equal(query, '(prefers-reduced-motion: reduce)'); return preference;
  } });
  const properties = new Map();
  const bounds = { top: -200, left: 100, width: 400, height: 800 };
  const stage = Object.assign(new BrowserTarget(), {
    dataset: { motion: 'off' },
    style: { setProperty: (name, value) => properties.set(name, value) },
    getBoundingClientRect: () => bounds,
  });
  const frames = new Map();
  let frameId = 0;
  const observers = [];
  class IntersectionObserver {
    constructor(callback, options) { this.callback = callback; this.options = options; observers.push(this); }
    observe(node) { assert.equal(node, stage); }
    disconnect() { this.disconnected = true; }
    emit(ratio, isIntersecting = ratio > 0) {
      if (!this.disconnected) this.callback([{ isIntersecting, intersectionRatio: ratio }]);
    }
  }
  let revealCalls = 0;
  const reveal = () => { revealCalls++; };
  const children = Object.freeze({ type: 'button', props: Object.freeze({ onPointerDown: reveal, children: 'Hold to reveal sample' }) });
  const cells = [], pending = new Map(), cleanups = new Map();
  let cursor = 0, tree, mounted = true, component;
  const same = (a, b) => a?.length === b?.length && a.every((value, index) => Object.is(value, b[index]));
  const render = () => {
    cursor = 0; tree = component({ children });
    tree.props.ref.current = stage;
  };
  const react = {
    useRef(initial) { const index = cursor++; return cells[index] ??= { current: initial }; },
    useState(initial) {
      const index = cursor++;
      if (!(index in cells)) cells[index] = initial;
      return [cells[index], value => {
        assert(mounted, 'An unmounted decorative stage must not update state');
        const next = typeof value === 'function' ? value(cells[index]) : value;
        if (!Object.is(next, cells[index])) { cells[index] = next; render(); }
      }];
    },
    useEffect(effect, deps) {
      const index = cursor++;
      if (!cells[index] || !same(cells[index], deps)) { cells[index] = deps; pending.set(index, effect); }
    },
  };
  function settleEffects() {
    while (pending.size) {
      const [index, effect] = pending.entries().next().value;
      pending.delete(index); cleanups.get(index)?.();
      cleanups.set(index, effect());
    }
  }
  const jsx = (type, props) => ({ type, props });
  const imports = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '@peekalo/web-ui/brand': { BrandMark: () => null },
    '../app/marketing.module.css': { default: new Proxy({}, { get: (_, name) => name }) },
  };
  const exported = {};
  vm.runInNewContext(source, {
    exports: exported, document, window, IntersectionObserver,
    requestAnimationFrame(callback) { const id = ++frameId; frames.set(id, callback); return id; },
    cancelAnimationFrame(id) { frames.delete(id); },
    require: name => { assert(Object.hasOwn(imports, name), `Unexpected import ${name}`); return imports[name]; },
  });
  component = exported.CinematicStage;
  render(); settleEffects();
  const unmount = () => {
    if (!mounted) return;
    mounted = false;
    for (const cleanup of cleanups.values()) cleanup?.();
    cleanups.clear();
  };
  t.after(unmount);
  const control = () => walk(tree, node => node.type === 'button' && node.props.className === 'motionControl');
  return {
    stage, document, window, preference, bounds, frames, observers, unmount, children,
    tree: () => tree, revealCalls: () => revealCalls, control,
    property: name => properties.get(name),
    frame() {
      assert(frames.size <= 1, 'Events must coalesce into one animation frame');
      const batch = [...frames.values()]; frames.clear();
      for (const callback of batch) callback(0);
      settleEffects();
    },
    enter(ratio = 0.8, isIntersecting) { observers.at(-1).emit(ratio, isIntersecting); settleEffects(); },
    click() { assert(!control().props.disabled); control().props.onClick(); settleEffects(); },
    hidden(value) { document.hidden = value; document.fire('visibilitychange'); settleEffects(); },
    reduce(value) { preference.matches = value; preference.fire('change'); settleEffects(); },
  };
}

test('decorative motion waits for meaningful viewport entry and stops on exit', t => {
  const h = harness(t);
  h.frame();
  assert.equal(h.stage.dataset.motion, 'off');
  h.enter(0.01); h.frame();
  assert.equal(h.stage.dataset.motion, 'off');
  h.enter(1, false); h.frame();
  assert.equal(h.stage.dataset.motion, 'off');
  h.enter(0.05); h.frame();
  assert.equal(h.stage.dataset.motion, 'on');
  h.enter(0); h.frame();
  assert.equal(h.stage.dataset.motion, 'off');
  assert.equal(Number(h.property('--scene-progress')), 0);
});

test('scroll and resize coalesce frames and clamp decorative progress', t => {
  const h = harness(t);
  h.enter(); h.frame();
  h.bounds.top = -400;
  for (let i = 0; i < 10; i++) h.window.fire('scroll');
  h.window.fire('resize');
  assert.equal(h.frames.size, 1);
  h.frame();
  assert.equal(Number(h.property('--scene-progress')), 0.5);
  h.window.innerHeight = 200; h.window.fire('resize'); h.frame();
  assert.equal(Number(h.property('--scene-progress')), 1);
  h.bounds.top = 100; h.window.fire('scroll'); h.frame();
  assert.equal(Number(h.property('--scene-progress')), 0);
});

test('document visibility suspends motion without losing the viewport gate', t => {
  const h = harness(t);
  h.enter(); h.frame(); h.hidden(true); h.frame();
  assert.equal(h.stage.dataset.motion, 'off');
  h.enter(); h.frame();
  assert.equal(h.stage.dataset.motion, 'off');
  h.hidden(false); h.frame();
  assert.equal(h.stage.dataset.motion, 'on');
  h.enter(0); h.hidden(true); h.hidden(false); h.frame();
  assert.equal(h.stage.dataset.motion, 'off');
});

test('manual pause persists across lifecycle events until explicitly resumed', t => {
  const h = harness(t);
  h.enter(); h.frame();
  const oldObserver = h.observers.at(-1);
  h.click(); h.enter(); h.frame();
  assert(oldObserver.disconnected, 'Changing pause state cleans up the previous effect');
  assert.equal(h.control().props['aria-pressed'], true);
  assert.equal(h.stage.dataset.motion, 'off');
  h.enter(0); h.hidden(true); h.hidden(false); h.enter(); h.frame();
  assert.equal(h.stage.dataset.motion, 'off');
  h.click(); h.enter(); h.frame();
  assert.equal(h.control().props['aria-pressed'], false);
  assert.equal(h.stage.dataset.motion, 'on');
  assert.equal(h.window.listenerCount(), 2, 'Pause toggles do not accumulate scroll or resize handlers');
  assert.equal(h.stage.listenerCount(), 2);
});

test('reduced motion disables decoration and responds to live preference changes', t => {
  const h = harness(t, { reduced: true });
  h.enter(); h.frame();
  assert.equal(h.control().props.disabled, true);
  assert.equal(h.stage.dataset.motion, 'off');
  h.reduce(false); h.frame();
  assert.equal(h.control().props.disabled, false);
  assert.equal(h.stage.dataset.motion, 'on');
  h.stage.fire('pointermove', { pointerType: 'mouse', clientX: 400, clientY: 0 }); h.frame();
  h.reduce(true); h.frame();
  assert.equal(h.stage.dataset.motion, 'off');
  assert.equal(Number(h.property('--scene-progress')), 0);
  assert.equal(Number(h.property('--pointer-x')), 0);
  assert.equal(Number(h.property('--pointer-y')), 0);
});

test('mouse parallax resets on pointer leave and ignores touch movement', t => {
  const h = harness(t);
  h.enter(); h.frame();
  h.stage.fire('pointermove', { pointerType: 'mouse', clientX: 400, clientY: 0 }); h.frame();
  assert.equal(Number(h.property('--pointer-x')), 0.25);
  assert.equal(Number(h.property('--pointer-y')), -0.25);
  h.stage.fire('pointerleave'); h.frame();
  assert.equal(Number(h.property('--pointer-x')), 0);
  assert.equal(Number(h.property('--pointer-y')), 0);
  h.stage.fire('pointermove', { pointerType: 'touch', clientX: 100, clientY: 600 }); h.frame();
  assert.equal(Number(h.property('--pointer-x')), 0);
  assert.equal(Number(h.property('--pointer-y')), 0);
});

test('decoration never invokes or replaces the child reveal control', t => {
  const h = harness(t);
  h.enter(); h.frame(); h.window.fire('scroll'); h.frame();
  h.stage.fire('pointermove', { pointerType: 'mouse', clientX: 300, clientY: 100 }); h.frame();
  h.hidden(true); h.frame(); h.reduce(true); h.frame(); h.reduce(false); h.frame();
  h.click(); h.enter(); h.frame();
  assert.equal(walk(h.tree(), node => node === h.children), h.children);
  assert.equal(h.revealCalls(), 0);
});

test('unmount disconnects observers, removes every listener and cancels pending work', t => {
  const h = harness(t);
  h.enter();
  assert.equal(h.frames.size, 1);
  h.unmount();
  assert(h.observers.every(observer => observer.disconnected));
  assert.equal(h.frames.size, 0);
  for (const target of [h.window, h.document, h.preference, h.stage]) assert.equal(target.listenerCount(), 0);
  h.enter(); h.window.fire('scroll'); h.window.fire('resize'); h.document.fire('visibilitychange');
  h.preference.fire('change'); h.stage.fire('pointerleave');
  assert.equal(h.frames.size, 0, 'Events after unmount cannot schedule decoration');
});
