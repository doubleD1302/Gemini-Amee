// Toán hoạt hình dùng chung: giao diện import tệp này, tiến trình chính dùng bản desktop/studio/anim.cjs sinh ra bằng
// `node scripts/make-studio-anim.cjs` (test kiểm tra hai bản khớp nhau). Không đụng DOM, three.js hay Node.
// Ma trận 4×4 theo hàng. Trục Z lên, mặt trước -Y, góc Euler XYZ tính bằng độ (R = Rz·Ry·Rx).
export type V3 = [number, number, number];
export type M4 = number[];
export interface Key { f: number; v: V3; ease: string }
export interface Track { part?: string; bone?: string; prop: 't' | 'r' | 's'; keys: Key[] }
export interface Clip { id: string; name: string; fps: number; length: number; loop: boolean; tracks: Track[]; events?: { f: number; name: string }[] }
export interface Bone { id: string; parent: string | null; head: V3; tail: V3 }
export interface TRS { t?: V3; r?: V3; s?: V3 }
export interface AnimDoc { parts: { id: string; parent: string | null; t: V3; r: V3; s: V3; bone?: string }[]; rig: { bones: Bone[] } | null }

const RAD = Math.PI / 180;
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mulS = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: V3): V3 => mulS(a, 1 / (len(a) || 1));
export const identity = (): M4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export function mul(a: M4, b: M4): M4 { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[i * 4 + j] += a[i * 4 + k] * b[k * 4 + j]; return o; }
export const apply = (m: M4, p: V3): V3 => [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]];
/** Xoay một hướng (bỏ phần dời). */
export const turn = (m: M4, p: V3): V3 => [m[0] * p[0] + m[1] * p[1] + m[2] * p[2], m[4] * p[0] + m[5] * p[1] + m[6] * p[2], m[8] * p[0] + m[9] * p[1] + m[10] * p[2]];
export function trs(t: V3, r: V3, s: V3): M4 {
  const [a, b, c] = [Math.cos(r[0] * RAD), Math.cos(r[1] * RAD), Math.cos(r[2] * RAD)], [d, e, f] = [Math.sin(r[0] * RAD), Math.sin(r[1] * RAD), Math.sin(r[2] * RAD)];
  return [c * b * s[0], (c * e * d - f * a) * s[1], (c * e * a + f * d) * s[2], t[0], f * b * s[0], (f * e * d + c * a) * s[1], (f * e * a - c * d) * s[2], t[1], -e * s[0], b * d * s[1], b * a * s[2], t[2], 0, 0, 0, 1];
}
export function invert(m: M4): M4 {
  const [a, b, c, x, d, e, f, y, g, h, i, z] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, k = 1 / (a * A + b * B + c * C || 1e-12);
  const r = [A * k, (c * h - b * i) * k, (b * f - c * e) * k, 0, B * k, (a * i - c * g) * k, (c * d - a * f) * k, 0, C * k, (b * g - a * h) * k, (a * e - b * d) * k, 0, 0, 0, 0, 1];
  for (let q = 0; q < 3; q++) r[q * 4 + 3] = -(r[q * 4] * x + r[q * 4 + 1] * y + r[q * 4 + 2] * z);
  return r;
}
/** Góc Euler XYZ (độ) của phần xoay; `near`: chọn cách viết gần góc này nhất để hoạt hình không quay vòng. */
export function euler(m: M4, near?: V3): V3 {
  const n = [0, 1, 2].map(i => Math.hypot(m[i], m[i + 4], m[i + 8]) || 1), e = (r: number, c: number) => m[r * 4 + c] / n[c], sy = -Math.max(-1, Math.min(1, e(2, 0)));
  const y = Math.asin(sy), flat = Math.abs(sy) > .99999, x = flat ? 0 : Math.atan2(e(2, 1), e(2, 2)), z = flat ? Math.atan2(-e(0, 1), e(1, 1)) : Math.atan2(e(1, 0), e(0, 0)), one: V3 = [x / RAD, y / RAD, z / RAD];
  if (!near) return one;
  const wrap = (v: V3): V3 => v.map((q, i) => q + 360 * Math.round((near[i] - q) / 360)) as V3, two = wrap([one[0] + 180, 180 - one[1], one[2] + 180]), w = wrap(one), far = (v: V3) => v.reduce((q, u, i) => q + Math.abs(u - near[i]), 0);
  return far(two) < far(w) - 1e-6 ? two : w;
}
/** Phép xoay ngắn nhất đưa hướng a về hướng b. */
export function align(a: V3, b: V3): M4 {
  const u = unit(a), v = unit(b), c = dot(u, v);
  let w = cross(u, v);
  if (c < -.999999) { w = unit(Math.abs(u[0]) < .9 ? cross(u, [1, 0, 0]) : cross(u, [0, 1, 0])); const [x, y, z] = w; return [2 * x * x - 1, 2 * x * y, 2 * x * z, 0, 2 * x * y, 2 * y * y - 1, 2 * y * z, 0, 2 * x * z, 2 * y * z, 2 * z * z - 1, 0, 0, 0, 0, 1]; }
  const k = 1 / (1 + c), [x, y, z] = w;
  return [c + x * x * k, x * y * k - z, x * z * k + y, 0, x * y * k + z, c + y * y * k, y * z * k - x, 0, x * z * k - y, y * z * k + x, c + z * z * k, 0, 0, 0, 0, 1];
}

