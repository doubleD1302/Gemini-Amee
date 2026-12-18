'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {Concepts, samples, pairedRefs} = require('../desktop/studio/concepts.cjs');
const I = require('../desktop/studio/images.cjs');
const {initial, revised} = require('./helpers/concept-art.cjs');

function setup() {
  const stored = [], calls = [];
  const doc = { kind: 'model', type: 'prop', style: 'lowpoly', parts: [] };
  const svc = { session: () => ({doc}), store: {putBlob: png => stored.push(png), hasBlob: () => false} };
  const agent = {ask: async (_, text, images) => {
    calls.push({text, images});
    return calls.length > 1 ? revised : initial;
  }};
  const concepts = new Concepts(svc, agent);
  const key = randomUUID();
  const request = { target: 'chat', id: 'prop', options: { text: 'Cabin', mode: 'build' } };
  return {stored, calls, svc, agent, concepts, key, request};
}

test('3D preview, selected revision and approval pass exactly one PNG to the store', async () => {
  const {stored, calls, concepts, key, request} = setup();
  const list = await concepts.preview(key, request);
  assert.equal(list.length, 3);
  assert.match(calls[0].text, /3D/);
  const [item] = await concepts.preview(key, null, {index: 1, text: 'Blue roof'});
  assert.equal(calls[1].images[0].toString('base64'), list[1].image.split(',')[1]);
  assert.match(calls[1].text, /Blue roof/);
  assert.ok(calls[1].text.includes(JSON.stringify(JSON.parse(initial).samples[1].layers)));
  assert.equal(stored.length, 0);
  const pick = {key, index: 3};
  assert.throws(() => concepts.take(pick, 'set'), /chốt/);
  assert.throws(() => concepts.take(pick, 'chat', 'elsewhere'), /chốt/);
  assert.throws(() => concepts.take({...pick, index: 4}, 'chat', 'prop'), /chốt/);
  const job = concepts.take(pick, 'chat', 'prop');
  assert.match(job.concept.detail, /Blue roof/);
  assert.equal(stored.length, 1);
  assert.equal(stored[0].toString('base64'), item.image.split(',')[1]);
  assert.throws(() => concepts.take(pick, 'chat', 'prop'), /chốt/);
});

test('the three original references fit alongside the selected PNG', () => {
  const refs = [[255,0,0], [0,255,0], [0,0,255]].map(rgb => I.encodePng(I.create(32, 32, [...rgb, 255])));
  const [first, sheet] = pairedRefs(refs);
  assert.equal(first, refs[0]);
  const {data, w} = I.decodePng(sheet);
  const colorAt = x => [...data.subarray((w * 200 + x) * 4, (w * 200 + x) * 4 + 3)];
  assert.deepEqual(colorAt(w / 4), [0, 255, 0]);
  assert.deepEqual(colorAt(3 * w / 4), [0, 0, 255]);
});

test('cancel, changed source and late responses cannot be committed', async () => {
  const {stored, svc, agent, concepts, key, request} = setup();
  await concepts.preview(key, request);
  const take = () => concepts.take({key, index: 0}, 'chat', 'prop');
  svc.session = () => ({doc: { kind: 'model', parts: [] }});
  assert.throws(take, /đã thay đổi/);
  let release, signal;
  agent.ask = (_b, _text, _images, s) => new Promise(resolve => {release = resolve; signal = s;});
  const pending = concepts.preview(key, request);
  concepts.drop(key);
  assert.equal(signal.aborted, true);
  release(initial);
  await assert.rejects(pending);
  assert.throws(take, /chốt/);
  assert.equal(stored.length, 0);
});

test('malformed drawings, duplicates, text and empty responses fail closed', () => {
  const one = JSON.parse(initial).samples[0];
  assert.throws(() => samples(JSON.stringify({samples: [one, one, one]}), 3));
  for (const d of ['M10 10 Z 8', '<svg/>', 'M1 1Z', 'M1 1 A5 5 Z']) {
    const layers = [['#aabbcc', d], ['#ffeeff', d]];
    assert.throws(() => samples(JSON.stringify({ samples: [{layers}] }), 1));
  }
  for (const s of ['No result', '', '{"samples":[]}']) assert.throws(() => samples(s, 3));
});
