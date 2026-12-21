'use strict';
/**
 * Tài liệu ảnh 2D của Studio: lớp × khung hình (sprite), mỗi ô là một ảnh PNG cỡ đầy đủ trong kho dữ liệu.
 * Lệnh sửa điểm ảnh chạy qua `io = { get(blob) → ảnh, put(ảnh) → blob }`, không sửa tài liệu gốc.
 * Vùng (`region`) được giữ bằng mã: điểm nằm ngoài vùng luôn lấy lại từ ảnh cũ.
 */
const crypto = require('node:crypto');
const S = require('./schema.cjs');
const I = require('./images.cjs');
const R = require('./raster.cjs');
const Motion = require('./motion.cjs');
const Poses = require('./poses.cjs');
const { cutKey, cutPose } = require('./anim.cjs');
const { OpError, slug, freeId, EASES } = require('./document.cjs');

const MAX_SIDE = 4096;
const MAX_LAYERS = 64;
const MAX_FRAMES = 240;
const fail = m => { throw new OpError(m); };
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const clone = v => structuredClone(v);
const wrap = fn => { try { return fn(); } catch (e) { throw e instanceof OpError ? e : new OpError(e.message); } };
const num = (v, min, max, what) => wrap(() => S.number(v, { min, max }, what));
const int = (v, min, max, what) => Math.round(num(v, min, max, what));
const name = v => { const s = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80); return s || fail('Thiếu tên.'); };
const color = (v, what = 'màu') => { const s = String(v || ''); if (/^#[0-9a-f]{8}$/i.test(s)) return s.toLowerCase(); return wrap(() => S.color(v, what)); };

function createImage({ id, title = 'Ảnh mới', type = 'sprite', style = 'pixel', w = 64, h = 64, pixel = true, palette = [] } = {}) {
  w = int(w, 1, MAX_SIDE, 'w'); h = int(h, 1, MAX_SIDE, 'h');
  return {
    v: 1, id: id || crypto.randomBytes(8).toString('hex'), kind: 'image', name: name(title), type, style, notes: '', brief: '', w, h, pixel: !!pixel, palette: palette.map(c => color(c)),
    layers: [{ id: 'lop-1', name: 'Lớp 1', opacity: 1, blend: 'normal' }], frames: [{ id: 'f1', ms: 100, cels: {} }], tags: [], grid: null, auto: null, nine: null, tile: false
  };
}
const layerOf = (d, id) => d.layers.find(l => l.id === id) || fail(`Không có lớp "${id}" (có: ${d.layers.map(l => l.id).join(', ')}).`);
const frameOf = (d, id) => d.frames.find(f => f.id === id) || (Number.isInteger(id) ? d.frames[id] : null) || fail(`Không có khung hình "${id}" (có: ${d.frames.map(f => f.id).join(', ')}).`);

function region(d, r) {
  if (r == null) return null;
  if (!isObj(r)) fail('region phải là {x, y, w, h}.');
  const x = int(r.x, 0, d.w - 1, 'region.x'), y = int(r.y, 0, d.h - 1, 'region.y');
  return { x, y, w: Math.min(d.w - x, int(r.w, 1, MAX_SIDE, 'region.w')), h: Math.min(d.h - y, int(r.h, 1, MAX_SIDE, 'region.h')) };
}
const both = (a, b) => { if (!a || !b) return a || b; const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y), w = Math.min(a.x + a.w, b.x + b.w) - x, h = Math.min(a.y + a.h, b.y + b.h) - y; return w > 0 && h > 0 ? { x, y, w, h } : fail('Vùng sửa nằm ngoài phạm vi được giao.'); };
/** Lấy lại điểm ảnh cũ ở ngoài vùng. */
function keepOutside(next, prev, r, mask) {
  for (let y = 0; y < next.h; y++) for (let x = 0; x < next.w; x++) {
    const i = (y * next.w + x) * 4;
    if (r && (x < r.x || y < r.y || x >= r.x + r.w || y >= r.y + r.h)) { for (let k = 0; k < 4; k++) next.data[i + k] = prev.data[i + k]; continue; }
    if (mask) { const t = mask.data[i + 3] / 255; if (t >= 1) continue; for (let k = 0; k < 4; k++) next.data[i + k] = t <= 0 ? prev.data[i + k] : prev.data[i + k] + (next.data[i + k] - prev.data[i + k]) * t; }
  }
  return next;
}
const cel = (d, io, f, l) => { const b = f.cels[l.id]; return b ? io.get(b) : I.create(d.w, d.h); };
const copy = img => ({ w: img.w, h: img.h, data: img.data.slice() });

function masked(img, layer, io) {
  if (!layer.mask) return img;
  const m = io.get(layer.mask), out = copy(img);
  if (m.w !== img.w || m.h !== img.h) fail('Mặt nạ khác cỡ ảnh.');
  for (let i = 3; i < out.data.length; i += 4) out.data[i] = Math.round(img.data[i] * m.data[i] / 255);
  return out;
}

function fillOf(v, what) {
  if (v == null) return null;
  if (typeof v === 'string') return color(v, what);
  if (!isObj(v) || !['linear', 'radial'].includes(v.type) || !Array.isArray(v.stops) || v.stops.length < 2 || v.stops.length > 16) fail(`${what}: cần "#rrggbb" hoặc {type:"linear"|"radial", from:[x,y], to:[x,y], stops:[[0,"#.."],[1,"#.."]]}.`);
  const p = (q, w) => wrap(() => S.vector(q, 2, { min: -8192, max: 8192 }, w));
  return { type: v.type, from: p(v.from, `${what}.from`), to: p(v.to, `${what}.to`), stops: v.stops.map(s => [num(s[0], 0, 1, `${what}.stops`), color(s[1])]) };
}
function shape(s, i) {
  const w = `shapes[${i}]`;
  if (!isObj(s)) fail(`${w} phải là đối tượng.`);
  const out = { shape: s.shape, fill: fillOf(s.fill, `${w}.fill`), stroke: fillOf(s.stroke, `${w}.stroke`), width: num(s.width ?? 1, .1, 1024, `${w}.width`), opacity: num(s.opacity ?? 1, 0, 1, `${w}.opacity`), erase: s.erase === true, rule: s.rule === 'evenodd' ? 'evenodd' : 'nonzero' };
  const c = (k, def) => num(s[k] ?? def, -8192, 8192, `${w}.${k}`);
  if (s.shape === 'rect') Object.assign(out, { x: c('x'), y: c('y'), w: num(s.w, .1, 8192, `${w}.w`), h: num(s.h, .1, 8192, `${w}.h`), r: num(s.r ?? 0, 0, 4096, `${w}.r`) });
  else if (s.shape === 'ellipse') Object.assign(out, { x: c('x'), y: c('y'), rx: num(s.rx, .1, 8192, `${w}.rx`), ry: num(s.ry ?? s.rx, .1, 8192, `${w}.ry`) });
  else if (s.shape === 'polygon' || s.shape === 'line') { if (!Array.isArray(s.points) || s.points.length < (s.shape === 'line' ? 2 : 3) || s.points.length > 2000) fail(`${w}.points không hợp lệ.`); out.points = s.points.map(p => wrap(() => S.vector(p, 2, { min: -8192, max: 8192 }, `${w}.points`))); }
  else if (s.shape === 'path') out.d = String(s.d || '');
  else fail(`${w}.shape phải là rect, ellipse, polygon, line hoặc path.`);
  if (!out.fill && !out.stroke) { if (out.erase) out.fill = '#000000'; else fail(`${w} cần fill hoặc stroke.`); }
  return out;
}

/** Lệnh sửa điểm ảnh: (doc, op, ảnh) → ảnh mới. Tên lệnh = op.op. */
const PIXEL = {
  mesh_2d(d,op,img) {
    const side=int(op.side??5,2,9,'side');
    if(!Array.isArray(op.points)||op.points.length!==side*side)fail('Mốc xương không hợp lệ.');
    const points=op.points.map(p=>({x:num(p?.[0],0,d.w,'x'),y:num(p?.[1],0,d.h,'y')}));
    img.data=Motion.warp(img.data,d.w,d.h,points,side);
    return img;
  },
  draw(d, op, img) {
    if (!Array.isArray(op.shapes) || !op.shapes.length || op.shapes.length > 600) fail('shapes cần từ 1 đến 600 hình.');
    op.shapes.map(shape).forEach(s => wrap(() => R.drawShape(img, s, { aa: op.aa ?? !d.pixel })));
    return img;
  },
  pixels(d, op, img) {
    if (!Array.isArray(op.rows) || !isObj(op.key)) fail('pixels cần rows (mỗi dòng một chuỗi) và key {"ký tự":"#rrggbb"}.');
    const x0 = int(op.x ?? 0, -MAX_SIDE, MAX_SIDE, 'x'), y0 = int(op.y ?? 0, -MAX_SIDE, MAX_SIDE, 'y'), key = Object.fromEntries(Object.entries(op.key).map(([k, v]) => [k, v === null ? [0, 0, 0, 0] : R.rgba(color(v, `key.${k}`))]));
    op.rows.slice(0, MAX_SIDE).forEach((row, j) => [...String(row)].forEach((ch, i) => {
      if (ch === '.' || ch === ' ') return;
      if (!Object.hasOwn(key, ch)) fail(`rows[${j}] có ký tự "${ch}" không có trong key.`);
      const x = x0 + i, y = y0 + j;
      if (x >= 0 && y >= 0 && x < d.w && y < d.h) img.data.set(key[ch], (y * d.w + x) * 4);
    }));
    return img;
  },
  flood(d, op, img) { R.flood(img, int(op.x, 0, d.w - 1, 'x'), int(op.y, 0, d.h - 1, 'y'), op.color == null ? null : color(op.color), num(op.tolerance ?? 0, 0, 255, 'tolerance')); return img; },
  clear(d, _op, _img) { return I.create(d.w, d.h); },
  replace_color(_d, op, img) { if (!R.replaceColor(img, color(op.from, 'from'), color(op.to, 'to'), num(op.tolerance ?? 8, 0, 255, 'tolerance'))) fail(`Không có điểm nào màu ${op.from}.`); return img; },
  adjust(_d, op, img) { R.adjust(img, { hue: num(op.hue ?? 0, -180, 180, 'hue'), saturation: num(op.saturation ?? 0, -1, 1, 'saturation'), lightness: num(op.lightness ?? 0, -1, 1, 'lightness'), contrast: num(op.contrast ?? 0, -1, 1, 'contrast') }); return img; },
  blur(_d, op, img) { R.blur(img, num(op.radius ?? 2, 1, 64, 'radius')); return img; },
  outline(_d, op, img) { R.outline(img, color(op.color ?? '#000000'), int(op.size ?? 1, 1, 16, 'size'), op.inside === true); return img; },
  transform(d, op, img) { return R.transform(img, { dx: num(op.dx ?? 0, -MAX_SIDE, MAX_SIDE, 'dx'), dy: num(op.dy ?? 0, -MAX_SIDE, MAX_SIDE, 'dy'), flip: String(op.flip || ''), rotate: num(op.rotate ?? 0, -3600, 3600, 'rotate'), scale: num(op.scale ?? 1, .01, 100, 'scale'), nearest: d.pixel }); },
  remove_background(_d, op, img) { const r = R.removeBackground(img, { tolerance: num(op.tolerance ?? 32, 0, 255, 'tolerance'), soft: op.soft ?? !_d.pixel }); if (r.removed > .995) fail('Nền và hình quá giống nhau: tách nền sẽ xoá hết ảnh. Hãy giảm tolerance.'); return img; },
  quantize(d, op, img) { const pal = op.palette ? op.palette.map(c => color(c)) : op.colors ? R.extractPalette(img, int(op.colors, 2, 256, 'colors')) : d.palette; if (!pal.length) fail('Chưa có bảng màu: đưa palette hoặc colors.'); R.applyPalette(img, pal, { dither: op.dither === true, alphaCut: d.pixel }); return img; },
  make_seamless(_d, op, img) { return R.makeSeamless(img, num(op.blend ?? .25, .05, .5, 'blend')); },
  noise(d, op, img) {
    const n = R.tileNoise(d.w, d.h, { cells: int(op.cells ?? 4, 1, 64, 'cells'), octaves: int(op.octaves ?? 4, 1, 7, 'octaves'), seed: int(op.seed ?? 1, 0, 99999, 'seed') });
    const stops = (op.colors || ['#000000', '#ffffff']).map(c => R.rgba(color(c))), o = num(op.opacity ?? 1, 0, 1, 'opacity'), top = I.create(d.w, d.h);
    if (stops.length < 2) fail('colors cần ít nhất 2 màu.');
    n.forEach((v, i) => { const t = R.clamp((v - .5) * num(op.contrast ?? 1.8, .1, 20, 'contrast') + .5, 0, .9999) * (stops.length - 1), k = Math.floor(t), q = op.steps === true ? 0 : t - k; top.data.set(stops[k].map((c, j) => c + (stops[k + 1][j] - c) * q), i * 4); });
    if (op.masked === true) for (let i = 3; i < top.data.length; i += 4) top.data[i] = top.data[i] * img.data[i] / 255;
    R.composite(img, top, op.blend || 'normal', o);
    return img;
  },
  paste(d, op, img, io) {
    const src = io.get(blobId(op.blob)), w = int(op.w ?? src.w, 1, MAX_SIDE, 'w'), h = int(op.h ?? src.h, 1, MAX_SIDE, 'h');
    const s = w === src.w && h === src.h ? src : I.resize(src, w, h, { nearest: op.nearest ?? (d.pixel && w >= src.w) });
    return I.blit(op.replace === true ? I.create(d.w, d.h) : img, s, int(op.x ?? 0, -MAX_SIDE, MAX_SIDE, 'x'), int(op.y ?? 0, -MAX_SIDE, MAX_SIDE, 'y'));
  }
};
/** Vị trí bộ ô nối mép (đơn vị ô) phải nằm trọn trong ảnh. */
const fixAuto = d => { if (d.auto && (!d.grid || (d.auto.x + 4) * d.grid.w > d.w || (d.auto.y + 4) * d.grid.h > d.h)) d.auto = null; };
const autoSet = (d, io) => (d.auto && d.grid ? I.crop(flatten(d, null, io), d.auto.x * d.grid.w, d.auto.y * d.grid.h, 4 * d.grid.w, 4 * d.grid.h) : null);
const blobId = b => (S.BLOB_RE.test(String(b)) ? String(b) : fail('Mã ảnh không hợp lệ.'));
function designRef(ref) {
  return {
    blob:blobId(ref.blob),
    traits:String(ref.traits || '').trim().slice(0,600),
    palette:Array.isArray(ref.palette) ? ref.palette.slice(0,12).map(c=>color(c)) : [],
  };
}

function jointOf(d, layer, input) {
  const parent = input.parent ? layerOf(d, input.parent) : null;
  if (parent && !parent.joint) fail('Lớp cha chưa có xương.');
  for (let p = parent; p; p = p.joint?.parent ? layerOf(d, p.joint.parent) : null) {
    if (p === layer) fail('Các xương không được tạo vòng.');
  }
  const keys = input.keys || [];
  if (!Array.isArray(keys) || keys.length > d.frames.length) fail('Mốc xương không hợp lệ.');
  const seen = new Set();
  return { x:num(input.x,0,d.w,'x'), y:num(input.y,0,d.h,'y'), parent:parent?.id || null,
    keys: keys.map(k => {
      const frame = frameOf(d,k.frame).id;
      if (seen.has(frame)) fail('Mỗi xương chỉ có một mốc trên mỗi khung.');
      seen.add(frame);
      if (k.ease != null && !EASES.includes(k.ease)) fail(`ease phải là một trong: ${EASES.join(', ')}.`);
      return {frame, angle:num(k.angle,-3600,3600,'angle'), dx:num(k.dx ?? 0,-8192,8192,'dx'), dy:num(k.dy ?? 0,-8192,8192,'dy'), ...(k.ease ? {ease:k.ease} : {})};
    }) };
}

function gameData(d, f, data) {
  if (data.event !== undefined) {
    if (data.event == null || data.event === '') delete f.event;
    else f.event = name(data.event);
  }
  if (data.hitbox !== undefined) {
    if (data.hitbox == null) delete f.hitbox;
    else f.hitbox = region(d, data.hitbox);
  }
}
function cleanPoses(d, raw) {
  if (!Array.isArray(raw) || raw.length > 32) fail('Tối đa 32 tư thế trong một tài liệu.');
  const available = new Set(d.layers.filter(l => l.joint).map(l => l.id));
  const names = new Set();
  d.poses = [];
  for (const pose of raw) {
    const title = name(pose?.name);
    if (names.has(title)) fail('Tên tư thế đã tồn tại.');
    names.add(title);
    if (!Array.isArray(pose.joints) || pose.joints.length > MAX_LAYERS) fail('Mốc xương không hợp lệ.');
    const seen = new Set(), joints = [];
    for (const k of pose.joints) {
      if (!isObj(k) || seen.has(k.layer)) fail('Mốc xương không hợp lệ.');
      seen.add(k.layer);
      if (available.has(k.layer)) joints.push({layer:k.layer, angle:num(k.angle,-3600,3600,'angle'), dx:num(k.dx,-8192,8192,'dx'), dy:num(k.dy,-8192,8192,'dy')});
    }
    if (joints.length) d.poses.push({name:title, joints});
  }
  if (!d.poses.length) delete d.poses;
}
function poseByName(d, title) {
  const key = name(title);
  return d.poses?.find(p => p.name === key) || fail('Không tìm thấy tư thế đã lưu.');
}
function poseOptions(d, op) {
  const root = op.root ? layerOf(d, op.root).id : undefined;
  if (!Poses.editableJoints(d,root).length) fail('Không có khớp nào có thể chỉnh.');
  return {root, mix:num(op.mix ?? 1, 0, 1, 'mix'), mirror:op.mirror === true};
}
const OPS = {
  save_pose(d,op) {
    const title = name(op.name), f = frameOf(d,op.frame ?? 0);
    const joints = Poses.capturePose(d,f.id);
    if (!joints.length) fail('Không có khớp nào có thể chỉnh.');
    const list = d.poses ||= [], old = list.find(p => p.name === title);
    if (old) {
      if (op.replace !== true) fail('Tên tư thế đã tồn tại.');
      old.joints = joints;
    } else {
      if (list.length >= 32) fail('Tối đa 32 tư thế trong một tài liệu.');
      list.push({name:title,joints});
    }
  },
  remove_pose(d,op) {
    const pose = poseByName(d,op.name);
    d.poses.splice(d.poses.indexOf(pose),1);
  },
  apply_pose(d,op,io,ctx) {
    const f = frameOf(d,op.frame), pose = poseByName(d,op.pose), opt = poseOptions(d,op);
    const before = Poses.capturePose(d,f.id), after = Poses.destination(d,before,pose,opt);
    after.forEach((value,i) => {
      if (['angle','dx','dy'].every(k => value[k] === before[i][k])) return;
      const l = layerOf(d,value.layer);
      OPS.set_joint(d,{layer:l.id,joint:Poses.isolateKey(d,l,f.id,value)},io,ctx);
    });
  },
  pose_clip(d,op,io,ctx) {
    const source = frameOf(d,op.frame ?? 0), title = name(op.name);
    if (d.tags.some(t => t.name === title)) fail('Tên đoạn đã tồn tại.');
    if (!Object.keys(source.cels).length) fail('Ảnh đang trống.');
    const start = op.start ? poseByName(d,op.start) : undefined;
    const pose = poseByName(d,op.pose), opt = poseOptions(d,op);
    const count = int(op.count ?? 12,2,120,'count'), fps = int(op.fps ?? 12,1,60,'fps');
    const curve = op.ease ?? 'smooth', loop = op.loop === true;
    if (!EASES.includes(curve)) fail(`ease phải là một trong: ${EASES.join(', ')}.`);
    if (d.frames.length + count > MAX_FRAMES) fail(`Tối đa ${MAX_FRAMES} khung hình.`);
    if (d.layers.some(l => l.locked)) fail('Mở khóa các lớp trước khi tạo đoạn mới.');
    const samples = Poses.transition(d,source.id,pose,opt,count,curve,loop,start);
    const from = d.frames.length, prefix = 'pose-'+crypto.randomBytes(5).toString('hex');
    const ids = samples.map((_,i) => prefix+'-'+i);
    const joints = d.layers.filter(l => l.joint).map(l => ({layer:l.id,joint:Poses.appendKeys(d,l,ids,samples)}));
    ids.forEach((id,i) => OPS.add_frame(d,{id, at:from+i, copy:source.id, ms:Math.round((i+1)*1000/fps)-Math.round(i*1000/fps)}));
    for (const cmd of joints) OPS.set_joint(d,cmd,io,ctx);
    OPS.set_tags(d,{tags:[...d.tags,{name:title,from,to:from+count-1,loop}]});
  },
  cut_part(d,op,io,ctx) {
    if(ctx.scope?.region||ctx.scope?.mask)fail('Không đổi xương khi chỉ giao một vùng.');
    const l=layerOf(d,op.layer),f=frameOf(d,op.frame??0);
    const cut=I.create(d.w,d.h),src=copy(cel(d,io,f,l)),mask=I.create(d.w,d.h);
    R.drawShape(mask,shape({shape:'polygon',points:op.points,fill:'#ffffff'},0),{aa:false});
    for(let i=0;i<mask.data.length;i+=4)if(mask.data[i+3]){
      cut.data.set(src.data.subarray(i,i+4),i);
      src.data.fill(0,i,i+4);
    }
    const b=I.opaqueBox(cut,0);
    if(!b)fail('Ảnh đang trống.');
    OPS.add_layer(d,{id:op.id,name:op.name,at:d.layers.indexOf(l)+1,copy:l.id});
    const part=d.layers[d.layers.indexOf(l)+1];
    for(const frame of d.frames)delete frame.cels[part.id];
    f.cels[l.id]=io.put(src);
    f.cels[part.id]=io.put(cut);
    if(!op.defer||l.joint)OPS.set_joint(d,{layer:part.id,joint:{x:op.x??b.x+b.w/2,y:op.y??b.y+b.h*.15,parent:l.joint?l.id:null,keys:[]}},io,ctx);
  },
  auto_rig(d,op,io,ctx) {
    const f=frameOf(d,op.frame??0),bounds=new Map();
    for(const l of d.layers)if(f.cels[l.id]){
      const box=I.opaqueBox(io.get(f.cels[l.id]),12);
      if(box)bounds.set(l.id,box);
    }
    for(const cmd of Motion.autoRig(d,bounds))OPS.set_joint(d,cmd,io,ctx);
  },
  key_pose(d,op,io,ctx) {
    const f=frameOf(d,op.frame),l=layerOf(d,op.layer);
    if(!l.joint)fail('Lớp cha chưa có xương.');
    const k=cutKey(d,l.joint,f.id);
    for(const key of ['angle','dx','dy','ease'])if(op[key]!==undefined)k[key]=op[key];
    OPS.set_joint(d,Motion.keyed(l,[k]),io,ctx);
  },
  ik_2d(d,op,io,ctx) {
    const f=frameOf(d,op.frame??0),l=layerOf(d,op.layer);
    if(!l.joint?.parent)fail('Lớp cha chưa có xương.');
    const point=p=>({x:num(p?.x,-8192,8192,'x'),y:num(p?.y,-8192,8192,'y')});
    const from=op.from===undefined?d.frames.indexOf(f):int(op.from,0,d.frames.length-1,'from');
    const to=int(op.to??from,from,d.frames.length-1,'to');
    const ops=Motion.pinChain(d,l,point(op.tip),point(op.target),op.flip?-1:1,from,to);
    if(!ops.length)fail('Mốc xương không hợp lệ.');
    for(const cmd of ops)OPS.set_joint(d,cmd,io,ctx);
  },
  spring_2d(d,op,io,ctx) {
    const l=layerOf(d,op.layer);
    if(!l.joint)fail('Mốc xương không hợp lệ.');
    const from=int(op.from??0,0,d.frames.length-1,'from'),to=int(op.to??d.frames.length-1,from+1,d.frames.length-1,'to');
    const cmd=Motion.spring(d,l,{from,to,loop:op.loop!==false},num(op.hz??2,.5,8,'hz'),num(op.damping??.55,.05,1,'damping'),num(op.wind??18,0,90,'wind'));
    OPS.set_joint(d,cmd,io,ctx);
  },
  motion_2d(d,op,io,ctx) {
    const source=frameOf(d,op.frame??0);
    if(!Motion.moves.includes(op.motion)||!Object.keys(source.cels).length)fail('Mốc xương không hợp lệ.');
    const count=int(op.count??8,4,32,'count'),fps=int(op.fps??12,2,60,'fps');
    const commands=Motion.motionOps(d,d.frames.indexOf(source),op.motion,count,fps,num(op.strength??1,.1,1.5,'strength'));
    for(const cmd of commands)OPS[cmd.op](d,cmd,io,ctx);
  },
  tune_kit(d,op,io,ctx) {
    if(!d.kit || ctx.scope?.region || ctx.scope?.layers || ctx.scope?.mask) fail('Game Kit · scope');
    if(Object.keys(op.stats||{}).some(key=>!Object.hasOwn(d.kit.stats,key)) || (op.text!==undefined&&!d.kit.text))fail('Game Kit · stats');
    if(['map','hud','effect','sound'].includes(d.kit.kind))fail('Game Kit · visual settings');
    d.kit = require('./gameplay.cjs').validateKit({
      ...d.kit, stats:{...d.kit.stats,...op.stats}, text:op.text??d.kit.text,
    });
  },
  set_world(d,op) {
    if(!Array.isArray(op.cells)||op.cells.length!==32*18)fail('World · 32 × 18');
    d.world={cells:op.cells.map(x=>int(x,0,4,'tile')),seed:int(op.seed,1,999,'seed'),hour:int(op.hour,0,23,'hour'),biome:int(op.biome,0,2,'biome')};
  },
  set_game(d,op) {
    const game=d.game || {states:{},skins:[]};
    if (op.states !== undefined) {
      game.states={};
      for(const key of ['idle','walk','run','jump','fall','land']) {
        const value=op.states?.[key];
        if(value && d.tags.some(t=>t.name===value)) game.states[key]=value;
      }
    }
    if (op.skins !== undefined) {
      if(!Array.isArray(op.skins)||op.skins.length>24) fail('tags không hợp lệ.');
      game.skins=op.skins.map(s=>({name:name(s.name),layers:d.layers.filter(l=>Array.isArray(s.layers)&&s.layers.includes(l.id)).map(l=>l.id)}));
    }
    d.game=game;
  },
  set_joint(d, op, io, ctx) {
    const layer = layerOf(d,op.layer);
    if (ctx.scope?.region || ctx.scope?.mask) fail('Không đổi xương khi chỉ giao một vùng.');
    if (op.joint === null) {
      if (d.layers.some(l => l.joint?.parent === layer.id)) fail('Tháo các xương con trước.');
      delete layer.joint;
    } else layer.joint = jointOf(d, layer, op.joint);
  },
  set_meta(d, op) {
    if (op.name !== undefined) d.name = name(op.name);
    for (const k of ['type', 'style']) if (op[k] !== undefined) { if (!S.ID_RE.test(String(op[k]))) fail(`${k} không hợp lệ.`); d[k] = String(op[k]); }
    if (op.notes !== undefined) d.notes = String(op.notes || '').slice(0, 4000);
    if (op.brief !== undefined) d.brief = String(op.brief || '').slice(0, 8000);
    if (op.pixel !== undefined) d.pixel = op.pixel === true;
    if (op.tile !== undefined) d.tile = op.tile === true;
    if (op.palette !== undefined) { if (!Array.isArray(op.palette) || op.palette.length > 256) fail('palette tối đa 256 màu.'); d.palette = op.palette.map(c => wrap(() => S.color(c, 'palette'))); }
    if (op.grid !== undefined) d.grid = op.grid === null ? null : { w: int(op.grid.w, 1, d.w, 'grid.w'), h: int(op.grid.h, 1, d.h, 'grid.h') };
    if (op.auto !== undefined) d.auto = op.auto === null ? null : { x: int(op.auto.x, 0, MAX_SIDE, 'auto.x'), y: int(op.auto.y, 0, MAX_SIDE, 'auto.y') };
    fixAuto(d);
    if (op.nine !== undefined) { if (op.nine === null) d.nine = null; else { const n = Object.fromEntries(['l', 't', 'r', 'b'].map(k => [k, int(op.nine[k], 0, MAX_SIDE, `nine.${k}`)])); if (n.l + n.r >= d.w || n.t + n.b >= d.h) fail('Viền 9 mảnh lớn hơn ảnh.'); d.nine = n; } }
  },
  add_layer(d, op) {
    if (d.layers.length >= MAX_LAYERS) fail(`Tối đa ${MAX_LAYERS} lớp.`);
    const id = op.id !== undefined ? String(op.id) : freeId(op.name || 'lop', x => d.layers.some(l => l.id === x));
    if (!S.ID_RE.test(id) || d.layers.some(l => l.id === id)) fail(`Mã lớp "${id}" không dùng được.`);
    const l = { id, name: name(op.name || id), opacity: 1, blend: 'normal' };
    d.layers.splice(op.at === undefined ? d.layers.length : int(op.at, 0, d.layers.length, 'at'), 0, l);
    if (op.copy) { const s = layerOf(d, op.copy); for (const k of ['opacity', 'blend', 'mask', 'group', 'groupHidden']) if (s[k] !== undefined) l[k] = s[k]; for (const f of d.frames) if (f.cels[s.id]) f.cels[id] = f.cels[s.id]; }
    OPS.set_layer(d, { ...op, layer: id, name: undefined });
  },
  set_layer(d, op) {
    const l = layerOf(d, op.layer);
    if (op.name !== undefined) l.name = name(op.name);
    if (op.opacity !== undefined) l.opacity = num(op.opacity, 0, 1, 'opacity');
    if (op.blend !== undefined) { if (!Object.hasOwn(R.BLENDS, op.blend)) fail(`blend phải là: ${Object.keys(R.BLENDS).join(', ')}.`); l.blend = op.blend; }
    if (op.hidden !== undefined) { if (op.hidden) l.hidden = true; else delete l.hidden; }
  },
  layer_mask(d, op, io, ctx) {
    if (ctx.scope?.mask || ctx.scope?.region) fail('Không thay mặt nạ lớp khi chỉ giao một vùng.');
    const l = layerOf(d, op.layer);
    if (op.mode === 'remove') { delete l.mask; return; }
    if (!['hide', 'show'].includes(op.mode)) fail('Chọn ẩn hoặc hiện vùng trên mặt nạ.');
    const r = region(d, op.region), selection = op.mask ? io.get(blobId(op.mask)) : null;
    if (selection && (selection.w !== d.w || selection.h !== d.h)) fail('Mặt nạ khác cỡ ảnh.');
    const old = l.mask ? io.get(l.mask) : I.create(d.w, d.h, [255,255,255,255]);
    const next = I.create(d.w, d.h, [255,255,255,op.mode === 'show' ? 255 : 0]);
    l.mask = io.put(keepOutside(next, old, r, selection));
  },
  group_layers(d, op, io, ctx) {
    if (ctx.scope?.mask || ctx.scope?.region) fail('Không đổi nhóm lớp khi chỉ giao một vùng.');
    if (!Array.isArray(op.layers) || !op.layers.length || op.layers.length > MAX_LAYERS) fail('Chọn ít nhất một lớp.');
    const group = op.group === null ? null : name(op.group);
    const hidden = group && d.layers.some(l => l.group === group && l.groupHidden);
    for (const id of op.layers) {
      const l = layerOf(d, id);
      if (group) l.group = group; else delete l.group;
      if (hidden) l.groupHidden = true; else delete l.groupHidden;
    }
  },
  set_group(d, op, io, ctx) {
    if (ctx.scope?.mask || ctx.scope?.region) fail('Không đổi nhóm lớp khi chỉ giao một vùng.');
    const group = name(op.group), members = d.layers.filter(l => l.group === group);
    if (!members.length) fail('Không có nhóm lớp này.');
    for (const l of members) {
      if (op.hidden === true) l.groupHidden = true; else delete l.groupHidden;
    }
  },
  remove_layer(d, op) { const l = layerOf(d, op.layer); if (d.layers.some(x=>x.joint?.parent===l.id)) fail('Tháo các xương con trước.'); if (d.layers.length < 2) fail('Ảnh cần ít nhất một lớp.'); d.layers = d.layers.filter(x => x !== l); for (const f of d.frames) delete f.cels[l.id]; },
  move_layer(d, op) { const l = layerOf(d, op.layer); d.layers = d.layers.filter(x => x !== l); d.layers.splice(int(op.at, 0, d.layers.length, 'at'), 0, l); },
  merge_layer(d, op, io) {
    const i = d.layers.indexOf(layerOf(d, op.layer));
    if (i < 1) fail('Không có lớp bên dưới để gộp.');
    const top = d.layers[i], low = d.layers[i - 1];
    if (top.joint || low.joint) fail('Tháo xương trước khi gộp lớp.');
    for (const f of d.frames) if (f.cels[top.id] || (low.mask && f.cels[low.id])) {
      const img = copy(masked(cel(d, io, f, low), low, io));
      if (f.cels[top.id]) R.composite(img, masked(io.get(f.cels[top.id]), top, io), top.blend, top.opacity);
      f.cels[low.id] = io.put(img);
      delete f.cels[top.id];
    }
    delete low.mask;
    d.layers.splice(i, 1);
  },
  add_frame(d, op) {
    if (d.frames.length >= MAX_FRAMES) fail(`Tối đa ${MAX_FRAMES} khung hình.`);
    const src = op.copy !== undefined ? frameOf(d, op.copy) : null, id = op.id !== undefined ? String(op.id) : freeId('f' + (d.frames.length + 1), x => d.frames.some(f => f.id === x));
    if (!S.ID_RE.test(id) || d.frames.some(f => f.id === id)) fail(`Mã khung hình "${id}" không dùng được.`);
    const at = op.at === undefined ? (src ? d.frames.indexOf(src) + 1 : d.frames.length) : int(op.at, 0, d.frames.length, 'at');
    d.frames.splice(at, 0, { id, ms: int(op.ms ?? (src || d.frames[0]).ms, 10, 60_000, 'ms'), cels: src ? { ...src.cels } : {} });
    if (src?.hitbox) d.frames[at].hitbox = { ...src.hitbox };
    for (const t of d.tags) { if (t.from >= at) t.from++; if (t.to >= at) t.to++; }
  },
  set_frame(d, op) {
    const f = frameOf(d, op.frame);
    if (op.ms !== undefined || (op.event === undefined && op.hitbox === undefined)) f.ms = int(op.ms, 10, 60_000, 'ms');
    gameData(d, f, op);
  },
  remove_frame(d, op) {
    const f = frameOf(d, op.frame), i = d.frames.indexOf(f);
    if (d.frames.length < 2) fail('Ảnh cần ít nhất một khung hình.');
    d.frames.splice(i, 1);
    for (const l of d.layers) if (l.joint) l.joint.keys = l.joint.keys.filter(k => k.frame !== f.id);
    d.tags = d.tags.map(t => ({ ...t, from: t.from > i ? t.from - 1 : t.from, to: t.to >= i ? t.to - 1 : t.to })).filter(t => t.to >= t.from);
  },
  move_frame(d, op) { const f = frameOf(d, op.frame); d.frames = d.frames.filter(x => x !== f); d.frames.splice(int(op.at, 0, d.frames.length, 'at'), 0, f); },
  set_tags(d, op) {
    if (!Array.isArray(op.tags) || op.tags.length > 60) fail('tags không hợp lệ.');
    d.tags = op.tags.map(t => { const from = int(t.from, 0, d.frames.length - 1, 'from'), to = int(t.to, 0, d.frames.length - 1, 'to'); if (to < from) fail('to phải lớn hơn hoặc bằng from.'); return { id: slug(t.id || t.name), name: name(t.name), from, to, loop: t.loop !== false }; });
  },
  resize(d, op, io) {
    // mode 'canvas' giữ cỡ hình và đổi khung; 'scale' thu phóng cả hình.
    const w = int(op.w, 1, MAX_SIDE, 'w'), h = int(op.h, 1, MAX_SIDE, 'h'), ox = op.anchor === 'center' ? Math.round((w - d.w) / 2) : 0, oy = op.anchor === 'center' ? Math.round((h - d.h) / 2) : 0;
    for (const f of d.frames) for (const k of Object.keys(f.cels)) { const img = io.get(f.cels[k]); f.cels[k] = io.put(op.mode === 'scale' ? I.resize(img, w, h, { nearest: d.pixel }) : I.crop(img, -ox, -oy, w, h)); }
    for (const f of d.frames) if (f.hitbox) {
      const box = f.hitbox;
      const axis = (v, n, old, offset) => Math.min(n, Math.max(0, op.mode === 'scale' ? v*n/old : v+offset));
      const x = Math.floor(axis(box.x,w,d.w,ox)), y = Math.floor(axis(box.y,h,d.h,oy));
      const right = Math.ceil(axis(box.x+box.w,w,d.w,ox)), bottom = Math.ceil(axis(box.y+box.h,h,d.h,oy));
      if (x < right && y < bottom) f.hitbox = {x,y,w:right-x,h:bottom-y};
      else delete f.hitbox;
    }
    if (op.mode === 'scale') for (const pose of d.poses || []) for (const k of pose.joints) {
      k.dx = num(k.dx*w/d.w,-8192,8192,'dx');
      k.dy = num(k.dy*h/d.h,-8192,8192,'dy');
    }
    for (const { joint: j } of d.layers) if (j) {
      const scale = op.mode === 'scale';
      j.x = Math.max(0,Math.min(w,scale ? j.x*w/d.w : j.x+ox));
      j.y = Math.max(0,Math.min(h,scale ? j.y*h/d.h : j.y+oy));
      if (scale) for (const k of j.keys) {
        k.dx = num(k.dx*w/d.w,-8192,8192,'dx');
        k.dy = num(k.dy*h/d.h,-8192,8192,'dy');
      }
    }
    for (const l of d.layers) if (l.mask) {
      const mask = io.get(l.mask);
      l.mask = io.put(op.mode === 'scale' ? I.resize(mask, w, h, { nearest: d.pixel }) : I.crop(mask, -ox, -oy, w, h));
    }
    d.w = w; d.h = h; d.grid = d.grid && op.mode !== 'scale' && d.grid.w <= w && d.grid.h <= h ? d.grid : null; if (ox || oy) d.auto = null; fixAuto(d); d.nine = d.nine && d.nine.l + d.nine.r < w && d.nine.t + d.nine.b < h ? d.nine : null;
  },
  set_cel(d, op, io) {
    const f = frameOf(d, op.frame), l = layerOf(d, op.layer);
    if (op.blob === null) { delete f.cels[l.id]; return; }
    const img = io.get(blobId(op.blob));
    if (img.w !== d.w || img.h !== d.h) fail(`Ảnh của lớp phải đúng cỡ ${d.w}×${d.h}.`);
    f.cels[l.id] = op.blob;
  },
  autotile(d, op, io, ctx) {
    // Từ hai ô đất lặp được, tạo bộ 16 ô nối mép (4×4 ô) rồi đặt vào ảnh, nới khung nếu thiếu chỗ.
    const g = d.grid || fail('Chưa chia ô: đặt grid trước.'), l = layerOf(d, op.layer ?? d.layers[0].id), f = frameOf(d, op.frame ?? d.frames[0].id), cols = Math.floor(d.w / g.w), rows = Math.floor(d.h / g.h);
    if (ctx.scope?.region || ctx.scope?.mask) fail('Không tạo bộ ô khi chỉ giao một vùng.');
    const cell = (v, what) => { const c = wrap(() => S.vector(v, 2, { min: 0, max: MAX_SIDE }, what)).map(Math.round); if (c[0] >= cols || c[1] >= rows) fail(`${what}: ngoài lưới ${cols}×${rows} ô.`); return c; };
    const a = cell(op.a, 'a'), b = cell(op.b, 'b'), flat = cel(d, io, f, l), cut = c => I.crop(flat, c[0] * g.w, c[1] * g.h, g.w, g.h), at = op.at === undefined ? [0, rows] : wrap(() => S.vector(op.at, 2, { min: 0, max: MAX_SIDE }, 'at')).map(Math.round);
    const w = Math.max(d.w, (at[0] + 4) * g.w), h = Math.max(d.h, (at[1] + 4) * g.h);
    const set = R.autotile(cut(a), cut(b), { rough: num(op.rough ?? .35, 0, .9, 'rough'), rim: op.rim ? R.rgba(color(op.rim, 'rim')) : null, rimWidth: num(op.rim_width ?? 1, .5, 32, 'rim_width'), seed: int(op.seed ?? 1, 0, 99999, 'seed') });
    if (w > d.w || h > d.h) OPS.resize(d, { w, h, mode: 'canvas' }, io);
    const img = copy(cel(d, io, f, l));
    for (let y = 0; y < set.h; y++) img.data.set(set.data.subarray(y * set.w * 4, (y + 1) * set.w * 4), ((at[1] * g.h + y) * d.w + at[0] * g.w) * 4);
    f.cels[l.id] = io.put(img);
    d.auto = { x: at[0], y: at[1] };
  },
  align_frames(d, op, io) {
    // Chống giật: đưa đáy và tâm ngang của hình ở mọi khung về cùng chỗ với khung đầu.
    const ids = op.layers ? op.layers.map(x => layerOf(d, x).id) : d.layers.map(l => l.id);
    const range = op.frames ? op.frames.map(x => frameOf(d, x)) : d.frames;
    let ref = null;
    for (const f of range) {
      const flat = I.create(d.w, d.h);
      for (const id of ids) if (f.cels[id]) I.blit(flat, io.get(f.cels[id]), 0, 0);
      const b = I.opaqueBox(flat);
      if (!b) continue;
      const foot = { x: b.x + b.w / 2, y: b.y + b.h };
      ref ||= foot;
      const dx = op.axis === 'y' ? 0 : Math.round(ref.x - foot.x), dy = op.axis === 'x' ? 0 : Math.round(ref.y - foot.y);
      if (dx || dy) for (const id of ids) if (f.cels[id]) f.cels[id] = io.put(I.crop(io.get(f.cels[id]), -dx, -dy, d.w, d.h));
    }
  },
  import_sheet(d, op, io) {
    // Cắt một ảnh lớn (dải khung hình AI vẽ) thành các khung của một lớp.
    const src = io.get(blobId(op.blob)), l = layerOf(d, op.layer ?? d.layers[0].id), cols = int(op.cols, 1, 64, 'cols'), rows = int(op.rows ?? 1, 1, 64, 'rows'), n = int(op.count ?? cols * rows, 1, cols * rows, 'count');
    const start = op.start === undefined ? 0 : int(op.start, 0, MAX_FRAMES - 1, 'start'), cw = src.w / cols, ch = src.h / rows;
    if (start + n > MAX_FRAMES) fail(`Tối đa ${MAX_FRAMES} khung hình.`);
    while (d.frames.length < start + n) OPS.add_frame(d, {});
    const tiles = Array.from({ length: n }, (_, i) => I.crop(src, Math.round((i % cols) * cw), Math.round(Math.floor(i / cols) * ch), Math.floor(cw), Math.floor(ch)));
    if (op.remove_background === true) for (const t of tiles) R.removeBackground(t, { tolerance: num(op.tolerance ?? 32, 0, 255, 'tolerance'), soft: !d.pixel });
    const k = Math.min(d.w / cw, d.h / ch);   // cùng một tỉ lệ cho mọi khung để nhân vật không phình/teo
    tiles.forEach((t, i) => { const s = I.resize(t, cw * k, ch * k, { nearest: d.pixel && k >= 1 }), img = I.blit(I.create(d.w, d.h), s, Math.floor((d.w - s.w) / 2), d.h - s.h); d.frames[start + i].cels[l.id] = io.put(img); });
  }
};
for (const [k, fn] of Object.entries(PIXEL)) OPS[k] = (d, op, io, ctx) => {
  const l = layerOf(d, op.layer ?? ctx.scope?.layers?.[0] ?? d.layers[0].id), frames = op.frame === 'all' ? d.frames : [frameOf(d, op.frame ?? ctx.scope?.frame ?? d.frames[0].id)];
  if (ctx.scope?.frame && frames.some(f=>f.id!==ctx.scope.frame)) fail('Vùng sửa nằm ngoài phạm vi được giao.');
  if (ctx.scope?.frame && (ctx.scope.region || ctx.scope.mask) && l.joint) {
    const pose=cutPose(d,ctx.scope.frame).get(l.id);
    if (pose && (Math.abs(pose.angle)+Math.abs(pose.x)+Math.abs(pose.y)>1e-6)) fail('Không đổi xương khi chỉ giao một vùng.');
  }
  const r = both(region(d, op.region), ctx.scope?.region ? region(d, ctx.scope.region) : null);
  const masks = [...new Set([op.mask, ctx.scope?.mask].filter(Boolean))].map(id => io.get(blobId(id)));
  for (const m of masks) if (m.w !== d.w || m.h !== d.h) fail('Mặt nạ khác cỡ ảnh.');
  for (const f of frames) {
    const prev = cel(d, io, f, l), next = fn(d, op, copy(prev), io);
    if (r || masks.length) keepOutside(next, prev, r, masks[0]);
    if (masks[1]) keepOutside(next, prev, null, masks[1]);
    f.cels[l.id] = io.put(next);
  }
};

function applyImageOps(doc, ops, { actor = 'user', scope = null, io } = {}) {
  if (doc.kind !== 'image') fail('Lệnh này chỉ dùng cho ảnh 2D.');
  if (!Array.isArray(ops) || !ops.length || ops.length > 400) fail('Cần từ 1 đến 400 lệnh.');
  const next = clone(doc);
  ops.forEach((op, i) => {
    try {
      if (!isObj(op)) fail('lệnh phải là đối tượng có "op".');
      if (op.op==='capture_design' || op.op==='release_design') {
        if (actor!=='user') fail('Chỉ người dùng được khoá lớp.');
        if (op.op==='release_design') delete next.design;
        else {
          const image=flatten(next,op.frame,io);
          if (!I.opaqueBox(image,0)) fail('Ảnh đang trống.');
          next.design=designRef({blob:io.put(image), traits:op.traits, palette:R.extractPalette(image,8)});
        }
        return;
      }
      // In guided edits even a tool that replaces a whole cel must not bypass
      // the frame/selection mask. New blank layers are safe on full-frame edits.
      if (actor!=='user' && scope?.frame && !Object.hasOwn(PIXEL,op.op) &&
          !(op.op==='add_layer' && !op.copy && !scope.region && !scope.mask && !scope.layers))
        fail('Vùng sửa nằm ngoài phạm vi được giao.');
      if (actor !== 'user' && (scope?.layers || scope?.mask || scope?.region) && ['save_pose','remove_pose','pose_clip'].includes(op.op))
        fail('Chỉ có thể sửa thư viện tư thế và tạo đoạn mới khi được giao toàn bộ ảnh.');
      if (op.op === 'lock_layer') { if (actor !== 'user') fail('Chỉ người dùng được khoá lớp.'); const l = layerOf(next, op.layer); if (op.locked) l.locked = true; else delete l.locked; return; }
      if (!Object.hasOwn(OPS, op.op)) fail(`không có lệnh "${op.op}" (có: ${Object.keys(OPS).join(', ')}).`);
      OPS[op.op](next, op, io, { scope: actor === 'user' ? null : scope });
    } catch (e) { throw new OpError(`Lệnh ${i + 1}${op && op.op ? ` (${op.op})` : ''}: ${e.message}`); }
  });
  if(next.poses) cleanPoses(next,next.poses);
  if(next.game) OPS.set_game(next,{...next.game});
  guard(doc, next, actor, scope);
  return { doc: next, changed: next.layers.filter(l => next.frames.some(f => doc.frames.find(g => g.id === f.id)?.cels[l.id] !== f.cels[l.id])).map(l => l.id), created: next.layers.filter(l => !doc.layers.some(x => x.id === l.id)).map(l => l.id) };
}
function guard(a, b, actor, scope) {
  const cels = (d, id) => JSON.stringify([d.w, d.h, d.frames.map(f => f.cels[id] || null)]), info = l => JSON.stringify({ ...l, locked: 0 });
  for (const l of a.layers) {
    const m = b.layers.find(x => x.id === l.id);
    let changed = !m || info(l) !== info(m) || cels(a, l.id) !== cels(b, l.id);
    // Dời xương cha cũng dời hình con, kể cả khi điểm ảnh gốc không đổi.
    for (let parent = l.joint?.parent; parent && !changed;) {
      const old = a.layers.find(x => x.id === parent)?.joint;
      const next = b.layers.find(x => x.id === parent)?.joint;
      changed = JSON.stringify(old) !== JSON.stringify(next);
      parent = old?.parent;
    }
    if (l.locked && changed) fail(`Lớp "${l.id}" đang khoá.`);
    if (actor !== 'user' && scope && Array.isArray(scope.layers) && changed && !scope.layers.includes(l.id)) fail(`Lớp "${l.id}" nằm ngoài phạm vi được giao.`);
  }
  if (actor !== 'user' && scope && (scope.region || scope.mask) && (a.w !== b.w || a.h !== b.h)) fail('Không được đổi cỡ ảnh khi chỉ giao một vùng.');
}

/** Ghép một khung thành ảnh phẳng. */
function flatten(d, frameId, io, { only = null } = {}) {
  const f = frameOf(d, frameId ?? d.frames[0].id), out = I.create(d.w, d.h);
  const poses = cutPose(d, f.id);
  for (const l of d.layers) if (!l.hidden && !l.groupHidden && f.cels[l.id] && (!only || only.includes(l.id))) {
    let image = masked(io.get(f.cels[l.id]), l, io);
    const p = poses.get(l.id);
    if (p) {
      const dx = p.x + (p.cos-1)*d.w/2 - p.sin*d.h/2, dy = p.y + p.sin*d.w/2 + (p.cos-1)*d.h/2;
      image = R.transform(image, { dx,dy,rotate:p.angle,nearest:d.pixel });
    }
    R.composite(out,image,l.blend,l.opacity);
  }
  return out;
}
/** Mọi khung thành một tấm sprite + mô tả từng khung. */
function sheet(d, io, { cols = 0, pad = 0, frames = d.frames } = {}) {
  const n = frames.length, c = cols || Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / c), out = I.create(c * (d.w + pad) - pad, rows * (d.h + pad) - pad);
  const meta = frames.map((f, i) => {
    const x = (i % c) * (d.w + pad), y = Math.floor(i / c) * (d.h + pad);
    I.blit(out, flatten(d, f.id, io), x, y);
    return { name: f.id, x, y, w: d.w, h: d.h, ms: f.ms, ...(f.event ? {event:f.event} : {}), ...(f.hitbox ? {hitbox:{...f.hitbox}} : {}) };
  });
  return { img: out, cols: c, rows, frames: meta };
}

