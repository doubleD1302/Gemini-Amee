'use strict';
/**
 * Bảng khai báo hình gốc (src) và thao tác (mod) của model Studio. Là nguồn duy nhất cho: kiểm tra dữ liệu, ô thuộc tính
 * trên giao diện và tài liệu gửi cho AI. `worker.py` phải hỗ trợ đúng các loại ở đây (có test).
 * Kiểu trường: num{min,max,def} · int · vec2/vec3 · bool · enum{of} · color · points2/points3 · ids (chỉ số điểm/mặt) ·
 * edges (cặp điểm) · part (mã bộ phận) · blob · text · src (hình gốc lồng nhau).
 */
const num = (def, min, max, label) => ({ t: 'num', def, min, max, label });
const int = (def, min, max, label) => ({ t: 'int', def, min, max, label });
const vec3 = (def, min, max, label) => ({ t: 'vec3', def, min, max, label });
const en = (def, of, label) => ({ t: 'enum', def, of, label });
const opt = f => ({ ...f, optional: true });
const AXES = ['x', 'y', 'z'];
const DIRS = ['+x', '-x', '+y', '-y', '+z', '-z'];

/** Hình gốc: tâm ở gốc toạ độ của bộ phận, trục Z hướng lên, đơn vị mét. */
const SOURCES = {
  box: { label: 'Hộp', help: 'box', fields: { size: vec3([1, 1, 1], 0.001, 500, 'Kích thước') } },
  cylinder: { label: 'Trụ / nón cụt', help: 'cylinder or cone along Z; r_top 0 = cone', fields: { r: num(0.5, 0.001, 250, 'Bán kính'), r_top: opt(num(null, 0, 250, 'Bán kính trên')), h: num(1, 0.001, 500, 'Cao'), sides: int(16, 3, 128, 'Số cạnh') } },
  sphere: { label: 'Cầu', help: 'UV sphere', fields: { r: num(0.5, 0.001, 250, 'Bán kính'), segments: int(16, 3, 96, 'Múi'), rings: int(8, 2, 64, 'Vòng') } },
  ico: { label: 'Cầu tam giác', help: 'icosphere, good for rocks and foliage', fields: { r: num(0.5, 0.001, 250, 'Bán kính'), detail: int(2, 1, 5, 'Độ mịn') } },
  torus: { label: 'Vòng', help: 'ring in the XY plane', fields: { r: num(0.5, 0.001, 250, 'Bán kính'), tube: num(0.1, 0.0005, 100, 'Độ dày'), segments: int(24, 3, 128, 'Múi'), sides: int(8, 3, 48, 'Cạnh ống') } },
  plane: { label: 'Mặt phẳng', help: 'flat quad in XY, facing +Z', fields: { size: { t: 'vec2', def: [1, 1], min: 0.001, max: 500, label: 'Kích thước' }, cuts: int(0, 0, 100, 'Chia') } },
  lathe: { label: 'Tiện tròn', help: 'revolve profile [[radius,z],...] (bottom to top) around Z; start/end at radius 0 to close it', fields: { profile: { t: 'points2', def: [[0, 0], [0.4, 0], [0.5, 0.6], [0.2, 0.8], [0, 0.8]], min: 2, max: 200, label: 'Biên dạng' }, sides: int(24, 3, 128, 'Số cạnh') } },
  extrude: { label: 'Đùn biên dạng', help: 'extrude a closed 2D outline [[x,z],...] along Y (centred). Use for blades, shields, gears, signs', fields: { shape: { t: 'points2', def: [[-0.5, 0], [0.5, 0], [0, 1]], min: 3, max: 300, label: 'Đường viền' }, depth: num(0.1, 0.0005, 500, 'Dày') } },
  tube: { label: 'Ống theo đường', help: 'sweep a circle along a 3D path; radii gives one radius per point. Use for handles, branches, ropes, horns', fields: { path: { t: 'points3', def: [[0, 0, 0], [0, 0, 1]], min: 2, max: 200, label: 'Đường' }, r: num(0.05, 0.0005, 100, 'Bán kính'), radii: opt({ t: 'nums', min: 0, max: 100, label: 'Bán kính từng điểm' }), sides: int(8, 3, 48, 'Số cạnh'), closed: { t: 'bool', def: false, label: 'Khép kín' } } },
  text: { label: 'Chữ 3D', help: 'extruded text standing in XZ, facing -Y', fields: { text: { t: 'text', def: 'A', max: 60, label: 'Chữ' }, size: num(0.5, 0.01, 100, 'Cỡ'), depth: num(0.05, 0.001, 50, 'Dày') } },
  voxels: { label: 'Khối voxel', help: 'cubes of edge `size` at integer cells [[x,y,z,"#rrggbb"?],...]', fields: { size: num(0.1, 0.005, 10, 'Cạnh'), cells: { t: 'cells', def: [[0, 0, 0]], max: 20000, label: 'Ô' } } },
  mesh: { label: 'Lưới tự do', help: 'stored mesh (created by freeze, import or mesh_create)', fields: { blob: { t: 'blob', label: 'Dữ liệu' }, smartUV: opt({ t:'bool', label:'Đã trải UV riêng' }) } }
};

