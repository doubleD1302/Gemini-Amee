"""Blender chạy ngầm cho Amee Studio: nhận từng dòng JSON qua stdin, trả dòng '@@{...}' qua stdout.

Chỉ dựng hình từ dữ liệu đã được schema.cjs kiểm tra (không chạy mã Python nhận từ ngoài). Lưới của từng bộ phận được nhớ
theo nội dung (src + mods), nên sửa một bộ phận chỉ tính lại bộ phận đó.
"""
import base64
import hashlib
import itertools
import json
import math
import os
import shutil
import sys
import tempfile
import time
from collections import OrderedDict

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector, noise

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
BLOBS = ARGS[0] if ARGS else ''
OUT = sys.stdout
AX = {'x': 0, 'y': 1, 'z': 2}
CACHE = OrderedDict()   # key -> {'mesh', 'broken', 'stats'}
CACHE_MAX = 600
SKINS = OrderedDict()   # trọng số da
FACE_MAX = 1_500_000


def say(obj):
    OUT.write('@@' + json.dumps(obj) + '\n')
    OUT.flush()


class Broken(Exception):
    pass


# ---------------------------------------------------------------- tiện ích
def rgb(hexs):
    return tuple(int(hexs[i:i + 2], 16) / 255 for i in (1, 3, 5))


def lin(c):
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def trs(t, r, s):
    return Matrix.LocRotScale(Vector(t), Euler([math.radians(a) for a in r], 'XYZ'), Vector(s))


def col_layer(bm):
    lay = bm.loops.layers.float_color.get('Col')
    if lay is None:
        lay = bm.loops.layers.float_color.new('Col')
        for f in bm.faces:
            for lp in f.loops:
                lp[lay] = (1, 1, 1, 1)
    return lay


def paint_faces(bm, faces, color):
    lay = col_layer(bm)
    c = (*lin(rgb(color)), 1.0)
    for f in faces:
        for lp in f.loops:
            lp[lay] = c


def temp_object(bm):
    me = bpy.data.meshes.new('tmp')
    bm.to_mesh(me)
    ob = bpy.data.objects.new('tmp', me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def only(ob):
    """Chỉ chọn một vật. Phải cập nhật trước: danh sách của view layer còn giữ chỗ trống (None) của vật vừa xoá."""
    vl = bpy.context.view_layer
    vl.update()
    for o in vl.objects:
        if o:
            o.select_set(False)
    ob.select_set(True)
    vl.objects.active = ob


def drop(ob):
    data = ob.data
    bpy.data.objects.remove(ob, do_unlink=True)
    if data and data.users == 0:
        (bpy.data.meshes if isinstance(data, bpy.types.Mesh) else bpy.data.curves).remove(data)


def via_modifier(bm, kind, **props):
    """Chạy một modifier của Blender trên bmesh rồi nạp kết quả lại vào bmesh."""
    ob = temp_object(bm)
    try:
        m = ob.modifiers.new('m', kind)
        for k, v in props.items():
            setattr(m, k, v)
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
        bm.clear()
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
    finally:
        drop(ob)


def lookup(bm):
    for seq in (bm.verts, bm.edges, bm.faces):
        seq.ensure_lookup_table()
        seq.index_update()


def extent(bm, ax):
    vals = [v.co[ax] for v in bm.verts]
    return (min(vals), max(vals)) if vals else (0, 0)


# ---------------------------------------------------------------- hình gốc
def src_box(bm, s):
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Diagonal((*s['size'], 1)))


def src_cylinder(bm, s):
    top = s['r_top'] if s.get('r_top') is not None else s['r']
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=s['sides'], radius1=s['r'], radius2=top, depth=s['h'])
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-6)


def src_sphere(bm, s):
    bmesh.ops.create_uvsphere(bm, u_segments=s['segments'], v_segments=s['rings'], radius=s['r'])


def src_ico(bm, s):
    bmesh.ops.create_icosphere(bm, subdivisions=s['detail'], radius=s['r'])


def grid_faces(bm, rings, close_u, close_v):
    """Nối các vòng điểm thành mặt; vòng chỉ có một điểm là đầu nhọn."""
    nr = len(rings)
    for i in range(nr if close_v else nr - 1):
        a, b = rings[i], rings[(i + 1) % nr]
        n = max(len(a), len(b))
        for j in range(n if close_u else n - 1):
            k = (j + 1) % n
            uniq = []
            for v in (a[j % len(a)], a[k % len(a)], b[k % len(b)], b[j % len(b)]):
                if v not in uniq:
                    uniq.append(v)
            if len(uniq) >= 3:
                try:
                    bm.faces.new(uniq)
                except ValueError:
                    pass


def src_torus(bm, s):
    rings = []
    for i in range(s['segments']):
        a = 2 * math.pi * i / s['segments']
        ring = []
        for j in range(s['sides']):
            b = 2 * math.pi * j / s['sides']
            d = s['r'] + s['tube'] * math.cos(b)
            ring.append(bm.verts.new((d * math.cos(a), d * math.sin(a), s['tube'] * math.sin(b))))
        rings.append(ring)
    grid_faces(bm, rings, True, True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])


def src_plane(bm, s):
    n = s['cuts'] + 1
    vs = [[bm.verts.new(((x / n - .5) * s['size'][0], (y / n - .5) * s['size'][1], 0)) for x in range(n + 1)] for y in range(n + 1)]
    for y in range(n):
        for x in range(n):
            bm.faces.new((vs[y][x], vs[y][x + 1], vs[y + 1][x + 1], vs[y + 1][x]))


def src_lathe(bm, s):
    rings, n = [], s['sides']
    for r, z in s['profile']:
        r = abs(r)
        rings.append([bm.verts.new((0, 0, z))] if r < 1e-6 else [bm.verts.new((r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n), z)) for k in range(n)])
    grid_faces(bm, rings, True, False)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])


def src_extrude(bm, s):
    pts = [p for i, p in enumerate(s['shape']) if i == 0 or p != s['shape'][i - 1]]
    if len(pts) > 1 and pts[0] == pts[-1]:
        pts = pts[:-1]
    n = len(pts)
    if n < 3:
        raise Broken('đường viền cần ít nhất 3 điểm khác nhau')
    d = s['depth'] / 2
    a = [bm.verts.new((x, -d, z)) for x, z in pts]
    b = [bm.verts.new((x, d, z)) for x, z in pts]
    caps = [bm.faces.new(a), bm.faces.new(list(reversed(b)))]
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((a[j], a[i], b[i], b[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    # Đường viền lõm: chia mặt nắp thành tam giác để mọi engine tô đúng.
    turn = []
    for i in range(n):
        p, q, r = pts[i], pts[(i + 1) % n], pts[(i + 2) % n]
        turn.append((q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]))
    if min(turn) < -1e-9 and max(turn) > 1e-9:
        bmesh.ops.triangulate(bm, faces=caps, ngon_method='BEAUTY')


def src_tube(bm, s):
    path = [Vector(p) for p in s['path']]
    closed, n = s['closed'], len(path)
    radii = s.get('radii') or [s['r']] * n
    if any((path[(i + 1) % n] - path[i]).length < 1e-6 for i in range(n if closed else n - 1)):
        raise Broken('đường dẫn có hai điểm liền nhau trùng nhau')
    up, rings = None, []
    for i, p in enumerate(path):
        tan = Vector()
        if i or closed:
            tan += (p - path[i - 1]).normalized()
        if i < n - 1 or closed:
            tan += (path[(i + 1) % n] - p).normalized()
        if tan.length < 1e-6:
            tan = p - path[i - 1]
        tan.normalize()
        if up is None:
            up = Vector((0, 0, 1)) if abs(tan.z) < .9 else Vector((0, 1, 0))
        side = tan.cross(up)
        if side.length < 1e-6:
            side = tan.orthogonal()
        side.normalize()
        up = side.cross(tan).normalized()
        r = radii[i]
        rings.append([bm.verts.new(p)] if r <= 1e-6 else [bm.verts.new(p + side * (r * math.cos(2 * math.pi * k / s['sides'])) + up * (r * math.sin(2 * math.pi * k / s['sides']))) for k in range(s['sides'])])
    grid_faces(bm, rings, True, closed)
    if not closed:
        for ring in (rings[0], rings[-1]):
            if len(ring) > 2:
                bm.faces.new(ring)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])


def src_text(bm, s):
    cu = bpy.data.curves.new('txt', 'FONT')
    cu.body, cu.size, cu.extrude = s['text'], s['size'], s['depth'] / 2
    cu.align_x, cu.align_y, cu.resolution_u = 'CENTER', 'CENTER', 4
    ob = bpy.data.objects.new('txt', cu)
    bpy.context.scene.collection.objects.link(ob)
    try:
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
    finally:
        drop(ob)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bmesh.ops.transform(bm, matrix=Matrix.Rotation(math.pi / 2, 4, 'X'), verts=bm.verts[:])


CUBE = [((1, 0, 0), ((1, 0, 0), (1, 1, 0), (1, 1, 1), (1, 0, 1))), ((-1, 0, 0), ((0, 1, 0), (0, 0, 0), (0, 0, 1), (0, 1, 1))),
        ((0, 1, 0), ((1, 1, 0), (0, 1, 0), (0, 1, 1), (1, 1, 1))), ((0, -1, 0), ((0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1))),
        ((0, 0, 1), ((0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1))), ((0, 0, -1), ((0, 1, 0), (1, 1, 0), (1, 0, 0), (0, 0, 0)))]


def src_voxels(bm, s):
    cells = {tuple(c[:3]): (c[3] if len(c) > 3 else None) for c in s['cells']}
    verts, groups, k = {}, {}, s['size']
    for c, color in cells.items():
        for d, quad in CUBE:
            if (c[0] + d[0], c[1] + d[1], c[2] + d[2]) in cells:
                continue
            vs = []
            for q in quad:
                p = (c[0] + q[0], c[1] + q[1], c[2] + q[2])
                if p not in verts:
                    verts[p] = bm.verts.new((p[0] * k, p[1] * k, p[2] * k))
                vs.append(verts[p])
            groups.setdefault(color, []).append(bm.faces.new(vs))
    # Hai ô chỉ chạm nhau ở cạnh tạo ra cạnh có 4 mặt: tách ra để lưới vẫn kín và đúng.
    bad = [e for e in bm.edges if len(e.link_faces) > 2]
    for color, fs in groups.items():
        if color:
            paint_faces(bm, fs, color)
    if bad:
        bmesh.ops.split_edges(bm, edges=bad)


