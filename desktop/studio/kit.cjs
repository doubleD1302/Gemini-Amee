'use strict';
/** Ghép thử bộ mảnh môi trường: phòng chữ nhật gồm sàn, tường và cột góc, rồi bắn tia từ trong phòng để tìm kẽ hở. */
const D = require('./document.cjs');

/** Chép mọi bộ phận của `src` vào `doc` dưới một tên riêng, dời và xoay quanh trục đứng. */
function place(doc, src, tag, [x, y, z], rz = 0) {
  const a = rz * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), mats = new Map();
  for (const [id, m] of Object.entries(src.materials)) { const k = `${tag}-${id}`.slice(0, 40); doc.materials[k] = structuredClone(m); mats.set(id, k); }
  for (const p of src.parts) {
    const q = structuredClone(p);
    q.id = `${tag}-${p.id}`; q.material = p.material ? mats.get(p.material) : null; delete q.bone;
    q.mods = q.mods.map(m => (m.part ? { ...m, part: `${tag}-${m.part}` } : m));
    if (p.parent) q.parent = `${tag}-${p.parent}`;
    else { q.t = [p.t[0] * c - p.t[1] * s + x, p.t[0] * s + p.t[1] * c + y, p.t[2] + z]; q.r = [p.r[0], p.r[1], p.r[2] + rz]; }
    doc.parts.push(q);
  }
}
/** Dời mảnh để tâm chân đế nằm ở gốc: mỗi bộ có thể chọn gốc ở góc hoặc ở giữa. `box` = {min, max} từ lệnh check. */
const centre = box => (box ? [-(box.min[0] + box.max[0]) / 2, -(box.min[1] + box.max[1]) / 2] : [0, 0]);

/** Phòng nx × ny ô cạnh `g`. Trả {doc, count}. `boxes`: hộp bao từng mảnh (khi gốc không ở giữa). */
function assemble({ floor, wall, post }, nx, ny, { g = 2, t = .2, boxes = {} } = {}) {
  const doc = D.createModel({ title: 'Ghép thử', type: 'building', style: wall.style });
  let count = 0;
  const put = (kind, src, x, y, rz) => { const [cx, cy] = centre(boxes[kind]), a = rz * Math.PI / 180; place(doc, src, `m${count++}`, [x + cx * Math.cos(a) - cy * Math.sin(a), y + cx * Math.sin(a) + cy * Math.cos(a), kind === 'floor' ? -(boxes.floor ? boxes.floor.max[2] : .2) : 0], rz); };
  const W = nx * g, H = ny * g;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) put('floor', floor, (i + .5) * g, (j + .5) * g, 0);
  for (let i = 0; i < nx; i++) { put('wall', wall, (i + .5) * g, -t / 2, 0); put('wall', wall, (i + .5) * g, H + t / 2, 180); }
  for (let j = 0; j < ny; j++) { put('wall', wall, -t / 2, (j + .5) * g, -90); put('wall', wall, W + t / 2, (j + .5) * g, 90); }
  for (const [x, y] of [[-t / 2, -t / 2], [W + t / 2, -t / 2], [-t / 2, H + t / 2], [W + t / 2, H + t / 2]]) put('post', post, x, y, 0);
  return { doc, count };
}
/** Tia từ giữa phòng: nhắm dày quanh mọi đường ghép (mỗi milimét trong 3 cm quanh mép) và rải đều khắp tường, sàn. */
function roomRays(nx, ny, g = 2, h = 3) {
  const W = nx * g, H = ny * g, from = [W / 2 + .013, H / 2 + .017, 1.31], to = [], near = [];
  for (let d = -30; d <= 30; d += 2) near.push(d / 1000 + .0003);
  for (const z of [.02, .7, 1.6, h - .1]) {
    for (let i = 0; i <= nx; i++) for (const d of near) to.push([i * g + d, 0, z], [i * g + d, H, z]);
    for (let j = 0; j <= ny; j++) for (const d of near) to.push([0, j * g + d, z], [W, j * g + d, z]);
  }
  for (let i = 1; i < nx; i++) for (let y = .11; y < H; y += .37) for (const d of near) to.push([i * g + d, y, 0]);
  for (let j = 1; j < ny; j++) for (let x = .11; x < W; x += .37) for (const d of near) to.push([x, j * g + d, 0]);
  for (let x = .05; x < W; x += .09) for (const d of near) if (d < 0) to.push([x, 0, -d], [x, H, -d]);   // chân tường
  return to.map(p => ({ from, dir: p.map((v, i) => v - from[i]) }));
}
module.exports = { place, assemble, roomRays };
