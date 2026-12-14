'use strict';
/**
 * Bộ xương mẫu và thư viện động tác của Amee. Động tác được tính bằng công thức viết ở đây (không chép từ bộ dữ liệu nào) nên dùng
 * tự do trong game. Chân bám đất nhờ IK. Số đo theo chiều cao nhân vật = 1; mặt trước -Y, bên trái nhân vật là +X.
 */
const A = require('./anim.cjs');

const flip = id => (id && id.endsWith('-l') ? `${id.slice(0, -2)}-r` : id);
const mirror = list => list.flatMap(b => (b[0].endsWith('-l') ? [b, [flip(b[0]), flip(b[1]), [-b[2][0], b[2][1], b[2][2]], [-b[3][0], b[3][1], b[3][2]]]] : [b]));
const TEMPLATES = {
  humanoid: { name: 'Người', hint: 'Đứng hai chân, có tay', bones: mirror([
    ['hips', null, [0, 0, .5], [0, 0, .58]], ['spine', 'hips', [0, 0, .58], [0, 0, .68]], ['chest', 'spine', [0, 0, .68], [0, 0, .8]], ['neck', 'chest', [0, 0, .8], [0, 0, .84]], ['head', 'neck', [0, 0, .84], [0, 0, 1]],
    ['shoulder-l', 'chest', [.02, 0, .79], [.1, 0, .79]], ['arm-l', 'shoulder-l', [.1, 0, .79], [.192, .006, .659]], ['forearm-l', 'arm-l', [.192, .006, .659], [.278, 0, .536]], ['hand-l', 'forearm-l', [.278, 0, .536], [.318, 0, .479]],
    ['thigh-l', 'hips', [.055, 0, .5], [.055, -.006, .27]], ['shin-l', 'thigh-l', [.055, -.006, .27], [.055, .005, .055]], ['foot-l', 'shin-l', [.055, .005, .055], [.055, -.09, .012]]]) },
  quadruped: { name: 'Thú bốn chân', hint: 'Chó, sói, ngựa', bones: mirror([
    ['hips', null, [0, .34, .64], [0, .14, .65]], ['spine', 'hips', [0, .14, .65], [0, -.08, .66]], ['chest', 'spine', [0, -.08, .66], [0, -.3, .67]], ['neck', 'chest', [0, -.3, .67], [0, -.46, .82]], ['head', 'neck', [0, -.46, .82], [0, -.72, .84]],
    ['tail-1', 'hips', [0, .34, .64], [0, .52, .6]], ['tail-2', 'tail-1', [0, .52, .6], [0, .72, .5]],
    ['upper-f-l', 'chest', [.1, -.26, .56], [.1, -.22, .31]], ['lower-f-l', 'upper-f-l', [.1, -.22, .31], [.1, -.26, .07]], ['paw-f-l', 'lower-f-l', [.1, -.26, .07], [.1, -.34, .02]],
    ['upper-b-l', 'hips', [.1, .3, .58], [.1, .24, .32]], ['lower-b-l', 'upper-b-l', [.1, .24, .32], [.1, .32, .07]], ['paw-b-l', 'lower-b-l', [.1, .32, .07], [.1, .24, .02]]]) },
  winged: { name: 'Có cánh', hint: 'Chim, dơi, rồng nhỏ', bones: mirror([
    ['body', null, [0, .14, .5], [0, -.1, .56]], ['neck', 'body', [0, -.1, .56], [0, -.2, .74]], ['head', 'neck', [0, -.2, .74], [0, -.42, .78]], ['tail', 'body', [0, .14, .5], [0, .46, .44]],
    ['wing-l', 'body', [.07, 0, .58], [.42, .02, .64]], ['wingtip-l', 'wing-l', [.42, .02, .64], [.82, .08, .6]],
    ['leg-l', 'body', [.06, .06, .46], [.06, .04, .2]], ['foot-l', 'leg-l', [.06, .04, .2], [.06, -.06, .03]]]) },
  blob: { name: 'Khối mềm', hint: 'Slime, nấm, ma', bones: [['base', null, [0, 0, 0], [0, 0, .36]], ['mid', 'base', [0, 0, .36], [0, 0, .7]], ['top', 'mid', [0, 0, .7], [0, 0, 1]]] }
};
const r5 = v => Math.round(v * 1e5) / 1e5;
/** Bộ xương mẫu cao `height` mét, đặt tại gốc. */
function makeRig(template, height) {
  const T = Object.hasOwn(TEMPLATES, template) ? TEMPLATES[template] : null;
  if (!T) throw new Error(`Không có bộ xương "${template}" (có: ${Object.keys(TEMPLATES).join(', ')}).`);
  return { template, bones: T.bones.map(([id, parent, head, tail]) => ({ id, parent, head: head.map(v => r5(v * height)), tail: tail.map(v => r5(v * height)) })) };
}