def src_mesh(bm, s):
    with open(os.path.join(BLOBS, s['blob']), encoding='utf8') as fh:
        d = json.load(fh)
    vs = [bm.verts.new(d['v'][i:i + 3]) for i in range(0, len(d['v']), 3)]
    fs = []
    for f in d['f']:
        try:
            fs.append(bm.faces.new([vs[i] for i in f]))
        except (ValueError, IndexError):
            fs.append(None)
    if d.get('c'):
        lay = col_layer(bm)
        for f, cols in zip(fs, d['c']):
            if f:
                for lp, c in zip(f.loops, cols):
                    lp[lay] = (*c[:3], 1)
    if d.get('uv'):
        lay = bm.loops.layers.uv.new('UVMap')
        for f, uvs in zip(fs, d['uv']):
            if f:
                for lp, u in zip(f.loops, uvs):
                    lp[lay].uv = u
    for f, sm in zip(fs, d.get('s') or []):
        if f:
            f.smooth = bool(sm)
    for a, b in d.get('sharp') or []:
        e = bm.edges.get((vs[a], vs[b]))
        if e:
            e.smooth = False


SRC = {k[4:]: v for k, v in list(globals().items()) if k.startswith('src_')}


def build_source(bm, src):
    SRC[src['kind']](bm, src)
    if not bm.faces:
        raise Broken('hình gốc không tạo ra mặt nào')


# ---------------------------------------------------------------- thao tác
def slices(bm, ax, n):
    lo, hi = extent(bm, ax)
    if hi - lo < 1e-6:
        raise Broken('bộ phận không có chiều dài theo trục này')
    no = Vector((0, 0, 0))
    no[ax] = 1
    if len({round(v.co[ax], 5) for v in bm.verts}) < n + 1:
        for i in range(1, n):
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=no * (lo + (hi - lo) * i / n), plane_no=no, dist=1e-6)
    return lo, hi


def mod_hollow(bm, m, ctx):
    if m['open'] != 'none':
        up, ax = m['open'][0] == '+', AX[m['open'][1]]
        lo, hi = extent(bm, ax)
        edge, tol = (hi if up else lo), max(1e-6, (hi - lo) * .05)
        bm.normal_update()
        hit = [f for f in bm.faces if f.normal[ax] * (1 if up else -1) > .9 and abs(f.calc_center_median()[ax] - edge) < tol]
        if not hit:
            raise Broken(f'không có mặt phẳng nào ở phía {m["open"]} để mở')
        bmesh.ops.delete(bm, geom=hit, context='FACES')
    via_modifier(bm, 'SOLIDIFY', thickness=m['thickness'], offset=-1, use_even_offset=True, use_rim=True)


def mod_bevel(bm, m, ctx):
    lim = math.radians(m['angle'])
    es = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > lim]
    if es:
        bmesh.ops.bevel(bm, geom=es + list({v for e in es for v in e.verts}), offset=m['width'], offset_type='OFFSET', segments=m['segments'], profile=.5, affect='EDGES', clamp_overlap=True)


def mod_subdiv(bm, m, ctx):
    if len(bm.faces) * 4 ** m['levels'] > FACE_MAX:
        raise Broken('lưới sẽ quá lớn, hãy giảm cấp')
    via_modifier(bm, 'SUBSURF', levels=m['levels'], subdivision_type='SIMPLE' if m['simple'] else 'CATMULL_CLARK')


def mod_smooth(bm, m, ctx):
    lim = math.radians(m['angle'])
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        e.smooth = len(e.link_faces) == 2 and e.calc_face_angle(0) <= lim


def mod_mirror(bm, m, ctx):
    ax = AX[m['axis']]
    via_modifier(bm, 'MIRROR', use_axis=[i == ax for i in range(3)], use_clip=True, use_mirror_merge=m['merge'] > 0, merge_threshold=max(1e-6, m['merge']))


def copies(bm, mats):
    base = bm.verts[:] + bm.edges[:] + bm.faces[:]
    if len(bm.faces) * (len(mats) + 1) > FACE_MAX:
        raise Broken('lưới sẽ quá lớn, hãy giảm số lượng')
    for mt in mats:
        g = bmesh.ops.duplicate(bm, geom=base)['geom']
        bmesh.ops.transform(bm, matrix=mt, verts=[x for x in g if isinstance(x, bmesh.types.BMVert)])


def mod_array(bm, m, ctx):
    copies(bm, [Matrix.Translation(Vector(m['offset']) * i) for i in range(1, m['count'])])


def mod_radial(bm, m, ctx):
    bmesh.ops.translate(bm, vec=Vector(m['shift']), verts=bm.verts[:])
    full = abs(abs(m['angle']) - 360) < 1e-6
    step = math.radians(m['angle']) / (m['count'] if full else max(1, m['count'] - 1))
    copies(bm, [Matrix.Rotation(step * i, 4, m['axis'].upper()) for i in range(1, m['count'])])


def mod_solidify(bm, m, ctx):
    via_modifier(bm, 'SOLIDIFY', thickness=m['thickness'], offset=0, use_even_offset=True, use_rim=True)


def mod_boolean(bm, m, ctx):
    cut = bmesh.new()
    if m.get('part'):
        mesh, mt = ctx.operand(m['part'])
        cut.from_mesh(mesh)
    else:
        build_source(cut, m['src'])
        mt = trs(m.get('t') or (0, 0, 0), m.get('r') or (0, 0, 0), m.get('s') or (1, 1, 1))
    col_layer(cut)
    cut.transform(mt)
    if mt.determinant() < 0:
        bmesh.ops.reverse_faces(cut, faces=cut.faces[:])
    ob = temp_object(cut)
    cut.free()
    col_layer(bm)
    try:
        via_modifier(bm, 'BOOLEAN', object=ob, operation={'cut': 'DIFFERENCE', 'union': 'UNION', 'intersect': 'INTERSECT'}[m['mode']], solver='EXACT')
    finally:
        drop(ob)
    if not bm.faces:
        raise Broken('phép cắt khối làm mất toàn bộ bộ phận')


def mod_noise(bm, m, ctx):
    off = Vector((m['seed'] * 17.13, m['seed'] * 5.71, m['seed'] * 11.37))
    bm.normal_update()
    up = Vector((0, 0, 1))
    mv = [(v, (up if m['axis'] == 'z' else v.normal) * (noise.fractal(v.co * m['scale'] + off, 1.0, 2.0, 3) * m['strength'])) for v in bm.verts]
    for v, d in mv:
        v.co += d


def mod_twist(bm, m, ctx):
    ax = AX[m['axis']]
    lo, hi = slices(bm, ax, max(2, min(64, math.ceil(abs(m['angle']) / 10))))
    for v in bm.verts:
        v.co = Matrix.Rotation(math.radians(m['angle']) * (v.co[ax] - lo) / (hi - lo), 3, m['axis'].upper()) @ v.co


def mod_bend(bm, m, ctx):
    if abs(m['angle']) < 1e-3:
        return
    ax = AX[m['axis']]
    side = (ax + 1) % 3
    lo, hi = slices(bm, ax, max(2, min(64, math.ceil(abs(m['angle']) / 8))))
    rad = (hi - lo) / math.radians(m['angle'])
    for v in bm.verts:
        phi, d = (v.co[ax] - lo) / rad, rad - v.co[side]
        v.co[side] = rad - d * math.cos(phi)
        v.co[ax] = lo + d * math.sin(phi)


def mod_taper(bm, m, ctx):
    ax = AX[m['axis']]
    lo, hi = extent(bm, ax)
    if hi - lo < 1e-6:
        raise Broken('bộ phận không có chiều dài theo trục này')
    for v in bm.verts:
        k = 1 + (m['factor'] - 1) * (v.co[ax] - lo) / (hi - lo)
        for i in range(3):
            if i != ax:
                v.co[i] *= k
    if m['factor'] < 1e-6:
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-6)


def mod_decimate(bm, m, ctx):
    via_modifier(bm, 'DECIMATE', decimate_type='COLLAPSE', ratio=m['ratio'])


def mod_voxelize(bm, m, ctx):
    ex = [extent(bm, i) for i in range(3)]
    cells = 1
    for lo, hi in ex:
        cells *= (hi - lo) / m['size'] + 2
    if cells > 40_000_000:
        raise Broken('cỡ ô quá nhỏ so với bộ phận')
    if m['blocks']:
        ext = max(hi - lo for lo, hi in ex)
        depth = max(1, min(8, round(math.log2(max(2, ext / m['size'])))))
        via_modifier(bm, 'REMESH', mode='BLOCKS', octree_depth=depth, scale=.99, use_remove_disconnected=False)
    else:
        via_modifier(bm, 'REMESH', mode='VOXEL', voxel_size=m['size'])
    if not bm.faces:
        raise Broken('không dựng được voxel, hãy giảm cỡ ô')


def mod_weld(bm, m, ctx):
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=m['distance'])


def pick(seq, ids, what):
    n = len(seq)
    if any(i >= n for i in ids):
        raise Broken(f'{what} số {max(ids)} không còn tồn tại')
    return [seq[i] for i in ids]


def mod_paint(bm, m, ctx):
    paint_faces(bm, pick(bm.faces, m['faces'], 'mặt') if m.get('faces') else bm.faces, m['color'])


def mod_gradient(bm, m, ctx):
    ax, lay = AX[m['axis']], col_layer(bm)
    lo, hi = extent(bm, ax)
    a, b = Vector(lin(rgb(m['from']))), Vector(lin(rgb(m['to'])))
    for f in bm.faces:
        for lp in f.loops:
            lp[lay] = (*a.lerp(b, (lp.vert.co[ax] - lo) / max(1e-6, hi - lo)), 1)


def mod_uv(bm, m, ctx):
    if m['mode'] == 'box':
        lay = bm.loops.layers.uv.get('UVMap') or bm.loops.layers.uv.new('UVMap')
        bm.normal_update()
        for f in bm.faces:
            n = f.normal
            ax = max(range(3), key=lambda i: abs(n[i]))
            u, w = ((1, 2), (0, 2), (0, 1))[ax]
            sign = (1 if n[ax] >= 0 else -1) * (-1 if ax == 1 else 1)
            for lp in f.loops:
                lp[lay].uv = (lp.vert.co[u] * sign / m['scale'], lp.vert.co[w] / m['scale'])
        return
    if not bm.loops.layers.uv:   # smart_project không tự tạo lớp UV khi chạy nền
        bm.loops.layers.uv.new('UVMap')
    ob = temp_object(bm)
    try:
        only(ob)
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=.01)
        bpy.ops.object.mode_set(mode='OBJECT')
        bm.clear()
        bm.from_mesh(ob.data)
    finally:
        drop(ob)


