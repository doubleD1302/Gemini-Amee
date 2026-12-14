'use strict';
/**
 * Tài liệu model của Amee Studio và các lệnh sửa nó. Thuần dữ liệu: không đọc đĩa, không gọi Blender.
 * Tay người dùng, thanh chỉnh và agent đều đi qua `applyOps`, nên hoàn tác / khoá / phạm vi chỉ viết một lần.
 * Trục Z hướng lên, đơn vị mét, góc tính bằng độ (Euler XYZ).
 */
const crypto = require('node:crypto');
const S = require('./schema.cjs');
const { ID_RE, round } = S;

const MAX_PARTS = 400;
const MAX_MODS = 60;
const MAX_OPS = 400;
const LIMIT = 500;
const PROPS = ['t', 'r', 's'];
const EASES = ['linear', 'smooth', 'in', 'out', 'step', 'bounce', 'elastic'];

class OpError extends Error {}
const fail = msg => { throw new OpError(msg); };
const clone = v => structuredClone(v);
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

function slug(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'x';
}
function freeId(base, taken) {
  const b = slug(base);
  if (!taken(b)) return b;
  for (let i = 2; ; i++) if (!taken(`${b}-${i}`)) return `${b}-${i}`;
}
function name(v, what = 'tên') {
  const s = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) fail(`Thiếu ${what}.`);
  return s.slice(0, 80);
}

function createModel({ id, title = 'Model mới', type = 'prop', style = 'lowpoly' } = {}) {
  return {
    v: 1, id: id || crypto.randomBytes(8).toString('hex'), kind: 'model', name: name(title), type, style, notes: '', brief: '',
    budget: 5000, materials: {}, parts: [], params: [], clips: [], rig: null
  };
}
const DEFAULT_MATERIAL = Object.freeze({ color: '#b8b8b8', metallic: 0, roughness: 0.7, emission: 0, alpha: 1, texture: null });

/* ---------- truy vấn ---------- */
const partOf = (doc, id) => doc.parts.find(p => p.id === id) || fail(`Không có bộ phận "${id}" (có: ${doc.parts.map(p => p.id).join(', ') || 'chưa có'}).`);
function descendants(doc, id) {
  const out = [];
  const walk = pid => { for (const p of doc.parts) if (p.parent === pid) { out.push(p.id); walk(p.id); } };
  walk(id);
  return out;
}
const usersOfMaterial = (doc, mid) => doc.parts.filter(p => p.material === mid);

/* ---------- kiểm tra giá trị ---------- */
const v3 = (v, where) => { try { return S.vector(v, 3, { min: -LIMIT, max: LIMIT }, where); } catch (e) { return fail(e.message); } };
const rot = (v, where) => { try { return S.vector(v, 3, { min: -36000, max: 36000 }, where); } catch (e) { return fail(e.message); } };
const numIn = (v, min, max, where) => { try { return S.number(v, { min, max }, where); } catch (e) { return fail(e.message); } };
const wrap = fn => { try { return fn(); } catch (e) { throw e instanceof OpError ? e : new OpError(e.message); } };

function materialPatch(op, cur) {
  const out = { ...cur };
  if (op.name !== undefined) out.name = name(op.name, 'tên vật liệu');
  if (op.color !== undefined) out.color = wrap(() => S.color(op.color, 'color'));
  for (const k of ['metallic', 'roughness', 'alpha']) if (op[k] !== undefined) out[k] = numIn(op[k], 0, 1, k);
  if (op.emission !== undefined) out.emission = numIn(op.emission, 0, 50, 'emission');
  if (op.texture !== undefined) {
    if (op.texture !== null && !S.BLOB_RE.test(String(op.texture))) fail('texture phải là mã ảnh trong Studio hoặc null.');
    out.texture = op.texture;
  }
  return out;
}

