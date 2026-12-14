'use strict';
/**
 * Loại asset và style của Studio. Mỗi mục là dữ liệu: thông số mặc định, hướng dẫn cho AI, tiêu chí kiểm tra, cách hiển thị.
 * Thêm loại hoặc style mới là thêm một mục ở đây, không sửa lõi.
 * `guide` viết cho AI (tiếng Anh cho ngắn); `name`/`hint` cho giao diện.
 */

const { checkMotion } = require('./anim.cjs');
const { motionList, rigList } = require('./rigs.cjs');

/** rules: ground (đáy nằm ở z=0) · snap (bội số kích thước, mét) · open (cho phép lưới hở) · uv (phải có UV) · rig (cần xương) · tile (phải lặp được) */
const TYPES = {
  prop: { kind: 'model', name: 'Đồ vật', hint: 'Rương, thùng, đèn…', budget: 5000, rules: { ground: true }, guide: 'A game prop. Rest it on z=0, centred on x=y=0. Containers must be really hollow inside. Moving pieces (lid, door, wheel) are separate parts whose origin sits on the hinge or axle.' },
  weapon: { kind: 'model', name: 'Vũ khí', hint: 'Kiếm, búa, súng…', budget: 4000, rules: {}, guide: 'A hand-held weapon. Origin at the grip where the hand holds it, blade or barrel pointing up +Z (melee) or forward -Y (guns). Keep blade, guard, grip and pommel as separate parts.' },
  item: { kind: 'model', name: 'Vật phẩm', hint: 'Bình thuốc, ngọc, tiền…', budget: 2000, rules: { ground: true }, guide: 'A small collectible. Strong silhouette readable at 64 px, 1 to 3 colours plus an accent.' },
  furniture: { kind: 'model', name: 'Nội thất', hint: 'Bàn, ghế, tủ…', budget: 5000, rules: { ground: true }, guide: 'Furniture at real human scale (seat 0.45 m, table 0.75 m, door 2 m). Rest it on z=0.' },
  building: { kind: 'model', name: 'Công trình', hint: 'Nhà, tháp, cầu…', budget: 20000, rules: { ground: true }, guide: 'A building at real scale (door 2.1 m, storey 2.8 m). Openings for doors and windows are real holes unless the brief says it is a distant backdrop.' },
  modular: { kind: 'model', name: 'Mảnh ghép', hint: 'Tường, sàn, cửa ghép lưới', budget: 3000, rules: { snap: 0.5, open: false }, guide: 'A modular kit piece. Its footprint must be an exact multiple of the grid (set by the brief, default 2 m), walls 0.2 m thick, with flat mating sides exactly on the grid planes. The origin is the lower corner or the centre of the footprint: use the same choice for the whole kit. Never bevel, noise or overhang the mating edges: decoration stays inside the footprint. The last picture of render_view shows the piece repeated side by side.' },
  nature: { kind: 'model', name: 'Cây, đá', hint: 'Cây, bụi, đá, nấm…', budget: 4000, rules: { ground: true }, guide: 'A natural object. Irregular silhouette: use ico + noise for rocks and leaf masses, tube with decreasing radii for trunks and branches, rotated copies with varied scale. Sink it slightly (2 to 5 cm) below z=0 so it meets uneven ground.' },
  vehicle: { kind: 'model', name: 'Xe, máy móc', hint: 'Xe, tàu, robot', budget: 12000, rules: { ground: true }, guide: 'A vehicle facing -Y. Every wheel, turret, propeller or hatch is its own part with the origin on its axle so it can be animated. Use duplicate_part with mirror for the other side.' },
  terrain: { kind: 'model', name: 'Địa hình', hint: 'Đồi, đảo, mặt đất', budget: 20000, rules: { open: true }, guide: 'A terrain piece: plane with cuts 40 to 80 then noise with axis z (layer two noises: large slow hills, then small detail), gradient or paint by height. Give it a skirt or solidify only if the underside is visible.' },
  character: { kind: 'model', name: 'Nhân vật', hint: 'Người, anh hùng, NPC', budget: 12000, rules: { ground: true, rig: true }, guide: 'A stylised character facing -Y in A-pose, feet on z=0. Apply a rig template first (use_rig), then build the body from parts bound to bones (set_part bone). Overlap neighbouring parts inside each other at joints by 10 to 20 percent so nothing opens when it bends.' },
  creature: { kind: 'model', name: 'Quái, thú', hint: 'Slime, sói, rồng…', budget: 12000, rules: { ground: true, rig: true }, guide: 'A creature facing -Y, feet on z=0. Apply a rig template first, then bind parts to bones. One exaggerated feature (horns, jaw, eyes) makes it readable.' },

  icon: { kind: 'image', name: 'Icon', hint: 'Kỹ năng, vật phẩm', size: [128, 128], rules: {}, guide: 'A game icon: one centred subject filling 75 to 85 percent of the canvas, strong silhouette, light from the top left, no text.' },
  illustration: { kind: 'image', name: 'Minh hoạ', hint: 'Tranh, chân dung', size: [1024, 1024], rules: {}, guide: 'An illustration or portrait with a clear focal point.' },
  background: { kind: 'image', name: 'Phông nền', hint: 'Nền nhiều lớp', size: [1920, 1080], rules: {}, guide: 'A layered side-scroller background: sky, far, mid and near layers as separate layers, lighter and less saturated with distance. Layers that scroll must tile horizontally.' },
  sprite: { kind: 'image', name: 'Sprite', hint: 'Nhân vật, vật 2D động', size: [64, 64], rules: { steady: true }, guide: 'A sprite, one frame per pose. Same proportions and colours in every frame, feet on the same baseline, 2 to 4 px of empty margin.' },
  tileset: { kind: 'image', name: 'Tileset', hint: 'Ô gạch ghép bản đồ', size: [128, 128], rules: { grid: true }, guide: 'A tileset on a regular grid (set grid). Every ground tile must tile with itself; edge and corner tiles must meet their neighbours on the exact same pixels. For transitions between two grounds draw the two full tiles first, then use the autotile op; draw only props and variations by hand.' },
  texture: { kind: 'image', name: 'Texture lặp', hint: 'Gạch, gỗ, cỏ…', size: [512, 512], rules: { tile: true }, guide: 'A seamless texture seen straight on: even lighting, no shadows, no single eye-catching spot that would reveal the repeat.' },
  ui: { kind: 'image', name: 'Giao diện', hint: 'Nút, khung, thanh máu', size: [192, 64], rules: {}, guide: 'A game UI element without text. Buttons need normal, hover, pressed and disabled frames. Set nine (9-slice borders) so corners do not stretch and keep the middle plain.' },
  vfx: { kind: 'image', name: 'Hiệu ứng', hint: 'Nổ, lửa, khói, phép', size: [128, 128], rules: {}, guide: 'A frame-by-frame effect on transparent background: fast bright start, largest in the first third, then breaks up and fades to nothing on the last frame. Looping effects (fire) must connect last to first.' }
};