def mod_sculpt(bm, m, ctx):
    bm.normal_update()
    # A vertex receives the strongest sample once, independent of pointer event rate.
    from mathutils.kdtree import KDTree
    tree = KDTree(len(m['path']))
    for i, point in enumerate(m['path']):
        tree.insert(Vector(point), i)
    tree.balance()
    for vert in bm.verts:
        d = tree.find(vert.co)[2] / m['radius']
        if d < 1:
            vert.co += vert.normal * (m['strength'] * (1 - d*d)**2)


def mod_uv_transform(bm, m, ctx):
    if not bm.loops.layers.uv:
        mod_uv(bm, {'mode': 'box', 'scale': 1}, ctx)
    layer = bm.loops.layers.uv.active
    a = math.radians(m['angle'])
    c, s = math.cos(a)*m['scale'], math.sin(a)*m['scale']
    for f in bm.faces:
        for lp in f.loops:
            u, v = lp[layer].uv
            x, y = u-.5, v-.5
            lp[layer].uv = (.5 + m['u'] + c*x - s*y, .5 + m['v'] + s*x + c*y)


def mod_cloth(bm, m, ctx):
    if not bm.verts or not bm.edges:
        return
    if len(bm.edges) * m['steps'] > 6000000:
        raise Broken('Cloth simulation exceeds 6M edge steps')
    bm.verts.index_update()
    pos = np.array([tuple(v.co) for v in bm.verts], dtype=np.float64)
    prev = pos.copy()
    a, b = np.array([(e.verts[0].index, e.verts[1].index) for e in bm.edges]).T
    lengths = np.linalg.norm(pos[b]-pos[a], axis=1)
    height = np.ptp(pos[:, 2])
    axis = 2 if height > 1e-8 else 1
    fixed = pos[:,axis] >= pos[:,axis].max() - m['pin']*np.ptp(pos[:,axis])
    degree = np.maximum(1, np.bincount(np.concatenate((a,b)), minlength=len(pos)))[:,None]
    weights = (~fixed).astype(float)
    inv = 1/np.maximum(1, weights[a]+weights[b])
    for i in range(m['steps']):
        acc = np.array([0, m['wind']*(1+.4*math.sin(i*.15)), -m['gravity']])
        pos, prev = pos + weights[:,None]*((pos-prev)*.985 + acc/3600), pos
        for _ in range(6):
            edge = pos[b]-pos[a]
            corr = edge*((1-lengths/np.maximum(1e-9, np.linalg.norm(edge,axis=1)))*inv)[:,None]
            delta = np.zeros_like(pos)
            np.add.at(delta, a, corr)
            np.add.at(delta, b, -corr)
            pos += weights[:,None]*delta/degree
    for v in bm.verts:
        v.co = pos[v.index].tolist()


def mod_move_verts(bm, m, ctx):
    bmesh.ops.translate(bm, vec=Vector(m['d']), verts=pick(bm.verts, m['verts'], 'điểm'))


def mod_scale_verts(bm, m, ctx):
    vs = pick(bm.verts, m['verts'], 'điểm')
    c = sum((v.co for v in vs), Vector((0, 0, 0))) / len(vs)
    for v in vs:
        v.co = Vector([c[i] + (v.co[i] - c[i]) * m['s'][i] for i in range(3)])


def mod_extrude_faces(bm, m, ctx):
    fs = pick(bm.faces, m['faces'], 'mặt')
    n = sum((f.normal * f.calc_area() for f in fs), Vector((0, 0, 0)))
    n = (n if n.length > 1e-9 else fs[0].normal).normalized()
    r = bmesh.ops.extrude_face_region(bm, geom=fs)
    bmesh.ops.translate(bm, vec=n * m['distance'], verts=[x for x in r['geom'] if isinstance(x, bmesh.types.BMVert)])
    old = [f for f in fs if f.is_valid]
    if old:
        bmesh.ops.delete(bm, geom=old, context='FACES')


def mod_inset_faces(bm, m, ctx):
    bmesh.ops.inset_region(bm, faces=pick(bm.faces, m['faces'], 'mặt'), thickness=m['thickness'], depth=m['depth'], use_even_offset=True, use_boundary=True)


def mod_delete_faces(bm, m, ctx):
    bmesh.ops.delete(bm, geom=pick(bm.faces, m['faces'], 'mặt'), context='FACES')


def mod_flip_faces(bm, m, ctx):
    if m.get('faces'):
        bmesh.ops.reverse_faces(bm, faces=pick(bm.faces, m['faces'], 'mặt'))
    else:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])


def find_edge(bm, pair):
    e = bm.edges.get(pick(bm.verts, pair, 'điểm'))
    if not e:
        raise Broken(f'không có cạnh {pair}')
    return e


def mod_bevel_edges(bm, m, ctx):
    bmesh.ops.bevel(bm, geom=[find_edge(bm, p) for p in m['edges']], offset=m['width'], offset_type='OFFSET', segments=m['segments'], profile=.5, affect='EDGES', clamp_overlap=True)


def mod_loop_cut(bm, m, ctx):
    start = find_edge(bm, m['edge'])
    ring, todo = {start}, [start]
    while todo:
        e = todo.pop()
        for f in e.link_faces:
            if len(f.verts) != 4:
                continue
            opp = next(x for x in f.edges if not set(x.verts) & set(e.verts))
            if opp not in ring:
                ring.add(opp)
                todo.append(opp)
    bmesh.ops.subdivide_edges(bm, edges=list(ring), cuts=m['cuts'], use_grid_fill=False)


MOD = {k[4:]: v for k, v in list(globals().items()) if k.startswith('mod_')}


# ---------------------------------------------------------------- dựng bộ phận
class Doc:
    def __init__(self, doc):
        self.doc = doc
        self.parts = {p['id']: p for p in doc['parts']}
        self.world, self.keys = {}, {}

    def matrix(self, pid):
        if pid not in self.world:
            p = self.parts[pid]
            m = trs(p['t'], p['r'], p['s'])
            self.world[pid] = self.matrix(p['parent']) @ m if p.get('parent') else m
        return self.world[pid]

    def rel(self, me, other):
        return self.matrix(me).inverted_safe() @ self.matrix(other)

    def key(self, pid):
        if pid not in self.keys:
            p = self.parts[pid]
            mods = [m for m in p['mods'] if not m.get('off')]
            dep = [[self.key(m['part']), [round(x, 6) for r in self.rel(pid, m['part']) for x in r]] for m in mods if m.get('part')]
            self.keys[pid] = hashlib.sha1(json.dumps([p['src'], mods, dep], sort_keys=True).encode()).hexdigest()
        return self.keys[pid]

    def operand(self, pid, other):
        return self.build(other)['mesh'], self.rel(pid, other)

    def build(self, pid):
        k = self.key(pid)
        if k in CACHE:
            CACHE.move_to_end(k)
            return CACHE[k]
        p, broken, bm = self.parts[pid], None, bmesh.new()

        class Ctx:
            operand = staticmethod(lambda other: self.operand(pid, other))
        try:
            build_source(bm, p['src'])
        except Exception as e:
            broken = {'mod': None, 'error': str(e)[:300]}
            bm.clear()
        for m in p['mods'] if not broken else []:
            if m.get('off'):
                continue
            lookup(bm)
            bm.normal_update()
            ex, good = m.get('expect'), bm.copy()
            try:
                if ex and (ex['v'] != len(bm.verts) or ex['f'] != len(bm.faces)):
                    raise Broken('lưới của các bước trước đã thay đổi nên bước sửa tay này không còn khớp')
                MOD[m['type']](bm, m, Ctx)
            except Exception as e:   # giữ lưới ngay trước bước hỏng và báo rõ bước nào
                broken = {'mod': m.get('id'), 'error': str(e)[:300]}
                bm.free()
                bm = good
                break
            good.free()
        lookup(bm)
        bm.normal_update()
        col_layer(bm)
        me = bpy.data.meshes.new('p_' + k[:12])
        bm.to_mesh(me)
        bm.free()
        me.materials.append(None)
        me.calc_loop_triangles()
        CACHE[k] = {'mesh': me, 'broken': broken, 'stats': {'verts': len(me.vertices), 'faces': len(me.polygons), 'tris': len(me.loop_triangles)}}
        return CACHE[k]

    def done(self):
        keep = set(self.keys.values())
        for k in list(CACHE):
            if len(CACHE) <= CACHE_MAX:
                break
            if k not in keep:
                me = CACHE.pop(k)['mesh']
                if me.users == 0:
                    bpy.data.meshes.remove(me)


def b64(a):
    return base64.b64encode(a.tobytes()).decode()


def grab(coll, attr, n, dtype):
    a = np.empty(n, dtype=dtype)
    coll.foreach_get(attr, a)
    return a


def mesh_payload(me):
    nv, nl, nt = len(me.vertices), len(me.loops), len(me.loop_triangles)
    if not nt:
        return None
    out = {'pos': b64(grab(me.vertices, 'co', nv * 3, np.float32)), 'tri': b64(grab(me.loop_triangles, 'vertices', nt * 3, np.int32)),
           'poly': b64(grab(me.loop_triangles, 'polygon_index', nt, np.int32)), 'edges': b64(grab(me.edges, 'vertices', len(me.edges) * 2, np.int32))}
    tl = grab(me.loop_triangles, 'loops', nt * 3, np.int32)
    nor = grab(me.corner_normals, 'vector', nl * 3, np.float32)
    out['nor'] = b64(nor.reshape(-1, 3)[tl].ravel())
    ca = me.color_attributes.get('Col')
    if ca:
        c = grab(ca.data, 'color', nl * 4, np.float32).reshape(-1, 4)[tl][:, :3]
        if (c < .999).any():
            out['col'] = b64(np.ascontiguousarray(c))
    if me.uv_layers:
        out['uv'] = b64(grab(me.uv_layers[0].uv, 'vector', nl * 2, np.float32).reshape(-1, 2)[tl].ravel())
    return out


# ---------------------------------------------------------------- xương và da
def m4(a):
    return Matrix([a[i:i + 4] for i in range(0, 16, 4)])


def skin_key(D, pid):
    """'' khi bộ phận không uốn theo xương."""
    rig, p = D.doc.get('rig'), D.parts[pid]
    if not rig or p.get('bone') != 'auto':
        return ''
    return hashlib.sha1(json.dumps([rig['bones'], p.get('skin'), [round(x, 6) for r in D.matrix(pid) for x in r]], sort_keys=True).encode()).hexdigest()[:12]