const EXPECT = { t: 'expect', optional: true, label: 'Khớp lưới' };
const faces = { t: 'ids', min: 1, max: 20000, label: 'Mặt' };
/** Thao tác, chạy lần lượt từ trên xuống. `edit: true` = sửa theo chỉ số điểm/mặt, phụ thuộc lưới của các bước trước. */
const MODS = {
  sculpt: { label:'Sculpt', help:'Displace along normals with a smooth radial brush in local space', fields:{
    path:{t:'points3',def:[[0,0,0]],min:1,max:128,label:'Đường'},radius:num(.25,.0001,100,'Bán kính'),strength:num(.04,-50,50,'Mạnh')
  }},
  uv_transform: { label:'UV Transform', help:'Scale and rotate UVs around center, then translate', fields:{
    u:num(0,-100,100,'U'),v:num(0,-100,100,'V'),scale:num(1,.001,100,'Tỉ lệ'),angle:num(0,-3600,3600,'Góc')
  }},
  cloth: {label:'Cloth',help:'Verlet cloth with edge constraints, top pinned in local Z, bake a simulation frame',fields:{
    steps:int(24,1,120,'Steps'),wind:num(3,-20,20,'Wind'),pin:num(.1,0,1,'Pin'),gravity:num(9.81,0,20,'Gravity')
  }},
  hollow: { label: 'Đục rỗng', help: 'remove the faces on side `open` and give the shell inner walls. open "none" keeps it closed', fields: { thickness: num(0.05, 0.0005, 50, 'Độ dày vách'), open: en('+z', [...DIRS, 'none'], 'Mặt mở') } },
  bevel: { label: 'Bo cạnh', help: 'bevel edges sharper than `angle` degrees', fields: { width: num(0.02, 0.0001, 20, 'Rộng'), segments: int(2, 1, 12, 'Số đoạn'), angle: num(30, 0, 180, 'Góc tối thiểu') } },
  subdiv: { label: 'Chia mịn', help: 'Catmull-Clark smoothing; simple=true only splits faces', fields: { levels: int(1, 1, 4, 'Cấp'), simple: { t: 'bool', def: false, label: 'Chỉ chia' } } },
  smooth: { label: 'Tô bóng mịn', help: 'smooth shading for edges flatter than `angle`', fields: { angle: num(40, 0, 180, 'Góc') } },
  mirror: { label: 'Đối xứng', help: 'mirror across the local plane of `axis`', fields: { axis: en('x', AXES, 'Trục'), merge: num(0.001, 0, 1, 'Khoảng hàn') } },
  array: { label: 'Lặp thẳng', help: 'repeat `count` times by `offset`', fields: { count: int(3, 1, 200, 'Số lượng'), offset: vec3([1, 0, 0], -500, 500, 'Khoảng cách') } },
  radial: { label: 'Lặp vòng', help: 'repeat `count` times around the local `axis`; move geometry away from the axis first with `shift`', fields: { count: int(6, 1, 200, 'Số lượng'), axis: en('z', AXES, 'Trục'), shift: vec3([0, 0, 0], -500, 500, 'Dời trước'), angle: num(360, -360, 360, 'Góc quét') } },
  solidify: { label: 'Tạo độ dày', help: 'give a surface thickness', fields: { thickness: num(0.05, -50, 50, 'Dày') } },
  boolean: { label: 'Cắt / hợp khối', help: 'combine with another part (`part`) or an inline shape (`src` with t,r,s in local space)', fields: { mode: en('cut', ['cut', 'union', 'intersect'], 'Kiểu'), part: opt({ t: 'part', label: 'Bộ phận' }), src: opt({ t: 'src', label: 'Hình cắt' }), t: opt(vec3([0, 0, 0], -500, 500, 'Vị trí')), r: opt(vec3([0, 0, 0], -3600, 3600, 'Xoay')), s: opt(vec3([1, 1, 1], -100, 100, 'Co giãn')) } },
  noise: { label: 'Nhiễu bề mặt', help: 'push vertices along normals with noise, for rocks, bark, terrain', fields: { strength: num(0.1, -50, 50, 'Mạnh'), scale: num(1, 0.01, 100, 'Tần số'), seed: int(0, 0, 9999, 'Mầm'), axis: en('normal', ['normal', 'z'], 'Hướng') } },
  twist: { label: 'Xoắn', help: 'twist around the axis, degrees over the full length', fields: { angle: num(45, -3600, 3600, 'Góc'), axis: en('z', AXES, 'Trục') } },
  bend: { label: 'Uốn', help: 'bend the length along `axis`, degrees', fields: { angle: num(45, -360, 360, 'Góc'), axis: en('z', AXES, 'Trục') } },
  taper: { label: 'Vuốt', help: 'scale the + end of `axis` by `factor`', fields: { factor: num(0.5, 0, 20, 'Tỉ lệ đầu'), axis: en('z', AXES, 'Trục') } },
  decimate: { label: 'Giảm lưới', help: 'keep this ratio of triangles', fields: { ratio: num(0.5, 0.01, 1, 'Tỉ lệ giữ') } },
  voxelize: { label: 'Dựng lại bằng voxel', help: 'remesh; blocks=true gives blocky voxels', fields: { size: num(0.05, 0.002, 10, 'Cỡ ô'), blocks: { t: 'bool', def: false, label: 'Khối vuông' } } },
  weld: { label: 'Hàn điểm', help: 'merge vertices closer than distance', fields: { distance: num(0.001, 0, 10, 'Khoảng cách') } },
  paint: { label: 'Tô màu mặt', help: 'paint faces (omit `faces` to paint all). Multiplies the material colour, so use a white material for exact colours', fields: { color: { t: 'color', def: '#ffffff', label: 'Màu' }, faces: opt(faces), expect: EXPECT } },
  gradient: { label: 'Chuyển màu', help: 'vertex colour gradient from `from` (low) to `to` (high) along axis', fields: { from: { t: 'color', def: '#777777', label: 'Màu thấp' }, to: { t: 'color', def: '#ffffff', label: 'Màu cao' }, axis: en('z', AXES, 'Trục') } },
  uv: { label: 'Trải UV', help: 'unwrap: box = cube projection with `scale` metres per tile, smart = automatic islands', fields: { mode: en('box', ['box', 'smart'], 'Kiểu'), scale: num(1, 0.001, 100, 'Mét mỗi ô') } },
  move_verts: { label: 'Dời điểm', edit: true, help: 'move vertices by d', fields: { verts: { t: 'ids', min: 1, max: 20000, label: 'Điểm' }, d: vec3([0, 0, 0], -500, 500, 'Dời'), expect: EXPECT } },
  scale_verts: { label: 'Co giãn điểm', edit: true, help: 'scale vertices around their centre', fields: { verts: { t: 'ids', min: 1, max: 20000, label: 'Điểm' }, s: vec3([1, 1, 1], -100, 100, 'Tỉ lệ'), expect: EXPECT } },
  extrude_faces: { label: 'Đùn mặt', edit: true, help: 'extrude faces along their normal', fields: { faces, distance: num(0.1, -100, 100, 'Khoảng'), expect: EXPECT } },
  inset_faces: { label: 'Thụt mặt', edit: true, help: 'inset faces; depth pushes the inner faces', fields: { faces, thickness: num(0.05, 0, 100, 'Viền'), depth: num(0, -100, 100, 'Sâu'), expect: EXPECT } },
  delete_faces: { label: 'Xoá mặt', edit: true, help: 'delete faces', fields: { faces, expect: EXPECT } },
  flip_faces: { label: 'Đảo mặt', edit: true, help: 'flip face normals (omit faces to recalculate all outside)', fields: { faces: opt(faces), expect: EXPECT } },
  bevel_edges: { label: 'Bo cạnh chọn', edit: true, help: 'bevel chosen edges [[vertA,vertB],...]', fields: { edges: { t: 'edges', min: 1, max: 20000, label: 'Cạnh' }, width: num(0.02, 0.0001, 20, 'Rộng'), segments: int(1, 1, 12, 'Số đoạn'), expect: EXPECT } },
  loop_cut: { label: 'Cắt vòng', edit: true, help: 'cut a loop across the ring of the given edge', fields: { edge: { t: 'edge', label: 'Cạnh' }, cuts: int(1, 1, 20, 'Số vết'), expect: EXPECT } }
};