/* ---------- thanh chỉnh ---------- */
/** `path` của một ràng buộc: t.0..2 | r.0..2 | s.0..2 | src.<trường>[.i] | mods.<mã>.<trường>[.i] ; vật liệu: metallic|roughness|emission|alpha */
function bindTarget(doc, b) {
  if (b.material) {
    const m = doc.materials[b.material] || fail(`Không có vật liệu "${b.material}".`);
    if (!['metallic', 'roughness', 'emission', 'alpha'].includes(b.path)) fail('Thanh chỉnh vật liệu chỉ nhận metallic, roughness, emission, alpha.');
    return { get: () => m[b.path], set: v => { Object.assign(m, materialPatch({ [b.path]: v }, m)); } };
  }
  const p = partOf(doc, b.part);
  const seg = String(b.path || '').split('.');
  const pick = (obj, keys) => {
    let o = obj;
    for (const k of keys.slice(0, -1)) { if (!o || typeof o !== 'object' || !Object.hasOwn(o, k)) fail(`Không có "${b.path}" ở bộ phận "${p.id}".`); o = o[k]; }
    const last = keys[keys.length - 1];
    if (!o || typeof o !== 'object' || !Object.hasOwn(o, last) || typeof o[last] !== 'number') fail(`"${b.path}" ở bộ phận "${p.id}" không phải một con số.`);
    return { get: () => o[last], set: v => { o[last] = v; } };
  };
  if (PROPS.includes(seg[0]) && seg.length === 2 && /^[0-2]$/.test(seg[1])) {
    const t = pick(p, seg);
    return { get: t.get, set: v => t.set(numIn(v, seg[0] === 'r' ? -36000 : -LIMIT, seg[0] === 'r' ? 36000 : LIMIT, b.path)) };
  }
  if (seg[0] === 'src' && seg.length >= 2) {
    const t = pick(p.src, seg.slice(1));
    return { get: t.get, set: v => { const next = clone(p.src); const u = (o => { let x = o; for (const k of seg.slice(1, -1)) x = x[k]; return x; })(next); u[seg[seg.length - 1]] = v; p.src = wrap(() => S.normalizeSource(next, `${p.id}.src`)); } };
  }
  if (seg[0] === 'mods' && seg.length >= 3) {
    const i = p.mods.findIndex(m => m.id === seg[1]);
    if (i < 0) fail(`Bộ phận "${p.id}" không có thao tác "${seg[1]}".`);
    const t = pick(p.mods[i], seg.slice(2));
    return { get: t.get, set: v => { const next = clone(p.mods[i]); let x = next; for (const k of seg.slice(2, -1)) x = x[k]; x[seg[seg.length - 1]] = v; p.mods[i] = wrap(() => S.normalizeMod(next, `${p.id}.${seg[1]}`)); } };
  }
  return fail(`Đường dẫn "${b.path}" không hợp lệ.`);
}
function normalizeParam(doc, op, cur) {
  const min = numIn(op.min ?? cur?.min ?? 0, -1e6, 1e6, 'min'), max = numIn(op.max ?? cur?.max ?? 1, -1e6, 1e6, 'max');
  if (max <= min) fail('Thanh chỉnh cần max lớn hơn min.');
  const raw = op.bind ?? cur?.bind;
  if (!Array.isArray(raw) || !raw.length || raw.length > 40) fail('Thanh chỉnh cần từ 1 đến 40 ràng buộc (bind).');
  const bind = raw.map(b => {
    if (!isObj(b)) fail('Ràng buộc phải là {part hoặc material, path, mul, add}.');
    const out = { ...(b.material ? { material: String(b.material) } : { part: String(b.part) }), path: String(b.path || ''), mul: numIn(b.mul ?? 1, -1e6, 1e6, 'mul'), add: numIn(b.add ?? 0, -1e6, 1e6, 'add') };
    bindTarget(doc, out).get();
    return out;
  });
  const first = bind[0];
  // Không nói giá trị ⇒ suy ngược từ trạng thái hiện tại, để tạo thanh chỉnh không làm model nhảy.
  const guess = cur ? cur.value : first.mul ? (bindTarget(doc, first).get() - first.add) / first.mul : min;
  const value = Math.min(max, Math.max(min, numIn(op.value ?? guess, -1e9, 1e9, 'value')));
  return { name: name(op.name ?? cur?.name, 'tên thanh chỉnh'), min, max, step: numIn(op.step ?? cur?.step ?? (max - min) / 100, 1e-6, 1e6, 'step'), value: round(value), bind };
}
function applyParam(doc, p) { for (const b of p.bind) bindTarget(doc, b).set(round(p.value * b.mul + b.add)); }

/* ---------- lệnh ---------- */
function makePart(doc, op, ids) {
  if (doc.parts.length >= MAX_PARTS) fail(`Tối đa ${MAX_PARTS} bộ phận.`);
  const title = name(op.name || op.id || (op.src && op.src.kind), 'tên bộ phận');
  if (op.id !== undefined && !ID_RE.test(String(op.id))) fail(`Mã bộ phận "${op.id}" không hợp lệ (chữ thường, số, gạch nối).`);
  const id = op.id !== undefined ? String(op.id) : freeId(title, x => ids.has(x));
  if (ids.has(id)) fail(`Đã có bộ phận "${id}".`);
  const p = { id, name: title, parent: null, t: v3(op.t ?? [0, 0, 0], 't'), r: rot(op.r ?? [0, 0, 0], 'r'), s: v3(op.s ?? [1, 1, 1], 's'), material: null, src: wrap(() => S.normalizeSource(op.src, `${id}.src`)), mods: [] };
  if (op.parent != null) p.parent = partOf(doc, String(op.parent)).id;
  if (op.material != null) { if (!doc.materials[op.material]) fail(`Không có vật liệu "${op.material}".`); p.material = String(op.material); }
  for (const m of op.mods || []) pushMod(p, m);
  if (op.bone != null) p.bone = String(op.bone);
  return p;
}
function pushMod(p, raw, at) {
  if (p.mods.length >= MAX_MODS) fail(`Tối đa ${MAX_MODS} thao tác mỗi bộ phận. Hãy đóng băng bộ phận trước.`);
  const m = wrap(() => S.normalizeMod(raw, `${p.id}.${raw && raw.type}`));
  if (m.id && p.mods.some(x => x.id === m.id)) fail(`Bộ phận "${p.id}" đã có thao tác "${m.id}".`);
  if (!m.id) m.id = freeId(m.type.replace(/_/g, '-'), x => p.mods.some(y => y.id === x));
  p.mods.splice(Number.isInteger(at) ? Math.max(0, Math.min(p.mods.length, at)) : p.mods.length, 0, m);
  return m;
}
const modOf = (p, id) => { const i = p.mods.findIndex(m => m.id === id); return i < 0 ? fail(`Bộ phận "${p.id}" không có thao tác "${id}" (có: ${p.mods.map(m => m.id).join(', ') || 'chưa có'}).`) : i; };
const clipOf = (doc, id) => doc.clips.find(c => c.id === id) || fail(`Không có động tác "${id}" (có: ${doc.clips.map(c => c.id).join(', ') || 'chưa có'}).`);