/* ---------- dựng động tác ---------- */
const k = (f, v, ease = 'smooth') => ({ f, v, ease });
/** Một động tác đang viết: tra xương, chiều cao, gom đường, đặt bàn chân bằng IK. */
class Maker {
  constructor(rig, { length, strength = 1 }) {
    this.bones = rig.bones; this.N = length; this.q = strength; this.tracks = [];
    this.H = Math.max(...rig.bones.flatMap(b => [b.head[2], b.tail[2]]));
  }
  bone(id) { return this.bones.find(b => b.id === id); }
  _add(id, prop, keys, f) { if (this.bone(id)) this.tracks.push({ bone: id, prop, keys: keys.map(([at, v, e]) => k(at, v.map(f), e)) }); return this; }
  r(id, ...keys) { return this._add(id, 'r', keys, r5); }
  /** Vị trí, tính theo phần chiều cao. */
  t(id, ...keys) { return this._add(id, 't', keys, x => r5(x * this.H)); }
  s(id, ...keys) { return this._add(id, 's', keys, r5); }
  hold(id, v) { return this.r(id, [0, v]); }
  /** Chân: `path(f)` trả {t: lệch so với chỗ đứng gốc, pitch: góc nhấc gót}. Mốc dày, nối thẳng để chân trụ đứng yên thật. */
  leg(upper, lower, foot, path, hint) {
    if (![upper, lower, foot].every(id => this.bone(id))) return this;
    const out = { [upper]: [], [lower]: [], [foot]: [] }, clip = { fps: 24, length: this.N, loop: false, tracks: this.tracks.slice() }, ankle = this.bone(foot).head, prev = {}, gap = this.N > 40 ? 2 : 1;
    for (let f = 0; ; f = Math.min(this.N, f + gap)) {
      const vals = A.values(clip, f).bones, p = path(f);
      const sol = A.solveIK(this.bones, vals, upper, lower, A.add(ankle, A.mulS(p.t, this.H)), hint);
      for (const id of [upper, lower]) vals[id] = { r: sol[id] };
      sol[foot] = A.holdRotation(this.bones, vals, foot, A.trs([0, 0, 0], [p.pitch || 0, 0, 0], [1, 1, 1]));
      for (const id of [upper, lower, foot]) { if (prev[id]) sol[id] = A.euler(A.trs([0, 0, 0], sol[id], [1, 1, 1]), prev[id]); prev[id] = sol[id]; out[id].push(k(f, sol[id].map(r5), 'linear')); }
      if (f === this.N) break;
    }
    for (const id of [upper, lower, foot]) this.tracks.push({ bone: id, prop: 'r', keys: out[id] });
    return this;
  }
  /** Động tác ngã: nhấc thân ở khung nào có xương chui xuống đất. */
  settle(root) {
    const at = this.tracks.findIndex(t => t.bone === root && t.prop === 't'), clip = { fps: 24, length: this.N, loop: false, tracks: this.tracks }, keys = [];
    for (let f = 0; f <= this.N; f++) {
      const v = A.values(clip, f), e = A.boneEnds(this.bones, A.boneMatrices(this.bones, v.bones)), low = Math.min(...Object.values(e).flatMap(b => [b.head[2], b.tail[2]])), t = v.bones[root].t;
      keys.push(k(f, [t[0], t[1], t[2] + Math.max(0, -low)].map(r5), 'linear'));
    }
    this.tracks[at] = { ...this.tracks[at], keys };
    return this;
  }
}
/** Đường đi của một bàn chân khi bước: nửa trụ lùi đều, nửa vung tới trước. */
const step = (phase, stride, lift, duty, N) => f => {
  const p = ((f / N + phase) % 1 + 1) % 1;
  if (p <= duty) return { t: [0, -stride / 2 + stride * p / duty, 0], pitch: 0 };
  const q = (p - duty) / (1 - duty), e = q * q * (3 - 2 * q);
  return { t: [0, stride / 2 - stride * e, lift * Math.sin(Math.PI * q)], pitch: 30 * Math.sin(Math.PI * Math.min(1, q * 1.5)) * (q < .67 ? 1 : 0) };
};
const FRONT = ['upper-f-l', 'lower-f-l', 'paw-f-l'];
const BACK = ['upper-b-l', 'lower-b-l', 'paw-b-l'];
const still = () => ({ t: [0, 0, 0] });
/** Góc hạ tay từ tư thế chữ A xuống hai bên. */
const ARM = 24;
const SIDES = [['l', 1], ['r', -1]];
const feet = (m, path = { l: still, r: still }) => { for (const [s] of SIDES) m.leg(`thigh-${s}`, `shin-${s}`, `foot-${s}`, path[s], [0, -1, 0]); return m; };
const paws = (m, path = {}) => { for (const [s] of SIDES) { m.leg(`upper-f-${s}`, `lower-f-${s}`, `paw-f-${s}`, path[`f-${s}`] || still, [0, 1, 0]); m.leg(`upper-b-${s}`, `lower-b-${s}`, `paw-b-${s}`, path[`b-${s}`] || still, [0, -1, 0]); } return m; };
/** Đi từ a sang b rồi về a. */
const wave = (N, a, b) => [[0, a], [N / 2, b], [N, a]];