function mergeImageDraft(base, current, draft) {
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b), conflicts = [];
  if (eq(base, current)) return { doc: clone(draft), conflicts };
  const out = clone(draft);
  // Người dùng đã đổi gì trong lúc agent làm thì phần đó của người dùng thắng (theo từng ô lớp × khung và từng thuộc tính).
  if (base.w !== current.w || base.h !== current.h) return { doc: clone(current), conflicts: ['cỡ ảnh'] };
  for (const l of current.layers) {
    const b = base.layers.find(x => x.id === l.id), i = out.layers.findIndex(x => x.id === l.id);
    if (!b) out.layers.push(clone(l)); else if (!eq(b, l)) { if (i >= 0) { if (!eq(b, out.layers[i])) conflicts.push(`lớp "${l.id}"`); out.layers[i] = clone(l); } else { conflicts.push(`lớp "${l.id}"`); out.layers.push(clone(l)); } }
  }
  for (const b of base.layers) if (!current.layers.some(l => l.id === b.id)) { out.layers = out.layers.filter(l => l.id !== b.id); for (const f of out.frames) delete f.cels[b.id]; }
  for (const f of current.frames) {
    const b = base.frames.find(x => x.id === f.id), o = out.frames.find(x => x.id === f.id);
    if (!o) { if (!b || !eq(b, f)) out.frames.push(clone(f)); continue; }
    for (const l of current.layers) if ((b?.cels[l.id]) !== f.cels[l.id]) { if (b && b.cels[l.id] !== o.cels[l.id]) conflicts.push(`${l.id} ở ${f.id}`); if (f.cels[l.id]) o.cels[l.id] = f.cels[l.id]; else delete o.cels[l.id]; }
    for (const key of ['ms','event','hitbox']) if (!eq(b?.[key], f[key])) {
      if (f[key] === undefined) delete o[key];
      else o[key] = clone(f[key]);
    }
  }
  for (const k of ['name', 'type', 'style', 'notes', 'brief', 'pixel', 'palette', 'grid', 'auto', 'nine', 'tile', 'game', 'world', 'poses', 'kit', 'design']) if (!eq(base[k], current[k])) out[k] = clone(current[k]);
  for (const l of out.layers) if (l.joint) {
    if (!out.layers.some(p=>p.id===l.joint.parent && p.joint)) l.joint.parent = null;
    l.joint.keys = l.joint.keys.filter(k=>out.frames.some(f=>f.id===k.frame));
  }
  if (out.layers.some(l=>l.joint)) {
    try { sanitizeImage(out); } catch { return {doc:clone(current), conflicts:['xương 2D']}; }
  }
  if (!eq(base.tags,current.tags)) out.tags = clone(current.tags);
  out.tags = out.tags.filter(t => t.to < out.frames.length);
  if(out.poses) cleanPoses(out,out.poses);
  if(out.game) OPS.set_game(out,{...out.game});
  return { doc: out, conflicts };
}