def skin_of(D, pid, me):
    """Trọng số 4 xương cho mỗi điểm: gần xương nào theo xương đó, hoà dần ở khớp. Trả (chỉ số xương, trọng số)."""
    k = D.key(pid) + skin_key(D, pid)
    if k in SKINS:
        SKINS.move_to_end(k)
        return SKINS[k]
    bones, nv = D.doc['rig']['bones'], len(me.vertices)
    W = np.array(D.matrix(pid))
    p = grab(me.vertices, 'co', nv * 3, np.float32).reshape(-1, 3) @ W[:3, :3].T + W[:3, 3]
    d = np.empty((nv, len(bones)))
    for i, b in enumerate(bones):
        a, v = np.array(b['head']), np.array(b['tail']) - np.array(b['head'])
        s = np.clip((p - a) @ v / max(1e-12, v @ v), 0, 1)
        d[:, i] = np.linalg.norm(p - a - s[:, None] * v, axis=1)
    near = d.min(axis=1, keepdims=True)
    size = max(1e-6, float((p.max(axis=0) - p.min(axis=0)).max()))
    w = 1 / ((d + size * .01) / (near + size * .01)) ** 5
    w[w < .03] = 0
    e = grab(me.edges, 'vertices', len(me.edges) * 2, np.int32).reshape(-1, 2)
    for _ in range(2 if nv >= 200 else 0):   # lưới dày: làm mượt theo cạnh để khớp không gãy góc
        s, n = np.zeros_like(w), np.zeros((nv, 1))
        for a, b in ((0, 1), (1, 0)):
            np.add.at(s, e[:, a], w[e[:, b]])
            np.add.at(n, e[:, a], 1)
        w = np.where(n > 0, w * .5 + s / np.maximum(n, 1) * .5, w)
    idx = np.argsort(-w, axis=1)[:, :4]
    if idx.shape[1] < 4:
        idx = np.pad(idx, ((0, 0), (0, 4 - idx.shape[1])))
        val = np.take_along_axis(w, idx, 1)
        val[:, w.shape[1]:] = 0
    else:
        val = np.take_along_axis(w, idx, 1)
    custom = D.parts[pid].get('skin')
    if custom:
        if custom['count'] != nv:
            raise Broken('Lưới đã đổi số điểm. Hãy đặt lại trọng số.')
        lookup = {b['id']: i for i, b in enumerate(bones)}
        for key, row in custom['rows'].items():
            v = int(key)
            idx[v, :] = 0
            val[v, :] = 0
            for j, (bone, weight) in enumerate(row):
                idx[v, j], val[v, j] = lookup[bone], weight
    val /= val.sum(axis=1, keepdims=True)
    SKINS[k] = (idx.astype(np.uint8), val.astype(np.float32))
    while len(SKINS) > 64:
        SKINS.popitem(last=False)
    return SKINS[k]


def skinned(D, pid, me, mats):
    """Bản sao lưới đã uốn theo ma trận xương (không gian model)."""
    idx, w = skin_of(D, pid, me)
    W = np.array(D.matrix(pid))
    inv = np.linalg.inv(W)
    L = np.array([inv @ np.array(m4(mats[b['id']])) @ W if b['id'] in mats else np.eye(4) for b in D.doc['rig']['bones']])
    M = (L[idx] * w[:, :, None, None]).sum(axis=1)
    p = grab(me.vertices, 'co', len(me.vertices) * 3, np.float32).reshape(-1, 3)
    q = np.einsum('nij,nj->ni', M[:, :3, :3], p) + M[:, :3, 3]
    out = me.copy()
    out.vertices.foreach_set('co', q.astype(np.float32).ravel())
    out.update()
    return out


# ---------------------------------------------------------------- cảnh
def node(nt, kind):
    return next(n for n in nt.nodes if n.type == kind)


def multiply(nt, a, b):
    """Nút nhân hai màu; a/b là socket hoặc màu cố định."""
    mx = nt.nodes.new('ShaderNodeMix')
    mx.data_type, mx.blend_type = 'RGBA', 'MULTIPLY'
    mx.inputs[0].default_value = 1
    for sock, v in zip([s for s in mx.inputs if s.type == 'RGBA'], (a, b)):
        if isinstance(v, tuple):
            sock.default_value = v
        else:
            nt.links.new(v, sock)
    return next(s for s in mx.outputs if s.type == 'RGBA')


MATS = {}


def material(doc, mid, look, export):
    d = (doc['materials'].get(mid) if mid else None) or {'name': 'Mặc định', 'color': '#b8b8b8', 'metallic': 0, 'roughness': .7, 'emission': 0, 'alpha': 1, 'texture': None}
    toon = look.get('shade') == 'toon' and not export
    key = json.dumps([d, toon, bool(look.get('pixel'))], sort_keys=True)
    if key in MATS:
        return MATS[key]
    m = bpy.data.materials.new(d.get('name') or 'mat')
    m.use_nodes = True
    nt = m.node_tree
    bs = node(nt, 'BSDF_PRINCIPLED')
    base = (*lin(rgb(d['color'])), 1.0)
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Col'
    out = multiply(nt, vc.outputs['Color'], base)
    path = os.path.join(BLOBS, d['texture']) if d.get('texture') else ''
    if path and os.path.isfile(path):
        tx = nt.nodes.new('ShaderNodeTexImage')
        tx.image = bpy.data.images.load(path, check_existing=True)
        if look.get('pixel'):
            tx.interpolation = 'Closest'
        out = multiply(nt, out, tx.outputs['Color'])
    nt.links.new(out, bs.inputs['Base Color'])
    bs.inputs['Metallic'].default_value = d['metallic']
    bs.inputs['Roughness'].default_value = d['roughness']
    bs.inputs['Alpha'].default_value = d['alpha']
    if d['emission']:
        bs.inputs['Emission Color'].default_value = base
        bs.inputs['Emission Strength'].default_value = d['emission']
    if toon and not d['emission']:
        df = nt.nodes.new('ShaderNodeBsdfDiffuse')
        df.inputs['Color'].default_value = (.8, .8, .8, 1)
        conv = nt.nodes.new('ShaderNodeShaderToRGB')
        nt.links.new(df.outputs[0], conv.inputs[0])
        ramp = nt.nodes.new('ShaderNodeValToRGB')
        ramp.color_ramp.interpolation = 'CONSTANT'
        lo, hi = ramp.color_ramp.elements
        lo.color, hi.position, hi.color = (.42, .42, .52, 1), .3, (1, 1, 1, 1)
        nt.links.new(conv.outputs['Color'], ramp.inputs[0])
        em = nt.nodes.new('ShaderNodeEmission')
        nt.links.new(multiply(nt, ramp.outputs['Color'], out), em.inputs['Color'])
        nt.links.new(em.outputs[0], node(nt, 'OUTPUT_MATERIAL').inputs['Surface'])
    MATS[key] = m
    return m


def plain(name, color, flat=False):
    key = 'plain:' + name
    if key not in MATS:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        bs = node(nt, 'BSDF_PRINCIPLED')
        bs.inputs['Base Color'].default_value = (*color, 1)
        bs.inputs['Roughness'].default_value = .9
        if flat:
            em = nt.nodes.new('ShaderNodeEmission')
            em.inputs[0].default_value = (*color, 1)
            nt.links.new(em.outputs[0], node(nt, 'OUTPUT_MATERIAL').inputs['Surface'])
            m.use_backface_culling = True
        MATS[key] = m
    return MATS[key]


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.cameras, bpy.data.lights, bpy.data.armatures, bpy.data.actions):
        for x in list(coll):
            coll.remove(x)
    if len(MATS) > 300:
        MATS.clear()
        for m in [m for m in bpy.data.materials if m.users == 0]:
            bpy.data.materials.remove(m)


def populate(req, export=False, pose=None):
    """Dựng cảnh từ tài liệu. Trả (Doc, {mã bộ phận: object}). pose: {parts, bones} ma trận 4×4 trong không gian model."""
    doc, look = req['doc'], req.get('look') or {}
    D = Doc(doc)
    clear_scene()
    obs, root = {}, None
    for p in doc['parts']:
        ent = D.build(p['id'])
        empty = p.get('hidden') or not ent['stats']['tris']
        me = ent['mesh']
        if pose and pose.get('bones') and not empty and skin_key(D, p['id']):
            me = skinned(D, p['id'], me, pose['bones'])
        ob = bpy.data.objects.new(p['id'], None if empty else me)
        bpy.context.scene.collection.objects.link(ob)
        if not empty:
            ob.material_slots[0].link = 'OBJECT'
            ob.material_slots[0].material = plain('clay', (.62, .6, .57)) if req.get('mode') in ('clay', 'wire') else material(doc, p.get('material'), look, export)
        if export and not empty:
            ob.data.name = p['id']
        obs[p['id']] = ob
    if pose:
        root = bpy.data.objects.new('goc', None)
        bpy.context.scene.collection.objects.link(root)
    for p in doc['parts']:
        ob, q = obs[p['id']], p
        if pose:   # giữ nguyên cả phần xô lệch mà vị trí/xoay/co giãn không viết được
            ob.parent, ob.matrix_parent_inverse = root, m4(pose['parts'][p['id']])
            continue
        if p.get('parent'):
            ob.parent = obs[p['parent']]
        ob.rotation_mode = 'XYZ'
        ob.location, ob.scale, ob.rotation_euler = q['t'], q['s'], [math.radians(a) for a in q['r']]
    bpy.context.view_layer.update()
    D.done()
    return D, obs


def bounds(obs):
    lo, hi = np.full(3, 1e9), np.full(3, -1e9)
    dg = bpy.context.evaluated_depsgraph_get()
    for o in obs.values():
        if o.type != 'MESH' or not o.data.vertices:
            continue
        me = o.evaluated_get(dg).data
        co = grab(me.vertices, 'co', len(me.vertices) * 3, np.float32).reshape(-1, 3)
        mw = np.array(o.matrix_world)
        w = co @ mw[:3, :3].T + mw[:3, 3]
        lo, hi = np.minimum(lo, w.min(axis=0)), np.maximum(hi, w.max(axis=0))
    if lo[0] > hi[0]:
        return Vector((-.5,) * 3), Vector((.5,) * 3)
    return Vector(lo.tolist()), Vector(hi.tolist())


# ---------------------------------------------------------------- lệnh
def op_sync(req):
    D = Doc(req['doc'])
    have, out = set(req.get('have') or []), []
    for p in req['doc']['parts']:
        ent, k, sk = D.build(p['id']), D.key(p['id']), skin_key(D, p['id'])
        if sk:
            k += '_' + sk
        item = {'id': p['id'], 'key': k, 'stats': ent['stats']}
        if ent['broken']:
            item['broken'] = ent['broken']
        if k not in have:
            item['mesh'] = mesh_payload(ent['mesh'])
            if sk and item['mesh']:
                idx, w = skin_of(D, p['id'], ent['mesh'])
                item['mesh'].update(si=b64(idx), sw=b64(w))
            have.add(k)
        out.append(item)
    D.done()
    return {'parts': out}


def op_bounds(req):
    lo, hi = bounds(populate(req, pose=req.get('pose'))[1])
    return {'min': list(lo), 'max': list(hi)}