/** Thân phải hạ bao nhiêu (phần chiều cao) để chân với tới đầu bước dài `stride` mà không duỗi hết cỡ. */
function need(m, [upper, lower, foot], stride) {
  const hip = m.bone(upper).head, knee = m.bone(lower).head, ankle = m.bone(foot).head, reach = (A.len(A.sub(knee, hip)) + A.len(A.sub(ankle, knee))) / m.H, off = Math.abs(hip[1] - ankle[1]) / m.H;
  return (hip[2] - ankle[2]) / m.H - Math.sqrt(Math.max(.01, (reach * .985) ** 2 - (stride / 2 + off + .01) ** 2));
}
function gait(m, { stride, lift, duty, drop, bob, lean, arm, bend }) {
  const N = m.N, g = m.q, S = stride * g;
  // Hông hạ vừa đủ để chân với tới đầu bước, hoặc hơn để có dáng.
  const low = -Math.max(drop, need(m, ['thigh-l', 'shin-l', 'foot-l'], S) + Math.abs(bob)), q = N / 4, h = v => [0, 0, v];
  m.t('hips', [0, h(low - bob)], [q, h(low + bob)], [2 * q, h(low - bob)], [3 * q, h(low + bob)], [N, h(low - bob)]);
  m.r('hips', ...wave(N, [lean, 0, -7 * g], [lean, 0, 7 * g]));
  m.r('spine', ...wave(N, [lean * .4, 0, 4 * g], [lean * .4, 0, -4 * g]));
  m.r('chest', ...wave(N, [0, 0, 8 * g], [0, 0, -8 * g]));
  m.r('head', ...wave(N, [-lean * 1.2, 0, -5 * g], [-lean * 1.2, 0, 5 * g]));
  for (const [s, d] of SIDES) {
    m.r(`arm-${s}`, ...wave(N, [arm * d * g, ARM * d, 0], [-arm * d * g, ARM * d, 0]));
    m.r(`forearm-${s}`, ...wave(N, [-bend - 8 * (1 - d), 0, 0], [-bend - 8 * (1 + d), 0, 0]));
  }
  return feet(m, { l: step(0, S, lift * g, duty, N), r: step(.5, S, lift * g, duty, N) });
}