function checkRefs(doc) {
  // Cha con không được thành vòng; boolean chỉ trỏ tới bộ phận có thật và không tự trỏ vòng.
  const byId = new Map(doc.parts.map(p => [p.id, p]));
  for (const p of doc.parts) {
    const seen = new Set([p.id]);
    for (let q = p.parent; q; q = byId.get(q)?.parent) { if (seen.has(q)) fail(`Quan hệ cha con bị vòng ở "${p.id}".`); seen.add(q); }
  }
  const bones = new Set((doc.rig?.bones || []).map(b => b.id));
  for (const p of doc.parts) if (p.bone && (!doc.rig || (p.bone !== 'auto' && !bones.has(p.bone)))) fail(doc.rig ? `Bộ phận "${p.id}" gắn vào xương "${p.bone}" không tồn tại (có: ${[...bones].join(', ')}).` : `Chưa có xương để gắn "${p.id}". Gọi use_rig trước.`);
  const state = new Map();
  const visit = id => {
    if (state.get(id) === 1) fail(`Phép cắt khối bị vòng ở "${id}".`);
    if (state.get(id) === 2) return;
    state.set(id, 1);
    for (const m of byId.get(id)?.mods || []) if (m.type === 'boolean' && m.part) { if (!byId.has(m.part)) fail(`"${id}" cắt bằng bộ phận "${m.part}" không tồn tại.`); visit(m.part); }
    state.set(id, 2);
  };
  for (const p of doc.parts) visit(p.id);
}

