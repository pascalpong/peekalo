import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

// Exercise the dependency actually reached by React Navigation/Expo Router.
// The upstream 0.5.1 decoder became ESM and changed plus handling; our narrow
// security backport must retain query-string's existing CommonJS contract.
const routerRequire = createRequire(realpathSync(new URL('../apps/mobile/node_modules/expo-router/package.json', import.meta.url)));
const queryStringPath = routerRequire.resolve('query-string');
const queryRequire = createRequire(queryStringPath);
const decoderPath = queryRequire.resolve('decode-uri-component');
const decode = queryRequire('decode-uri-component');
const queryString = routerRequire('query-string');

test('decoder backport retains CommonJS, form-style plus and single-pass decoding', () => {
  assert.equal(typeof decode, 'function');
  const cases = [
    ['a+b%2Bc', 'a b+c'],
    ['%E4%BD%A0%E5%A5%BD', '你好'],
    ['%F0%9F%98%80', '😀'],
    ['%2525', '%25'],
    ['%25C2%zz', '%C2%zz'],
    ['%FE%FF', '\uFFFD\uFFFD'],
    ['%C2', '\uFFFD'],
    ['%C3%41', '%C3A'],
    ['%G0', '%G0'],
  ];
  for (const [input, expected] of cases) assert.equal(decode(input), expected);
  assert.throws(() => decode(null), TypeError);
});

test('actual navigation query parser retains duplicate values and literal encoded separators', () => {
  const parsed = queryString.parse('name=hello+world&name=%E4%BD%A0%E5%A5%BD&literal=%2526admin%253Dtrue&plus=%2B&bad=%C3%41');
  assert.deepEqual(parsed.name, ['hello world', '你好']);
  assert.equal(parsed.literal, '%26admin%3Dtrue');
  assert.equal(parsed.plus, '+');
  assert.equal(parsed.bad, '%C3A');
  assert.equal(parsed.admin, undefined, 'Decoded data cannot become a second query field');
});

test('malformed percent runs stay bounded through the actual decoder and query parser', () => {
  // Run synthetic regression inputs in a disposable process. Its deadline also
  // stops the old recursive/quadratic algorithm instead of wedging the test run.
  const child = spawnSync(process.execPath, ['--input-type=commonjs', '-e', `
    const assert = require('node:assert/strict');
    const decode = require(${JSON.stringify(decoderPath)});
    const queryString = require(${JSON.stringify(queryStringPath)});
    let distinct = '';
    for (let index = 0; index < 32000; index++) {
      const high = Math.floor(index / 256).toString(16).padStart(2, '0');
      const low = (index % 256).toString(16).padStart(2, '0');
      distinct += '%' + high + '%' + low + 'x';
    }
    distinct += '%zz';
    const decoded = decode(distinct);
    assert.equal(typeof decoded, 'string');
    assert(decoded.endsWith('%zz'));
    assert.equal(queryString.parse('value=' + distinct).value, decoded);
    assert.equal(decode('%C3%41'.repeat(6000)), '%C3A'.repeat(6000));
  `], { encoding: 'utf8', timeout: 5000, maxBuffer: 64 * 1024 });
  assert.equal(child.error?.code, undefined, 'Malformed decoding must complete within the isolated process deadline');
  assert.equal(child.status, 0, 'The actual decoder and parser must satisfy the bounded-input regression');
});
