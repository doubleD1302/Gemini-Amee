'use strict';
// SINH TỰ ĐỘNG từ src/studio/anim.ts. Đừng sửa tay: chạy `node scripts/make-studio-anim.cjs`.
Object.defineProperty(exports, "__esModule", { value: true });
exports.turn = exports.apply = exports.identity = exports.unit = exports.len = exports.cross = exports.dot = exports.mulS = exports.add = exports.sub = void 0;
exports.mul = mul;
exports.trs = trs;
exports.invert = invert;
exports.euler = euler;
exports.align = align;
exports.ease = ease;
exports.sample = sample;
exports.values = values;
exports.boneMatrices = boneMatrices;
exports.cutKey = cutKey;
exports.cutPose = cutPose;
exports.jointHandle = jointHandle;
exports.boneEnds = boneEnds;
exports.partMatrices = partMatrices;
exports.neighborFrames = neighborFrames;
exports.poseAt = poseAt;
exports.solveIK = solveIK;
exports.holdRotation = holdRotation;
exports.skin = skin;
exports.checkMotion = checkMotion;
const RAD = Math.PI / 180;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
exports.sub = sub;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
exports.add = add;
const mulS = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
exports.mulS = mulS;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
exports.dot = dot;
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
exports.cross = cross;
const len = (a) => Math.hypot(a[0], a[1], a[2]);
exports.len = len;
const unit = (a) => (0, exports.mulS)(a, 1 / ((0, exports.len)(a) || 1));
exports.unit = unit;
const identity = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
exports.identity = identity;
function mul(a, b) { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++)
        for (let k = 0; k < 4; k++)
            o[i * 4 + j] += a[i * 4 + k] * b[k * 4 + j]; return o; }