const OPS = {
  set_meta(doc, op) {
    if (op.name !== undefined) doc.name = name(op.name, 'tên asset');
    for (const k of ['type', 'style']) if (op[k] !== undefined) { if (!ID_RE.test(String(op[k]))) fail(`${k} không hợp lệ.`); doc[k] = String(op[k]); }
    if (op.notes !== undefined) doc.notes = String(op.notes || '').slice(0, 4000);
    if (op.brief !== undefined) doc.brief = String(op.brief || '').slice(0, 8000);
    if (op.hour !== undefined) doc.hour = Math.round(numIn(op.hour, 0, 23, 'hour'));
    if (op.budget !== undefined) doc.budget = Math.round(numIn(op.budget, 12, 2_000_000, 'budget'));
    return [];
  },
  add_part(doc, op, ctx) {
    const p = makePart(doc, op, new Set(doc.parts.map(x => x.id)));
    doc.parts.push(p);
    ctx.created.add(p.id);
    return [p.id];
  },
  set_part(doc, op) {
    const p = partOf(doc, op.part);
    if (op.name !== undefined) p.name = name(op.name, 'tên bộ phận');
    if (op.t !== undefined) p.t = v3(op.t, 't');
    if (op.r !== undefined) p.r = rot(op.r, 'r');
    if (op.s !== undefined) p.s = v3(op.s, 's');
    if (op.hidden !== undefined) { if (op.hidden) p.hidden = true; else delete p.hidden; }
    if (op.parent !== undefined) p.parent = op.parent === null ? null : partOf(doc, String(op.parent)).id;
    if (op.material !== undefined) { if (op.material !== null && !doc.materials[op.material]) fail(`Không có vật liệu "${op.material}".`); p.material = op.material; }
    if (op.bone !== undefined) { if (op.bone === null) delete p.bone; else p.bone = String(op.bone); if (p.bone !== 'auto') delete p.skin; }
    return [p.id];
  },
  replace_mesh(doc, op) {
    const p = partOf(doc,op.part);
    if (op.src?.kind !== 'mesh') fail('Cần lưới đã nhập.');
    p.src = wrap(() => S.normalizeSource(op.src, p.id + '.src'));
    p.mods = [];
    for (const prm of doc.params) prm.bind = prm.bind.filter(b => b.part !== p.id || !(b.path.startsWith('src.') || b.path.startsWith('mods.')));
    doc.params = doc.params.filter(prm => prm.bind.length);
    return OPS.set_part(doc, { part:p.id, t:op.t, r:op.r, s:op.s, parent:op.parent });
  },
  set_src(doc, op) {
    const p = partOf(doc, op.part);
    if (!isObj(op.src)) fail('Thiếu src.');
    const next = op.src.kind && op.src.kind !== p.src.kind ? op.src : { ...p.src, ...op.src };
    p.src = wrap(() => S.normalizeSource(next, `${p.id}.src`));
    return [p.id];
  },
  remove_part(doc, op) {
    const p = partOf(doc, op.part);
    const gone = new Set([p.id, ...(op.keep_children ? [] : descendants(doc, p.id))]);
    for (const q of doc.parts) {
      if (gone.has(q.id)) continue;
      if (gone.has(q.parent)) q.parent = p.parent;
      const user = q.mods.find(m => m.part && gone.has(m.part));
      if (user) fail(`"${q.id}" đang dùng "${user.part}" để cắt khối. Hãy bỏ thao tác "${user.id}" trước.`);
    }
    doc.parts = doc.parts.filter(q => !gone.has(q.id));
    for (const c of doc.clips) c.tracks = c.tracks.filter(t => !t.part || !gone.has(t.part));
    for (const prm of doc.params) prm.bind = prm.bind.filter(b => !b.part || !gone.has(b.part));
    doc.params = doc.params.filter(prm => prm.bind.length);
    return [...gone];
  },
  duplicate_part(doc, op, ctx) {
    const src = partOf(doc, op.part);
    const ids = new Set(doc.parts.map(p => p.id));
    const id = op.id !== undefined ? String(op.id) : freeId(src.id, x => ids.has(x));
    if (!ID_RE.test(id) || ids.has(id)) fail(`Mã bộ phận "${id}" không dùng được.`);
    const p = clone(src);
    Object.assign(p, { id, name: op.name !== undefined ? name(op.name) : src.name });
    delete p.locked;
    if (op.t !== undefined) p.t = v3(op.t, 't');
    if (op.r !== undefined) p.r = rot(op.r, 'r');
    if (op.s !== undefined) p.s = v3(op.s, 's');
    if (op.mirror !== undefined) {
      const i = ['x', 'y', 'z'].indexOf(op.mirror);
      if (i < 0) fail('mirror phải là x, y hoặc z.');
      p.t[i] = round(-p.t[i]); p.s[i] = round(-p.s[i]);
      p.r = p.r.map((v, k) => (k === i ? v : round(-v)));
    }
    if (doc.parts.length >= MAX_PARTS) fail(`Tối đa ${MAX_PARTS} bộ phận.`);
    doc.parts.push(p);
    ctx.created.add(id);
    return [id];
  },
  add_mod(doc, op) { const p = partOf(doc, op.part); pushMod(p, op.mod, op.at); return [p.id]; },
  set_mod(doc, op) {
    const p = partOf(doc, op.part);
    const i = modOf(p, op.mod);
    if (!isObj(op.values)) fail('Thiếu values.');
    const next = { ...p.mods[i], ...op.values, id: p.mods[i].id, type: p.mods[i].type };
    if (op.values.part) delete next.src; else if (op.values.src) delete next.part;
    p.mods[i] = wrap(() => S.normalizeMod(next, `${p.id}.${op.mod}`));
    return [p.id];
  },
  remove_mod(doc, op) {
    const p = partOf(doc, op.part);
    const [m] = p.mods.splice(modOf(p, op.mod), 1);
    for (const prm of doc.params) prm.bind = prm.bind.filter(b => !(b.part === p.id && b.path.startsWith(`mods.${m.id}.`)));
    doc.params = doc.params.filter(prm => prm.bind.length);
    return [p.id];
  },
  move_mod(doc, op) {
    const p = partOf(doc, op.part);
    const [m] = p.mods.splice(modOf(p, op.mod), 1);
    p.mods.splice(Math.max(0, Math.min(p.mods.length, Math.round(numIn(op.at, 0, MAX_MODS, 'at')))), 0, m);
    return [p.id];
  },
  set_material(doc, op) {
    const id = String(op.id || slug(op.name));
    if (!ID_RE.test(id)) fail(`Mã vật liệu "${op.id}" không hợp lệ.`);
    if (!doc.materials[id] && Object.keys(doc.materials).length >= 100) fail('Tối đa 100 vật liệu.');
    const cur = Object.hasOwn(doc.materials, id) ? doc.materials[id] : { name: op.name ? name(op.name) : id, ...DEFAULT_MATERIAL };
    doc.materials[id] = materialPatch(op, cur);
    return usersOfMaterial(doc, id).map(p => p.id);
  },
  remove_material(doc, op) {
    if (!Object.hasOwn(doc.materials, op.id)) fail(`Không có vật liệu "${op.id}".`);
    const users = usersOfMaterial(doc, op.id);
    for (const p of users) p.material = null;
    delete doc.materials[op.id];
    for (const prm of doc.params) prm.bind = prm.bind.filter(b => b.material !== op.id);
    doc.params = doc.params.filter(prm => prm.bind.length);
    return users.map(p => p.id);
  },
  add_param(doc, op) {
    if (doc.params.length >= 60) fail('Tối đa 60 thanh chỉnh.');
    const id = op.id !== undefined ? String(op.id) : freeId(op.name, x => doc.params.some(p => p.id === x));
    if (!ID_RE.test(id) || doc.params.some(p => p.id === id)) fail(`Mã thanh chỉnh "${id}" không dùng được.`);
    const p = { id, ...normalizeParam(doc, op, null) };
    doc.params.push(p);
    if (op.value === undefined) return [];
    applyParam(doc, p);
    return p.bind.flatMap(b => (b.part ? [b.part] : usersOfMaterial(doc, b.material).map(x => x.id)));
  },
  set_param(doc, op) {
    const i = doc.params.findIndex(p => p.id === op.id);
    if (i < 0) fail(`Không có thanh chỉnh "${op.id}".`);
    const p = { id: op.id, ...normalizeParam(doc, op, doc.params[i]) };
    doc.params[i] = p;
    applyParam(doc, p);
    return p.bind.flatMap(b => (b.part ? [b.part] : usersOfMaterial(doc, b.material).map(x => x.id)));
  },
  remove_param(doc, op) {
    if (!doc.params.some(p => p.id === op.id)) fail(`Không có thanh chỉnh "${op.id}".`);
    doc.params = doc.params.filter(p => p.id !== op.id);
    return [];
  },
  set_clip(doc, op) {
    const cur = op.id !== undefined ? doc.clips.find(c => c.id === op.id) : null;
    if (!cur && doc.clips.length >= 60) fail('Tối đa 60 động tác.');
    const id = cur ? cur.id : op.id !== undefined ? String(op.id) : freeId(op.name, x => doc.clips.some(c => c.id === x));
    if (!ID_RE.test(id)) fail('Mã động tác không hợp lệ.');
    const next = {
      id, name: name(op.name ?? cur?.name ?? id, 'tên động tác'), fps: Math.round(numIn(op.fps ?? cur?.fps ?? 30, 1, 120, 'fps')),
      length: Math.round(numIn(op.length ?? cur?.length ?? 30, 1, 10_000, 'length')), loop: typeof op.loop === 'boolean' ? op.loop : cur?.loop ?? false,
      tracks: cur?.tracks || [], events: cur?.events || []
    };
    if (op.events === undefined && next.events.some(e => e.f > next.length)) fail('Dời hoặc xoá sự kiện nằm sau độ dài mới.');
    if (op.events !== undefined) {
      if (!Array.isArray(op.events) || op.events.length > 100) fail('events không hợp lệ.');
      next.events = op.events.map(e => ({ f: Math.round(numIn(e.f, 0, next.length, 'events.f')), name: name(e.name, 'tên sự kiện') })).sort((a, b) => a.f - b.f);
    }
    if (op.tracks !== undefined) { if (!Array.isArray(op.tracks) || op.tracks.length > 600) fail('tracks không hợp lệ.'); next.tracks = op.tracks.map(t => track(doc, t, next)); }
    for (const t of next.tracks) t.keys = t.keys.filter(k => k.f <= next.length);
    next.tracks = next.tracks.filter(t => t.keys.length);
    if (cur) doc.clips[doc.clips.indexOf(cur)] = next; else doc.clips.push(next);
    return [];
  },
  remove_clip(doc, op) { clipOf(doc, op.id); doc.clips = doc.clips.filter(c => c.id !== op.id); return []; },
  set_key(doc, op) {
    const c = clipOf(doc, op.clip);
    const one = track(doc, { part: op.part, bone: op.bone, prop: op.prop, keys: [{ f: op.f, v: op.v, ease: op.ease }] }, c);
    const t = c.tracks.find(x => x.part === one.part && x.bone === one.bone && x.prop === one.prop);
    if (!t) c.tracks.push(one);
    else { t.keys = [...t.keys.filter(k => k.f !== one.keys[0].f), one.keys[0]].sort((a, b) => a.f - b.f); }
    return [];
  },
  remove_key(doc, op) {
    const c = clipOf(doc, op.clip);
    const t = c.tracks.find(x => x.prop === op.prop && (op.bone ? x.bone === op.bone : x.part === op.part));
    if (!t || !t.keys.some(k => k.f === op.f)) fail('Không có khoá khung hình này.');
    t.keys = t.keys.filter(k => k.f !== op.f);
    c.tracks = c.tracks.filter(x => x.keys.length);
    return [];
  },
  set_weights(doc, op) {
    const p = partOf(doc, op.part);
    if (op.rows === null) { delete p.skin; return [p.id]; }
    if (p.bone !== 'auto' || !doc.rig) fail('Chọn bộ phận uốn theo xương.');
    const count = op.count, bones = new Set(doc.rig.bones.map(b => b.id));
    if (!Number.isInteger(count) || count < 1 || count > 1500000 || !isObj(op.rows)) fail('Số điểm của lưới không hợp lệ.');
    if (p.skin && p.skin.count !== count) fail('Lưới đã đổi. Hãy đặt lại trọng số trước.');
    const rows = p.skin?.rows || {};
    for (const [v, values] of Object.entries(op.rows)) {
      if (!/^(0|[1-9][0-9]*)$/.test(v) || +v >= count || !Array.isArray(values) || !values.length || values.length > 4) fail('Mỗi điểm cần từ một đến bốn xương.');
      const seen = new Set();
      let sum = 0;
      rows[v] = values.map(pair => {
        if (!Array.isArray(pair) || !bones.has(pair[0]) || seen.has(pair[0])) fail('Xương không hợp lệ hoặc bị lặp.');
        seen.add(pair[0]);
        const w = numIn(pair[1], 0, 1, 'trọng số');
        sum += w;
        return [pair[0], w];
      });
      if (Math.abs(sum - 1) > .0001) fail('Tổng trọng số của mỗi điểm phải bằng 1.');
    }
    p.skin = { count, rows };
    return [p.id];
  },
  set_rig(doc, op) {
    if (op.rig === null) { doc.rig = null; for (const p of doc.parts) { delete p.bone; delete p.skin; } for (const c of doc.clips) c.tracks = c.tracks.filter(t => !t.bone); return doc.parts.map(p => p.id); }
    if (!isObj(op.rig) || !Array.isArray(op.rig.bones) || !op.rig.bones.length || op.rig.bones.length > 120) fail('rig cần danh sách bones (1–120).');
    const seen = new Set();
    const bones = op.rig.bones.map(b => {
      const id = String(b.id || '');
      if (!ID_RE.test(id) || seen.has(id)) fail(`Mã xương "${id}" không dùng được.`);
      if (b.parent != null && !seen.has(String(b.parent))) fail(`Xương "${id}" phải khai sau xương cha "${b.parent}".`);
      seen.add(id);
      const head = v3(b.head, `${id}.head`), tail = v3(b.tail, `${id}.tail`);
      if (Math.hypot(...head.map((x, i) => x - tail[i])) < 1e-4) fail(`Xương "${id}" dài bằng 0.`);
      return { id, parent: b.parent != null ? String(b.parent) : null, head, tail };
    });
    for (const p of doc.parts) if (p.skin && Object.values(p.skin.rows).some(row => row.some(([id]) => !seen.has(id)))) delete p.skin;
    doc.rig = { template: op.rig.template ? slug(op.rig.template) : '', bones };
    for (const p of doc.parts) if (p.bone && p.bone !== 'auto' && !seen.has(p.bone)) delete p.bone;
    for (const c of doc.clips) c.tracks = c.tracks.filter(t => !t.bone || seen.has(t.bone));
    return doc.parts.map(p => p.id);
  },
  /** Gắn bộ xương mẫu, cao `height` mét. */
  use_rig(doc, op) { return OPS.set_rig(doc, { rig: wrap(() => rigs().makeRig(String(op.template), numIn(op.height ?? 1.8, 0.01, LIMIT, 'height'))) }); },
  /** Thêm (hoặc tính lại) một động tác có sẵn cho bộ xương hay bộ phận này. */
  add_motion(doc, op) { return OPS.set_clip(doc, wrap(() => rigs().makeMotion(doc, String(op.motion), { part: op.part, strength: op.strength, name: op.name, clip: op.id }))); },
  /** IK: xoay hai xương để đầu xương dưới chạm đích tại một khung hình. */
  reach(doc, op) {
    const A = require('./anim.cjs'), c = clipOf(doc, op.clip), f = Math.round(numIn(op.f, 0, c.length, 'f')), low = doc.rig?.bones.find(b => b.id === op.bone);
    if (!low) fail(`Không có xương "${op.bone}".`);
    if (!low.parent) fail(`Xương "${low.id}" cần có xương cha để với tới đích.`);
    const r = A.solveIK(doc.rig.bones, A.values(c, f).bones, low.parent, low.id, v3(op.target, 'target'), op.hint ? v3(op.hint, 'hint') : /arm|f-[lr]$/.test(low.id) ? [0, 1, 0] : [0, -1, 0]);
    for (const [bone, v] of Object.entries(r)) OPS.set_key(doc, { clip: c.id, bone, prop: 'r', f, v, ease: op.ease });
    return [];
  }
};
const rigs = () => require('./rigs.cjs');
function track(doc, t, clip) {
  if (!isObj(t) || !PROPS.includes(t.prop)) fail('track cần prop là t, r hoặc s.');
  const out = { prop: t.prop };
  if (t.bone != null) { if (!doc.rig || !doc.rig.bones.some(b => b.id === t.bone)) fail(`Không có xương "${t.bone}".`); out.bone = String(t.bone); }
  else out.part = partOf(doc, t.part).id;
  if (!Array.isArray(t.keys) || !t.keys.length || t.keys.length > 2000) fail('track cần ít nhất một khoá khung hình.');
  const at = new Map();
  for (const k of t.keys) {
    if (!isObj(k)) fail('Khoá khung hình phải là {f, v, ease}.');
    const f = Math.round(numIn(k.f, 0, clip.length, 'f'));
    const ease = k.ease ?? 'smooth';
    if (!EASES.includes(ease)) fail(`ease phải là một trong: ${EASES.join(', ')}.`);
    at.set(f, { f, v: t.prop === 'r' ? rot(k.v, 'v') : v3(k.v, 'v'), ease });
  }
  out.keys = [...at.values()].sort((a, b) => a.f - b.f);
  return out;
}