const PBR = { ambient: 0.75, sun: 1 };
const STYLES = {
  lowpoly: { kind: 'model', name: 'Low-poly', look: { ...PBR }, guide: 'Low-poly flat shaded: chunky readable forms, few sides (6 to 12), no smooth shading, one flat colour per part, 1 or 2 bevel segments on the main edges only. roughness 0.7 to 0.9.', limits: { maxSides: 16, smooth: false, texture: false } },
  toon: { kind: 'model', name: 'Toon viền đậm', look: { ...PBR, shade: 'toon', outline: 0.006 }, guide: 'Cel shaded with black outlines (rendered by the studio, do not model them). Rounded exaggerated shapes, smooth shading, saturated flat colours, no small noise.', limits: { texture: false } },
  voxel: { kind: 'model', name: 'Voxel', look: { ...PBR }, guide: 'Voxel art: build every part with src kind voxels and the same cell size. Vary cell colours slightly. Never use bevel, smooth or round shapes.', limits: { only: ['voxels', 'box', 'mesh'], smooth: false, texture: false } },
  handpainted: { kind: 'model', name: 'Vẽ tay', look: { ...PBR, ambient: 0.95, sun: 0.75 }, guide: 'Stylised hand-painted: soft bevels, slightly bent and uneven shapes, vertical gradient on each part (darker and cooler at the bottom), warm highlights on top edges, painted textures with visible brush shapes. roughness 0.9, metallic 0.', limits: {} },
  ps1: { kind: 'model', name: 'Retro PS1', look: { ...PBR, pixel: true, ambient: 0.6 }, guide: 'PlayStation 1 look: very few triangles (under 800), no bevels, 64 to 128 px textures with nearest filtering and a limited palette, detail lives in the texture.', limits: { maxTris: 1500, smooth: false } },
  clay: { kind: 'model', name: 'Đất sét', look: { ...PBR, ambient: 0.9, sun: 0.8, background: '#e4ddd3' }, guide: 'Stop-motion clay: thick rounded shapes, generous bevels with 3 or 4 segments and smooth shading, very light noise on surfaces, matte (roughness 0.95), warm pastel colours.', limits: {} },
  pbr: { kind: 'model', name: 'Bán tả thực', look: { ...PBR }, guide: 'Semi-realistic PBR: real proportions and material values (metal: metallic 1, roughness 0.25 to 0.5; wood roughness 0.7; plastic 0.4), small bevels on every hard edge with smooth shading at 30 to 40 degrees, seamless textures with uv.', limits: {} },

  pixel: { kind: 'image', name: 'Pixel art', pixel: true, palette: 16, guide: 'Pixel art: hard 1 px edges, no anti-aliasing, no gradients, at most 16 colours, hue-shifted shading (shadows cooler, lights warmer), clusters of pixels instead of single stray pixels, selective dark outline.' },
  flat: { kind: 'image', name: 'Vector phẳng', guide: 'Flat vector: clean geometric shapes, 4 to 6 solid colours, no outline, one darker tone for shadow.' },
  cartoon: { kind: 'image', name: 'Hoạt hình viền đậm', guide: 'Cartoon with a thick dark outline of even weight, flat colours and one hard shadow shape plus a small highlight.' },
  anime: { kind: 'image', name: 'Anime', guide: 'Anime cel: thin dark lines, two-tone hard shadows, bright rim light, detailed eyes.' },
  watercolor: { kind: 'image', name: 'Màu nước', guide: 'Watercolour: soft washes, uneven pigment edges, paper grain, light pastel palette, no black lines.' },
  isometric: { kind: 'image', name: 'Isometric', guide: 'Isometric 2:1 projection (26.57 degrees), light from the top left: top face lightest, left mid, right darkest.' },
  ink: { kind: 'image', name: 'Tranh mực', guide: 'Ink drawing: black brush lines of varied weight on white, hatching for shadow, no grey fills.' },
  painted: { kind: 'image', name: 'Vẽ tay chi tiết', guide: 'Detailed digital painting, visible brush strokes, soft light, rich but controlled palette.' }
};
const STYLE_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

