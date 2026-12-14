'use strict';
// SINH TỰ ĐỘNG từ src/studio/lab/motion.ts. Đừng sửa tay: chạy `node scripts/make-studio-anim.cjs`.
Object.defineProperty(exports, "__esModule", { value: true });
exports.moves = exports.clamp = void 0;
exports.keyed = keyed;
exports.solveArm = solveArm;
exports.pinChain = pinChain;
exports.spring = spring;
exports.sideOf = sideOf;
exports.autoRig = autoRig;
exports.warp = warp;
exports.motionOps = motionOps;
const anim_cjs_1 = require("./anim.cjs");
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
exports.clamp = clamp;
const angle = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const rad = Math.PI / 180;
const wrap = (v) => Math.atan2(Math.sin(v), Math.cos(v)) / rad;
function keyed(l, keys) {
    const ids = new Set(keys.map((k) => k.frame));
    return {
        op: 'set_joint',
        layer: l.id,
        joint: { ...l.joint, keys: [...l.joint.keys.filter((k) => !ids.has(k.frame)), ...keys] },
    };
}
function solveArm(doc, frame, child, tip, target, bend) {
    const j = child.joint, parent = doc.layers.find((l) => l.id === j.parent);
    if (!parent?.joint || parent.locked || child.locked)
        return [];
    const poses = (0, anim_cjs_1.cutPose)(doc, frame);
    const pivot = (id, j) => {
        const p = poses.get(id);
        return { x: p.x + p.cos * j.x - p.sin * j.y, y: p.y + p.sin * j.x + p.cos * j.y };
    };
    const a = pivot(parent.id, parent.joint), b = pivot(child.id, j);
    const pose = poses.get(child.id);
    const c = { x: pose.x + pose.cos * tip.x - pose.sin * tip.y, y: pose.y + pose.sin * tip.x + pose.cos * tip.y };
    const upper = dist(a, b), lower = dist(b, c);
    if (Math.min(upper, lower) < 0.01)
        return [];
    const reach = (0, exports.clamp)(dist(a, target), Math.max(0.0001, Math.abs(upper - lower)), upper + lower);
    const shoulder = angle(a, target) -
        bend * Math.acos((0, exports.clamp)((upper * upper + reach * reach - lower * lower) / (2 * upper * reach), -1, 1));
    const elbow = bend * Math.acos((0, exports.clamp)((reach * reach - upper * upper - lower * lower) / (2 * upper * lower), -1, 1));
    const u = (0, anim_cjs_1.cutKey)(doc, parent.joint, frame), v = (0, anim_cjs_1.cutKey)(doc, j, frame);
    u.angle += wrap(shoulder - angle(a, b));
    v.angle += wrap(elbow - angle(b, c) + angle(a, b));
    return [keyed(parent, [u]), keyed(child, [v])];
}
function pinChain(doc, child, tip, target, bend, from, to) {
    const changes = new Map();
    for (const f of doc.frames.slice(from, to + 1)) {
        const ops = solveArm(doc, f.id, child, tip, target, bend);
        if (!ops.length)
            return [];
        for (const op of ops) {
            const l = doc.layers.find((l) => l.id === op.layer);
            if (!changes.has(l))
                changes.set(l, []);
            const k = op.joint.keys.at(-1);
            const prev = changes.get(l).at(-1);
            if (prev)
                k.angle = prev.angle + wrap((k.angle - prev.angle) * rad);
            changes.get(l).push(k);
        }
    }
    return [...changes].map(([l, keys]) => keyed(l, keys));
}
function spring(doc, layer, range, frequency, damping, wind) {
    const j = layer.joint, frames = doc.frames.slice(range.from, range.to + 1);
    const keys = frames.map((f) => (0, anim_cjs_1.cutKey)(doc, j, f.id)), omega = 2 * Math.PI * frequency;
    let x = keys[0].angle, v = 0, time = 0;
    const duration = frames.reduce((sum, f) => sum + f.ms, 0);
    const result = [];
    const anchors = frames.map((f) => (0, anim_cjs_1.jointHandle)(doc, j, f.id));
    for (let pass = range.loop ? 0 : 2; pass < 3; pass++)
        for (let i = 0; i < frames.length; i++) {
            const dt = Math.min(0.5, frames[i].ms / 1000), steps = Math.ceil(dt * 180), h = dt / steps;
            const prev = anchors[i ? i - 1 : range.loop ? anchors.length - 1 : 0];
            const target = keys[i].angle +
                wind * Math.sin((2 * Math.PI * time) / duration) -
                (0, exports.clamp)(((anchors[i].x - prev.x) * 180) / doc.w, -50, 50);
            for (let step = 0; step < steps; step++) {
                v += ((target - x) * omega * omega - 2 * damping * omega * v) * h;
                x += v * h;
            }
            if (pass === 2)
                result.push({ ...keys[i], angle: (0, exports.clamp)(+x.toFixed(3), -3600, 3600) });
            time += frames[i].ms;
        }
    return keyed(layer, result);
}
function sideOf(s) {
    const name = s.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    return /(^|[\s_.-])(right|r|phải)(?=$|[\s_.-])/.test(name)
        ? 'r'
        : /(^|[\s_.-])(left|l|trái)(?=$|[\s_.-])/.test(name)
            ? 'l'
            : '';
}
const roles = [
    ['face', /eye|nose|lip|mouth|hair|\bear\b|mắt|mũi|miệng|tóc|tai/],
    ['head', /head|helmet|đầu/],
    ['neck', /neck|cổ$/],
    ['hand', /hand|glove|bàn tay/],
    ['forearm', /forearm|elbow|lower[ _-]?arm|cẳng tay/],
    ['arm', /arm|tay|shoulder|vai/],
    ['foot', /foot|shoe|boot|bàn chân/],
    ['shin', /shin|calf|lower[ _-]?leg|cẳng chân/],
    ['thigh', /leg|thigh|chân|đùi/],
    ['torso', /body|torso|jacket|thân|ngực|chest/],
    ['hip', /hip|pelvis|hông/],
];
function roleOf(name) {
    return roles.find(([, re]) => re.test(name.toLowerCase()))?.[0] || 'other';
}
const parents = {
    face: ['head', 'neck', 'torso'],
    head: ['neck', 'torso'],
    neck: ['torso'],
    hand: ['forearm', 'arm', 'torso'],
    forearm: ['arm', 'torso'],
    arm: ['torso'],
    foot: ['shin', 'thigh', 'hip'],
    shin: ['thigh', 'hip'],
    thigh: ['hip'],
    torso: ['hip'],
};
function autoRig(doc, bounds) {
    const usable = doc.layers.filter((l) => !l.locked &&
        bounds.has(l.id) &&
        !l.hidden &&
        !l.groupHidden &&
        !/^(background|backdrop|nền|phông nền|shadow|bóng)$/i.test(l.name));
    const area = (l) => bounds.get(l.id).w * bounds.get(l.id).h;
    const root = usable.find((l) => l.joint && !l.joint.parent) ||
        usable.find((l) => roleOf(l.name) === 'hip') ||
        usable.find((l) => roleOf(l.name) === 'torso') ||
        usable.slice().sort((a, b) => area(b) - area(a))[0];
    if (!root)
        return [];
    const ops = [], done = new Set();
    function bind(l) {
        if (l.joint || done.has(l.id))
            return;
        done.add(l.id);
        const b = bounds.get(l.id), role = roleOf(l.name), side = sideOf(l.name);
        let parent;
        if (l !== root) {
            for (const roleId of parents[role] || []) {
                const candidates = usable.filter((x) => roleOf(x.name) === roleId && (!side || !sideOf(x.name) || sideOf(x.name) === side));
                const dx = (x) => Math.abs(bounds.get(x.id).x - b.x);
                parent = candidates.sort((a, b) => dx(a) - dx(b))[0];
                if (parent)
                    break;
            }
            parent ??= root;
            bind(parent);
        }
        const fraction = l === root ? 0.55 : role === 'head' || role === 'torso' ? 0.88 : role === 'face' || role === 'other' ? 0.5 : 0.12;
        const joint = { x: b.x + b.w / 2, y: b.y + b.h * fraction, parent: parent?.id || null, keys: [] };
        ops.push({ op: 'set_joint', layer: l.id, joint });
    }
    bind(root);
    usable.forEach(bind);
    return ops;
}
function warp(source, w, h, points, side) {
    const out = new Uint8ClampedArray(w * h * 4);
    const triangle = (ia, ib, ic) => {
        const a = points[ia], b = points[ib], c = points[ic];
        const det = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
        if (Math.abs(det) < 1e-6)
            return;
        const x1 = Math.min(w, Math.ceil(Math.max(a.x, b.x, c.x))), y1 = Math.min(h, Math.ceil(Math.max(a.y, b.y, c.y)));
        const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x))), y0 = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
        for (let y = y0; y < y1; y++)
            for (let x = x0; x < x1; x++) {
                const u = ((b.y - c.y) * (x + 0.5 - c.x) + (c.x - b.x) * (y + 0.5 - c.y)) / det;
                const v = ((c.y - a.y) * (x + 0.5 - c.x) + (a.x - c.x) * (y + 0.5 - c.y)) / det;
                const z = 1 - u - v;
                if (Math.min(u, v, z) < -1e-7)
                    continue;
                const sx = (0, exports.clamp)(Math.floor(((u * (ia % side) + v * (ib % side) + z * (ic % side)) * w) / (side - 1)), 0, w - 1);
                const sy = (0, exports.clamp)(Math.floor(((u * Math.floor(ia / side) + v * Math.floor(ib / side) + z * Math.floor(ic / side)) * h) / (side - 1)), 0, h - 1);
                const from = (sy * w + sx) * 4, to = (y * w + x) * 4;
                for (let k = 0; k < 4; k++)
                    out[to + k] = source[from + k];
            }
    };
    for (let y = 0; y < side - 1; y++)
        for (let x = 0; x < side - 1; x++) {
            const a = y * side + x;
            triangle(a, a + 1, a + side + 1);
            triangle(a, a + side + 1, a + side);
        }
    return out;
}
exports.moves = ['Idle', 'Walk', 'Run', 'Jump', 'Land', 'Climb', 'Wave', 'Float', 'Blink', 'Dash'];
const frameMs = (i, fps) => Math.round(((i + 1) * 1000) / fps) - Math.round((i * 1000) / fps);
function motionOps(doc, at, motion, count, fps, strength) {
    const source = doc.frames[at], prefix = 'pose-' + crypto.randomUUID().slice(0, 8), from = doc.frames.length;
    const once = ['Jump', 'Land', 'Dash', 'Wave'].includes(motion);
    const poses = Array.from({ length: count }, (_, i) => ({ id: prefix + '-' + i, t: i / (count - Number(once)) }));
    const ops = poses.map(({ id }, i) => ({
        op: 'add_frame',
        at: from + i,
        id,
        copy: source.id,
        ms: frameMs(i, fps),
    }));
    const last = doc.frames.at(-1);
    const step = ['Run', 'Walk', 'Climb'].includes(motion);
    for (const layer of doc.layers) {
        if (!source.cels[layer.id] || layer.hidden || layer.groupHidden)
            continue;
        const j = layer.joint || { x: doc.w / 2, y: doc.h * 0.65, parent: null, keys: [] };
        const base = (0, anim_cjs_1.cutKey)(doc, j, source.id), keys = j.keys.slice();
        if (!keys.some((k) => k.frame === last.id))
            keys.push((0, anim_cjs_1.cutKey)(doc, j, last.id));
        const arm = /arm|hand|tay|elbow/i.test(layer.name), leg = /leg|boot|foot|chân|calf|shin|thigh|đùi/i.test(layer.name);
        const sign = sideOf(layer.name) === 'r' ? 1 : -1;
        const isRoot = !j.parent;
        const lower = roleOf(layer.name) === 'forearm' || roleOf(layer.name) === 'shin';
        poses.forEach(({ id, t }) => {
            const s = Math.sin(2 * Math.PI * t), pulse = Math.sin(Math.PI * t), bounce = Math.abs(s);
            let angle = 0, x = 0, y = 0;
            if (step) {
                if (leg || arm)
                    angle = (motion === 'Run' ? 46 : 27) * sign * (arm ? -1 : 1) * s;
                if (lower)
                    angle = (leg ? 1 : -1) * (motion === 'Run' ? 65 : 30) * Math.max(0, sign * s);
                if (isRoot) {
                    y = -bounce * 0.045;
                    if (!arm && !leg)
                        angle = motion === 'Run' ? 7 : 0;
                }
                if (motion === 'Climb' && arm)
                    angle = sign * (140 + s * 30);
                if (motion === 'Climb' && leg)
                    y = sign * s * 0.06;
            }
            else if (motion === 'Jump') {
                if (isRoot)
                    y = -pulse * 0.18;
                angle = arm ? sign * 90 * pulse : leg ? sign * 30 * pulse : -5 * pulse;
            }
            else if (motion === 'Land' && isRoot) {
                y = 0.055 * pulse;
                angle = 12 * pulse;
            }
            else if (motion === 'Wave' && arm && sign < 0)
                angle = pulse * (135 + 25 * Math.sin(6 * Math.PI * t));
            else if (motion === 'Wave' && isRoot)
                angle = 8 * s;
            else if (motion === 'Float' && isRoot) {
                angle = 6 * s;
                y = 0.08 * s;
            }
            else if (motion === 'Dash' && isRoot) {
                angle = 20 * pulse;
                x = 0.14 * s;
            }
            else if (motion === 'Blink' && /eye|mắt/i.test(layer.name)) {
                y = t > 0.4 && t < 0.6 ? 0.035 : 0;
            }
            else if (motion === 'Idle') {
                if (isRoot)
                    y = -0.018 * (1 - Math.cos(2 * Math.PI * t));
                else
                    angle = s * (arm ? 5 : 2);
            }
            keys.push({
                ...base,
                frame: id,
                angle: base.angle + angle * strength,
                dx: base.dx + x * doc.w * strength,
                dy: base.dy + y * doc.h * strength,
                ease: 'smooth',
            });
        });
        ops.push({ op: 'set_joint', layer: layer.id, joint: { ...j, keys } });
        if (motion === 'Blink' && /eye|mắt/i.test(layer.name))
            for (const { id, t } of poses)
                if (Math.abs(t - 0.5) <= 0.5 / count)
                    ops.push({ op: 'set_cel', layer: layer.id, frame: id, blob: null });
    }
    if (step)
        for (const i of [0, Math.floor(count / 2)])
            ops.push({ op: 'set_frame', frame: poses[i].id, event: 'step' });
    if (motion === 'Jump')
        ops.push({ op: 'set_frame', frame: poses[count - 1].id, event: 'land' });
    let name = motion;
    for (let i = 2; doc.tags.some((tag) => tag.name === name); i++)
        name = motion + ' ' + i;
    ops.push({ op: 'set_tags', tags: [...doc.tags, { name, from, to: from + count - 1, loop: !once }] });
    return ops;
}
