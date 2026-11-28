import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, initialState, reduce } from '../../js/state.js';
import { createEventBus } from '../../js/events.js';
import { createLifecycle } from '../../js/lifecycle.js';
import { CONFIG } from '../../js/config.js';

const ev = (type) => ({ type, timestamp: 0, source: 'keyboard', confidence: 1 });

test('state: initial state matches the plan', () => {
  const s = initialState();
  assert.equal(s.lightsOn, false);
  assert.equal(s.snowing, false);
  assert.equal(s.garlandLoops, 0);
  assert.equal(s.garlandColor, 'warm');
  assert.equal(s.starCount, 0);
  assert.equal(s.heartCount, 0);
  assert.deepEqual(s.events, []);
});

test('state: lights and snow toggle', () => {
  let s = initialState();
  s = reduce(s, ev('lights:toggle'));
  assert.equal(s.lightsOn, true);
  s = reduce(s, ev('lights:toggle'));
  assert.equal(s.lightsOn, false);
  s = reduce(s, ev('snow:toggle'));
  assert.equal(s.snowing, true);
});

test('state: garland grows to 6 loops then alternates colours', () => {
  let s = initialState();
  for (let i = 0; i < 6; i++) s = reduce(s, ev('circle:loop'));
  assert.equal(s.garlandLoops, 6);
  assert.equal(s.garlandColor, 'warm');
  s = reduce(s, ev('circle:loop'));
  assert.equal(s.garlandLoops, 6);
  assert.equal(s.garlandColor, 'rainbow');
  s = reduce(s, ev('circle:loop'));
  assert.equal(s.garlandColor, 'warm');
  for (let i = 0; i < 20; i++) s = reduce(s, ev('circle:loop'));
  assert.ok(s.garlandLoops <= CONFIG.effects.maxGarlandLoops);
});

test('state: reduce does not mutate the previous state', () => {
  const s0 = initialState();
  const s1 = reduce(s0, ev('lights:toggle'));
  assert.equal(s0.lightsOn, false);
  assert.notEqual(s0, s1);
});

test('state: unknown events are ignored', () => {
  const s0 = initialState();
  assert.equal(reduce(s0, ev('star:drawn')), s0);
});

test('state: event history capped at 10', () => {
  let s = initialState();
  for (let i = 0; i < 30; i++) s = reduce(s, ev('heart'));
  assert.equal(s.events.length, 10);
});

test('store: getState returns a frozen copy', () => {
  const store = createStore();
  const snap = store.getState();
  assert.ok(Object.isFrozen(snap));
  assert.throws(() => { 'use strict'; snap.lightsOn = true; });
  assert.equal(store.getState().lightsOn, false);
});

test('store: attach() wires to the bus once, detach() removes listeners', () => {
  const bus = createEventBus();
  const store = createStore();
  store.attach(bus);
  store.attach(bus); // 第二次不应重复接线
  assert.equal(bus.listenerCount(), 4);
  bus.emit('lights:toggle');
  assert.equal(store.getState().lightsOn, true);
  store.detach();
  assert.equal(bus.listenerCount(), 0);
});

test('store: update() only accepts derived fields', () => {
  const store = createStore();
  store.update({ heartCount: 5, snowAccumulation: 0.3 });
  assert.equal(store.getState().heartCount, 5);
  assert.throws(() => store.update({ lightsOn: true }));
  assert.throws(() => store.update({ nope: 1 }));
});

test('store: reset() restores the initial state', () => {
  const bus = createEventBus();
  const store = createStore();
  store.attach(bus);
  for (const t of ['lights:toggle', 'snow:toggle', 'circle:loop', 'heart']) bus.emit(t);
  for (let i = 0; i < 8; i++) bus.emit('circle:loop');
  store.update({ heartCount: 3, snowAccumulation: 0.5 });
  store.reset();
  const s = store.getState();
  assert.equal(s.lightsOn, false);
  assert.equal(s.snowing, false);
  assert.equal(s.garlandLoops, 0);
  assert.equal(s.garlandColor, 'warm');
  assert.equal(s.starCount, 0);
  assert.equal(s.heartCount, 0);
  assert.equal(s.snowAccumulation, 0);
  assert.equal(s.events.length, 0);
  assert.equal(bus.listenerCount(), 4, 'reset keeps listeners, does not duplicate them');
});

test('lifecycle: start / reset / dispose order and idempotence', async () => {
  const log = [];
  const lc = createLifecycle();
  const part = (n) => ({ start: () => log.push(`start:${n}`), reset: () => log.push(`reset:${n}`), dispose: () => log.push(`dispose:${n}`) });
  lc.register('a', part('a'));
  lc.register('b', part('b'));
  assert.throws(() => lc.register('a', part('a')));
  await lc.start();
  await lc.start();
  lc.reset();
  lc.dispose();
  lc.dispose();
  lc.reset();
  assert.deepEqual(log, ['start:a', 'start:b', 'reset:a', 'reset:b', 'dispose:b', 'dispose:a']);
  assert.equal(lc.phase, 'disposed');
});

test('lifecycle: one failing part does not stop the others', async () => {
  const log = [];
  const origError = console.error; console.error = () => {};
  const lc = createLifecycle();
  lc.register('bad', { reset: () => { throw new Error('x'); } });
  lc.register('good', { reset: () => log.push('good') });
  await lc.start();
  lc.reset();
  console.error = origError;
  assert.deepEqual(log, ['good']);
});