function sanitizeImage(raw) {
  if (!isObj(raw) || raw.v !== 1 || raw.kind !== 'image' || !/^[0-9a-f]{16}$/.test(String(raw.id)) || !Array.isArray(raw.layers) || !Array.isArray(raw.frames) || !raw.layers.length || !raw.frames.length || raw.layers.length > MAX_LAYERS || raw.frames.length > MAX_FRAMES) throw new Error('Tài liệu ảnh không hợp lệ.');
  const d = createImage({ id: raw.id, title: raw.name || 'Ảnh', w: raw.w, h: raw.h, pixel: raw.pixel });
  d.layers = []; d.frames = [];
  for (const l of raw.layers) { OPS.add_layer(d, { id: l.id, name: l.name, opacity: l.opacity, blend: l.blend, hidden: l.hidden }); const layer = d.layers.at(-1);
    if (l.locked) layer.locked = true;
    if (l.mask) layer.mask = blobId(l.mask);
    if (l.group) { layer.group = name(l.group); if (l.groupHidden) layer.groupHidden = true; }
  }
  for (const f of raw.frames) {
    if (!S.ID_RE.test(String(f.id)) || d.frames.some(x => x.id === f.id)) throw new Error('Khung hình không hợp lệ.');
    d.frames.push({ id: f.id, ms: int(f.ms, 10, 60_000, 'ms'), cels: Object.fromEntries(Object.entries(f.cels || {}).filter(([k, v]) => d.layers.some(l => l.id === k) && S.BLOB_RE.test(String(v)))) });
  }
  raw.frames.forEach((f,i) => gameData(d, d.frames[i], f));
  const pending = raw.layers.filter(l => l.joint);
  while (pending.length) {
    const i = pending.findIndex(l => !l.joint.parent || layerOf(d,l.joint.parent).joint);
    if (i < 0) fail('Không xác định được xương cha.');
    const [l] = pending.splice(i,1), layer = layerOf(d,l.id);
    layer.joint = jointOf(d, layer, l.joint);
  }
  OPS.set_meta(d, Object.fromEntries(['type', 'style', 'notes', 'brief', 'tile', 'palette', 'grid', 'auto', 'nine'].filter(k => raw[k] !== undefined).map(k => [k, raw[k]])));
  OPS.set_tags(d, { tags: raw.tags || [] });
  if (raw.world) OPS.set_world(d,raw.world);
  if (raw.mapStudio) d.mapStudio = require('./mapLayout.cjs').checkMap(raw.mapStudio);
  if (raw.kit) d.kit = require('./gameplay.cjs').validateKit(raw.kit);
  if (raw.design) d.design = designRef(raw.design);
  if (raw.poses) cleanPoses(d,raw.poses);
  if (raw.game) OPS.set_game(d,raw.game);
  return d;
}
const blobsOfImage = d => new Set([...(d.frames || []).flatMap(f => Object.values(f.cels)), ...(d.layers || []).map(l => l.mask).filter(Boolean), ...(d.design?[d.design.blob]:[]), ...(d.mapStudio?[d.mapStudio.atlas]:[])]);