const COLOR_RE = /^#[0-9a-f]{6}$/i;
const ID_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const BLOB_RE = /^[0-9a-f]{64}$/;
const round = n => Math.round(n * 1e6) / 1e6;

function bad(where, msg) { return new Error(`${where}: ${msg}`); }
function number(v, f, where) {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw bad(where, 'phải là số');
  if (f.min != null && n < f.min) throw bad(where, `nhỏ nhất là ${f.min}`);
  if (f.max != null && n > f.max) throw bad(where, `lớn nhất là ${f.max}`);
  return f.t === 'int' ? Math.round(n) : round(n);
}
function vector(v, len, f, where) {
  if (!Array.isArray(v) || v.length !== len) throw bad(where, `cần ${len} số`);
  return v.map((x, i) => number(x, { min: f.min, max: f.max }, `${where}[${i}]`));
}
function points(v, len, f, where) {
  if (!Array.isArray(v) || v.length < f.min || v.length > f.max) throw bad(where, `cần từ ${f.min} đến ${f.max} điểm`);
  return v.map((p, i) => vector(p, len, { min: -500, max: 500 }, `${where}[${i}]`));
}
function index(v, where) { if (!Number.isInteger(v) || v < 0 || v > 5_000_000) throw bad(where, 'chỉ số không hợp lệ'); return v; }
function color(v, where) {
  const s = String(v || '').trim();
  if (/^#[0-9a-f]{3}$/i.test(s)) return ('#' + [...s.slice(1)].map(c => c + c).join('')).toLowerCase();
  if (!COLOR_RE.test(s)) throw bad(where, 'màu phải có dạng #rrggbb');
  return s.toLowerCase();
}
function field(v, f, where) {
  switch (f.t) {
    case 'num': case 'int': return number(v, f, where);
    case 'vec2': return vector(v, 2, f, where);
    case 'vec3': return vector(v, 3, f, where);
    case 'bool': if (typeof v !== 'boolean') throw bad(where, 'phải là true hoặc false'); return v;
    case 'enum': if (!f.of.includes(v)) throw bad(where, `phải là một trong: ${f.of.join(', ')}`); return v;
    case 'color': return color(v, where);
    case 'text': { const s = String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim(); if (!s || s.length > f.max) throw bad(where, `cần 1–${f.max} ký tự`); return s; }
    case 'points2': return points(v, 2, f, where);
    case 'points3': return points(v, 3, f, where);
    case 'nums': if (!Array.isArray(v) || v.length > 200) throw bad(where, 'phải là danh sách số'); return v.map((x, i) => number(x, f, `${where}[${i}]`));
    case 'ids': if (!Array.isArray(v) || v.length < f.min || v.length > f.max) throw bad(where, `cần từ ${f.min} đến ${f.max} chỉ số`); return [...new Set(v.map((x, i) => index(x, `${where}[${i}]`)))].sort((a, b) => a - b);
    case 'edge': if (!Array.isArray(v) || v.length !== 2) throw bad(where, 'cần một cặp điểm'); return v.map(x => index(x, where));
    case 'edges': if (!Array.isArray(v) || v.length < f.min || v.length > f.max) throw bad(where, 'danh sách cạnh không hợp lệ'); return v.map((e, i) => field(e, { t: 'edge' }, `${where}[${i}]`));
    case 'cells': if (!Array.isArray(v) || !v.length || v.length > f.max) throw bad(where, `cần từ 1 đến ${f.max} ô`); return v.map((c, i) => {
      if (!Array.isArray(c) || c.length < 3 || c.length > 4 || !c.slice(0, 3).every(n => Number.isInteger(n) && Math.abs(n) <= 500)) throw bad(`${where}[${i}]`, 'ô phải là [x, y, z] nguyên');
      return c.length === 4 ? [c[0], c[1], c[2], color(c[3], `${where}[${i}]`)] : c.slice(0, 3);
    });
    case 'part': if (!ID_RE.test(String(v))) throw bad(where, 'mã bộ phận không hợp lệ'); return String(v);
    case 'blob': if (!BLOB_RE.test(String(v))) throw bad(where, 'dữ liệu lưới không hợp lệ'); return String(v);
    case 'expect': if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad(where, 'phải là {v, f}'); return { v: index(v.v, where), f: index(v.f, where) };
    case 'src': return normalizeSource(v, where, true);
    default: throw bad(where, 'kiểu không hỗ trợ');
  }
}
function fields(input, spec, where, partial = false) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw bad(where, 'phải là đối tượng');
  const out = {};
  for (const k of Object.keys(input)) if (!spec[k] && !['id', 'type', 'kind', 'off'].includes(k)) throw bad(where, `không có thuộc tính "${k}" (có: ${Object.keys(spec).join(', ')})`);
  for (const [k, f] of Object.entries(spec)) {
    if (input[k] === undefined || input[k] === null) { if (!partial && !f.optional) { if (f.def === undefined) throw bad(where, `thiếu "${k}"`); out[k] = structuredClone(f.def); } continue; }
    out[k] = field(input[k], f, `${where}.${k}`);
  }
  return out;
}
function normalizeSource(src, where = 'src', nested = false) {
  const spec = src && Object.hasOwn(SOURCES, src.kind) ? SOURCES[src.kind] : null;
  if (!spec) throw bad(where, `loại hình "${src && src.kind}" không có (có: ${Object.keys(SOURCES).join(', ')})`);
  if (nested && src.kind === 'mesh') throw bad(where, 'không dùng lưới tự do làm hình cắt lồng nhau');
  const out = { kind: src.kind, ...fields(src, spec.fields, where) };
  if (out.kind === 'tube' && out.radii && out.radii.length !== out.path.length) throw bad(where, 'radii phải có đúng một giá trị cho mỗi điểm của path');
  return out;
}
function normalizeMod(mod, where = 'mod') {
  const spec = mod && Object.hasOwn(MODS, mod.type) ? MODS[mod.type] : null;
  if (!spec) throw bad(where, `thao tác "${mod && mod.type}" không có (có: ${Object.keys(MODS).join(', ')})`);
  const out = { type: mod.type, ...fields(mod, spec.fields, where) };
  if (mod.id !== undefined) { if (!ID_RE.test(String(mod.id))) throw bad(where, 'mã thao tác không hợp lệ'); out.id = String(mod.id); }
  if (mod.off === true) out.off = true;
  if (out.type === 'boolean' && !!out.part === !!out.src) throw bad(where, 'boolean cần đúng một trong hai: part hoặc src');
  return out;
}