/** Agent không được động vào gì ngoài phạm vi được giao, và không ai sửa được bộ phận đang khoá. */
function guard(before, after, { actor, scope, created }) {
  const prev = new Map(before.parts.map(p => [p.id, p]));
  const next = new Map(after.parts.map(p => [p.id, p]));
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const allowed = scope && Array.isArray(scope.parts) ? new Set([...scope.parts, ...created]) : null;
  const isAgent = actor !== 'user';
  for (const [id, p] of prev) {
    const q = next.get(id);
    const changed = !q || !eq(p, q);
    if (p.locked && changed) {
      const { locked: _a, ...pr } = p, { locked: _b, ...qr } = q || {};
      const onlyUnlock = q && !isAgent && eq(pr, qr);
      if (!onlyUnlock) fail(`Bộ phận "${id}" đang khoá.`);
    }
    if (isAgent && q && !p.locked && q.locked) fail('Chỉ người dùng được khoá bộ phận.');
    if (allowed && changed && !allowed.has(id)) fail(`Bộ phận "${id}" nằm ngoài phạm vi được giao (${scope.parts.join(', ')}).`);
    // Dời bộ phận cha làm bộ phận con đang khoá đổi chỗ theo.
    if (p.locked && isAgent && !changed) for (let a = p.parent; a; a = prev.get(a)?.parent) { const x = prev.get(a), y = next.get(a); if (!y || !eq([x.t, x.r, x.s, x.parent], [y.t, y.r, y.s, y.parent])) fail(`Không dời được "${a}" vì bộ phận con "${id}" đang khoá.`); }
  }
  if (isAgent) {
    for (const [mid, m] of Object.entries(before.materials)) {
      if (eq(m, after.materials[mid])) continue;
      const users = usersOfMaterial(before, mid);
      const lockedUser = users.find(p => p.locked);
      if (lockedUser) fail(`Vật liệu "${mid}" đang dùng cho bộ phận khoá "${lockedUser.id}". Hãy tạo vật liệu mới.`);
      const outside = allowed && users.find(p => !allowed.has(p.id));
      if (outside) fail(`Vật liệu "${mid}" còn dùng cho "${outside.id}" ngoài phạm vi. Hãy tạo vật liệu mới rồi gán cho bộ phận được giao.`);
    }
    if (scope && scope.clips && !eq(before.clips.filter(c => !scope.clips.includes(c.id)), after.clips.filter(c => before.clips.some(b => b.id === c.id) && !scope.clips.includes(c.id)))) fail(`Chỉ được sửa động tác: ${scope.clips.join(', ')}.`);
  }
}