/* ---------- mốc khung hình ---------- */
export function ease(kind: string, x: number): number {
  switch (kind) {
    case 'smooth': return x * x * (3 - 2 * x);
    case 'in': return x * x * x;
    case 'out': return 1 - (1 - x) ** 3;
    case 'step': return 0;
    case 'bounce': { const n = 7.5625, d = 2.75; let t = x; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + .75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + .9375; return n * (t -= 2.625 / d) * t + .984375; }
    case 'elastic': return x === 0 || x === 1 ? x : 2 ** (-10 * x) * Math.sin((x * 10 - .75) * (2 * Math.PI) / 3) + 1;
    default: return x;
  }
}
/** Giá trị của một đường tại khung f (f lẻ cũng được). */
export function sample(keys: Key[], f: number): V3 {
  if (f <= keys[0].f) return keys[0].v;
  const last = keys[keys.length - 1];
  if (f >= last.f) return last.v;
  let i = 1;
  while (keys[i].f < f) i++;
  const a = keys[i - 1], b = keys[i], k = keys[i].f === f ? 1 : ease(a.ease, (f - a.f) / (b.f - a.f));
  return [0, 1, 2].map(j => a.v[j] + (b.v[j] - a.v[j]) * k) as V3;
}
export interface Values { parts: Record<string, TRS>; bones: Record<string, TRS> }
/** Mọi giá trị có mốc tại khung f: bộ phận là giá trị tuyệt đối, xương là phần lệch so với tư thế gốc. */
export function values(clip: Clip, f: number): Values {
  const o: Values = { parts: {}, bones: {} };
  for (const t of clip.tracks) { if (!t.keys.length) continue; const to = t.bone ? o.bones : o.parts, id = (t.bone || t.part)!; (to[id] ||= {})[t.prop] = sample(t.keys, f); }
  return o;
}
/** Ma trận đưa mỗi xương từ tư thế gốc sang tư thế hiện tại (trong không gian model). */
export function boneMatrices(bones: Bone[], vals: Record<string, TRS>): Record<string, M4> {
  const out: Record<string, M4> = {};
  for (const b of bones) {
    const v = vals[b.id];
    let m = v ? mul(trs(add(b.head, v.t || [0, 0, 0]), v.r || [0, 0, 0], v.s || [1, 1, 1]), trs(mulS(b.head, -1), [0, 0, 0], [1, 1, 1])) : identity();
    if (b.parent && out[b.parent]) m = mul(out[b.parent], m);
    out[b.id] = m;
  }
  return out;
}

/** Mỗi mảnh cắt là một lớp với tâm xoay trong toạ độ ảnh gốc. */
export interface CutKey { frame: string; angle: number; dx: number; dy: number; ease?: string }
export interface Joint { x: number; y: number; parent: string | null; keys: CutKey[] }
interface CutDoc { layers: { id: string; joint?: Joint }[]; frames: { id: string; ms: number }[] }
export function cutKey(doc: CutDoc, joint: Joint, frame: string): CutKey {
  const times = new Map<string,number>();
  let time = 0;
  for (const f of doc.frames) { times.set(f.id,time); time += f.ms; }
  const at = times.get(frame) || 0;
  let lo: CutKey | undefined, hi: CutKey | undefined, a = 0, b = Infinity;
  for (const k of joint.keys) {
    const t = times.get(k.frame);
    if (t === undefined) continue;
    if (t <= at && t >= a) { lo = k; a = t; }
    if (t > at && t < b) { hi = k; b = t; }
  }
  const weight = hi ? ease(lo?.ease || 'linear', (at-a)/(b-a)) : 0;
  const mix = (k: 'angle' | 'dx' | 'dy') => {
    const start = lo?.[k] || 0;
    return hi ? start + (hi[k]-start)*weight : start;
  };
  return { frame, angle: mix('angle'), dx: mix('dx'), dy: mix('dy'), ...(lo?.ease ? {ease:lo.ease} : {}) };
}

