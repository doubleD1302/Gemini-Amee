'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  ts = require('typescript');
const M = require('../desktop/studio/imagedoc.cjs');
const A = require('../desktop/studio/anim.cjs');
const load = (name) => {
  const src = fs.readFileSync(path.join(__dirname, '../src/studio/creative', name + '.ts'), 'utf8');
  const js = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const obj = {};
  new Function('exports', 'require', js)(obj, () => A);
  return obj;
};
const { stabilize, suggest, shades, readAdvice } = load('drawing');
const { samplePath, followPath, tween, outline } = load('movement');
const { drawingRequest } = load('requests');

test('stroke hints stay optional and avoid duplicating a center-crossing stroke', () => {
  const path = [
    [10, 15],
    [14, 11],
    [18, 15],
  ];
  assert.deepEqual(stabilize(path[0], path[1], 0, 1), path[1]);
  const p = stabilize(path[0], path[1], 90, 1);
  assert.ok(p[0] > 10 && p[0] < 14);
  assert.deepEqual(suggest(path, 64, 64, 'reflect', true), [
    [53, 15],
    [49, 11],
    [45, 15],
  ]);
  assert.deepEqual(suggest(path, 30, 64, 'reflect', true), []);
  assert.deepEqual(suggest(path, 64, 64, 'off', true), []);
  const arc = [
    [10, 15],
    [14, 11],
    [18, 15],
    [14, 19],
    [11, 16],
  ];
  assert.deepEqual(suggest(arc, 64, 64, 'finish', false).at(-1), arc[0]);
  assert.equal(shades('#123456')[2], '#123456');
});

test('drawing advice normalizes a proposed stroke and ignores invalid coordinates', () => {
  const reply = (stroke) => readAdvice(JSON.stringify({ advice: 'Tip', stroke }), 101, 61);
  assert.deepEqual(
    reply([
      [0, 0],
      [0.5, 1],
    ]),
    {
      advice: 'Tip',
      stroke: [
        [0, 0],
        [50, 60],
      ],
    },
  );
  for (const bad of [
    [
      [0, -1],
      [0, 0],
    ],
    [
      [0, '1'],
      [1, 2],
    ],
    [[1, 1]],
    Array(60).fill([0, 0]),
  ])
    assert.deepEqual(reply(bad).stroke, []);
  assert.deepEqual(readAdvice('Just text', 2, 2), { advice: 'Just text', stroke: [] });
});

test('creative requests keep a mask and distinguish a pixel edit from a whole animation', () => {
  const region = { x: 1, y: 2, w: 7, h: 8 };
  const opts = {
    frame: 'f2',
    layer: 'eyes',
    doc: M.createImage(),
    intent: 'edit',
    detail: 'Blue',
    freedom: 25,
    preserve: true,
    en: true,
  };
  const edit = drawingRequest({ ...opts, region, mask: 'mask' });
  assert.deepEqual(edit.scope, { frame: 'f2', layers: ['eyes'], region, mask: 'mask' });
  assert.match(edit.text, /Blue/);
  assert.equal(drawingRequest({ ...opts, intent: 'animate' }).scope, undefined);
  assert.throws(() => drawingRequest({ ...opts, intent: 'views', region }), /selection/);
});

test('path animation uses distance, preserves source poses, moves children only once and tweens', () => {
  const pts = [
    [1, 1],
    [1, 1],
    [3, 1],
    [11, 1],
    [11, 11],
  ];
  assert.deepEqual(samplePath(pts, 3), [
    [1, 1],
    [11, 1],
    [11, 11],
  ]);
  assert.deepEqual(
    samplePath(
      [
        [0, 0],
        [0, 0],
      ],
      4,
    ),
    [],
  );
  assert.equal(
    outline([
      [0, 0],
      [5, 0],
      [5, 5],
      [0, 5],
    ]).length,
    4,
  );
  const d = M.createImage({ w: 64, h: 64 });
  d.frames[0].cels['lop-1'] = 'a'.repeat(64);
  d.layers[0].joint = { x: 5, y: 6, parent: null, keys: [] };
  d.layers.push({
    id: 'head',
    name: 'Head',
    opacity: 1,
    blend: 'normal',
    joint: { x: 8, y: 6, parent: 'lop-1', keys: [] },
  });
  const draft = M.applyImageOps(d, followPath(d, 'f1', pts, 5, 12), { actor: 'agent' }).doc;
  assert.equal(draft.frames.length, 6);
  assert.deepEqual(A.cutPose(draft, 'f1'), A.cutPose(d, 'f1'));
  const last = draft.frames.at(-1).id;
  const pose = A.cutPose(draft, last).get('head');
  assert.equal(pose.x, 10);
  assert.equal(pose.y, 10);
  const clip = M.applyImageOps(draft, tween(draft, 'f1', last, 7, 12), { actor: 'agent' }).doc;
  assert.equal(clip.frames.length, 13);
  assert.equal(clip.poses?.length || 0, 0);
  assert.equal(A.cutPose(clip, clip.frames.at(-1).id).get('head').x, 10);
});
