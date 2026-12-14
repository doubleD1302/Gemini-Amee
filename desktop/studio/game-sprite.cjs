'use strict';
const M = require('./imagedoc.cjs');
const { opaqueBox } = require('./images.cjs');
const { cutKey } = require('./anim.cjs');

// Draw in a 64 px design grid, then scale the cels and joints together.
function scout(io, title, size, palette) {
  const ink = '#17253f',
    shell = palette[0] || '#56d8bb',
    light = '#fff4d1',
    signal = palette[1] || '#ff9960';
  const doc = M.createImage({ title, w: 64, h: 64, palette: [...new Set([ink, shell, light, signal, ...palette])] });
  const rect = (x, y, w, h, fill) => ({ shape: 'rect', x, y, w, h, fill });
  const ops = [];
  function piece(layer, name, x, y, parent, ...shapes) {
    if (layer === 'lop-1') ops.push({ op: 'set_layer', layer, name });
    else ops.push({ op: 'add_layer', id: layer, name });
    ops.push({ op: 'draw', frame: 'f1', layer, shapes }, { op: 'set_joint', layer, joint: { x, y, parent } });
  }
  piece(
    'lop-1',
    'Body',
    32,
    36,
    null,
    rect(22, 28, 20, 17, ink),
    rect(24, 30, 16, 12, shell),
    rect(29, 34, 6, 5, ink),
    rect(31, 35, 3, 2, signal),
  );
  for (const [side, x, leg] of [
    ['L', 16, 23],
    ['R', 40, 33],
  ]) {
    piece(
      'leg-' + side.toLowerCase(),
      'Leg ' + side,
      leg + 4,
      43,
      'lop-1',
      rect(leg, 41, 8, 14, ink),
      rect(leg + 2, 43, 4, 9, shell),
      rect(leg - 1, 51, 10, 5, ink),
      rect(leg + 1, 52, 6, 2, signal),
    );
    piece(
      'arm-' + side.toLowerCase(),
      'Arm ' + side,
      x + 4,
      33,
      'lop-1',
      rect(x, 29, 8, 11, ink),
      rect(x + 2, 31, 4, 7, shell),
    );
    piece(
      'hand-' + side.toLowerCase(),
      'Forearm ' + side,
      x + 4,
      39,
      'arm-' + side.toLowerCase(),
      rect(x, 37, 8, 10, ink),
      rect(x + 2, 39, 4, 5, light),
    );
  }
  piece(
    'head',
    'Head',
    32,
    28,
    'lop-1',
    rect(30, 8, 4, 7, ink),
    rect(29, 6, 6, 5, signal),
    rect(18, 14, 28, 16, ink),
    rect(21, 12, 22, 20, ink),
    rect(20, 16, 24, 12, shell),
    rect(23, 14, 18, 16, shell),
    rect(22, 18, 20, 9, ink),
    rect(26, 20, 3, 5, light),
    rect(35, 20, 3, 5, light),
    rect(23, 15, 10, 1, light),
  );
  ops.push(
    { op: 'set_frame', frame: 'f1', hitbox: { x: 19, y: 13, w: 26, h: 43 } },
    { op: 'save_pose', frame: 'f1', name: 'Rest' },
    { op: 'motion_2d', motion: 'Idle', frame: 'f1', count: 8, fps: 8 },
    { op: 'motion_2d', motion: 'Walk', frame: 'f1', count: 8, fps: 12 },
    { op: 'set_game', states: { idle: 'Idle', walk: 'Walk' } },
  );
  if (size !== 64) ops.push({ op: 'resize', w: size, h: size, mode: 'scale' });
  const animated = M.applyImageOps(doc, ops, { io }).doc;
  // Pin the feet after pixel rounding, leaving the body's vertical motion intact.
  const feet = animated.frames.map((f) => {
    const bounds = opaqueBox(M.flatten(animated, f.id, io));
    return bounds.y + bounds.h;
  });
  const corrections = [];
  for (const leg of animated.layers.filter((l) => l.id.startsWith('leg-'))) {
    animated.frames.forEach((frame, i) => {
      const offset = feet[0] - feet[i];
      if (!offset) return;
      const dy = cutKey(animated, leg.joint, frame.id).dy + offset;
      corrections.push({ op: 'key_pose', layer: leg.id, frame: frame.id, dy });
    });
  }
  corrections.push({ op: 'save_pose', frame: 11, name: 'Stride' });
  return M.applyImageOps(animated, corrections, { io }).doc;
}
module.exports = { scout };
