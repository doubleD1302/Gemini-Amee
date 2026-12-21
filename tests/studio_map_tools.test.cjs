'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { build } = require('../scripts/make-studio-anim.cjs');
const api = {};
new Function('exports', build('lab/mapBrush.ts'))(api);
const { paintTiles } = api;
const brush = { tile: 2, radius: 0, tool: 'brush', markers: [] };
const gameplay = require('../desktop/studio/gameplay.cjs');
new Function('exports', 'require', build('lab/levelGuide.ts'))(api, () => gameplay);
const { levelGuide } = api;

test('Map brush · connect fast samples in either direction and clip large strokes to the grid', () => {
  const original = Object.freeze(Array(20).fill(0));
  const diagonal = paintTiles(original, 5, 0, 18, brush);
  assert.deepEqual(diagonal, paintTiles(original, 5, 18, 0, { ...brush, tool: 'line' }));
  assert.deepEqual(
    diagonal.flatMap((v, i) => (v ? [i] : [])),
    [0, 6, 12, 18],
  );
  assert.deepEqual(
    paintTiles(original, 5, 4, 4, { ...brush, radius: 1 }).flatMap((v, i) => (v ? [i] : [])),
    [3, 4, 8, 9],
  );
  assert.equal(paintTiles(original, 5, 3, 20, brush), original);
  assert.equal(paintTiles(diagonal, 5, 0, 18, brush), diagonal);
});

test('Map fill · four connected neighbours only, no diagonal or row wrapping', () => {
  const original = Object.freeze([1, 0, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1]);
  const fill = { ...brush, tool: 'fill' };
  const result = paintTiles(original, 4, 2, 2, fill);
  assert.deepEqual(result, [1, 0, 2, 2, 1, 0, 2, 0, 0, 2, 2, 2]);
  assert.equal(paintTiles(result, 4, 3, 3, fill), result);
  assert.deepEqual(paintTiles(Array(576).fill(0), 32, 575, 575, fill), Array(576).fill(2));
});

test('Map rectangle · inclusive in reverse, protect Game Kit markers and allow World trees and platforms', () => {
  const cells = Object.freeze([0, 1, 2, 3, 4, 0, 0, 1, 0]);
  const box = { ...brush, tool: 'box', markers: [3, 4] };
  assert.deepEqual(paintTiles(cells, 3, 7, 0, box), [2, 2, 2, 3, 4, 0, 2, 2, 0]);
  assert.deepEqual(paintTiles(cells, 3, 7, 0, { ...box, markers: [] }), [2, 2, 2, 2, 2, 0, 2, 2, 0]);
  const start = { ...box, tile: 3 };
  assert.deepEqual(paintTiles(cells, 3, 1, 8, start), [0, 1, 2, 0, 4, 0, 0, 1, 3]);
  assert.equal(paintTiles(cells, 3, 1, 4, start), cells);
  assert.equal(paintTiles(cells, 3, 4, 4, { ...box, tool: 'fill' }), cells);
});

test('Level guide · take a detour to clear fewer obstacles and preserve every object', () => {
  const { cols, rows, route } = gameplay;
  const cells = Array(cols * rows).fill(0);
  for (let y = 0; y < rows; y++) {
    cells[y * cols + 6] = 1;
    cells[y * cols + 7] = y === 10 ? 0 : 2;
  }
  cells[4] = 3;
  cells[9] = 4;
  cells[12] = 5;
  const { clear, inaccessible, path } = levelGuide(Object.freeze(cells));
  assert.deepEqual(path, []);
  assert.deepEqual(inaccessible, [9, 12]);
  assert.deepEqual(clear, [10 * cols + 6]);
  const repaired = cells.map((v, i) => (clear.includes(i) ? 0 : v));
  assert.equal(route(repaired).error, '');
  assert.deepEqual(levelGuide(repaired).clear, []);
  assert.deepEqual(levelGuide(repaired).inaccessible, []);
  assert.equal(repaired[12], 5);
  assert.deepEqual(levelGuide(Array(cols * rows).fill(2)).clear, []);
});