/** Tài liệu ngắn cho AI, sinh từ chính bảng khai báo. */
function reference() {
  const f = spec => Object.entries(spec).filter(([k]) => k !== 'expect').map(([k, d]) => {
    const type = { num: 'n', int: 'int', vec2: '[x,y]', vec3: '[x,y,z]', bool: 'bool', enum: (d.of || []).join('|'), color: '"#rrggbb"', points2: '[[a,b],…]', points3: '[[x,y,z],…]', nums: '[n,…]', ids: '[index,…]', edge: '[v,v]', edges: '[[v,v],…]', cells: '[[x,y,z,"#rrggbb"?],…]', part: 'partId', text: '"text"', src: '{kind,…}', blob: 'blobId' }[d.t];
    return `${k}${d.optional ? '?' : ''}:${type}${d.def !== undefined && d.def !== null && ['num', 'int', 'enum', 'bool'].includes(d.t) ? `=${d.def}` : ''}`;
  }).join(', ');
  const list = t => Object.entries(t).map(([k, s]) => `- ${k} {${f(s.fields)}} — ${s.help}`).join('\n');
  return `### Shapes (src.kind)\n${list(SOURCES)}\n\n### Operations (mod.type)\n${list(MODS)}`;
}
/** Bảng cho giao diện (nhãn, kiểu, khoảng). */
function uiSchema() { return JSON.parse(JSON.stringify({ sources: SOURCES, mods: MODS })); }

module.exports = { SOURCES, MODS, ID_RE, BLOB_RE, COLOR_RE, normalizeSource, normalizeMod, fields, field, number, vector, color, reference, uiSchema, round };