/** rigs: xương mẫu dùng được; [''] = không cần xương, áp cho một bộ phận (part). events: khung quan trọng cho game. */
const MOTIONS = {
  'dung-yen': { name: 'Đứng yên', rigs: ['humanoid'], length: 60, loop: true, make: m => {
    const N = m.N;
    m.t('hips', ...wave(N, [0, 0, -.006], [0, 0, -.006 - .008 * m.q])).r('chest', ...wave(N, [0, 0, 0], [-2.5 * m.q, 0, 0])).r('head', ...wave(N, [0, 0, 0], [1.5, 0, 0]));
    for (const [s, d] of SIDES) m.r(`arm-${s}`, ...wave(N, [0, ARM * d, 0], [2, (ARM - 3 * m.q) * d, 0])).hold(`forearm-${s}`, [-14, 0, 0]);
    feet(m);
  } },
  'di-bo': { name: 'Đi bộ', rigs: ['humanoid'], length: 24, loop: true, make: m => gait(m, { stride: .34, lift: .06, duty: .6, drop: .015, bob: .008, lean: 4, arm: 24, bend: 14 }) },
  'chay': { name: 'Chạy', rigs: ['humanoid'], length: 16, loop: true, make: m => gait(m, { stride: .42, lift: .14, duty: .4, drop: .05, bob: -.016, lean: 14, arm: 42, bend: 78 }) },
  'chem': { name: 'Chém', rigs: ['humanoid'], length: 24, loop: false, events: [{ f: 10, name: 'trúng' }], make: m => {
    const g = m.q;
    m.t('hips', [0, [0, 0, -.02]], [7, [0, .03, -.035], 'in'], [11, [0, -.06, -.055], 'out'], [15, [0, -.06, -.05]], [24, [0, 0, -.02]]);
    m.r('hips', [0, [0, 0, 0]], [7, [0, 0, -16 * g], 'in'], [11, [6, 0, 18 * g], 'out'], [15, [6, 0, 18 * g]], [24, [0, 0, 0]]);
    m.r('chest', [0, [0, 0, 0]], [7, [-10 * g, 0, -30 * g], 'in'], [11, [16 * g, 0, 34 * g], 'out'], [15, [14 * g, 0, 36 * g]], [24, [0, 0, 0]]);
    m.r('head', [0, [0, 0, 0]], [7, [4, 0, 34 * g]], [11, [-10, 0, -40 * g]], [15, [-8, 0, -40 * g]], [24, [0, 0, 0]]);
    m.r('arm-r', [0, [0, -ARM, 0]], [7, [-165, -10, 20], 'in'], [11, [-50, -ARM, -10], 'out'], [15, [-18, -ARM, -20]], [24, [0, -ARM, 0]]);
    m.r('forearm-r', [0, [-14, 0, 0]], [7, [-70, 0, 0], 'in'], [11, [-8, 0, 0], 'out'], [15, [-12, 0, 0]], [24, [-14, 0, 0]]);
    m.r('arm-l', [0, [0, ARM, 0]], [7, [-30, 10, 0]], [11, [28, 12, 0]], [15, [24, 14, 0]], [24, [0, ARM, 0]]).hold('forearm-l', [-30, 0, 0]);
    feet(m);
  } },
  'nhay': { name: 'Nhảy', rigs: ['humanoid'], length: 30, loop: false, events: [{ f: 8, name: 'rời đất' }, { f: 22, name: 'chạm đất' }], make: m => {
    const top = .26 * m.q, air = f => { const p = (f - 8) / 14; return p <= 0 || p >= 1 ? 0 : 4 * top * p * (1 - p); };
    m.t('hips', [0, [0, 0, -.012]], [5, [0, 0, -.12]], [8, [0, 0, -.012], 'linear'], ...[10, 12, 14, 15, 16, 18, 20].map(f => [f, [0, 0, air(f) - .006], 'linear']), [22, [0, 0, -.012], 'out'], [25, [0, 0, -.1]], [30, [0, 0, -.012]]);
    m.r('spine', [0, [0, 0, 0]], [5, [20, 0, 0]], [10, [-6, 0, 0]], [22, [4, 0, 0]], [25, [18, 0, 0]], [30, [0, 0, 0]]);
    for (const [s, d] of SIDES) m.r(`arm-${s}`, [0, [0, ARM * d, 0]], [5, [40, ARM * d, 0]], [11, [-120, 4 * d, 0]], [20, [-60, -6 * d, 0]], [25, [10, ARM * d, 0]], [30, [0, ARM * d, 0]]).hold(`forearm-${s}`, [-20, 0, 0]);
    const foot = side => f => { const w = f > 8 && f < 22 ? Math.sin(Math.PI * (f - 8) / 14) : 0; return { t: [0, side * .05 * w, air(f) + .06 * w], pitch: 34 * w }; };
    feet(m, { l: foot(-1), r: foot(1) });
  } },
  'trung-don': { name: 'Trúng đòn', rigs: ['humanoid'], length: 16, loop: false, make: m => {
    const g = m.q;
    m.t('hips', [0, [0, 0, -.012]], [3, [0, .05 * g, -.04], 'out'], [16, [0, 0, -.012]]).r('chest', [0, [0, 0, 0]], [3, [-24 * g, 0, 12 * g], 'out'], [16, [0, 0, 0]]).r('head', [0, [0, 0, 0]], [3, [16 * g, 0, 10 * g]], [7, [-12 * g, 0, 0]], [16, [0, 0, 0]]);
    for (const [s, d] of SIDES) m.r(`arm-${s}`, [0, [0, ARM * d, 0]], [4, [-34 * g, 2 * d, 0], 'out'], [16, [0, ARM * d, 0]]).hold(`forearm-${s}`, [-34, 0, 0]);
    feet(m);
  } },
  'nga-xuong': { name: 'Ngã xuống', rigs: ['humanoid'], length: 36, loop: false, make: m => {
    m.t('hips', [0, [0, 0, -.012]], [8, [0, .03, -.1], 'in'], [14, [0, .14, -.2], 'linear'], [20, [0, .2, -.43], 'out'], [24, [0, .2, -.42]], [28, [0, .2, -.43]], [36, [0, .2, -.43]]);
    m.r('hips', [0, [0, 0, 0]], [8, [-14, 0, 0], 'in'], [20, [-88, 0, 0], 'out'], [36, [-88, 0, 0]]).r('head', [0, [0, 0, 0]], [8, [22, 0, 0]], [20, [-6, 0, 0]], [36, [-4, 0, 14]]);
    for (const [s, d] of SIDES) {
      m.r(`arm-${s}`, [0, [0, ARM * d, 0]], [10, [-50, -20 * d, 0]], [22, [0, -22 * d, 0]], [36, [0, -20 * d, 0]]);
      m.r(`thigh-${s}`, [0, [0, 0, 0]], [10, [-34, 0, 0]], [21, [-10, -5 * d, 0]], [36, [0, -6 * d, 0]]).r(`shin-${s}`, [0, [0, 0, 0]], [10, [44, 0, 0]], [21, [14, 0, 0]], [36, [2, 0, 0]]);
    }
    m.settle('hips');
  } },
  'vay-tay': { name: 'Vẫy tay', rigs: ['humanoid'], length: 40, loop: true, make: m => {
    m.hold('arm-l', [0, ARM, 0]).hold('forearm-l', [-14, 0, 0]).r('arm-r', ...wave(40, [0, 92, 0], [0, 86, 0])).r('forearm-r', [0, [0, 22, 0]], [10, [0, 22 + 40 * m.q, 0]], [20, [0, 22, 0]], [30, [0, 22 + 40 * m.q, 0]], [40, [0, 22, 0]]);
    m.r('head', ...wave(40, [0, 5, 0], [0, -4, 0])).t('hips', ...wave(40, [0, 0, -.006], [0, 0, -.014]));
    feet(m);
  } },

  'thu-dung': { name: 'Đứng yên', rigs: ['quadruped'], length: 60, loop: true, make: m => {
    const a = 14 * m.q;
    m.t('hips', ...wave(60, [0, 0, -.008], [0, 0, -.016])).r('neck', ...wave(60, [0, 0, 0], [5, 0, 0])).r('head', [0, [0, 0, 0]], [18, [-3, 0, 12]], [40, [-3, 0, -8]], [60, [0, 0, 0]]);
    m.r('tail-1', [0, [0, 0, -a]], [15, [0, 0, a]], [30, [0, 0, -a]], [45, [0, 0, a]], [60, [0, 0, -a]]);
    paws(m);
  } },
  'thu-di': { name: 'Đi', rigs: ['quadruped'], length: 28, loop: true, make: m => {
    const N = m.N, S = .24 * Math.min(1.25, m.q), st = p => step(p, S, .07, .68, N), z = -Math.max(.03, need(m, FRONT, S), need(m, BACK, S)) - .008;
    m.t('hips', [0, [0, 0, z]], [7, [0, 0, z + .008]], [14, [0, 0, z]], [21, [0, 0, z + .008]], [28, [0, 0, z]]).r('spine', ...wave(N, [0, 0, 3], [0, 0, -3]));
    m.r('neck', [0, [4, 0, 0]], [7, [8, 0, 0]], [14, [4, 0, 0]], [21, [8, 0, 0]], [28, [4, 0, 0]]).r('tail-1', ...wave(N, [0, 0, 12], [0, 0, -12]));
    paws(m, { 'b-l': st(0), 'f-l': st(.75), 'b-r': st(.5), 'f-r': st(.25) });
  } },
  'thu-chay': { name: 'Chạy', rigs: ['quadruped'], length: 14, loop: true, make: m => {
    const N = m.N, S = .3 * m.q, st = p => step(p, S, .13, .42, N), z = -Math.max(.05, need(m, FRONT, S), need(m, BACK, S)) - .03;
    m.t('hips', ...wave(N, [0, 0, z - .012], [0, 0, z + .012])).r('hips', ...wave(N, [3, 0, 0], [-3, 0, 0])).r('spine', ...wave(N, [-5, 0, 0], [5, 0, 0])).r('neck', ...wave(N, [14, 0, 0], [4, 0, 0])).r('tail-1', ...wave(N, [-18, 0, 0], [-6, 0, 0]));
    paws(m, { 'b-l': st(0), 'b-r': st(.1), 'f-l': st(.5), 'f-r': st(.6) });
  } },
  'thu-can': { name: 'Cắn', rigs: ['quadruped'], length: 20, loop: false, events: [{ f: 9, name: 'trúng' }], make: m => {
    const g = m.q;
    m.t('hips', [0, [0, 0, -.01]], [6, [0, .06, -.07], 'in'], [9, [0, -.07, -.04], 'out'], [12, [0, -.06, -.04]], [20, [0, 0, -.01]]).r('neck', [0, [0, 0, 0]], [6, [-20 * g, 0, 0], 'in'], [9, [26 * g, 0, 0], 'out'], [12, [22 * g, 0, 14 * g]], [20, [0, 0, 0]]);
    m.r('head', [0, [0, 0, 0]], [6, [-14 * g, 0, 0], 'in'], [9, [8, 0, 0], 'out'], [20, [0, 0, 0]]).r('tail-1', [0, [0, 0, 0]], [6, [-20, 0, 0]], [12, [14, 0, 0]], [20, [0, 0, 0]]);
    paws(m);
  } },
  'thu-nga': { name: 'Ngã xuống', rigs: ['quadruped'], length: 32, loop: false, make: m => {
    m.t('hips', [0, [0, 0, 0]], [8, [.02, 0, -.02], 'in'], [14, [.2, 0, -.1], 'linear'], [20, [.34, 0, -.49], 'out'], [32, [.34, 0, -.49]]).r('hips', [0, [0, 0, 0]], [8, [0, 10, 0], 'in'], [20, [0, 88, 0], 'out'], [32, [0, 88, 0]]).r('neck', [0, [0, 0, 0]], [10, [-16, 0, 0]], [22, [10, 0, 0]], [32, [14, 0, 0]]);
    for (const a of ['f', 'b']) for (const [s] of SIDES) { const d = a === 'f' ? -1 : 1; m.r(`upper-${a}-${s}`, [0, [0, 0, 0]], [10, [14 * d, 0, 0]], [22, [21 * d, 0, 0]], [32, [17 * d, 0, 0]]); }
    m.settle('hips');
  } },

  'bay': { name: 'Bay tại chỗ', rigs: ['winged'], length: 16, loop: true, make: m => {
    const N = m.N, g = m.q;
    m.t('body', [0, [0, 0, .5]], [6, [0, 0, .54]], [16, [0, 0, .5]]).r('head', ...wave(N, [3, 0, 0], [-3, 0, 0])).r('tail', ...wave(N, [6, 0, 0], [-6, 0, 0]));
    for (const [s, d] of SIDES) m.r(`wing-${s}`, [0, [0, -44 * d * g, 0]], [7, [0, 38 * d * g, 0]], [16, [0, -44 * d * g, 0]]).r(`wingtip-${s}`, [0, [0, -8 * d, 0]], [4, [0, -26 * d * g, 0]], [11, [0, 30 * d * g, 0]], [16, [0, -8 * d, 0]]).hold(`leg-${s}`, [38, 0, 0]);
  } },
  'luon': { name: 'Lượn', rigs: ['winged'], length: 60, loop: true, make: m => {
    const N = m.N, g = m.q;
    m.t('body', ...wave(N, [0, 0, .5], [0, 0, .53])).r('body', [0, [0, 0, 0]], [15, [0, 7 * g, 0]], [45, [0, -7 * g, 0]], [60, [0, 0, 0]]);
    for (const [s, d] of SIDES) m.r(`wing-${s}`, ...wave(N, [0, -8 * d, 0], [0, -14 * d, 0])).r(`wingtip-${s}`, ...wave(N, [0, 4 * d, 0], [0, 10 * d, 0])).hold(`leg-${s}`, [50, 0, 0]);
  } },

  'nhun': { name: 'Nhún tại chỗ', rigs: ['blob'], length: 32, loop: true, make: m => {
    const a = m.q;
    m.s('base', [0, [1, 1, 1]], [10, [1 + .09 * a, 1 + .09 * a, 1 - .13 * a]], [22, [1 - .04 * a, 1 - .04 * a, 1 + .07 * a]], [32, [1, 1, 1]]).r('mid', ...wave(32, [0, 3, 0], [0, -3, 0]));
  } },
  'nhay-coc': { name: 'Nhảy cóc', rigs: ['blob'], length: 28, loop: true, events: [{ f: 20, name: 'chạm đất' }], make: m => {
    m.t('base', [0, [0, 0, 0]], [7, [0, 0, 0], 'smooth'], [14, [0, 0, .36 * m.q], 'smooth'], [20, [0, 0, 0]], [28, [0, 0, 0]]);
    m.s('base', [0, [1, 1, 1]], [6, [1.16, 1.16, .76]], [11, [.9, .9, 1.18]], [15, [.96, .96, 1.06]], [20, [.93, .93, 1.1]], [23, [1.16, 1.16, .76]], [28, [1, 1, 1]]).r('top', [0, [0, 0, 0]], [10, [8, 0, 0]], [23, [-9, 0, 0]], [28, [0, 0, 0]]);
  } },
  'bep-xuong': { name: 'Xẹp xuống', rigs: ['blob'], length: 24, loop: false, make: m => m.s('base', [0, [1, 1, 1]], [6, [.9, .9, 1.12]], [14, [1.5, 1.5, .24]], [24, [1.62, 1.62, .14]]) },

  'xoay-tron': { name: 'Xoay tròn', rigs: [''], length: 48, loop: true, part: p => [{ prop: 'r', keys: [0, 24, 48].map((f, i) => k(f, [p.r[0], p.r[1], p.r[2] + 180 * i], 'linear')) }] },
  'noi-len-xuong': { name: 'Nổi lên xuống', rigs: [''], length: 48, loop: true, part: (p, g) => [{ prop: 't', keys: wave(48, p.t, [p.t[0], p.t[1], p.t[2] + .08 * g]).map(([f, v]) => k(f, v)) }] },
  'rung': { name: 'Rung', rigs: [''], length: 16, loop: false, part: (p, g) => [{ prop: 'r', keys: [0, 6, -6, 4, -4, 2, -1, 0].map((a, i) => k(Math.round(i * 16 / 7), [p.r[0], p.r[1] + a * g, p.r[2]])) }] },
  'phinh': { name: 'Phình ra co lại', rigs: [''], length: 32, loop: true, part: (p, g) => [{ prop: 's', keys: wave(32, p.s, p.s.map(v => v * (1 + .08 * g))).map(([f, v]) => k(f, v)) }] },
  'mo-nap': { name: 'Mở nắp', rigs: [''], length: 24, loop: false, part: (p, g) => [{ prop: 'r', keys: [[0, 0], [16, 112], [20, 102], [24, 105]].map(([f, a]) => k(f, [p.r[0] - a * g, p.r[1], p.r[2]])) }] }
};
const EN = { 'dung-yen': 'idle', 'di-bo': 'walk', chay: 'run', chem: 'slash', nhay: 'jump', 'trung-don': 'hit reaction', 'nga-xuong': 'death fall', 'vay-tay': 'wave', 'thu-dung': 'idle', 'thu-di': 'walk', 'thu-chay': 'run', 'thu-can': 'bite', 'thu-nga': 'death fall', bay: 'hover flap', luon: 'glide', nhun: 'idle squash', 'nhay-coc': 'hop', 'bep-xuong': 'flatten, death', 'xoay-tron': 'spin', 'noi-len-xuong': 'float up and down', rung: 'shake', phinh: 'pulse', 'mo-nap': 'open a lid on its hinge' };
for (const [id, m] of Object.entries(MOTIONS)) Object.assign(m, { fps: 24, en: EN[id] });