/** Cặp loại × style đã chạy thật qua bộ asset chuẩn. Chỉ thêm khi có kết quả đo. */
const PROVEN = new Set(['prop+lowpoly', 'weapon+lowpoly', 'furniture+lowpoly', 'prop+toon', 'weapon+toon', 'prop+voxel', 'modular+pbr', 'texture+pixel', 'sprite+pixel', 'ui+flat', 'prop+handpainted', 'furniture+handpainted', 'prop+clay', 'prop+ps1', 'furniture+ps1', 'item+lowpoly', 'character+lowpoly', 'creature+lowpoly', 'vfx+pixel', 'icon+cartoon', 'tileset+pixel',
  'nature+lowpoly', 'vehicle+lowpoly', 'building+lowpoly', 'terrain+lowpoly',
  'illustration+anime', 'illustration+watercolor', 'icon+isometric', 'tileset+isometric', 'illustration+ink', 'illustration+painted']);

function typeOf(id, kind) { const t = Object.hasOwn(TYPES, id) ? TYPES[id] : null; return t && (!kind || t.kind === kind) ? { id, ...t } : { id: kind === 'image' ? 'icon' : 'prop', ...TYPES[kind === 'image' ? 'icon' : 'prop'] }; }
/** custom: style do người dùng tạo (từ ảnh mẫu), cùng dạng với STYLES. */
function styleOf(id, kind, custom = {}) {
  const s = Object.hasOwn(STYLES, id) ? STYLES[id] : Object.hasOwn(custom, id) ? custom[id] : null, def = kind === 'image' ? 'flat' : 'lowpoly';
  return s && (!kind || s.kind === kind) ? { id, ...s } : { id: def, ...STYLES[def] };
}

