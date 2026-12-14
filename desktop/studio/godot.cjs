'use strict';
/**
 * Cho Godot thật nhập thử tệp xuất ra: mở được không, bao nhiêu tam giác, cỡ bao nhiêu mét, có những động tác nào. Chạy ngầm trong
 * một dự án tạm, không đụng dự án của người dùng. Máy không có Godot thì bỏ qua.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { blenderEnv } = require('./blender.cjs');

const win = process.platform === 'win32';
function findGodot(env = process.env) {
  const ok = p => { try { return fs.statSync(p).isFile(); } catch { return false; } };
  if (env.GPS_GODOT_EXE && ok(env.GPS_GODOT_EXE)) return env.GPS_GODOT_EXE;
  for (const d of String(env.PATH || env.Path || '').split(path.delimiter)) for (const n of win ? ['godot.exe', 'godot4.exe'] : ['godot', 'godot4']) { const p = d && path.isAbsolute(d) ? path.join(d, n) : ''; if (p && ok(p)) return p; }
  return '';
}

const SCRIPT = `extends SceneTree
func walk(n, o):
	if n is MeshInstance3D and n.mesh:
		o.meshes += 1
		o.ranges.append([n.name, n.visibility_range_begin, n.visibility_range_end])
		var t = Transform3D()
		var p = n
		while p is Node3D:
			t = p.transform * t
			p = p.get_parent()
		for s in n.mesh.get_surface_count():
			var a = n.mesh.surface_get_arrays(s)
			# Đo từng đỉnh: hộp bao của lưới xoay nghiêng to hơn kích thước thật.
			for v in a[Mesh.ARRAY_VERTEX]:
				var w = t * v
				o.box = AABB(w, Vector3.ZERO) if o.box == null else o.box.expand(w)
			o.tris += (a[Mesh.ARRAY_INDEX].size() if a[Mesh.ARRAY_INDEX] else a[Mesh.ARRAY_VERTEX].size()) / 3
			var m = n.get_active_material(s)
			if m == null: o.bare += 1
			if m is BaseMaterial3D:
				# Màu trung bình (chưa nhân ảnh phủ) để biết màu có bị rơi lúc xuất không.
				var sum = Vector3.ZERO
				var base = m.albedo_color.srgb_to_linear()
				var cs = a[Mesh.ARRAY_COLOR] if m.vertex_color_use_as_albedo else null
				var ix = a[Mesh.ARRAY_INDEX] if a[Mesh.ARRAY_INDEX] else range(a[Mesh.ARRAY_VERTEX].size())
				for i in ix:
					sum += Vector3(cs[i].r, cs[i].g, cs[i].b) if cs else Vector3.ONE
				sum /= max(1, ix.size())
				o.tints[String(n.name)] = [sum.x * base.r, sum.y * base.g, sum.z * base.b, 1 if m.albedo_texture else 0]
	if n is Skeleton3D: o.bones += n.get_bone_count()
	if n is AnimationPlayer:
		for k in n.get_animation_list():
			var an = n.get_animation(k)
			o.clips.append({"name": k, "length": an.length, "tracks": an.get_track_count()})
	for c in n.get_children(): walk(c, o)
func find(n, kind, o):
	if n.is_class(kind): o.append(n)
	for c in n.get_children(): find(c, kind, o)
func world(n):
	var t = Transform3D()
	while n is Node3D:
		t = n.transform * t
		n = n.get_parent()
	return t
func play(n, o):
	# Phát từng động tác, ghi vị trí xương và nút ở vài thời điểm để so với Studio.
	var pl = []
	var sk = []
	var nodes = []
	find(n, "AnimationPlayer", pl)
	find(n, "Skeleton3D", sk)
	find(n, "Node3D", nodes)
	var joints = []
	find(n, "Node2D", joints)
	if pl.is_empty(): return
	o.poses = {}
	for k in pl[0].get_animation_list():
		var an = pl[0].get_animation(k)
		var list = []
		pl[0].speed_scale = 0.0
		pl[0].play(k)
		for q in [0.0, 0.25, 0.5, 0.8]:
			pl[0].seek(an.length * q, true)
			await process_frame
			var bones = {}
			for s in sk:
				for i in s.get_bone_count():
					var p = (world(s) * s.get_bone_global_pose(i)).origin
					bones[s.get_bone_name(i)] = [p.x, p.y, p.z]
			var at = {}
			for x in nodes:
				var p = world(x).origin
				at[String(x.name)] = [p.x, p.y, p.z]
			for j in joints:
				if String(j.name).begins_with("Joint_"):
					at[String(j.name)] = [j.global_position.x, j.global_position.y]
			list.append({"q": q, "bones": bones, "nodes": at})
		o.poses[k] = list
func _initialize():
	var out = []
	for f in OS.get_cmdline_user_args():
		var o = {"file": f, "ranges": [], "ok": false, "meshes": 0, "tris": 0, "bare": 0, "bones": 0, "clips": [], "tints": {}, "box": null}
		var r = load("res://" + f)
		if r is PackedScene:
			var n = r.instantiate()
			if n:
				o.ok = true
				# Đo sau khi vào cảnh: bộ phận gắn xương chỉ về đúng chỗ khi bộ xương đã cập nhật.
				root.add_child(n)
				await process_frame
				walk(n, o)
				var side = "res://" + f.get_basename() + ".events.json"
				if FileAccess.file_exists(side):
					o.events = []
					var payload = JSON.parse_string(FileAccess.get_file_as_string(side))
					for e in payload.events:
						for clip in o.clips:
							if (clip.name == e.clip or clip.name == e.clip.trim_suffix("-loop")) and e.seconds >= 0 and e.seconds <= clip.length + 0.001:
								o.events.append(e)
								break
				await play(n, o)
				n.free()
		elif r is SpriteFrames:
			for clip in r.get_animation_names():
				var count = r.get_frame_count(clip)
				var duration = 0.0
				for idx in count:
					duration += r.get_frame_duration(clip,idx) / r.get_animation_speed(clip)
					var tex = r.get_frame_texture(clip,idx)
					if tex is AtlasTexture and tex.atlas:
						o.size = [tex.get_width(),tex.get_height()]
						o.ok = true
					else:
						o.ok = false
						break
				o.clips.append({"name":clip,"count":count,"length":duration})
		elif r is Texture2D:
			o.ok = true
			o.size = [r.get_width(), r.get_height()]
		if o.box != null: o.size = [o.box.size.x, o.box.size.y, o.box.size.z]
		o.erase("box")
		out.append(o)
	print("@@" + JSON.stringify(out))
	quit()
`;
const run = (exe, args, timeout) => new Promise((resolve, reject) => execFile(exe, args, { timeout, windowsHide: true, maxBuffer: 8e6, env: { ...blenderEnv(), ...(win ? { APPDATA: process.env.APPDATA, LOCALAPPDATA: process.env.LOCALAPPDATA, USERPROFILE: process.env.USERPROFILE } : { HOME: process.env.HOME }) } }, (err, out, er) => (err && !String(out).includes('@@') && args.includes('--script') ? reject(new Error(err.killed ? 'Godot chạy quá lâu.' : `Godot báo lỗi: ${String(er || err.message).trim().split('\n').pop().slice(0, 200)}`)) : resolve(`${out}\n${er}`))));

/** files: [{name, data}], tên đã sạch. Trả [{file, ok, meshes, tris, bones, size:[x, y (lên), z], clips}]. */
async function checkInGodot(exe, files, dir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'project.godot'), 'config_version=5\n[application]\nconfig/name="Amee"\n');
  fs.writeFileSync(path.join(dir, 'kiem.gd'), SCRIPT);
  const scene = files.some(f => /\.(tscn|tres)$/.test(f.name));
  const names = files.map((f, i) => {
    const model = f.name.endsWith('.events.json') ? files.findIndex(m => m.name === f.name.slice(0, -12) + '.glb' || m.name === f.name.slice(0, -12) + '.fbx') : -1;
    const n = `${scene ? '' : (model < 0 ? i : model) + '_'}${f.name.replace(/[^\w.-]/g, '_')}`; fs.writeFileSync(path.join(dir, n), f.data); return n; });
  const log = await run(exe, ['--headless', '--path', dir, '--import'], 120_000);
  const out = await run(exe, ['--headless', '--path', dir, '--script', 'res://kiem.gd', '--', ...names.filter(n => /\.(glb|gltf|fbx|obj|png|tscn|tres)$/i.test(n))], 60_000);
  const line = out.split('\n').find(l => l.startsWith('@@'));
  if (!line) throw new Error('Godot không trả kết quả.');
  const bad = (log.match(/^(SCRIPT )?ERROR:.*$/gm) || []).filter(l => names.some(n => l.includes(n)));
  return JSON.parse(line.slice(2)).map(r => ({ ...r, file: files[names.indexOf(r.file)]?.name || r.file, errors: bad.filter(l => l.includes(r.file)).map(l => l.slice(0, 200)) }));
}
module.exports = { findGodot, checkInGodot };