/**
 * Áp dụng cả danh sách lệnh hoặc không áp dụng gì. `actor`: 'user' | 'agent'. `scope`: { parts?: string[], clips?: string[] } | null.
 * Trả { doc, changed: mã bộ phận đã đổi, created }.
 */
function applyOps(doc, ops, { actor = 'user', scope = null } = {}) {
  if (doc.kind !== 'model') fail('Lệnh này chỉ dùng cho model 3D.');
  if (!Array.isArray(ops) || !ops.length) fail('Cần ít nhất một lệnh trong ops.');
  if (ops.length > MAX_OPS) fail(`Tối đa ${MAX_OPS} lệnh mỗi lần.`);
  const next = clone(doc);
  const ctx = { created: new Set() };
  const changed = new Set();
  ops.forEach((op, i) => {
    try {
      if (!isObj(op)) fail('lệnh phải là đối tượng có "op".');
      if (op.op === 'lock_part') {
        if (actor !== 'user') fail('Chỉ người dùng được khoá hoặc mở khoá bộ phận.');
        const p = partOf(next, op.part);
        if (op.locked) p.locked = true; else delete p.locked;
        return;
      }
      if (!Object.hasOwn(OPS, op.op)) fail(`không có lệnh "${op.op}" (có: ${Object.keys(OPS).join(', ')}).`);
      for (const id of OPS[op.op](next, op, ctx)) changed.add(id);
    } catch (e) { throw new OpError(`Lệnh ${i + 1}${op && op.op ? ` (${op.op})` : ''}: ${e.message}`); }
  });
  checkRefs(next);
  guard(doc, next, { actor, scope, created: ctx.created });
  return { doc: next, changed: [...changed], created: [...ctx.created] };
}