export function cutPose(doc: CutDoc, frame: string) {
  type Pose2D = { angle: number; x: number; y: number; cos: number; sin: number };
  const poses = new Map<string,Pose2D>(), joints = new Map(doc.layers.map(l=>[l.id,l.joint]));
  const visit = (id: string): Pose2D => {
    const j = joints.get(id), old = poses.get(id);
    if (!j || old) return old || { angle: 0, x: 0, y: 0, cos: 1, sin: 0 };
    const parent = visit(j.parent || ''), k = cutKey(doc,j,frame);
    const angle = k.angle + parent.angle, cos = Math.cos(angle*Math.PI/180), sin = Math.sin(angle*Math.PI/180);
    const u = j.x+k.dx, v = j.y+k.dy;
    const x = parent.x + parent.cos*u - parent.sin*v - cos*j.x + sin*j.y;
    const y = parent.y + parent.sin*u + parent.cos*v - sin*j.x - cos*j.y;
    const pose = {angle,cos,sin,x,y};
    poses.set(id,pose);
    return pose;
  };
  for (const l of doc.layers) if (l.joint) visit(l.id);
  return poses;
}

// Tâm khớp chỉ đi theo lớp cha và phần dời của mốc hiện tại.
// Khi kéo, đổi độ dời trên ảnh về hệ trục của chính lớp cha.
export function jointHandle(doc: CutDoc, joint: Joint, frame: string) {
  const p = cutPose(doc,frame).get(joint.parent || '');
  const {cos,sin,x,y} = p || {cos:1,sin:0,x:0,y:0};
  const key = cutKey(doc,joint,frame);
  const u = joint.x + key.dx, v = joint.y + key.dy;
  return {
    x: x + cos*u - sin*v, y: y + sin*u + cos*v,
    move(dx:number,dy:number,w:number,h:number) {
      return {...joint,
        x:Math.min(w,Math.max(0,Math.round(joint.x + cos*dx + sin*dy))),
        y:Math.min(h,Math.max(0,Math.round(joint.y - sin*dx + cos*dy)))};
    }
  };
}
/** Vị trí từng xương sau khi bẻ. */
export function boneEnds(bones: Bone[], mats: Record<string, M4>): Record<string, { head: V3; tail: V3 }> { return Object.fromEntries(bones.map(b => [b.id, { head: apply(mats[b.id], b.head), tail: apply(mats[b.id], b.tail) }])); }
/** Ma trận từng bộ phận trong không gian model. Bộ phận gắn xương đi theo xương; bộ phận 'auto' giữ chỗ, lưới của nó được uốn. */
export function partMatrices(doc: AnimDoc, vals: Values, mats: Record<string, M4> | null): Record<string, M4> {
  const by = new Map(doc.parts.map(p => [p.id, p])), rest: Record<string, M4> = {}, out: Record<string, M4> = {};
  const local = (id: string) => { const p = by.get(id)!, v = vals.parts[id]; return trs(v?.t || p.t, v?.r || p.r, v?.s || p.s); };
  const restOf = (id: string): M4 => rest[id] ||= by.get(id)!.parent ? mul(restOf(by.get(id)!.parent!), local(id)) : local(id);
  const go = (id: string): M4 => {
    if (out[id]) return out[id];
    const p = by.get(id)!, m = p.bone && mats ? mats[p.bone] : undefined;
    return out[id] = m ? mul(m, restOf(id)) : p.bone === 'auto' && mats ? restOf(id) : p.parent ? mul(go(p.parent), local(id)) : local(id);
  };
  for (const p of doc.parts) go(p.id);
  return out;
}
/** Khung đầu và cuối của clip lặp dùng chung một tư thế. */
export function neighborFrames(clip: Clip, at: number): [number, number] {
  const n = clip.length;
  const frame = (f: number) => clip.loop ? (f + n) % n : Math.max(0, Math.min(n, f));
  return [frame(at - 1), frame(at + 1)];
}