/** Tài liệu lệnh 2D cho AI. */
const IMAGE_REFERENCE = `Coordinates are pixels, origin top-left. layer/frame default to the first one; frame:"all" applies to every frame. Any pixel op accepts region:{x,y,w,h}: pixels outside are never changed.
- set_meta {name?, type?, style?, pixel?, tile?, palette?:["#rrggbb"], grid?:{w,h}, nine?:{l,t,r,b}}
- add_layer {id?, name, at?, copy?, opacity?, blend?} · set_layer {layer, name?, opacity?, blend?:normal|multiply|screen|add, hidden?} · remove_layer {layer} · move_layer {layer, at} · merge_layer {layer} (into the one below)
- add_frame {id?, copy?, at?, ms?} · set_frame {frame, ms?, event?, hitbox?:{x,y,w,h}} (event and collision box are local to this frame, null clears) · remove_frame {frame} · move_frame {frame, at} · set_tags {tags:[{name, from, to, loop}]} (frame indexes)
- cut_part {layer,frame?,id,name,points:[[x,y],...],x?,y?,defer?} separate one polygon into a child layer. For an unrigged character split limbs first with defer:true and then auto_rig. mesh_2d {layer,frame,side,points:[[x,y],...]} deform cel with side × side destination points in row order (2..9).
- auto_rig {frame?} infer missing joints from visible cels. Use Body, Head, Eye L/R, Upper Arm L/R, Forearm L/R, Hand L/R, Thigh L/R, Shin L/R, Foot L/R layer names. Set custom pivots if needed.
- save_pose {name,frame,replace?:true} stores the sampled local transforms of all rigged layers. Up to 32 named poses. remove_pose {name} deletes one pose.
- apply_pose {frame,pose,root?,mirror?,mix?} blend a named pose into ONE frame, preserving all other poses. Optional root restricts edits to that layer and descendants. mirror swaps matching L/R joints and reflects local X and angle. mix is 0..1.
- pose_clip {name,frame,pose,start?,root?,mirror?,mix?,count?:2..120,fps?:1..60,ease?,loop?} append a new editable transition using cels and hitbox from frame, from the frame or named start pose to the named destination pose. loop returns to the start. Requires unlocked layers. Add events separately.
- key_pose {layer,frame,angle?,dx?,dy?,ease?} updates one key, preserves other keys. ik_2d {layer,frame,tip:{x,y},target:{x,y},flip?} use a child bone, rest tip in canvas pixels, world target. Provide from and to indexes to pin the tip over multiple frames.
- spring_2d {layer,from?,to?,loop?,hz?,damping?,wind?} bake joint motion in a frame range. motion_2d {frame?,motion:"Idle"|"Walk"|"Run"|"Jump"|"Land"|"Climb"|"Wave"|"Float"|"Blink"|"Dash",count?:4..32,fps?:2..60,strength?:0.1..1.5} appends an editable action copied from the given frame.
- set_game {states?:{idle,walk,run,jump,fall,land},skins?:[{name,layers}]} use existing tag names and layer ids.
- tune_kit {stats?:{...},text?} changes existing Game Kit gameplay parameters and dialogue on the whole asset. Read kit with asset_read first. Use integer values and existing stat keys. Artwork and links remain unchanged.
- set_joint {layer, joint:{x,y,parent,keys:[{frame,angle,dx,dy,ease?}]}} (parent is a layer id or null, angle in degrees, ease to next key: linear/smooth/in/out/step/bounce/elastic)
- draw {layer?, frame?, shapes:[{shape:"rect",x,y,w,h,r?}|{shape:"ellipse",x,y,rx,ry?}|{shape:"polygon",points}|{shape:"line",points}|{shape:"path",d:"M0 0 C…Z"}, each with fill?, stroke?, width?, opacity?, erase?]} — fill/stroke: "#rrggbb", "#rrggbbaa" or {type:"linear"|"radial",from:[x,y],to:[x,y],stops:[[0,"#.."],[1,"#.."]]}
- pixels {x?, y?, rows:["..aab"], key:{"a":"#rrggbb","x":null}} — one character per pixel, "." keeps the pixel, null erases. Best for pixel art
- flood {x, y, color, tolerance?} · clear {} · replace_color {from, to, tolerance?} · adjust {hue?, saturation?, lightness?, contrast?} · blur {radius} · outline {color, size?, inside?} · transform {dx?, dy?, flip?:"x"|"y", rotate?, scale?}
- noise {cells?, octaves?, seed?, colors:["#..",…], contrast?, steps?, opacity?, blend?, masked?} — tileable noise; masked keeps it inside existing pixels
- quantize {palette? | colors?, dither?} · remove_background {tolerance?} · make_seamless {blend?}
- paste {blob, x?, y?, w?, h?, replace?} · import_sheet {blob, cols, rows?, count?, start?, layer?, remove_background?} — split a sprite strip into frames · align_frames {axis?} — removes jitter by aligning feet
- autotile {a:[col,row], b:[col,row], at?:[col,row], rough?:0..0.9, rim?:"#rrggbb", rim_width?} — from two seamless ground tiles makes the 16 transition tiles (corner based, 4x4 cells) that always match at the edges; a is the upper ground. Needs grid; the canvas grows if needed. Prefer it over drawing edges and corners by hand
- resize {w, h, mode:"canvas"|"scale", anchor?:"center"}`;

module.exports = { masked, createImage, applyImageOps, mergeImageDraft, sanitizeImage, blobsOfImage, flatten, sheet, autoSet, IMAGE_OPS: OPS, IMAGE_REFERENCE, MAX_SIDE };