/* ---------- ghép bản nháp ---------- */
/**
 * Ghép kết quả của agent (`draft`, dựng từ `base`) vào bản hiện tại. So theo từng bộ phận / vật liệu / thanh chỉnh / động tác:
 * mục nào người dùng đã đổi trong lúc agent làm thì giữ của người dùng và ghi vào `conflicts`. `only`: chỉ nhận các bộ phận này.
 */
function mergeDraft(base, current, draft, only = null) {
  const out = clone(current);
  const conflicts = [];
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const want = only ? new Set(only) : null;
  const merge = (b, c, d, label, accept = () => true) => {
    const keys = [...new Set([...c.keys(), ...d.keys()])];
    const res = new Map();
    for (const k of keys) {
      const bv = b.get(k), cv = c.get(k), dv = d.get(k);
      let v = cv;
      if (!eq(bv, dv) && accept(k)) { if (eq(bv, cv) || eq(cv, dv)) v = dv; else conflicts.push(`${label} "${k}"`); }
      if (v !== undefined) res.set(k, clone(v));
    }
    return res;
  };
  const byId = list => new Map(list.map(x => [x.id, x]));
  const order = (map, first, second) => { const ids = [...new Set([...first.map(x => x.id), ...second.map(x => x.id)])]; return ids.filter(i => map.has(i)).map(i => map.get(i)); };
  out.parts = order(merge(byId(base.parts), byId(current.parts), byId(draft.parts), 'bộ phận', k => !want || want.has(k)), current.parts, draft.parts);
  // Vật liệu: nhận một phần thì chỉ lấy vật liệu mà các bộ phận được nhận đang dùng.
  const usedMats = want ? new Set(draft.parts.filter(p => want.has(p.id)).map(p => p.material)) : null;
  out.materials = Object.fromEntries(merge(new Map(Object.entries(base.materials)), new Map(Object.entries(current.materials)), new Map(Object.entries(draft.materials)), 'vật liệu', k => !usedMats || usedMats.has(k)));
  out.params = order(merge(byId(base.params), byId(current.params), byId(draft.params), 'thanh chỉnh', () => !want), current.params, draft.params);
  out.clips = order(merge(byId(base.clips), byId(current.clips), byId(draft.clips), 'động tác', () => !want), current.clips, draft.clips);
  if (!want) for (const k of ['name', 'type', 'style', 'notes', 'brief', 'hour', 'budget', 'rig']) if (!eq(base[k], draft[k])) { if (eq(base[k], current[k])) out[k] = clone(draft[k]); else if (!eq(current[k], draft[k])) conflicts.push(k); }
  // Dọn tham chiếu treo có thể sinh ra khi chỉ nhận một phần.
  const bones = new Set((out.rig?.bones || []).map(b => b.id));
  for (const p of out.parts) if (p.bone && !(p.bone === 'auto' ? out.rig : bones.has(p.bone))) delete p.bone;
  for (const c of out.clips) c.tracks = c.tracks.filter(t => !t.bone || bones.has(t.bone));
  const ids = new Set(out.parts.map(p => p.id));
  for (const p of out.parts) {
    if (p.parent && !ids.has(p.parent)) p.parent = null;
    if (p.material && !Object.hasOwn(out.materials, p.material)) p.material = null;
    p.mods = p.mods.filter(m => !m.part || ids.has(m.part));
  }
  for (const c of out.clips) c.tracks = c.tracks.filter(t => !t.part || ids.has(t.part));
  out.params = out.params.filter(prm => { try { for (const b of prm.bind) bindTarget(out, b).get(); return true; } catch { return false; } });
  checkRefs(out);
  return { doc: out, conflicts };
}