export interface Pose { parts: Record<string, M4>; bones: Record<string, M4> | null }
export function poseAt(doc: AnimDoc, clip: Clip, f: number): Pose { const v = values(clip, f), bones = doc.rig ? boneMatrices(doc.rig.bones, v.bones) : null; return { bones, parts: partMatrices(doc, v, bones) }; }

/* ---------- IK hai khúc ---------- */
/**
 * Bẻ hai xương (đùi–cẳng, bắp–cẳng tay) để đầu xương dưới chạm `target`. Giữ chiều gập hiện có; tay chân đang thẳng thì gập theo `hint`.
 * Trả góc r mới của hai xương; xa quá tầm thì duỗi thẳng về phía đích.
 */
export function solveIK(bones: Bone[], vals: Record<string, TRS>, upper: string, lower: string, target: V3, hint: V3 = [0, -1, 0]): Record<string, V3> {
  const mats = boneMatrices(bones, vals), U = bones.find(b => b.id === upper)!, L = bones.find(b => b.id === lower)!;
  const from = apply(mats[upper], U.head), knee = apply(mats[upper], L.head), a = len(sub(L.head, U.head)), b = len(sub(L.tail, L.head)), way = sub(target, from);
  const d = Math.max(Math.abs(a - b) + 1e-4, Math.min(a + b - 1e-4, len(way))), u = unit(way), side = (v: V3): V3 => sub(v, mulS(u, dot(v, u)));
  let p = side(sub(knee, from));
  if (len(p) < a * .02 || dot(p, side(hint)) < 0) p = side(hint);
  if (len(p) < 1e-5) p = side([0, 0, 1]);
  const cos = (a * a + d * d - b * b) / (2 * a * d), sin = Math.sqrt(Math.max(0, 1 - cos * cos)), dirU = add(mulS(u, cos), mulS(unit(p), sin)), kn = add(from, mulS(dirU, a)), end = add(from, mulS(u, d));
  const base = U.parent ? mats[U.parent] : identity(), turnU = align(sub(L.head, U.head), turn(invert(base), dirU)), rU = euler(turnU, vals[upper]?.r || [0, 0, 0]);
  const mid = mul(base, turnU), turnL = align(sub(L.tail, L.head), turn(invert(mid), sub(end, kn)));
  return { [upper]: rU, [lower]: euler(turnL, vals[lower]?.r || [0, 0, 0]) };
}
/** Góc r để một xương có hướng `world` (ma trận xoay trong không gian model) dù xương cha đang xoay thế nào. */
export function holdRotation(bones: Bone[], vals: Record<string, TRS>, id: string, world: M4 = identity()): V3 { const b = bones.find(x => x.id === id)!, m = boneMatrices(bones, vals); return euler(b.parent ? mul(invert(m[b.parent]), world) : world, vals[id]?.r || [0, 0, 0]); }

/* ---------- da ---------- */
/** Uốn lưới theo xương. pos/nor: toạ độ trong không gian riêng của bộ phận, 4 xương mỗi điểm. rest: ma trận model của bộ phận. */
export function skin(pos: Float32Array, nor: Float32Array | null, idx: ArrayLike<number>, w: ArrayLike<number>, names: string[], mats: Record<string, M4>, rest: M4, outPos: Float32Array, outNor: Float32Array | null) {
  const inv = invert(rest), L = names.map(n => mul(inv, mul(mats[n] || identity(), rest))), m = new Array(12).fill(0);
  for (let i = 0, k = 0; i < pos.length; i += 3, k += 4) {
    m.fill(0);
    for (let j = 0; j < 4; j++) { const q = w[k + j]; if (q) { const a = L[idx[k + j]]; for (let c = 0; c < 12; c++) m[c] += a[c] * q; } }
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    outPos[i] = m[0] * x + m[1] * y + m[2] * z + m[3]; outPos[i + 1] = m[4] * x + m[5] * y + m[6] * z + m[7]; outPos[i + 2] = m[8] * x + m[9] * y + m[10] * z + m[11];
    if (nor && outNor) { const a = nor[i], b = nor[i + 1], c = nor[i + 2], n = unit([m[0] * a + m[1] * b + m[2] * c, m[4] * a + m[5] * b + m[6] * c, m[8] * a + m[9] * b + m[10] * c]); outNor[i] = n[0]; outNor[i + 1] = n[1]; outNor[i + 2] = n[2]; }
  }
}

