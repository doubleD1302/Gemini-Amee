'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { StudioTablet, devices, validInput } = require('../desktop/studio/tablet.cjs');

const phone = 'List of devices attached\nABC123 device usb:1 model:Android_Test\n';
test('USB discovery excludes emulators and network devices, reports unauthorized devices', () => {
  const list = devices(
    phone +
      'emulator-5554 device\n192.168.1.1:3333 device\nadb-xyz._adb-tls-connect._tcp device\nXYZ unauthorized\nOFF offline\n',
  );
  assert.deepEqual(
    list.map((d) => d.state),
    ['device', 'unauthorized', 'offline'],
  );
  assert.equal(list[0].name, 'Android Test');
});
const stroke = {
  kind: 'stroke',
  points: [
    [0.2, 0.3, 0.9],
    [0, 1, 1],
  ],
  size: 8,
  color: '#c0ffee',
  erase: false,
  target: 7,
};
test('tablet input is limited to bounded brush data and undo/redo', () => {
  assert.ok(validInput(stroke));
  for (const bad of [
    { kind: 'cli' },
    { size: 200 },
    { color: 'red' },
    { points: [] },
    { points: [[0, 2, 0]] },
    { points: [[0, 1, Infinity]] },
    { points: new Array(6000).fill([1, 1, 1]) },
    { points: Array.from({ length: 300 }, (_, i) => [i % 2, 1, 1]) },
  ])
    assert.ok(!validInput({ ...stroke, ...bad }));
});
test('per-drawing USB session, authorization, frame revisions, stale input and port cleanup', async (t) => {
  const calls = [],
    received = [];
  const pad = new StudioTablet({
    run: async (args) => {
      calls.push(args);
      return phone;
    },
    send: (p) => {
      received.push(p);
      pad.ack(p.session, p.seq, true);
    },
  });
  t.after(() => pad.stop());
  await assert.rejects(pad.connect('a', 'wrong'), /DEVICE/);
  const s = await pad.connect('a', 'ABC123');
  const url = new URL(calls.at(-1).at(-1));
  const port = 'tcp:' + url.port;
  assert.deepEqual(calls.at(-2), ['-s', 'ABC123', 'reverse', '--no-rebind', port, port]);
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(s.token, undefined);
  const headers = { authorization: 'Bearer ' + url.hash.slice(1) };
  const post = (input, extra = {}) =>
    fetch(url.origin + '/input', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json', ...extra },
      body: JSON.stringify(input),
    });
  assert.equal((await fetch(url.origin + '/frame')).status, 403);
  assert.equal((await post(stroke, { origin: 'http://example.test' })).status, 403);
  assert.equal((await post(stroke)).status, 409);
  const frame = { width: 4, height: 4, png: Uint8Array.of(1, 2, 3), target: 7, ready: true };
  pad.frame(s.session, frame);
  assert.equal((await post({ ...stroke, target: 8 })).status, 409);
  assert.equal((await post({ ...stroke, points: [[0.1, -1, 1]] })).status, 400);
  assert.equal((await post(stroke)).status, 204);
  assert.equal(received.length, 1);
  assert.equal(received[0].id, 'a');
  const r = await fetch(url.origin + '/frame', { headers });
  assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [1, 2, 3]);
  assert.equal(
    (await fetch(url.origin + '/frame', { headers: { ...headers, 'X-Revision': r.headers.get('X-Revision') } })).status,
    204,
  );
  pad.frame(s.session, { ...frame, ready: false });
  assert.equal((await post({ kind: 'undo', target: 7 })).status, 409);
  const another = await pad.connect('b', 'ABC123');
  await pad.stop(s.session);
  assert.equal(pad.status().session, another.session);
  assert.ok(calls.some((args) => args.includes('--remove') && args.at(-1) === port));
  assert.ok(!calls.some((args) => args.includes('--remove-all')));
  await pad.stop(another.session);
  assert.equal(pad.status(), null);
});
test('failed Android launch removes only its own mapping', async () => {
  const calls = [];
  const pad = new StudioTablet({
    run: async (args) => {
      calls.push(args);
      if (args.includes('shell')) throw Error('launch');
      return phone;
    },
  });
  await assert.rejects(pad.connect('a', 'ABC123'), /launch/);
  assert.equal(pad.status(), null);
  assert.equal(calls.at(-1)[3], '--remove');
});