def light(loc, energy):
    l = bpy.data.lights.new('l', 'SUN')
    l.energy, l.angle = energy, .2
    o = bpy.data.objects.new('l', l)
    o.rotation_euler = (-Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.collection.objects.link(o)


def dress(look, obs, mode):
    """Nền, đèn, viền và khung dây cho ảnh xem trước."""
    S = bpy.context.scene
    S.world = S.world or bpy.data.worlds.new('w')
    if not S.world.node_tree:
        S.world.use_nodes = True
    bg = node(S.world.node_tree, 'BACKGROUND')
    bg.inputs[0].default_value = (*lin(rgb(look.get('background') or '#c9ced6')), 1)
    bg.inputs[1].default_value = look.get('ambient', .75)
    S.view_settings.view_transform = 'Standard'
    S.render.film_transparent = bool(look.get('transparent'))
    S.render.image_settings.file_format, S.render.image_settings.color_mode = 'PNG', 'RGBA'
    k = look.get('sun', 1)
    light((-.6, -1, 1.1), 2.6 * k)
    light((1, -.5, .4), .7 * k)
    light((.3, 1, .8), 1.1 * k)
    lo, hi = bounds(obs)
    size = (hi - lo).length
    if mode == 'wire' or look.get('outline'):
        for o in [o for o in obs.values() if o.type == 'MESH']:
            o2 = o.copy()
            o2.data = o.data.copy()
            S.collection.objects.link(o2)
            o2.material_slots[0].link = 'OBJECT'
            o2.visible_shadow = False
            if mode == 'wire':
                o2.material_slots[0].material = plain('wire', (.01, .01, .02), True)
                md = o2.modifiers.new('w', 'WIREFRAME')
                md.thickness = size * .004
            else:
                # Vỏ lật mặt lớn hơn một chút: chỉ phần nhô ra ngoài hình được thấy, thành nét viền.
                o2.material_slots[0].material = plain('outline', (.015, .015, .025), True)
                bm = bmesh.new()
                bm.from_mesh(o2.data)
                bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
                bm.normal_update()
                sc = o.matrix_world.to_scale()
                w = size * look['outline'] / max(1e-6, (abs(sc.x) + abs(sc.y) + abs(sc.z)) / 3)
                nor = [(v, v.normal * w * min(2.5, v.calc_shell_factor())) for v in bm.verts]
                for v, d in nor:
                    v.co += d
                bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
                bm.to_mesh(o2.data)
                bm.free()


def repeat(obs, rep):
    nx, ny, dx, dy = rep
    out = dict(obs)
    for i in range(nx):
        for j in range(ny):
            if not i and not j:
                continue
            at = Matrix.Translation((i * dx, j * dy, 0))
            for k, o in obs.items():
                c = o.copy()
                c.parent = None
                c.matrix_world = at @ o.matrix_world
                bpy.context.scene.collection.objects.link(c)
                out[f'{k}~{i}~{j}'] = c
    bpy.context.view_layer.update()
    return out


def op_render(req):
    """views: [{az, el, file, pose?, zoom?, part?, ortho?}]; góc theo độ, az 0 = nhìn từ phía trước (-Y)."""
    S, look = bpy.context.scene, req.get('look') or {}
    w, h = req['size'] if isinstance(req.get('size'), list) else (req.get('size', 384),) * 2
    last, obs, cam = None, None, None
    if req.get('fit') == 'all':   # các khung của một động tác dùng chung một khung hình để không giật
        los, his = zip(*(bounds(populate(req, pose=v.get('pose'))[1]) for v in req['views']))
        req['frame'] = [[min(a[i] for a in los) for i in range(3)], [max(a[i] for a in his) for i in range(3)]]
    for v in req['views']:
        pk = json.dumps(v.get('pose') or {}, sort_keys=True)
        pk += json.dumps(v.get('repeat'))
        if pk != last:
            _, obs = populate(req, pose=v.get('pose'))
            if v.get('repeat'):   # ghép thử: lặp cả model theo hai trục
                obs = repeat(obs, v['repeat'])
            dress(look, obs, req.get('mode'))
            cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
            S.collection.objects.link(cam)
            S.camera, last = cam, pk
        one = obs.get(v.get('part'))
        if one and one.type == 'MESH':
            lo, hi = bounds({'x': one})
        elif req.get('frame'):   # khung cố định để các khung hình animation không giật
            lo, hi = Vector(req['frame'][0]), Vector(req['frame'][1])
        else:
            lo, hi = bounds(obs)
        c, rad = (lo + hi) / 2, max(1e-3, (hi - lo).length / 2)
        az, el = math.radians(v.get('az', 30)), math.radians(v.get('el', 20))
        d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
        zoom, q = v.get('zoom', 1), (-d).to_track_quat('-Z', 'Y').to_matrix()
        if v.get('ortho'):
            cam.data.type, cam.data.ortho_scale, dist = 'ORTHO', rad * 2.05 / zoom, rad * 4
        else:
            cam.data.type, cam.data.angle, dist = 'PERSP', math.radians(32), rad / math.sin(math.radians(16)) * .8
            # Lùi vừa đủ để tám góc của hộp bao đều nằm trong khung hình.
            half, fx, fy = (hi - lo) / 2, math.tan(math.radians(16)) * w / max(w, h), math.tan(math.radians(16)) * h / max(w, h)
            for sx, sy, sz in itertools.product((-1, 1), repeat=3):
                p = Vector((half.x * sx, half.y * sy, half.z * sz))
                dist = max(dist, p.dot(d) + 1.05 * max(abs(p.dot(q.col[0])) / fx, abs(p.dot(q.col[1])) / fy))
            dist /= zoom
        cam.data.clip_start, cam.data.clip_end = max(1e-4, dist / 1000), dist * 10 + rad * 10
        cam.location = c + d * dist
        cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        S.render.resolution_x, S.render.resolution_y, S.render.resolution_percentage = w, h, 100
        S.render.filepath = v['file']
        bpy.ops.render.render(write_still=True)
    return {'files': [v['file'] for v in req['views']]}


def op_bake(req):
    """Nướng màu đang có và bóng ở khe (AO) của một bộ phận thành ảnh theo UV mới. `before`: tài liệu trước khi trải lại UV."""
    S, size, name = bpy.context.scene, int(req['size']), req['part']
    D, obs = populate(req, export=True)
    ob = obs[name]
    if ob.type != 'MESH' or not ob.data.uv_layers:
        raise Broken('bộ phận này chưa trải được UV: ' + ((D.build(name)['broken'] or {}).get('error') or 'lưới không có mặt nào'))
    old = Doc(req['before']).build(name)['mesh']
    me = ob.data.copy()
    mat = ob.material_slots[0].material.copy()
    ob.data = me
    ob.material_slots[0].link, ob.material_slots[0].material = 'OBJECT', mat
    nt, engine = mat.node_tree, S.render.engine
    if old.uv_layers and len(old.loops) == len(me.loops):   # ảnh phủ đang có được đọc theo UV cũ
        a = grab(old.uv_layers[0].uv, 'vector', len(old.loops) * 2, np.float32)
        me.uv_layers.new(name='Cu').uv.foreach_set('vector', a)
        um = nt.nodes.new('ShaderNodeUVMap')
        um.uv_map = 'Cu'
        for n in [n for n in nt.nodes if n.type == 'TEX_IMAGE']:
            nt.links.new(um.outputs[0], n.inputs[0])
    me.uv_layers.active_index = 0
    for n in [n for n in nt.nodes if n.type == 'VERTEX_COLOR']:   # màu theo đỉnh vẫn nhân thêm lúc hiển thị nên không nướng vào
        for l in list(n.outputs['Color'].links):
            sock = l.to_socket
            nt.links.remove(l)
            sock.default_value = (1, 1, 1, 1)
    tx = nt.nodes.new('ShaderNodeTexImage')
    nt.nodes.active = tx
    only(ob)
    lo, hi = bounds(obs)
    S.world = S.world or bpy.data.worlds.new('w')
    S.world.light_settings.distance = max(1e-4, (hi - lo).length * .18)
    try:
        S.render.engine = 'CYCLES'
        S.cycles.device, S.cycles.samples, S.cycles.use_denoising = 'CPU', 1, False
        S.render.bake.margin = max(2, size // 64)
        bs = node(nt, 'BSDF_PRINCIPLED')
        em = nt.nodes.new('ShaderNodeEmission')
        src = bs.inputs['Base Color'].links
        nt.links.new(src[0].from_socket, em.inputs['Color'])
        surf = node(nt, 'OUTPUT_MATERIAL').inputs['Surface']
        nt.links.new(em.outputs[0], surf)
        for kind, f in (('EMIT', req['color']), ('AO', req.get('ao'))):
            if not f:
                continue
            if kind == 'AO':
                S.cycles.samples = 48
            im = bpy.data.images.new(kind, size, size)
            tx.image = im
            bpy.ops.object.bake(type=kind)
            im.filepath_raw, im.file_format = f, 'PNG'
            im.save()
            bpy.data.images.remove(im)
    finally:
        S.render.engine = engine
        ob.data = bpy.data.meshes.new('x')
        bpy.data.meshes.remove(me)
        bpy.data.materials.remove(mat)
    return {}


def rig_up(D, obs, clips, fps, world):
    """Dựng armature, gắn bộ phận vào xương và ghi động tác (JS đã tính sẵn từng khung) thành các dải NLA cùng tên."""
    S, doc, rig, arm = bpy.context.scene, D.doc, D.doc.get('rig'), None
    S.render.fps = fps
    rest = {p['id']: D.matrix(p['id']).copy() for p in doc['parts']}
    if rig:
        ad = bpy.data.armatures.new('xuong')
        arm = bpy.data.objects.new('xuong', ad)
        S.collection.objects.link(arm)
        only(arm)
        bpy.ops.object.mode_set(mode='EDIT')
        for b in rig['bones']:
            eb = ad.edit_bones.new(b['id'])
            eb.head, eb.tail = b['head'], b['tail']
            if b.get('parent'):
                eb.parent = ad.edit_bones[b['parent']]
        bpy.ops.object.mode_set(mode='OBJECT')
        bpy.context.view_layer.update()
        for p in doc['parts']:
            ob, pid, up = obs[p['id']], p['id'], p.get('parent')
            if p.get('bone') == 'auto' and ob.type == 'MESH':
                src, mat = ob.data, ob.material_slots[0].material
                idx, w = skin_of(D, pid, src)
                me = src.copy()
                me.transform(rest[pid])
                if rest[pid].determinant() < 0:
                    me.flip_normals()
                ob.data, me.name = me, pid
                ob.material_slots[0].link, ob.material_slots[0].material = 'OBJECT', mat
                ob.parent, ob.matrix_basis = arm, Matrix()
                for i, b in enumerate(rig['bones']):
                    hit = (idx == i) & (w > 0)
                    if hit.any():
                        g = ob.vertex_groups.new(name=b['id'])
                        for v, j in zip(*np.nonzero(hit)):
                            g.add([int(v)], float(w[v, j]), 'REPLACE')
                ob.modifiers.new('xuong', 'ARMATURE').object = arm
            elif pid in world or (up and D.parts[up].get('bone') == 'auto' and not p.get('bone')):
                ob.parent = arm
                bpy.context.view_layer.update()
                ob.matrix_world = rest[pid]
            elif p.get('bone'):
                ob.parent, ob.parent_type, ob.parent_bone = arm, 'BONE', p['bone']
                bpy.context.view_layer.update()
                ob.matrix_world = rest[pid]
        bpy.context.view_layer.update()
    homes = {p['id']: obs[p['id']].matrix_local.copy() for p in doc['parts']}

    def write(ob, mats):
        ob.rotation_mode, last = 'QUATERNION', None
        for f, m in enumerate(mats):
            t, q, s = m.decompose()
            if last and last.dot(q) < 0:
                q = -q
            last = q
            ob.location, ob.rotation_quaternion, ob.scale = t, q, s
            for prop in ('location', 'rotation_quaternion', 'scale'):
                ob.keyframe_insert(prop, frame=f)

    if rig:
        home = {b['id']: arm.data.bones[b['id']].matrix_local.copy() for b in rig['bones']}
        up = {b['id']: b.get('parent') for b in rig['bones']}
    for c in clips:
        touched = []
        bones = c['frames'][0].get('keyed') or []
        if arm and bones:
            posed = [{b: m4(f['bones'][b]) @ home[b] if b in f['bones'] else home[b] for b in home} for f in c['frames']]
            for b in bones:
                mats = []
                for q in posed:
                    u = up[b]
                    mats.append(home[b].inverted() @ (home[u] @ q[u].inverted() if u else Matrix()) @ q[b])
                write(arm.pose.bones[b], mats)
            touched.append(arm)
        for pid in sorted({p for f in c['frames'] for p in f.get('parts') or {}}):
            write(obs[pid], [m4(f['parts'][pid]) for f in c['frames']])
            touched.append(obs[pid])
        for ob in touched:
            ad = ob.animation_data
            act = ad.action
            act.name = c['name'] if len(touched) == 1 else c['name'] + '.' + ob.name
            tr = ad.nla_tracks.new()
            tr.name = c['name']
            st = tr.strips.new(c['name'], 0, act)
            if hasattr(st, 'action_slot') and ad.action_slot:
                st.action_slot = ad.action_slot
            st.name = c['name']
            if ob is arm:
                st.extrapolation = 'NOTHING'   # ngoài động tác là dáng nghỉ (xem frame_set lúc xuất FBX)
            ad.action = None
        if arm:
            for pb in arm.pose.bones:
                pb.matrix_basis = Matrix()
        for pid, m in homes.items():
            if obs[pid] in touched:
                obs[pid].matrix_local = m
    S.frame_start, S.frame_end = 0, max([len(c['frames']) - 1 for c in clips] or [1])


def loop_colors(ob, d):
    """Màu từng góc mặt = màu theo đỉnh × màu vật liệu (tuyến tính), chưa nhân ảnh phủ."""
    ca, n = ob.data.color_attributes.get('Col'), len(ob.data.loops)
    c = grab(ca.data, 'color', n * 4, np.float32).reshape(-1, 4)[:, :3] if ca else np.ones((n, 3), np.float32)
    return c * np.array(lin(rgb(d['color'])), np.float32)


def mean_tint(ob, d):
    me = ob.data
    me.calc_loop_triangles()
    return [round(float(x), 4) for x in loop_colors(ob, d)[grab(me.loop_triangles, 'loops', len(me.loop_triangles) * 3, np.int32)].mean(axis=0)]


def tinted(path, tint, out):
    """Nhân màu thẳng vào ảnh phủ, cho định dạng không ghi được màu kèm ảnh."""
    src = bpy.data.images.load(path, check_existing=False)
    a = np.empty(len(src.pixels), np.float32)
    src.pixels.foreach_get(a)
    a = a.reshape(-1, 4)
    v = np.where(a[:, :3] <= .04045, a[:, :3] / 12.92, ((a[:, :3] + .055) / 1.055) ** 2.4) * tint
    a[:, :3] = np.where(v <= .0031308, v * 12.92, 1.055 * np.maximum(v, 1e-9) ** (1 / 2.4) - .055)
    im = bpy.data.images.new('mau', *src.size, alpha=True)
    im.pixels.foreach_set(a.ravel())
    im.filepath_raw, im.file_format = out, 'PNG'
    im.save()
    bpy.data.images.remove(im)
    bpy.data.images.remove(src)
    return out


def settle_colors(doc, obs, look, vertex, ext, tmp):
    """Tệp xuất chỉ chở được vài cách ghép màu. `vertex`: giữ màu theo đỉnh (GLB thường). Godot, Unity, Unreal bỏ qua màu theo đỉnh, FBX/OBJ chỉ nhận một màu hoặc một ảnh: chỗ chuyển màu được nướng vào ảnh chung."""
    glb, made, bake = ext == '.glb', {}, []

    def mat(d, tint, img, vc=False):
        key = json.dumps([d, [round(float(x), 4) for x in tint], img, vc], sort_keys=True)
        if key in made:
            return made[key]
        m = made[key] = bpy.data.materials.new(d.get('name') or 'mat')
        m.use_nodes = True
        nt = m.node_tree
        bs = node(nt, 'BSDF_PRINCIPLED')
        sock, out = bs.inputs['Base Color'], None
        if img:
            tx = nt.nodes.new('ShaderNodeTexImage')
            tx.image = bpy.data.images.load(img, check_existing=True)
            if look.get('pixel'):
                tx.interpolation = 'Closest'
            out = tx.outputs['Color']
            sock.default_value = (1, 1, 1, 1)
            if glb and min(tint) < .999:
                out = multiply(nt, out, (*map(float, tint), 1.0))
        else:
            sock.default_value = (*map(float, tint), 1.0)
        if vc:   # màu theo đỉnh phải là phép nhân ngoài cùng thì bộ xuất glTF mới nhận ra
            v = nt.nodes.new('ShaderNodeVertexColor')
            v.layer_name = 'Col'
            out = multiply(nt, out or (*map(float, tint), 1.0), v.outputs['Color'])
        if out:
            nt.links.new(out, sock)
        bs.inputs['Metallic'].default_value, bs.inputs['Roughness'].default_value, bs.inputs['Alpha'].default_value = d['metallic'], d['roughness'], d['alpha']
        if d['emission']:
            bs.inputs['Emission Color'].default_value = (*lin(rgb(d['color'])), 1.0)
            bs.inputs['Emission Strength'].default_value = d['emission']
        return m

    def give(ob, m):
        ob.material_slots[0].link, ob.material_slots[0].material = 'OBJECT', m

    for p in doc['parts']:
        ob = obs[p['id']]
        if ob.type != 'MESH':
            continue
        d = doc['materials'].get(p.get('material')) or {'name': 'Mặc định', 'color': '#b8b8b8', 'metallic': 0, 'roughness': .7, 'emission': 0, 'alpha': 1, 'texture': None}
        col, path = loop_colors(ob, d), os.path.join(BLOBS, d['texture']) if d.get('texture') else ''
        path = path if path and os.path.isfile(path) else ''
        old = ob.data
        me = ob.data = old.copy()
        old.name = p['id'] + '~'
        me.name = p['id']
        flat = np.ptp(col, axis=0).max() < .004
        if not flat and vertex and not path:   # giữ riêng màu vật liệu và màu đỉnh để nhập lại còn sửa được
            give(ob, mat(d, lin(rgb(d['color'])), '', True))
            continue
        if not flat and vertex:
            me.color_attributes['Col'].data.foreach_set('color', np.hstack([col, np.ones((len(col), 1), np.float32)]).ravel())
            give(ob, mat(d, (1, 1, 1), path, True))
            continue
        if not flat:
            bake.append((ob, d, path))
            me.color_attributes['Col'].data.foreach_set('color', np.hstack([col, np.ones((len(col), 1), np.float32)]).ravel())
            continue
        for ca in list(me.color_attributes):
            me.color_attributes.remove(ca)
        tint = col.mean(axis=0)
        if path and not glb and tint.min() < .999:
            path, tint = tinted(path, tint, os.path.join(tmp, hashlib.sha1((path + str(tint.round(4))).encode()).hexdigest()[:12] + '.png')), (1, 1, 1)
        give(ob, mat(d, tint, path))
    if bake:
        img = atlas([b[0] for b in bake], [b[2] for b in bake], look, os.path.join(tmp, 'mau.png'))
        for ob, d, _ in bake:
            give(ob, mat(d, (1, 1, 1), img))


def upright(doc, obs):
    """Dồn góc xoay và co giãn vào lưới, chỉ giữ vị trí: bộ xuất FBX đổi trục sai với vật con xoay nghiêng."""
    world = {p['id']: obs[p['id']].matrix_world.copy() for p in doc['parts']}
    for p in doc['parts']:
        ob, m = obs[p['id']], world[p['id']]
        if ob.type == 'MESH':
            ob.data.transform(m.to_3x3().to_4x4())
            if m.determinant() < 0:
                ob.data.flip_normals()
        at = m.translation - (world[p['parent']].translation if p.get('parent') else Vector())
        ob.matrix_parent_inverse = Matrix()
        ob.matrix_basis = Matrix.Translation(at)
    bpy.context.view_layer.update()


def atlas(obs, paths, look, file):
    """Trải UV mọi bộ phận vào một ảnh chung rồi nướng màu theo đỉnh × ảnh phủ vào đó."""
    S = bpy.context.scene
    size, engine, temp = 2048 if len(obs) > 6 else 1024, S.render.engine, {}
    for ob in obs:
        me = ob.data
        while len(me.uv_layers) > 1:
            me.uv_layers.remove(me.uv_layers[-1])
        if me.uv_layers:
            me.uv_layers[0].name = 'Cu'
        me.uv_layers.new(name='UVMap')
        me.uv_layers.active = me.uv_layers['UVMap']
        me.uv_layers['UVMap'].active_render = True
    bpy.ops.object.select_all(action='DESELECT')
    for ob in obs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0, area_weight=0, correct_aspect=False, scale_to_bounds=False)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=.004)
    bpy.ops.object.mode_set(mode='OBJECT')
    im = bpy.data.images.new('mau', size, size)
    # Gộp bản sao thành một lưới để chỉ nướng một lần (mỗi lần nướng phải dựng lại cả cảnh).
    copies = []
    for ob, path in zip(obs, paths):
        key = path or '-'
        if key not in temp:
            m = temp[key] = bpy.data.materials.new('nuong')
            m.use_nodes = True
            nt = m.node_tree
            v = nt.nodes.new('ShaderNodeVertexColor')
            v.layer_name = 'Col'
            out = v.outputs['Color']
            if path:
                tx = nt.nodes.new('ShaderNodeTexImage')
                tx.image = bpy.data.images.load(path, check_existing=True)
                if look.get('pixel'):
                    tx.interpolation = 'Closest'
                um = nt.nodes.new('ShaderNodeUVMap')
                um.uv_map = 'Cu'
                nt.links.new(um.outputs[0], tx.inputs[0])
                out = multiply(nt, out, tx.outputs['Color'])
            em = nt.nodes.new('ShaderNodeEmission')
            nt.links.new(out, em.inputs['Color'])
            nt.links.new(em.outputs[0], node(nt, 'OUTPUT_MATERIAL').inputs['Surface'])
            to = nt.nodes.new('ShaderNodeTexImage')
            to.image = im
            nt.nodes.active = to
        me = ob.data.copy()
        me.materials.clear()
        me.materials.append(temp[key])
        c = bpy.data.objects.new('nuong', me)
        S.collection.objects.link(c)
        copies.append(c)
    try:
        bpy.ops.object.select_all(action='DESELECT')
        for c in copies:
            c.select_set(True)
        one = bpy.context.view_layer.objects.active = copies[0]
        if len(copies) > 1:
            bpy.ops.object.join()
        one.data.uv_layers.active = one.data.uv_layers['UVMap']
        S.render.engine = 'CYCLES'
        S.cycles.device, S.cycles.samples, S.cycles.use_denoising = 'CPU', 1, False
        S.render.bake.margin = 4
        bpy.ops.object.bake(type='EMIT')
        im.filepath_raw, im.file_format = file, 'PNG'
        im.save()
        me = one.data
        bpy.data.objects.remove(one, do_unlink=True)
        bpy.data.meshes.remove(me)
    finally:
        S.render.engine = engine
        bpy.data.images.remove(im)
    for ob in obs:
        if ob.data.uv_layers.get('Cu'):
            ob.data.uv_layers.remove(ob.data.uv_layers['Cu'])
        ob.data.color_attributes.remove(ob.data.color_attributes['Col'])
    for m in temp.values():
        bpy.data.materials.remove(m)
    return file


