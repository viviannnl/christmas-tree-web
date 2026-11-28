import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEventBus } from '../../js/events.js';

test('events: on / emit / off', () => {
  const bus = createEventBus();
  let n = 0;
  const cb = () => n++;
  bus.on('heart', cb);
  bus.emit('heart');
  bus.off('heart', cb);
  bus.emit('heart');
  assert.equal(n, 1);
});

test('events: on() returns an unsubscribe function', () => {
  const bus = createEventBus();
  let n = 0;
  const unsub = bus.on('heart', () => n++);
  unsub();
  bus.emit('heart');
  assert.equal(n, 0);
});

test('events: duplicate listeners are not registered twice', () => {
  const bus = createEventBus();
  let n = 0;
  const cb = () => n++;
  bus.on('lights:toggle', cb);
  bus.on('lights:toggle', cb);
  bus.emit('lights:toggle');
  assert.equal(n, 1);
  assert.equal(bus.listenerCount('lights:toggle'), 1);
});

test('events: event carries metadata (type, timestamp, source, confidence)', () => {
  const bus = createEventBus();
  let got;
  bus.on('circle:loop', (e) => { got = e; });
  bus.emit('circle:loop', { timestamp: 1234, source: 'gesture', confidence: 0.9 });
  assert.deepEqual({ ...got }, { type: 'circle:loop', timestamp: 1234, source: 'gesture', confidence: 0.9 });
  assert.ok(Object.isFrozen(got));
});

test('events: source defaults to keyboard and rejects unknown sources', () => {
  const bus = createEventBus();
  assert.equal(bus.emit('heart').source, 'keyboard');
  assert.equal(bus.emit('heart', { source: 'hacker' }).source, 'keyboard');
  assert.equal(bus.emit('heart', { source: 'replay' }).source, 'replay');
});

test('events: history keeps only the last 10 events', () => {
  const bus = createEventBus({ historyLimit: 10 });
  for (let i = 0; i < 25; i++) bus.emit('heart', { timestamp: i });
  const h = bus.getHistory();
  assert.equal(h.length, 10);
  assert.equal(h[0].timestamp, 15);
  assert.equal(h[9].timestamp, 24);
});

test('events: getHistory returns copies', () => {
  const bus = createEventBus();
  bus.emit('heart', { timestamp: 1 });
  bus.getHistory()[0].timestamp = 999;
  assert.equal(bus.getHistory()[0].timestamp, 1);
});

test('events: a throwing listener does not block others', () => {
  const bus = createEventBus();
  let ok = false;
  const origError = console.error; console.error = () => {};
  bus.on('heart', () => { throw new Error('boom'); });
  bus.on('heart', () => { ok = true; });
  bus.emit('heart');
  console.error = origError;
  assert.ok(ok);
});

test('events: clear() removes all listeners and history; clearHistory keeps listeners', () => {
  const bus = createEventBus();
  bus.on('heart', () => {});
  bus.on('snow:toggle', () => {});
  bus.emit('heart');
  bus.clearHistory();
  assert.equal(bus.getHistory().length, 0);
  assert.equal(bus.listenerCount(), 2);
  bus.clear();
  assert.equal(bus.listenerCount(), 0);
});

test('events: a listener removing itself during emit is safe', () => {
  const bus = createEventBus();
  let n = 0;
  const cb = () => { n++; bus.off('heart', cb); };
  bus.on('heart', cb);
  bus.on('heart', () => n++);
  bus.emit('heart');
  bus.emit('heart');
  assert.equal(n, 3);
});