const apply = (m, p) => [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]];
exports.apply = apply;
const turn = (m, p) => [m[0] * p[0] + m[1] * p[1] + m[2] * p[2], m[4] * p[0] + m[5] * p[1] + m[6] * p[2], m[8] * p[0] + m[9] * p[1] + m[10] * p[2]];
exports.turn = turn;
function trs(t, r, s) {
    const [a, b, c] = [Math.cos(r[0] * RAD), Math.cos(r[1] * RAD), Math.cos(r[2] * RAD)], [d, e, f] = [Math.sin(r[0] * RAD), Math.sin(r[1] * RAD), Math.sin(r[2] * RAD)];
    return [c * b * s[0], (c * e * d - f * a) * s[1], (c * e * a + f * d) * s[2], t[0], f * b * s[0], (f * e * d + c * a) * s[1], (f * e * a - c * d) * s[2], t[1], -e * s[0], b * d * s[1], b * a * s[2], t[2], 0, 0, 0, 1];
}
function invert(m) {
    const [a, b, c, x, d, e, f, y, g, h, i, z] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, k = 1 / (a * A + b * B + c * C || 1e-12);
    const r = [A * k, (c * h - b * i) * k, (b * f - c * e) * k, 0, B * k, (a * i - c * g) * k, (c * d - a * f) * k, 0, C * k, (b * g - a * h) * k, (a * e - b * d) * k, 0, 0, 0, 0, 1];
    for (let q = 0; q < 3; q++)
        r[q * 4 + 3] = -(r[q * 4] * x + r[q * 4 + 1] * y + r[q * 4 + 2] * z);
    return r;
}
function euler(m, near) {
    const n = [0, 1, 2].map(i => Math.hypot(m[i], m[i + 4], m[i + 8]) || 1), e = (r, c) => m[r * 4 + c] / n[c], sy = -Math.max(-1, Math.min(1, e(2, 0)));
    const y = Math.asin(sy), flat = Math.abs(sy) > .99999, x = flat ? 0 : Math.atan2(e(2, 1), e(2, 2)), z = flat ? Math.atan2(-e(0, 1), e(1, 1)) : Math.atan2(e(1, 0), e(0, 0)), one = [x / RAD, y / RAD, z / RAD];
    if (!near)
        return one;
    const wrap = (v) => v.map((q, i) => q + 360 * Math.round((near[i] - q) / 360)), two = wrap([one[0] + 180, 180 - one[1], one[2] + 180]), w = wrap(one), far = (v) => v.reduce((q, u, i) => q + Math.abs(u - near[i]), 0);
    return far(two) < far(w) - 1e-6 ? two : w;
}
function align(a, b) {
    const u = (0, exports.unit)(a), v = (0, exports.unit)(b), c = (0, exports.dot)(u, v);
    let w = (0, exports.cross)(u, v);
    if (c < -.999999) {
        w = (0, exports.unit)(Math.abs(u[0]) < .9 ? (0, exports.cross)(u, [1, 0, 0]) : (0, exports.cross)(u, [0, 1, 0]));
        const [x, y, z] = w;
        return [2 * x * x - 1, 2 * x * y, 2 * x * z, 0, 2 * x * y, 2 * y * y - 1, 2 * y * z, 0, 2 * x * z, 2 * y * z, 2 * z * z - 1, 0, 0, 0, 0, 1];
    }
    const k = 1 / (1 + c), [x, y, z] = w;
    return [c + x * x * k, x * y * k - z, x * z * k + y, 0, x * y * k + z, c + y * y * k, y * z * k - x, 0, x * z * k - y, y * z * k + x, c + z * z * k, 0, 0, 0, 0, 1];
}
function ease(kind, x) {
    switch (kind) {
        case 'smooth': return x * x * (3 - 2 * x);
        case 'in': return x * x * x;
        case 'out': return 1 - (1 - x) ** 3;
        case 'step': return 0;
        case 'bounce': {
            const n = 7.5625, d = 2.75;
            let t = x;
            if (t < 1 / d)
                return n * t * t;
            if (t < 2 / d)
                return n * (t -= 1.5 / d) * t + .75;
            if (t < 2.5 / d)
                return n * (t -= 2.25 / d) * t + .9375;
            return n * (t -= 2.625 / d) * t + .984375;
        }
        case 'elastic': return x === 0 || x === 1 ? x : 2 ** (-10 * x) * Math.sin((x * 10 - .75) * (2 * Math.PI) / 3) + 1;
        default: return x;
    }
}
function sample(keys, f) {
    if (f <= keys[0].f)
        return keys[0].v;
    const last = keys[keys.length - 1];
    if (f >= last.f)
        return last.v;
    let i = 1;
    while (keys[i].f < f)
        i++;
    const a = keys[i - 1], b = keys[i], k = keys[i].f === f ? 1 : ease(a.ease, (f - a.f) / (b.f - a.f));
    return [0, 1, 2].map(j => a.v[j] + (b.v[j] - a.v[j]) * k);
}
function values(clip, f) {
    const o = { parts: {}, bones: {} };
    for (const t of clip.tracks) {
        if (!t.keys.length)
            continue;
        const to = t.bone ? o.bones : o.parts, id = (t.bone || t.part);
        (to[id] ||= {})[t.prop] = sample(t.keys, f);
    }
    return o;
}
function boneMatrices(bones, vals) {
    const out = {};
    for (const b of bones) {
        const v = vals[b.id];
        let m = v ? mul(trs((0, exports.add)(b.head, v.t || [0, 0, 0]), v.r || [0, 0, 0], v.s || [1, 1, 1]), trs((0, exports.mulS)(b.head, -1), [0, 0, 0], [1, 1, 1])) : (0, exports.identity)();
        if (b.parent && out[b.parent])
            m = mul(out[b.parent], m);
        out[b.id] = m;
    }
    return out;
}
function cutKey(doc, joint, frame) {
    const times = new Map();
    let time = 0;
    for (const f of doc.frames) {
        times.set(f.id, time);
        time += f.ms;
    }
    const at = times.get(frame) || 0;
    let lo, hi, a = 0, b = Infinity;
    for (const k of joint.keys) {
        const t = times.get(k.frame);
        if (t === undefined)
            continue;
        if (t <= at && t >= a) {
            lo = k;
            a = t;
        }
        if (t > at && t < b) {
            hi = k;
            b = t;
        }
    }
    const weight = hi ? ease(lo?.ease || 'linear', (at - a) / (b - a)) : 0;
    const mix = (k) => {
        const start = lo?.[k] || 0;
        return hi ? start + (hi[k] - start) * weight : start;
    };
    return { frame, angle: mix('angle'), dx: mix('dx'), dy: mix('dy'), ...(lo?.ease ? { ease: lo.ease } : {}) };
}
function cutPose(doc, frame) {
    const poses = new Map(), joints = new Map(doc.layers.map(l => [l.id, l.joint]));
    const visit = (id) => {
        const j = joints.get(id), old = poses.get(id);
        if (!j || old)
            return old || { angle: 0, x: 0, y: 0, cos: 1, sin: 0 };
        const parent = visit(j.parent || ''), k = cutKey(doc, j, frame);
        const angle = k.angle + parent.angle, cos = Math.cos(angle * Math.PI / 180), sin = Math.sin(angle * Math.PI / 180);
        const u = j.x + k.dx, v = j.y + k.dy;
        const x = parent.x + parent.cos * u - parent.sin * v - cos * j.x + sin * j.y;
        const y = parent.y + parent.sin * u + parent.cos * v - sin * j.x - cos * j.y;
        const pose = { angle, cos, sin, x, y };
        poses.set(id, pose);
        return pose;
    };
    for (const l of doc.layers)
        if (l.joint)
            visit(l.id);
    return poses;
}
function jointHandle(doc, joint, frame) {
    const p = cutPose(doc, frame).get(joint.parent || '');
    const { cos, sin, x, y } = p || { cos: 1, sin: 0, x: 0, y: 0 };
    const key = cutKey(doc, joint, frame);
    const u = joint.x + key.dx, v = joint.y + key.dy;
    return {
        x: x + cos * u - sin * v, y: y + sin * u + cos * v,
        move(dx, dy, w, h) {
            return { ...joint,
                x: Math.min(w, Math.max(0, Math.round(joint.x + cos * dx + sin * dy))),
                y: Math.min(h, Math.max(0, Math.round(joint.y - sin * dx + cos * dy))) };
        }
    };
}
function boneEnds(bones, mats) { return Object.fromEntries(bones.map(b => [b.id, { head: (0, exports.apply)(mats[b.id], b.head), tail: (0, exports.apply)(mats[b.id], b.tail) }])); }
function partMatrices(doc, vals, mats) {
    const by = new Map(doc.parts.map(p => [p.id, p])), rest = {}, out = {};
    const local = (id) => { const p = by.get(id), v = vals.parts[id]; return trs(v?.t || p.t, v?.r || p.r, v?.s || p.s); };
    const restOf = (id) => rest[id] ||= by.get(id).parent ? mul(restOf(by.get(id).parent), local(id)) : local(id);
    const go = (id) => {
        if (out[id])
            return out[id];
        const p = by.get(id), m = p.bone && mats ? mats[p.bone] : undefined;
        return out[id] = m ? mul(m, restOf(id)) : p.bone === 'auto' && mats ? restOf(id) : p.parent ? mul(go(p.parent), local(id)) : local(id);
    };
    for (const p of doc.parts)
        go(p.id);
    return out;
}
function neighborFrames(clip, at) {
    const n = clip.length;
    const frame = (f) => clip.loop ? (f + n) % n : Math.max(0, Math.min(n, f));
    return [frame(at - 1), frame(at + 1)];
}
function poseAt(doc, clip, f) { const v = values(clip, f), bones = doc.rig ? boneMatrices(doc.rig.bones, v.bones) : null; return { bones, parts: partMatrices(doc, v, bones) }; }
function solveIK(bones, vals, upper, lower, target, hint = [0, -1, 0]) {
    const mats = boneMatrices(bones, vals), U = bones.find(b => b.id === upper), L = bones.find(b => b.id === lower);
    const from = (0, exports.apply)(mats[upper], U.head), knee = (0, exports.apply)(mats[upper], L.head), a = (0, exports.len)((0, exports.sub)(L.head, U.head)), b = (0, exports.len)((0, exports.sub)(L.tail, L.head)), way = (0, exports.sub)(target, from);
    const d = Math.max(Math.abs(a - b) + 1e-4, Math.min(a + b - 1e-4, (0, exports.len)(way))), u = (0, exports.unit)(way), side = (v) => (0, exports.sub)(v, (0, exports.mulS)(u, (0, exports.dot)(v, u)));
    let p = side((0, exports.sub)(knee, from));
    if ((0, exports.len)(p) < a * .02 || (0, exports.dot)(p, side(hint)) < 0)
        p = side(hint);
    if ((0, exports.len)(p) < 1e-5)
        p = side([0, 0, 1]);
    const cos = (a * a + d * d - b * b) / (2 * a * d), sin = Math.sqrt(Math.max(0, 1 - cos * cos)), dirU = (0, exports.add)((0, exports.mulS)(u, cos), (0, exports.mulS)((0, exports.unit)(p), sin)), kn = (0, exports.add)(from, (0, exports.mulS)(dirU, a)), end = (0, exports.add)(from, (0, exports.mulS)(u, d));
    const base = U.parent ? mats[U.parent] : (0, exports.identity)(), turnU = align((0, exports.sub)(L.head, U.head), (0, exports.turn)(invert(base), dirU)), rU = euler(turnU, vals[upper]?.r || [0, 0, 0]);
    const mid = mul(base, turnU), turnL = align((0, exports.sub)(L.tail, L.head), (0, exports.turn)(invert(mid), (0, exports.sub)(end, kn)));
    return { [upper]: rU, [lower]: euler(turnL, vals[lower]?.r || [0, 0, 0]) };
}
function holdRotation(bones, vals, id, world = (0, exports.identity)()) { const b = bones.find(x => x.id === id), m = boneMatrices(bones, vals); return euler(b.parent ? mul(invert(m[b.parent]), world) : world, vals[id]?.r || [0, 0, 0]); }
function skin(pos, nor, idx, w, names, mats, rest, outPos, outNor) {
    const inv = invert(rest), L = names.map(n => mul(inv, mul(mats[n] || (0, exports.identity)(), rest))), m = new Array(12).fill(0);
    for (let i = 0, k = 0; i < pos.length; i += 3, k += 4) {
        m.fill(0);
        for (let j = 0; j < 4; j++) {
            const q = w[k + j];
            if (q) {
                const a = L[idx[k + j]];
                for (let c = 0; c < 12; c++)
                    m[c] += a[c] * q;
            }
        }
        const x = pos[i], y = pos[i + 1], z = pos[i + 2];
        outPos[i] = m[0] * x + m[1] * y + m[2] * z + m[3];
        outPos[i + 1] = m[4] * x + m[5] * y + m[6] * z + m[7];
        outPos[i + 2] = m[8] * x + m[9] * y + m[10] * z + m[11];
        if (nor && outNor) {
            const a = nor[i], b = nor[i + 1], c = nor[i + 2], n = (0, exports.unit)([m[0] * a + m[1] * b + m[2] * c, m[4] * a + m[5] * b + m[6] * c, m[8] * a + m[9] * b + m[10] * c]);
            outNor[i] = n[0];
            outNor[i + 1] = n[1];
            outNor[i + 2] = n[2];
        }
    }
}
function checkMotion(doc, clip) {
    const bones = doc.rig?.bones || [], out = { feet: [], loopGap: 0, pop: null, issues: [] }, n = clip.length, all = Array.from({ length: n + 1 }, (_, f) => poseAt(doc, clip, f));
    const gap = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
    if (clip.loop)
        for (const k of ['parts', 'bones'])
            for (const id of Object.keys(all[0][k] || {}))
                out.loopGap = Math.max(out.loopGap, gap(all[0][k][id], all[n][k][id]));
    if (out.loopGap > .02)
        out.issues.push({ code: 'loop', text: 'Khung cuối không khớp khung đầu nên vòng lặp bị giật.' });
    if (!bones.length)
        return out;
    const high = Math.max(...bones.flatMap(b => [b.head[2], b.tail[2]])) || 1, low = Math.min(...bones.flatMap(b => [b.head[2], b.tail[2]])), ends = all.map(p => boneEnds(bones, p.bones));
    const root = bones.find(b => !b.parent), up = all.map(p => (0, exports.unit)((0, exports.turn)(p.bones[root.id], [0, 0, 1]))[2] > .6);
    let worst = 0;
    for (const b of bones)
        for (let f = 1; f < n; f++) {
            const [p, q, r] = [f - 1, f, f + 1].map(i => ends[i][b.id].tail), v = (0, exports.sub)(q, p), w = (0, exports.sub)(r, q), a = (0, exports.len)(v) / high, c = (0, exports.len)(w) / high, j = (0, exports.dot)(v, w) < -.2 * (0, exports.len)(v) * (0, exports.len)(w) ? Math.min(a, c) : 0;
            if (j > worst) {
                worst = j;
                out.pop = { bone: b.id, f, jump: j };
            }
        }
    for (const b of bones.filter(x => /foot|paw|ban-chan|hoof/.test(x.id))) {
        const at = ends.map(e => (0, exports.mulS)((0, exports.add)(e[b.id].head, e[b.id].tail), .5)), z = at.map(p => p[2]), ground = (b.head[2] + b.tail[2]) / 2, down = z.map(v => v < ground + high * .005);
        const steps = [];
        for (let f = 0; f < n; f++)
            if (down[f] && down[f + 1] && up[n])
                steps.push((0, exports.sub)(at[f + 1], at[f]));
        if (!steps.length)
            continue;
        const mean = (0, exports.mulS)(steps.reduce(exports.add, [0, 0, 0]), 1 / steps.length), slip = Math.max(...steps.map(s => Math.hypot(s[0] - mean[0], s[1] - mean[1]))) * clip.fps / high;
        out.feet.push({ bone: b.id, contact: steps.length / n, slip, sink: Math.max(0, ground - Math.min(...z)) / high, speed: Math.hypot(mean[0], mean[1]) * clip.fps });
    }
    for (const f of out.feet) {
        if (f.slip > .45)
            out.issues.push({ code: 'slip', text: `Chân ${f.bone} trượt trên mặt đất.` });
        if (f.sink > .02)
            out.issues.push({ code: 'sink', text: `Chân ${f.bone} lún xuống dưới mặt đất.` });
    }
    if (low < -.05 * high)
        out.issues.push({ code: 'rest', text: 'Bộ xương nằm dưới mặt đất ở tư thế gốc.' });
    if (out.pop && out.pop.jump > .14)
        out.issues.push({ code: 'pop', text: `Xương ${out.pop.bone} giật ở khung ${out.pop.f}.` });
    return out;
}