/* ---------- kiểm tra động tác ---------- */
export interface MotionReport { feet: { bone: string; contact: number; slip: number; sink: number; speed: number }[]; loopGap: number; pop: { bone: string; f: number; jump: number } | null; issues: { code: string; text: string }[] }
/** Chân chạm đất có trượt không, có lún không, vòng lặp có khớp không, có khung nào giật không. Kích thước tính theo chiều cao bộ xương. */
export function checkMotion(doc: AnimDoc, clip: Clip): MotionReport {
  const bones = doc.rig?.bones || [], out: MotionReport = { feet: [], loopGap: 0, pop: null, issues: [] }, n = clip.length, all = Array.from({ length: n + 1 }, (_, f) => poseAt(doc, clip, f));
  const gap = (a: M4, b: M4) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
  if (clip.loop) for (const k of ['parts', 'bones'] as const) for (const id of Object.keys(all[0][k] || {})) out.loopGap = Math.max(out.loopGap, gap(all[0][k]![id], all[n][k]![id]));
  if (out.loopGap > .02) out.issues.push({ code: 'loop', text: 'Khung cuối không khớp khung đầu nên vòng lặp bị giật.' });
  if (!bones.length) return out;
  const high = Math.max(...bones.flatMap(b => [b.head[2], b.tail[2]])) || 1, low = Math.min(...bones.flatMap(b => [b.head[2], b.tail[2]])), ends = all.map(p => boneEnds(bones, p.bones!));
  // Động tác kết thúc ở tư thế nằm thì chân trượt là bình thường. Giật = đi tới rồi quay ngược ngay trong một khung.
  const root = bones.find(b => !b.parent)!, up = all.map(p => unit(turn(p.bones![root.id], [0, 0, 1]))[2] > .6);
  let worst = 0;
  for (const b of bones) for (let f = 1; f < n; f++) { const [p, q, r] = [f - 1, f, f + 1].map(i => ends[i][b.id].tail), v = sub(q, p), w = sub(r, q), a = len(v) / high, c = len(w) / high, j = dot(v, w) < -.2 * len(v) * len(w) ? Math.min(a, c) : 0; if (j > worst) { worst = j; out.pop = { bone: b.id, f, jump: j }; } }
  for (const b of bones.filter(x => /foot|paw|ban-chan|hoof/.test(x.id))) {
    const at = ends.map(e => mulS(add(e[b.id].head, e[b.id].tail), .5)), z = at.map(p => p[2]), ground = (b.head[2] + b.tail[2]) / 2, down = z.map(v => v < ground + high * .005);
    const steps: V3[] = [];
    for (let f = 0; f < n; f++) if (down[f] && down[f + 1] && up[n]) steps.push(sub(at[f + 1], at[f]));
    if (!steps.length) continue;
    // Đi tại chỗ: chân trụ lùi đều. Độ trượt = lệch khỏi tốc độ lùi trung bình, tính bằng phần chiều cao mỗi giây.
    const mean = mulS(steps.reduce(add, [0, 0, 0] as V3), 1 / steps.length), slip = Math.max(...steps.map(s => Math.hypot(s[0] - mean[0], s[1] - mean[1]))) * clip.fps / high;
    out.feet.push({ bone: b.id, contact: steps.length / n, slip, sink: Math.max(0, ground - Math.min(...z)) / high, speed: Math.hypot(mean[0], mean[1]) * clip.fps });
  }
  for (const f of out.feet) { if (f.slip > .45) out.issues.push({ code: 'slip', text: `Chân ${f.bone} trượt trên mặt đất.` }); if (f.sink > .02) out.issues.push({ code: 'sink', text: `Chân ${f.bone} lún xuống dưới mặt đất.` }); }
  if (low < -.05 * high) out.issues.push({ code: 'rest', text: 'Bộ xương nằm dưới mặt đất ở tư thế gốc.' });
  if (out.pop && out.pop.jump > .14) out.issues.push({ code: 'pop', text: `Xương ${out.pop.bone} giật ở khung ${out.pop.f}.` });
  return out;
}