def op_export(req):
    tmp = tempfile.mkdtemp(prefix='amee-xuat-')
    try:
        return export_file(req, tmp)
    finally:
        clear_scene()
        for im in [x for x in bpy.data.images if x.filepath and bpy.path.abspath(x.filepath).startswith(tmp)]:
            bpy.data.images.remove(im)
        shutil.rmtree(tmp, ignore_errors=True)


def export_file(req, tmp):
    D, obs = populate(req, export=True)
    ext = os.path.splitext(req['file'])[1].lower()
    if ext != '.blend':
        settle_colors(req['doc'], obs, req.get('look') or {}, ext == '.glb' and not req.get('engine'), ext, tmp)
    if req.get('lod') is not None:
        # Một lưới tĩnh mỗi mức, cùng gốc, giữ các vật liệu khi nối.
        bpy.ops.object.select_all(action='DESELECT')
        joined = []
        for ob in obs.values():
            if ob.type != 'MESH':
                continue
            world = ob.matrix_world.copy()
            ob.parent = None
            ob.data.transform(world)
            if world.determinant() < 0:
                ob.data.flip_normals()
            ob.matrix_world = Matrix()
            mat = ob.material_slots[0].material
            ob.material_slots[0].link = 'DATA'
            ob.material_slots[0].material = mat
            ob.select_set(True)
            joined.append(ob)
        for ob in obs.values():
            if ob.type != 'MESH':
                bpy.data.objects.remove(ob, do_unlink=True)
        one = bpy.context.view_layer.objects.active = joined[0]
        if len(joined) > 1:
            bpy.ops.object.join()
        one.name = one.data.name = 'Mesh_LOD' + str(req['lod'])
        bpy.context.view_layer.update()
    clips = req.get('clips') or []
    if clips or req['doc'].get('rig'):
        rig_up(D, obs, clips, int(req.get('fps') or 24), set(req.get('world') or []))
    if ext == '.glb':
        bpy.ops.export_scene.gltf(filepath=req['file'], export_format='GLB', export_animations=bool(clips), export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_yup=True, export_vertex_color='MATERIAL')
    elif ext == '.blend':
        bpy.ops.wm.save_as_mainfile(filepath=req['file'], copy=True, compress=True)
    elif ext == '.fbx':
        engine = req.get('engine') or ''
        # Ghi trục vào lưới thì sạch Transform nhưng đặt sai vị trí bộ phận con, nên chỉ dùng khi không có cha con.
        still = not req['doc'].get('rig') and not clips and not any(p.get('parent') for p in req['doc']['parts'])
        if engine == 'unity' and still:
            upright(req['doc'], obs)
        # Unity: ghi thẳng tỉ lệ 1 và xoay trục vào lưới để Transform sạch (Blender không xoay được lưới có xương). Unreal: pháp tuyến theo mặt để giữ cạnh cứng.
        more = {'apply_scale_options': 'FBX_SCALE_ALL', 'bake_space_transform': still} if engine == 'unity' else {'axis_forward': '-Y', 'axis_up': 'Z', 'mesh_smooth_type': 'FACE'} if engine == 'unreal' else {}
        if req['doc'].get('rig'):
            S = bpy.context.scene
            S.frame_set(-5)   # FBX lấy khung đang đứng làm dáng mặc định: đứng trước mọi động tác để ra dáng nghỉ
            bpy.context.view_layer.update()
        bpy.ops.export_scene.fbx(filepath=req['file'], **more, path_mode='COPY', embed_textures=True, add_leaf_bones=False, bake_anim=bool(clips),
                                 bake_anim_use_all_actions=False, bake_anim_use_nla_strips=True, bake_anim_simplify_factor=0)
    elif ext == '.obj':
        bpy.ops.wm.obj_export(filepath=req['file'], path_mode='COPY', export_pbr_extensions=True)
    else:
        raise Broken('định dạng không hỗ trợ')
    return {'file': req['file'], 'size': os.path.getsize(req['file'])}