/** Lệnh set_clip cho một động tác. part: bộ phận (động tác không cần xương). */
function makeMotion(doc, id, { part = null, strength = 1, name, clip } = {}) {
  const M = Object.hasOwn(MOTIONS, id) ? MOTIONS[id] : null;
  if (!M) throw new Error(`Không có động tác "${id}" (có: ${Object.keys(MOTIONS).join(', ')}).`);
  const g = Math.min(1.5, Math.max(.4, Number(strength) || 1)), base = { op: 'set_clip', id: clip || id, name: name || M.name, fps: M.fps, length: M.length, loop: M.loop, events: M.events || [] };
  if (M.part) {
    const p = doc.parts.find(x => x.id === part);
    if (!p) throw new Error(`Động tác "${id}" cần một bộ phận (part).`);
    return { ...base, id: clip || `${id}-${p.id}`.slice(0, 40), name: name || `${M.name} ${p.name}`.slice(0, 80), tracks: M.part(p, g).map(t => ({ part: p.id, ...t })) };
  }
  if (!doc.rig) throw new Error('Chưa có xương. Hãy gắn xương mẫu trước.');
  if (!M.rigs.includes(doc.rig.template)) throw new Error(`"${M.name}" dành cho bộ xương ${M.rigs.join(', ')}.`);
  const m = new Maker(doc.rig, { length: M.length, strength: g });
  M.make(m);
  return { ...base, tracks: m.tracks };
}
const motionList = () => Object.entries(MOTIONS).map(([id, m]) => ({ id, name: m.name, loop: m.loop, rigs: m.rigs }));
const rigList = () => Object.entries(TEMPLATES).map(([id, t]) => ({ id, name: t.name, hint: t.hint }));
module.exports = { TEMPLATES, MOTIONS, makeRig, makeMotion, motionList, rigList };