/** Các bộ phận khác nhau giữa hai bản (để hiện danh sách thay đổi). */
function diffDocs(a, b) {
  const A = new Map(a.parts.map(p => [p.id, p])), B = new Map(b.parts.map(p => [p.id, p]));
  const out = { added: [], removed: [], changed: [], materials: [], params: [], clips: [] };
  for (const [id, p] of B) if (!A.has(id)) out.added.push(id); else if (JSON.stringify(A.get(id)) !== JSON.stringify(p)) out.changed.push(id);
  for (const id of A.keys()) if (!B.has(id)) out.removed.push(id);
  for (const id of new Set([...Object.keys(a.materials), ...Object.keys(b.materials)])) if (JSON.stringify(a.materials[id]) !== JSON.stringify(b.materials[id])) out.materials.push(id);
  for (const k of ['params', 'clips']) { const x = new Map(a[k].map(v => [v.id, v])), y = new Map(b[k].map(v => [v.id, v])); for (const id of new Set([...x.keys(), ...y.keys()])) if (JSON.stringify(x.get(id)) !== JSON.stringify(y.get(id))) out[k].push(id); }
  return out;
}

/** Đọc lại tài liệu từ đĩa: không tin dữ liệu, dựng lại qua đúng các bước kiểm tra. */
function sanitizeModel(raw) {
  if (!isObj(raw) || raw.v !== 1 || raw.kind !== 'model' || !/^[0-9a-f]{16}$/.test(String(raw.id))) throw new Error('Tài liệu model không hợp lệ.');
  let doc = createModel({ id: raw.id, title: raw.name || 'Model' });
  const meta = { op: 'set_meta' };
  for (const k of ['type', 'style', 'notes', 'brief', 'hour', 'budget']) if (raw[k] !== undefined) meta[k] = raw[k];
  const ops = [meta];
  if (raw.rig) ops.push({ op: 'set_rig', rig: raw.rig });
  for (const [id, m] of Object.entries(raw.materials || {})) ops.push({ op: 'set_material', id, ...m });
  // Cha có thể nằm sau con trong danh sách: tạo trước, gắn cha sau. Boolean trỏ chéo cũng thêm sau.
  for (const p of raw.parts || []) ops.push({ op: 'add_part', id: p.id, name: p.name, t: p.t, r: p.r, s: p.s, src: p.src, material: p.material });
  for (const p of raw.parts || []) {
    const late = { op: 'set_part', part: p.id };
    if (p.parent) late.parent = p.parent;
    if (p.hidden) late.hidden = true;
    if (p.bone) late.bone = p.bone;
    if (Object.keys(late).length > 2) ops.push(late);
    if (p.skin) ops.push({ op: 'set_weights', part: p.id, count: p.skin.count, rows: p.skin.rows });
    for (const mod of p.mods || []) ops.push({ op: 'add_mod', part: p.id, mod });
  }
  for (const c of raw.clips || []) ops.push({ op: 'set_clip', ...c });
  for (let i = 0; i < ops.length; i += MAX_OPS) doc = applyOps(doc, ops.slice(i, i + MAX_OPS)).doc;
  for (const p of raw.parts || []) if (p.locked) doc.parts.find(x => x.id === p.id).locked = true;
  for (const prm of raw.params || []) { try { doc.params.push({ id: prm.id, ...normalizeParam(doc, prm, null) }); } catch { /* ràng buộc cũ không còn đích: bỏ */ } }
  return doc;
}

/** Mọi dữ liệu nhị phân mà tài liệu đang dùng. */
function blobsOf(doc) {
  const out = new Set();
  for (const p of doc.parts || []) if (p.src.blob) out.add(p.src.blob);
  for (const m of Object.values(doc.materials || {})) if (m.texture) out.add(m.texture);
  return out;
}

module.exports = { createModel, applyOps, mergeDraft, diffDocs, sanitizeModel, blobsOf, descendants, OpError, OPS, EASES, slug, freeId, DEFAULT_MATERIAL };