def mesh_json(me):
    """Lưới ⇒ JSON lưu lâu dài (đọc lại bằng src_mesh)."""
    ca, uv = me.color_attributes.get('Col'), me.uv_layers[0] if me.uv_layers else None
    if ca and ca.domain != 'CORNER':
        ca = None
    return {'v': [round(float(x), 6) for x in grab(me.vertices, 'co', len(me.vertices) * 3, np.float32)],
            'f': [list(p.vertices) for p in me.polygons],
            'c': [[[round(x, 4) for x in ca.data[i].color[:3]] for i in p.loop_indices] for p in me.polygons] if ca else None,
            'uv': [[[round(x, 5) for x in uv.uv[i].vector] for i in p.loop_indices] for p in me.polygons] if uv else None,
            's': [int(p.use_smooth) for p in me.polygons], 'sharp': [list(e.vertices) for e in me.edges if e.use_edge_sharp]}


def op_freeze(req):
    ent = Doc(req['doc']).build(req['part'])
    if ent['broken'] or not ent['stats']['tris']:
        raise Broken('bộ phận đang lỗi hoặc không có lưới')
    with open(req['file'], 'w', encoding='utf8') as fh:
        json.dump(mesh_json(ent['mesh']), fh, separators=(',', ':'))
    return {'stats': ent['stats']}


def save_image(img, file):
    if not img.has_data and not img.pixels:
        return None
    img.file_format = 'PNG'
    img.save(filepath=file)
    return file


def base_color(sock, img):
    """Màu nền của vật liệu nhập vào: nhân các hằng số qua những nút Mix, gặp ảnh thì ghi lại vào img."""
    if not sock.is_linked:
        return Vector(sock.default_value[:3])
    n = sock.links[0].from_node
    if n.type == 'TEX_IMAGE' and n.image:
        img.append(n.image)
    if n.type in ('MIX', 'MIX_RGB'):
        out = Vector((1, 1, 1))
        for s in [s for s in n.inputs if s.type == 'RGBA' and s.enabled]:
            c = base_color(s, img)
            out = Vector([a * b for a, b in zip(out, c)])
        return out
    return Vector((1, 1, 1))


def trim_floor(bm):
    """Chỉ xét đảo rời: dải rất bẹt sát đất. Không cắt một phần của đảo."""
    islands = []
    for v in bm.verts:
        v.tag = False
    for v in bm.verts:
        if v.tag:
            continue
        v.tag = True
        group = [v]
        for p in group:
            for e in p.link_edges:
                q = e.other_vert(p)
                if not q.tag:
                    q.tag = True
                    group.append(q)
        islands.append(group)
    if len(islands) < 2:
        return 0
    def bounds(group):
        xyz = np.array([v.co[:] for v in group], dtype=np.float32)
        return xyz.min(0), xyz.max(0)
    main = max(islands, key=len)
    lo, hi = bounds(main)
    span = max(hi-lo)
    remove = []
    for group in islands:
        if group is main:
            continue
        a, b = bounds(group)
        x, y, z = b-a
        length, width = max(x, y), min(x, y)
        # Giữ đế rộng, khối dày, phần trên cao và vật mỏng nằm ngang.
        if (hi[2]-lo[2] > .2*span and lo[2]-.07*span < a[2] and b[2] < lo[2]+.065*span
                and z < .022*span and length > 5*z and width < .12*span
                and length > width*1.8 and length < .75*span):
            remove.extend(group)
    if remove:
        bmesh.ops.delete(bm, geom=remove, context='VERTS')
    return len(remove)


def tidy_scan(faces, size, clean, unwrap):
    """Lưới dựng từ ảnh rất dày (hàng trăm nghìn mặt): gộp một khối, giảm còn `faces` tam giác, cạnh dài nhất = size mét, đặt đứng trên sàn giữa gốc."""
    obs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    ob = bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1:
        bpy.ops.object.join()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    me = ob.data
    me.materials.clear()
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    if clean:
        trim_floor(bm)
    bm.to_mesh(me)
    bm.free()
    n = sum(len(p.vertices) - 2 for p in me.polygons)
    if n > faces:
        ob.modifiers.new('giam', 'DECIMATE').ratio = faces / n
        bpy.ops.object.modifier_apply(modifier='giam')
    co = grab(me.vertices, 'co', len(me.vertices) * 3, np.float32).reshape(-1, 3)
    lo, hi = co.min(0), co.max(0)
    co = (co - [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]]) * (size / max(hi - lo))
    me.vertices.foreach_set('co', co.astype(np.float32).ravel())
    me.shade_smooth()
    me.set_sharp_from_angle(angle=math.radians(40))
    me.update()
    if unwrap:
        only(ob)
        me.uv_layers.new(name='UVMap')
        bpy.ops.object.mode_set(mode='EDIT')
        try:
            bpy.ops.mesh.select_all(action='SELECT')
            bpy.ops.uv.smart_project(angle_limit=math.radians(65), island_margin=.004, scale_to_bounds=True)
        finally:
            bpy.ops.object.mode_set(mode='OBJECT')