/** Chấm bằng mã. `report` = kết quả op_check của Blender. Trả [{level:'error'|'warn', code, part?, text}]. */
function judgeModel(doc, report, style = styleOf(doc.style, 'model')) {
  const out = [], T = typeOf(doc.type, 'model'), rules = T.rules, add = (level, code, text, part) => out.push({ level, code, text, ...(part ? { part } : {}) });
  const vis = report.parts.filter(p => !doc.parts.find(x => x.id === p.id)?.hidden);
  if (!vis.some(p => p.tris)) { add('error', 'empty', 'Model chưa có hình nào.'); return out; }
  for (const p of report.parts) {
    const src = doc.parts.find(x => x.id === p.id);
    if (p.broken) add('error', 'broken', `Bước ${p.broken.mod ? `"${p.broken.mod}"` : 'hình gốc'} bị lỗi: ${p.broken.error}`, p.id);
    if (src?.hidden) continue;
    if (p.nonManifold) add('error', 'non_manifold', `${p.nonManifold} cạnh dùng chung cho hơn hai mặt.`, p.id);
    if (p.inverted) add('error', 'inverted', 'Các mặt quay vào trong (model sẽ trông rỗng hoặc tối trong game).', p.id);
    if (p.boundary && !rules.open && src.src.kind !== 'plane') add('warn', 'open', `Lưới hở ${p.boundary} cạnh: nhìn từ phía sau sẽ xuyên thấu.`, p.id);
    if (p.zeroArea) add('warn', 'zero_area', `${p.zeroArea} mặt không có diện tích.`, p.id);
    const mat = doc.materials[src.material];
    if (mat?.texture && !p.uv) add('error', 'no_uv', 'Có texture nhưng chưa trải UV (thêm thao tác uv).', p.id);
  }
  if (report.tris > doc.budget) add(report.tris > doc.budget * 1.5 ? 'error' : 'warn', 'budget', `${report.tris} tam giác, vượt giới hạn ${doc.budget}.`);
  if (report.groups.length > 1) { const small = report.groups.slice().sort((a, b) => a.length - b.length)[0]; add('warn', 'floating', `Có ${report.groups.length} cụm rời nhau: ${small.slice(0, 4).join(', ')} không chạm phần còn lại.`, small[0]); }
  const [sx, sy, sz] = report.size, big = Math.max(sx, sy, sz);
  if (big > 60 && !['terrain', 'building'].includes(doc.type)) add('warn', 'size', `Dài ${big.toFixed(1)} m, có thể sai đơn vị (1 = 1 mét).`);
  if (big < 0.02) add('warn', 'size', `Chỉ dài ${(big * 100).toFixed(1)} cm, có thể sai đơn vị.`);
  if (rules.ground && Math.abs(report.min[2]) > Math.max(0.06, sz * 0.04)) add('warn', 'ground', `Đáy nằm ở z = ${report.min[2].toFixed(2)} m, nên đặt ở mặt đất (z = 0).`);
  if (rules.snap) for (const i of [0, 1]) { const size = report.size[i], k = size / rules.snap; if (size > rules.snap * 0.75 && Math.abs(k - Math.round(k)) * rules.snap > 0.002) add('error', 'snap', `Cạnh ${'xy'[i]} dài ${size.toFixed(3)} m, không phải bội số của ${rules.snap} m nên ghép sẽ hở.`); }
  if (rules.snap && report.mate) report.mate.forEach((m, i) => {
    const axis = 'XY'[i];
    if (report.size[i] <= rules.snap * 0.75) return;   // chiều dày của tường
    if (!m.a || !m.b) add('error', 'mate', `Mép ${axis} không có mặt phẳng nằm đúng trên đường lưới nên ghép cạnh nhau sẽ hở. Đừng bo hoặc làm nhiễu mép ghép.`);
    else if (m.same < 0.97 && m.same > 0.6) add('warn', 'mate_profile', `Hai mép ${axis} gần giống nhưng không trùng nhau (${Math.round(m.same * 100)}%), ghép liền sẽ lộ bậc.`);
  });
  if (rules.rig && !doc.rig) add('warn', 'rig', 'Nhân vật chưa có xương.');
  if (doc.rig) {
    const by = new Map(doc.parts.map(p => [p.id, p])), tied = p => { for (let q = p; q; q = by.get(q.parent)) if (q.bone) return true; return false; };
    const loose = doc.parts.filter(p => !p.hidden && !tied(p));
    if (loose.length) add(doc.clips.some(c => c.tracks.some(t => t.bone)) ? 'error' : 'warn', 'unbound', `${loose.length} bộ phận chưa gắn xương nên sẽ đứng yên khi nhân vật cử động: ${loose.slice(0, 6).map(p => p.name).join(', ')}.`, loose[0].id);
  }
  for (const c of doc.clips) for (const i of checkMotion(doc, c).issues) add(i.code === 'rest' ? 'warn' : 'error', `clip_${i.code}`, `Động tác "${c.name}": ${i.text}`);
  const L = style.limits || {};
  if (L.maxTris && report.tris > L.maxTris) add('warn', 'style_tris', `Style ${style.name} nên dưới ${L.maxTris} tam giác.`);
  for (const p of doc.parts) {
    if (p.hidden) continue;
    if (L.only && !L.only.includes(p.src.kind)) add('warn', 'style_shape', `Style ${style.name} không dùng hình "${p.src.kind}".`, p.id);
    if (L.maxSides && Math.max(p.src.sides || 0, p.src.segments || 0) > L.maxSides && p.src.kind !== 'torus') add('warn', 'style_sides', `${Math.max(p.src.sides || 0, p.src.segments || 0)} cạnh là quá mịn cho style ${style.name}.`, p.id);
    if (L.smooth === false && p.mods.some(m => m.type === 'smooth' && !m.off)) add('warn', 'style_smooth', `Style ${style.name} dùng mặt phẳng, không tô bóng mịn.`, p.id);
  }
  return out;
}

/** Bảng gửi cho giao diện. */
function uiCatalog(custom = {}) {
  const t = Object.entries(TYPES).map(([id, v]) => ({ id, kind: v.kind, name: v.name, hint: v.hint, budget: v.budget, size: v.size }));
  const s = Object.entries({ ...STYLES, ...custom }).map(([id, v]) => ({ id, kind: v.kind, name: v.name, look: v.look || null, pixel: !!v.pixel, custom: !Object.hasOwn(STYLES, id), palette: Array.isArray(v.colors) ? v.colors : [] }));
  return { types: t, styles: s, proven: [...PROVEN], motions: motionList(), rigs: rigList() };
}

module.exports = { TYPES, STYLES, STYLE_RE, PROVEN, typeOf, styleOf, judgeModel, uiCatalog };
