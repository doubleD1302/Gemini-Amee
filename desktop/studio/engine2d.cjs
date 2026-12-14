'use strict';
const { cutKey } = require('./anim.cjs');
const I = require('./images.cjs');
const { slug } = require('./document.cjs');
const file = (name, data) => ({
  name,
  data: Buffer.from(typeof data === 'string' ? data : JSON.stringify(data, null, 2)),
});
function actions(d) {
  const seen = new Set();
  return (d.tags.length ? d.tags : [{ name: 'default', from: 0, to: d.frames.length - 1, loop: true }]).map((t) => {
    let id = slug(t.name);
    for (let n = 2; seen.has(id); n++) id = slug(t.name) + '-' + n;
    seen.add(id);
    return { ...t, id };
  });
}
function godot(base, frames, tags) {
  const lines = [
    '[gd_resource type="SpriteFrames" load_steps=' + (frames.length + 2) + ' format=3]',
    '[ext_resource type="Texture2D" path="' + base + '.png" id="1_sheet"]',
  ];
  frames.forEach(({ x, y, w, h }, i) =>
    lines.push(
      '[sub_resource type="AtlasTexture" id="AtlasTexture_' + i + '"]',
      'atlas = ExtResource("1_sheet")',
      'region = Rect2(' + [x, y, w, h] + ')',
    ),
  );
  const anim = tags.map((t) => {
    const list = frames
      .slice(t.from, t.to + 1)
      .map((f, i) => '{"duration": ' + f.ms + '.0, "texture": SubResource("AtlasTexture_' + (t.from + i) + '")}');
    return '{"frames": [' + list.join(',\n') + '], "loop": ' + t.loop + ', "name": &"' + t.id + '", "speed": 1000.0}';
  });
  lines.push('[resource]', 'animations = [' + anim.join(',\n') + ']', '');
  return file(base + '.tres', lines.join('\n'));
}
function paper(base, s) {
  const frames = s.frames.map(({ x, y, w, h }, i) => ({
    filename: base + '_' + String(i).padStart(3, '0') + '.png',
    frame: { x, y, w, h },
    rotated: false,
    trimmed: false,
    spriteSourceSize: { x: 0, y: 0, w, h },
    sourceSize: { w, h },
    pivot: { x: 0.5, y: 0.5 },
  }));
  return file(base + '.paper2dsprites', {
    frames,
    meta: {
      app: 'Amee',
      version: '1.0',
      image: base + '.png',
      format: 'RGBA8888',
      size: { w: s.img.w, h: s.img.h },
      scale: '1',
    },
  });
}

// Keep joint pivots independent of the artwork. Bone and image nodes have
// separate paths so z ordering does not depend on the hierarchy.
function rig(d, base, io, masked) {
  const files = [],
    refs = new Map(),
    tags = actions(d);
  const layers = d.layers.map((l, i) => {
    const textures = d.frames.map((f) => {
      const blob = f.cels[l.id];
      if (!blob) return null;
      const key = blob + ':' + (l.mask || '');
      if (!refs.has(key)) {
        const id = 'tex_' + refs.size,
          name = base + '_' + id + '.png';
        refs.set(key, { name, id });
        files.push({ name, data: I.encodePng(masked(io.get(blob), l, io)) });
      }
      return refs.get(key);
    });
    return {
      id: l.id,
      name: l.name,
      index: i,
      joint: l.joint || { x: 0, y: 0, parent: null, keys: [] },
      visible: !l.hidden && !l.groupHidden,
      opacity: l.opacity,
      blend: l.blend,
      textures,
    };
  });
  const nodes = [],
    paths = new Map(),
    byId = new Map(layers.map((l) => [l.id, l]));
  const vec = (x, y) => 'Vector2(' + x + ', ' + y + ')';
  const tex = (t) => (t ? 'ExtResource("' + t.id + '")' : 'null');
  const position = (l, k) => {
    const p = byId.get(l.joint.parent)?.joint;
    return vec(l.joint.x + k.dx - (p?.x || 0), l.joint.y + k.dy - (p?.y || 0));
  };
  function visit(l) {
    if (paths.has(l.id)) return paths.get(l.id);
    const j = l.joint,
      parent = j.parent ? visit(byId.get(j.parent)) : '.',
      name = 'Joint_' + l.id;
    const path = parent === '.' ? name : parent + '/' + name;
    paths.set(l.id, path);
    const k = cutKey(d, j, d.frames[0].id);
    nodes.push(
      '[node name="' + name + '" type="Node2D" parent="' + parent + '"]',
      'position = ' + position(l, k),
      'rotation = ' + (k.angle * Math.PI) / 180,
      '[node name="Art" type="Sprite2D" parent="' + path + '"]',
      'centered = false',
      'position = ' + vec(-j.x, -j.y),
      'texture = ' + tex(l.textures[0]),
      'visible = ' + l.visible,
      'z_index = ' + l.index,
      'modulate = Color(1, 1, 1, ' + l.opacity + ')',
    );
    return path;
  }
  layers.forEach(visit);
  const lines = ['[gd_scene format=3]'];
  for (const { id, name } of refs.values())
    lines.push('[ext_resource type="Texture2D" path="' + name + '" id="' + id + '"]');
  const library = [];
  tags.forEach((t, n) => {
    const frames = d.frames.slice(t.from, t.to + 1);
    let ms = 0,
      count = 0;
    const times = frames.map((f) => {
      const time = ms / 1000;
      ms += f.ms;
      return time;
    });
    const id = 'Animation_' + n;
    library.push('&"' + t.id + '": SubResource("' + id + '")');
    lines.push(
      '[sub_resource type="Animation" id="' + id + '"]',
      'resource_name = "' + t.id + '"',
      'length = ' + ms / 1000,
      'loop_mode = ' + Number(t.loop),
    );
    function track(path, values) {
      const a = 'tracks/' + count++ + '/';
      lines.push(
        a + 'type = "value"',
        a + 'path = NodePath("' + path + '")',
        a + 'interp = 0',
        a +
          'keys = {"times": PackedFloat32Array(' +
          times +
          '), "transitions": PackedFloat32Array(' +
          times.map(() => 1) +
          '), "update": 1, "values": [' +
          values +
          ']}',
      );
    }
    for (const l of layers) {
      const path = paths.get(l.id),
        keys = frames.map((f) => cutKey(d, l.joint, f.id));
      track(
        path + ':position',
        keys.map((k) => position(l, k)),
      );
      track(
        path + ':rotation',
        keys.map((k) => (k.angle * Math.PI) / 180),
      );
      track(path + '/Art:texture', l.textures.slice(t.from, t.to + 1).map(tex));
    }
  });
  lines.push(
    '[sub_resource type="AnimationLibrary" id="AnimationLibrary_main"]',
    '_data = {' + library.join(',') + '}',
    '[node name="Rig" type="Node2D"]',
    'texture_filter = ' + (d.pixel ? 1 : 2),
    ...nodes,
    '[node name="Player" type="AnimationPlayer" parent="."]',
    'libraries = {&"": SubResource("AnimationLibrary_main")}',
    'autoplay = "' + tags[0].id + '"',
    '',
  );
  const manifest = {
    version: 1,
    width: d.w,
    height: d.h,
    animations: tags,
    game: d.game,
    frames: d.frames.map(({ cels, ...f }) => f),
    layers: layers.map((l) => ({ ...l, textures: l.textures.map((t) => t?.name || null) })),
  };
  return [file(base + '.tscn', lines.join('\n')), file(base + '.rig.json', manifest), ...files];
}
module.exports = { actions, godot, paper, rig };