def op_import(req):
    """Đọc GLB/OBJ/FBX/STL/.blend thành các bộ phận; mỗi object lưới ⇒ một file JSON trong thư mục `dir`."""
    clear_scene()
    path, ext = req['file'], os.path.splitext(req['file'])[1].lower()
    if ext in ('.glb', '.gltf'):
        bpy.ops.import_scene.gltf(filepath=path)
    elif ext == '.obj':
        bpy.ops.wm.obj_import(filepath=path)
    elif ext == '.fbx':
        bpy.ops.import_scene.fbx(filepath=path)
    elif ext == '.stl':
        bpy.ops.wm.stl_import(filepath=path)
    elif ext == '.blend':
        with bpy.data.libraries.load(path) as (src, dst):
            dst.objects = src.objects
        for o in dst.objects:
            if o:
                bpy.context.scene.collection.objects.link(o)
    else:
        raise Broken('định dạng không hỗ trợ')
    # Nhập một bộ xương ở dáng nghỉ. Đọc nhóm đỉnh thật, kể cả đỉnh tách ở đường UV.
    rigs = [x for x in bpy.context.scene.objects if x.type == 'ARMATURE']
    arm = rigs[0] if len(rigs) == 1 and 0 < len(rigs[0].data.bones) <= 120 and not req.get('faces') else None
    rig = None
    if arm:
        arm.data.pose_position = 'REST'
        bpy.context.view_layer.update()
        rig = [{'id': b.name, 'parent': b.parent.name if b.parent else None,
                'head': list(arm.matrix_world @ b.head_local), 'tail': list(arm.matrix_world @ b.tail_local)}
               for b in arm.data.bones]
    if req.get('faces'):
        tidy_scan(req['faces'], req.get('size') or 1, req.get('clean', True), req.get('unwrap', False))
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    parts, total = [], 0
    for i, o in enumerate([x for x in bpy.context.scene.objects if x.type == 'MESH'][:req.get('max', 200)]):
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), depsgraph=dg)
        total += len(me.polygons)
        if total > 600_000:
            raise Broken('model quá lớn (hơn 600.000 mặt)')
        if len(me.polygons):
            if me.color_attributes and 'Col' not in me.color_attributes:
                me.color_attributes[0].name = 'Col'
            f = os.path.join(req['dir'], f'{i}.json')
            with open(f, 'w', encoding='utf8') as fh:
                json.dump(mesh_json(me), fh, separators=(',', ':'))
            transform = o.matrix_local if req.get('roundtrip') and o.parent else o.matrix_world
            loc, q, sc = transform.decompose()
            m, mat = (o.material_slots[0].material if o.material_slots else None), None
            if m and not req.get('roundtrip'):
                bs = next((n for n in (m.node_tree.nodes if m.node_tree else []) if n.type == 'BSDF_PRINCIPLED'), None)
                tex = []
                c = base_color(bs.inputs['Base Color'], tex) if bs else m.diffuse_color
                srgb = [max(0, min(1, x * 12.92 if x <= .0031308 else 1.055 * x ** (1 / 2.4) - .055)) for x in c[:3]]
                mat = {'texture': save_image(tex[0], os.path.join(req['dir'], f'{i}.png')) if tex else None, 'name': m.name, 'color': '#' + ''.join(f'{round(x * 255):02x}' for x in srgb), 'metallic': float(bs.inputs['Metallic'].default_value) if bs else 0, 'roughness': float(bs.inputs['Roughness'].default_value) if bs else .7}
            skin = None
            if arm and o.find_armature() == arm:
                groups = {g.index: g.name for g in o.vertex_groups if g.name in arm.data.bones}
                rows = {}
                for v in me.vertices:
                    pairs = sorted([(groups[g.group], g.weight) for g in v.groups if g.group in groups and g.weight > 0],
                                   key=lambda x: -x[1])[:4]
                    total_w = sum(x[1] for x in pairs)
                    if total_w:
                        rows[str(v.index)] = [[name, w / total_w] for name, w in pairs]
                if rows:
                    skin = {'count': len(me.vertices), 'rows': rows}
            parts.append({'name': o.name, 'parent': o.parent.name if o.parent else None, 'count': len(me.vertices), 'file': f, 'skin': skin, 't': list(loc), 'r': [math.degrees(a) for a in q.to_euler('XYZ')], 's': list(sc), 'material': mat})
        bpy.data.meshes.remove(me)
    clear_scene()
    return {'parts': parts, 'rig': rig if any(p['skin'] for p in parts) else None}


def op_check(req):
    D, obs = populate(req)
    parts, boxes = [], {}
    for p in req['doc']['parts']:
        ent, ob = D.build(p['id']), obs[p['id']]
        bm = bmesh.new()
        bm.from_mesh(ent['mesh'])
        boundary = sum(1 for e in bm.edges if len(e.link_faces) == 1)
        row = {'id': p['id'], **ent['stats'], 'boundary': boundary, 'nonManifold': sum(1 for e in bm.edges if len(e.link_faces) > 2),
               'tint': mean_tint(ob, req['doc']['materials'].get(p.get('material')) or {'color': '#b8b8b8'}) if ob.type == 'MESH' else None,
               'inverted': boundary == 0 and bool(bm.faces) and bm.calc_volume(signed=True) < -1e-9,
               'zeroArea': sum(1 for f in bm.faces if f.calc_area() < 1e-10), 'uv': bool(ent['mesh'].uv_layers), 'volume': round(abs(bm.calc_volume()), 6) if boundary == 0 and bm.faces else None}
        bm.free()
        if ent['broken']:
            row['broken'] = ent['broken']
        if ob.type == 'MESH':
            boxes[p['id']] = bounds({'x': ob})
            row['min'], row['max'] = [[round(x, 4) for x in b] for b in boxes[p['id']]]
        parts.append(row)
    lo, hi = bounds(obs)
    # Gom các bộ phận có hộp bao chạm nhau (dung sai 1% kích thước): hơn một nhóm nghĩa là có mảnh lơ lửng.
    tol, groups = max(1e-4, (hi - lo).length * .01), []
    for i, a in boxes.items():
        near = [g for g in groups if any(all(a[0][k] <= boxes[j][1][k] + tol and boxes[j][0][k] <= a[1][k] + tol for k in range(3)) for j in g)]
        groups = [g for g in groups if g not in near] + [[i] + [j for g in near for j in g]]
    out = {'parts': parts, 'tris': sum(r['tris'] for r in parts if r['id'] in boxes), 'min': list(lo), 'max': list(hi), 'size': list(hi - lo), 'groups': groups}
    if req['doc'].get('type') == 'modular' and boxes:
        out['mate'] = [mate(obs, lo, hi, k) for k in (0, 1)]
    return out


def world_tris(obs):
    out = []
    for o in obs.values():
        if o.type != 'MESH' or not o.data.vertices:
            continue
        me = o.data
        me.calc_loop_triangles()
        mw = np.array(o.matrix_world)
        co = grab(me.vertices, 'co', len(me.vertices) * 3, np.float32).reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3]
        out.append(co[grab(me.loop_triangles, 'vertices', len(me.loop_triangles) * 3, np.int32).reshape(-1, 3)])
    return np.concatenate(out) if out else np.zeros((0, 3, 3))


def mate(obs, lo, hi, k, n=48):
    """Hai mép của mảnh ghép theo trục k: phần phẳng nằm đúng trên mặt lưới, và hai mép có trùng hình không (ghép cạnh nhau mới kín)."""
    tris, o = world_tris(obs), 1 - k
    # Lệch nửa ô một chút để điểm thử không rơi đúng cạnh tam giác.
    gu = lo[o] + (np.arange(n) + .497) / n * (hi[o] - lo[o])
    gz = lo[2] + (np.arange(n) + .503) / n * (hi[2] - lo[2])
    U, Z = np.meshgrid(gu, gz)
    sides = []
    for at in (lo[k], hi[k]):
        on, hit = tris[np.abs(tris[:, :, k] - at).max(axis=1) < 5e-4], np.zeros((n, n), bool)
        for t in on[:4000]:
            (ax, ay), (bx, by), (cx, cy) = t[:, (o, 2)]
            d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
            if abs(d) < 1e-12:
                continue
            i = ((by - cy) * (U - cx) + (cx - bx) * (Z - cy)) / d
            j = ((cy - ay) * (U - cx) + (ax - cx) * (Z - cy)) / d
            hit |= (i >= 0) & (j >= 0) & (i + j <= 1)
        sides.append(hit)
    a, b = sides
    both = int((a | b).sum())
    return {'a': int(a.sum()), 'b': int(b.sum()), 'same': round(float((a & b).sum()) / both, 4) if both else 0}


def op_rays(req):
    """Bắn tia từ một điểm, trả khoảng cách tới mặt gần nhất (null = lọt ra ngoài). Dùng để tìm kẽ hở khi ghép nhiều mảnh."""
    _, obs = populate(req)
    dg, sc = bpy.context.evaluated_depsgraph_get(), bpy.context.scene
    out = []
    for r in req['rays']:
        hit, loc, *_ = sc.ray_cast(dg, Vector(r['from']), Vector(r['dir']).normalized(), distance=1000)
        out.append(round((loc - Vector(r['from'])).length, 4) if hit else None)
    return {'hits': out}


OPS = {k[3:]: v for k, v in list(globals().items()) if k.startswith('op_')}


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try:
            bpy.context.scene.render.engine = eng
            break
        except TypeError:
            pass
    say({'ready': True, 'version': bpy.app.version_string})
    for line in sys.stdin:
        if not line.strip():
            continue
        t0, rid = time.perf_counter(), None
        try:
            r = json.loads(line)
            rid = r.get('id')
            res = OPS[r['op']](r)
            say({'id': rid, 'ok': True, 'ms': round((time.perf_counter() - t0) * 1000, 1), **res})
        except Exception as e:
            say({'id': rid, 'ok': False, 'error': (str(e) if isinstance(e, Broken) else f'{type(e).__name__}: {e}')[:600]})


if __name__ == '__main__':
    main()
