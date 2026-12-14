// Khung nhìn 3D của Studio. Lưới do Blender dựng; vị trí, vật liệu và động tác do khung nhìn áp dụng ngay nên kéo không phải chờ.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { identity, invert, mul, skin, type M4, type Pose as AnimPose } from './anim';
import type { Look, MeshRaw, ModelDoc, Part, Vec3 } from './types';

export type ShadeMode = 'real' | 'clay' | 'wire' | 'normal';
export type Tool = 'select' | 'move' | 'rotate' | 'scale';
export type EditKind = 'vert' | 'edge' | 'face';
/** Tư thế một khung hình: ma trận từng bộ phận và từng xương trong không gian model (anim.ts tính). */
export type Pose = AnimPose;
/** Đang kéo xương trong khung nhìn. turn: phép xoay trong không gian model; to: điểm đích của đầu xương. */
export interface BoneDrag { bone: string; turn?: M4; to?: Vec3; end: boolean }
export interface MeshEdit { kind: EditKind; verts: number[]; faces: number[]; edges: [number, number][] }
export interface SceneEvents {
  onPick(id: string | null, add: boolean): void;
  /** Kết thúc một lần kéo: giá trị mới (hệ toạ độ của cha). */
  onTransform(list: { part: string; t: Vec3; r: Vec3; s: Vec3 }[], tool: Tool): void;
  onMeshEdit(sel: MeshEdit): void;
  onMeshMove(verts: number[], kind: 'move' | 'scale', v: Vec3): void;
}

const D2R = Math.PI / 180;
const rnd = (v: number, k = 1e5) => { const r = Math.round(v * k) / k; return Object.is(r, -0) ? 0 : r; };
const LIME = 0xc8f169;

function bytes(b64: string) { const s = atob(b64), out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }
const f32 = (b: string) => new Float32Array(bytes(b).buffer);
const i32 = (b: string) => new Int32Array(bytes(b).buffer);

export class MeshData {
  geo = new THREE.BufferGeometry();
  pos: Float32Array; tri: Int32Array; poly: Int32Array; edges: Int32Array;
  nv: number; nf: number; hasCol: boolean; hasUv: boolean;
  /** Xương và trọng số của từng đỉnh hiển thị; chỉ có ở bộ phận uốn theo xương. */
  si: Uint8Array | null = null; sw: Float32Array | null = null;
  private _lines?: THREE.BufferGeometry;
  private _sharp?: THREE.BufferGeometry;
  constructor(raw: MeshRaw) {
    this.pos = f32(raw.pos); this.tri = i32(raw.tri); this.poly = i32(raw.poly); this.edges = i32(raw.edges);
    this.nv = this.pos.length / 3;
    let nf = 0;
    for (const p of this.poly) if (p >= nf) nf = p + 1;
    this.nf = nf;
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.tri.length * 3), 3));
    this.geo.setAttribute('normal', new THREE.BufferAttribute(f32(raw.nor), 3));
    this.hasCol = !!raw.col; this.hasUv = !!raw.uv;
    if (raw.col) this.geo.setAttribute('color', new THREE.BufferAttribute(f32(raw.col), 3));
    if (raw.uv) this.geo.setAttribute('uv', new THREE.BufferAttribute(f32(raw.uv), 2));
    this.fill(this.pos);
    if (raw.si && raw.sw) {
      const a = bytes(raw.si), w = f32(raw.sw);
      this.si = new Uint8Array(this.tri.length * 4); this.sw = new Float32Array(this.tri.length * 4);
      for (let i = 0; i < this.tri.length; i++) for (let k = 0; k < 4; k++) { this.si[i * 4 + k] = a[this.tri[i] * 4 + k]; this.sw[i * 4 + k] = w[this.tri[i] * 4 + k]; }
    }
    // Pháp tuyến trung bình theo điểm: vỏ viền toon phồng đều, không hở ở cạnh sắc.
    const n = new Float32Array(this.pos.length), src = this.geo.getAttribute('normal').array, out = new Float32Array(this.tri.length * 3);
    for (let i = 0; i < this.tri.length; i++) for (let k = 0; k < 3; k++) n[this.tri[i] * 3 + k] += src[i * 3 + k];
    for (let i = 0; i < this.nv; i++) { const l = Math.hypot(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]) || 1; for (let k = 0; k < 3; k++) n[i * 3 + k] /= l; }
    for (let i = 0; i < this.tri.length; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = n[this.tri[i] * 3 + k];
    this.geo.setAttribute('hull', new THREE.BufferAttribute(out, 3));
  }
  /** Ghi toạ độ điểm vào lưới hiển thị (dùng để xem thử khi đang kéo điểm). */
  fill(pos: Float32Array) {
    const a = this.geo.getAttribute('position') as THREE.BufferAttribute, d = a.array as Float32Array;
    for (let i = 0; i < this.tri.length; i++) { const v = this.tri[i] * 3; d[i * 3] = pos[v]; d[i * 3 + 1] = pos[v + 1]; d[i * 3 + 2] = pos[v + 2]; }
    a.needsUpdate = true;
    this.geo.computeBoundingSphere();
    this.geo.computeBoundingBox();
  }
  get lines() { if (!this._lines) { this._lines = new THREE.BufferGeometry(); this._lines.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(), 3)); this._lines.setIndex(new THREE.BufferAttribute(new Uint32Array(this.edges), 1)); } return this._lines; }
  get sharp() { return this._sharp ||= new THREE.EdgesGeometry(this.geo, 20); }
  point(v: number, out = new THREE.Vector3()) { return out.fromArray(this.pos, v * 3); }
  dispose() { this.geo.dispose(); this._lines?.dispose(); this._sharp?.dispose(); }
}

interface Node { group: THREE.Group; mesh?: THREE.Mesh; hull?: THREE.Mesh; wire?: THREE.LineSegments; key: string; bent?: THREE.BufferGeometry; from?: MeshData }

export class ModelScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private root = new THREE.Group();
  private persp = new THREE.PerspectiveCamera(38, 1, 0.01, 5000);
  private ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -2000, 5000);
  private cam: THREE.PerspectiveCamera | THREE.OrthographicCamera = this.persp;
  private orbit: OrbitControls;
  private gizmo: TransformControls;
  private hemi = new THREE.HemisphereLight(0xffffff, 0x8d8a86, 1.6);
  private key = new THREE.DirectionalLight(0xfff4e6, 2.4);
  private fill = new THREE.DirectionalLight(0xdfe8ff, 0.7);
  private grid: THREE.Group;
  private nodes = new Map<string, Node>();
  private meshes = new Map<string, MeshData>();
  private mats = new Map<string, THREE.Material>();
  private textures = new Map<string, THREE.Texture>();
  private doc: ModelDoc | null = null;
  private look: Look = {};
  private mode: ShadeMode = 'real';
  private sel: string[] = [];
  private marks = new THREE.Group();
  private pivot = new THREE.Group();
  private start: { pivot: THREE.Matrix4; list: { id: string; world: THREE.Matrix4 }[] } | null = null;
  private tool: Tool = 'select';
  private edit: { part: string; kind: EditKind; verts: Set<number>; faces: Set<number>; edges: Set<string> } | null = null;
  private over = new THREE.Group();
  private bones = new THREE.Group();
  private ghosts = new THREE.Group();
  private neighbors: (Pose | null)[] = [];
  private ghostMaterials = [0x66bfff, 0xffa567].map(color => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .28, depthWrite: false }));
  private down: { x: number; y: number; t: number } | null = null;
  private dirty = true;
  private raf = 0;
  private ro: ResizeObserver;
  private pose: Pose | null = null;
  private framed = false;
  private shown = true;

  constructor(private host: HTMLElement, private ev: SceneEvents, private loadBlob: (id: string) => Promise<Uint8Array | null>) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    host.appendChild(this.renderer.domElement);
    const dom = this.renderer.domElement;
    dom.style.touchAction = 'none';
    const pm = new THREE.PMREMGenerator(this.renderer), room = new RoomEnvironment();
    this.scene.environment = pm.fromScene(room, 0.04).texture;
    this.scene.environmentIntensity = 0.35;
    // RoomEnvironment dùng trục Y đứng; Studio dùng Z đứng.
    this.scene.environmentRotation.x = Math.PI / 2;
    pm.dispose();
    for (const c of [this.persp, this.ortho]) { c.up.set(0, 0, 1); c.position.set(2.4, -3.4, 2); }
    this.key.position.set(3, -4, 6);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.normalBias = 0.02;
    this.fill.position.set(-5, 2, 3);
    this.hemi.position.set(0, 0, 1);
    this.grid = this.makeGrid();
    this.over.renderOrder = 5;
    this.scene.add(this.root, this.ghosts, this.hemi, this.key, this.key.target, this.fill, this.grid, this.marks, this.pivot, this.over, this.bones);
    this.orbit = new OrbitControls(this.cam, dom);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.18;
    this.orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
    this.orbit.addEventListener('change', this.touch);
    this.gizmo = new TransformControls(this.cam, dom);
    this.gizmo.setSize(0.85);
    this.scene.add(this.gizmo.getHelper());
    this.gizmo.addEventListener('change', this.touch);
    this.gizmo.addEventListener('dragging-changed', e => { this.orbit.enabled = !e.value; if (e.value) this.begin(); else this.commit(); });
    this.gizmo.addEventListener('objectChange', () => this.dragging());
    dom.addEventListener('pointerdown', this.onDown);
    dom.addEventListener('pointerup', this.onUp);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.loop();
  }
  touch = () => { this.dirty = true; };
  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    if (!this.shown) return;
    if (this.orbit.update()) this.dirty = true;
    if (!this.dirty) return;
    this.dirty = false;
    this.renderer.render(this.scene, this.cam);
  };
  setVisible(v: boolean) { this.shown = v; this.dirty = true; }
  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h);
    this.persp.aspect = w / h;
    this.persp.updateProjectionMatrix();
    this.fitOrtho();
    this.dirty = true;
  }
  private fitOrtho() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight), half = this.ortho.userData.half || 1.5;
    this.ortho.left = -half * w / h; this.ortho.right = half * w / h; this.ortho.top = half; this.ortho.bottom = -half;
    this.ortho.updateProjectionMatrix();
  }
  private makeGrid() {
    const g = new THREE.Group(), make = (size: number, div: number, color: number, o: number) => { const x = new THREE.GridHelper(size, div, color, color); x.rotation.x = Math.PI / 2; (x.material as THREE.Material).transparent = true; (x.material as THREE.Material).opacity = o; (x.material as THREE.Material).depthWrite = false; return x; };
    g.add(make(20, 20, 0x9a9aa2, 0.26), make(2, 20, 0x9a9aa2, 0.16));
    const axis = (c: number, to: Vec3) => new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(...to)]), new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.7 }));
    g.add(axis(0xd86a6a, [10, 0, 0]), axis(0x7fbf6a, [0, 10, 0]));
    return g;
  }
  setGrid(v: boolean) { this.grid.visible = v; this.touch(); }

  /* ---------- dữ liệu ---------- */
  keys() { return [...this.meshes.keys()]; }
  addMesh(key: string, raw: MeshRaw) { if (!this.meshes.has(key)) this.meshes.set(key, new MeshData(raw)); }
  data(part: string) { const n = this.nodes.get(part); return n ? this.meshes.get(n.key) || null : null; }
  /** Bỏ lưới không còn dùng khi kho quá lớn. */
  prune(keep: Set<string>) {
    if (this.meshes.size < 400) return;
    for (const [k, m] of this.meshes) if (!keep.has(k)) { m.dispose(); this.meshes.delete(k); if (this.meshes.size < 200) break; }
  }
  private matKey(doc: ModelDoc, id: string | null, m: MeshData | null) {
    const d = id ? doc.materials[id] : null;
    return this.mode !== 'real' ? `${this.mode}${m?.hasCol && this.mode === 'clay' ? '' : ''}` : JSON.stringify([d || 0, this.look.shade || '', !!this.look.pixel, !!m?.hasCol, !!m?.hasUv]);
  }
  private material(doc: ModelDoc, id: string | null, m: MeshData | null): THREE.Material {
    const key = this.matKey(doc, id, m), old = this.mats.get(key);
    if (old) return old;
    let out: THREE.Material;
    if (this.mode === 'clay' || this.mode === 'wire') out = new THREE.MeshStandardMaterial({ color: 0xb5b0a7, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    else if (this.mode === 'normal') out = new THREE.MeshNormalMaterial();
    else {
      const d = (id && doc.materials[id]) || { color: '#b8b8b8', metallic: 0, roughness: 0.7, emission: 0, alpha: 1, texture: null };
      const base = { color: new THREE.Color(d.color), vertexColors: !!m?.hasCol, transparent: d.alpha < 1, opacity: d.alpha, emissive: new THREE.Color(d.color), emissiveIntensity: d.emission, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
      out = this.look.shade === 'toon' ? new THREE.MeshToonMaterial({ ...base, gradientMap: this.ramp() }) : new THREE.MeshStandardMaterial({ ...base, metalness: d.metallic, roughness: d.roughness });
      if (d.texture && m?.hasUv) void this.texture(d.texture).then(t => { if (t) { (out as THREE.MeshStandardMaterial).map = t; if (d.emission) (out as THREE.MeshStandardMaterial).emissiveMap = t; if (d.alpha < 1) out.depthWrite = false; (out as THREE.MeshStandardMaterial).alphaTest = 0.02; out.needsUpdate = true; this.touch(); } });
    }
    this.mats.set(key, out);
    return out;
  }
  private _ramp?: THREE.DataTexture;
  private ramp() {
    if (!this._ramp) { this._ramp = new THREE.DataTexture(new Uint8Array([110, 110, 110, 255, 190, 190, 190, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat); this._ramp.minFilter = this._ramp.magFilter = THREE.NearestFilter; this._ramp.needsUpdate = true; }
    return this._ramp;
  }
  private async texture(blob: string) {
    const key = blob + (this.look.pixel ? ':p' : '');
    const old = this.textures.get(key);
    if (old) return old;
    const b = await this.loadBlob(blob);
    if (!b) return null;
    const img = await createImageBitmap(new Blob([b as BlobPart], { type: 'image/png' }), { imageOrientation: 'flipY' });
    const t = new THREE.Texture(img);
    t.flipY = false;
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    if (this.look.pixel) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
    t.needsUpdate = true;
    this.textures.set(key, t);
    return t;
  }
  private clearMats() { for (const m of this.mats.values()) m.dispose(); this.mats.clear(); }
  setLook(look: Look) {
    if (JSON.stringify(look) === JSON.stringify(this.look)) return;
    this.look = look || {};
    this.clearMats();
    this.scene.environmentIntensity = 0.45 * (look.ambient ?? 0.75);
    this.hemi.intensity = 2.1 * (look.ambient ?? 0.75);
    this.key.intensity = 2.4 * (look.sun ?? 1);
    this.fill.intensity = 0.7 * (look.sun ?? 1);
    if (this.doc) this.setDoc(this.doc);
  }
  setMode(mode: ShadeMode) { if (mode === this.mode) return; this.mode = mode; this.clearMats(); if (this.doc) this.setDoc(this.doc); }

  private hullMat?: THREE.ShaderMaterial;
  /** Vật liệu vỏ viền: đẩy mặt sau ra ngoài theo pháp tuyến trung bình. */
  private outline() {
    this.hullMat ||= new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { w: { value: 0.01 } }, vertexShader: 'attribute vec3 hull; uniform float w; void main(){ vec4 p = modelMatrix * vec4(position, 1.0); vec3 n = normalize(mat3(modelMatrix) * hull); gl_Position = projectionMatrix * viewMatrix * vec4(p.xyz + n * w, 1.0); }', fragmentShader: 'void main(){ gl_FragColor = vec4(0.03, 0.03, 0.04, 1.0); }' });
    return this.hullMat;
  }
  /** Áp tài liệu vào cảnh. `keys`: khoá lưới mới của từng bộ phận (vắng = giữ lưới đang có). */
  setDoc(doc: ModelDoc, keys?: Map<string, string>) {
    this.doc = doc;
    const live = new Set(doc.parts.map(p => p.id));
    for (const [id, n] of this.nodes) if (!live.has(id)) { n.group.removeFromParent(); this.nodes.delete(id); }
    for (const p of doc.parts) if (!this.nodes.has(p.id)) { const group = new THREE.Group(); group.rotation.order = 'ZYX'; group.userData.part = p.id; this.nodes.set(p.id, { group, key: '' }); }
    for (const p of doc.parts) {
      const n = this.nodes.get(p.id)!, want = p.parent ? this.nodes.get(p.parent)!.group : this.root;
      if (n.group.parent !== want) want.add(n.group);
      if (keys?.has(p.id)) n.key = keys.get(p.id)!;
      this.place(n, p);
      this.fillNode(doc, n, p);
    }
    this.root.updateMatrixWorld(true);
    const b = this.bounds(), size = b.isEmpty() ? 1 : b.getSize(new THREE.Vector3()).length();
    if (this.hullMat) this.hullMat.uniforms.w.value = size * (this.look.outline || 0);
    const r = Math.max(1, size);
    Object.assign(this.key.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 0.01, far: r * 8 });
    const c = b.isEmpty() ? new THREE.Vector3() : b.getCenter(new THREE.Vector3());
    this.key.target.position.copy(c);
    this.key.position.copy(c).add(new THREE.Vector3(0.5, -0.7, 1).multiplyScalar(r * 2));
    this.key.shadow.camera.updateProjectionMatrix();
    if (!this.framed && !b.isEmpty()) { this.framed = true; this.frame(false); }
    if (this.edit && !live.has(this.edit.part)) this.setEdit(null);
    if (keys && this.neighbors.some(Boolean)) this.drawNeighbors();
    this.drawBones();
    this.refreshSel();
    this.touch();
  }
  private place(n: Node, p: Part) {
    const at = this.pose?.parts[p.id];
    if (at) {
      const up = p.parent ? this.pose!.parts[p.parent] : null, m = up ? mul(invert(up), at) : at;
      new THREE.Matrix4().set(...(m as Parameters<THREE.Matrix4['set']>)).decompose(n.group.position, n.group.quaternion, n.group.scale);
      return;
    }
    const { t, r, s } = p;
    n.group.position.set(...t);
    n.group.rotation.set(r[0] * D2R, r[1] * D2R, r[2] * D2R);
    n.group.scale.set(...s);
  }
  private fillNode(doc: ModelDoc, n: Node, p: Part) {
    const m = this.meshes.get(n.key) || null, drop = (o?: THREE.Object3D) => { if (o) o.removeFromParent(); };
    if (!m || p.hidden) { drop(n.mesh); drop(n.hull); drop(n.wire); n.mesh = n.hull = n.wire = undefined; return; }
    this.bend(n, p, m);
    if (!n.mesh || n.from !== m) { n.from = m; drop(n.mesh); n.mesh = new THREE.Mesh(m.geo); n.mesh.castShadow = n.mesh.receiveShadow = true; n.mesh.userData.part = p.id; n.group.add(n.mesh); drop(n.hull); drop(n.wire); n.hull = n.wire = undefined; }
    n.mesh.material = this.painted?.part === p.id && this.mode === 'real' ? this.painted.mat : this.material(doc, p.material, m);
    // Gương (co giãn âm) đảo chiều mặt: three tự xử lý theo định thức ma trận.
    const wantHull = !!this.look.outline && this.mode === 'real';
    if (wantHull && !n.hull) { n.hull = new THREE.Mesh(m.geo, this.outline()); n.hull.raycast = () => {}; n.group.add(n.hull); } else if (!wantHull && n.hull) { drop(n.hull); n.hull = undefined; }
    const body = n.bent || m.geo;
    n.mesh.geometry = body;
    n.mesh.frustumCulled = !n.bent;
    if (n.hull) { n.hull.geometry = body; n.hull.frustumCulled = !n.bent; }
    if (n.wire) n.wire.visible = !n.bent;
    if (this.mode === 'wire' && !n.wire) { n.wire = new THREE.LineSegments(m.lines, new THREE.LineBasicMaterial({ color: 0x18181b, transparent: true, opacity: 0.75 })); n.wire.raycast = () => {}; n.group.add(n.wire); } else if (this.mode !== 'wire' && n.wire) { drop(n.wire); n.wire = undefined; }
  }
  /** Uốn lưới theo xương của khung hình đang xem. */
  private bend(n: Node, p: Part, m: MeshData) {
    const mats = this.pose?.bones;
    if (!mats || !m.si || !m.sw || !this.doc?.rig || p.bone !== 'auto') { n.bent?.dispose(); n.bent = undefined; return; }
    if (!n.bent || n.from !== m) { n.bent?.dispose(); n.bent = m.geo.clone(); }
    const pos = n.bent.getAttribute('position') as THREE.BufferAttribute, nor = n.bent.getAttribute('normal') as THREE.BufferAttribute;
    skin(m.geo.getAttribute('position').array as Float32Array, m.geo.getAttribute('normal').array as Float32Array, m.si, m.sw, this.doc.rig.bones.map(b => b.id), mats, this.pose!.parts[p.id] || identity(), pos.array as Float32Array, nor.array as Float32Array);
    pos.needsUpdate = nor.needsUpdate = true;
    n.bent.computeBoundingSphere(); n.bent.computeBoundingBox();
  }
  /** Tư thế của khung hình đang xem; null = tư thế gốc. Không đụng tài liệu. */
  setPose(pose: Pose | null) {
    this.pose = pose;
    if (!this.doc) return;
    for (const p of this.doc.parts) { const n = this.nodes.get(p.id); if (n) { this.place(n, p); if (p.bone === 'auto') this.fillNode(this.doc, n, p); } }
    this.root.updateMatrixWorld(true);
    this.drawBones();
    this.refreshSel();
    this.touch();
  }

  /** Tách hai khung kề khỏi root để không tham gia đo, chọn hay xuất. */
  setNeighbors(before: Pose | null, after: Pose | null) {
    this.neighbors = [before, after];
    this.drawNeighbors();
    this.touch();
  }
  private drawNeighbors() {
    for (const child of this.ghosts.children) if (child.userData.owned) (child as THREE.Mesh).geometry.dispose();
    this.ghosts.clear();
    const doc = this.doc;
    if (!doc) return;
    this.neighbors.forEach((pose, i) => {
      if (!pose) return;
      for (const p of doc.parts) {
        const data = this.data(p.id), matrix = pose.parts[p.id];
        if (!data || p.hidden || !matrix) continue;
        let geo = data.geo;
        if (data.si && data.sw && pose.bones && doc.rig && p.bone === 'auto') {
          const src = data.geo.getAttribute('position').array as Float32Array, out = new Float32Array(src.length);
          skin(src, null, data.si, data.sw, doc.rig.bones.map(b => b.id), pose.bones, matrix, out, null);
          geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.BufferAttribute(out, 3));
        }
        const ghost = new THREE.Mesh(geo, this.ghostMaterials[i]);
        ghost.userData.owned = geo !== data.geo;
        ghost.matrixAutoUpdate = false;
        ghost.matrix.fromArray(matrix).transpose();
        ghost.matrixWorldNeedsUpdate = true;
        ghost.raycast = () => {};
        this.ghosts.add(ghost);
      }
    });
  }

  /* ---------- xương ---------- */
  private bonePose: Record<string, { head: Vec3; tail: Vec3 }> | null = null;
  private boneSel = '';
  private bonesOn = false;
  setBones(show: boolean, pose: Record<string, { head: Vec3; tail: Vec3 }> | null = null, selected = '') {
    const sel = selected !== this.boneSel || show !== this.bonesOn;
    this.bonesOn = show; this.bonePose = pose; this.boneSel = selected;
    this.drawBones();
    if (sel || !this.gizmo.dragging) this.refreshSel();
    this.touch();
  }
  /** Đầu xương khi kéo để dời (gốc của xương gốc, ngọn của các xương khác), đầu khớp khi xoay. */
  private boneGrip() {
    const b = this.doc?.rig?.bones.find(x => x.id === this.boneSel);
    if (!b || !this.bonesOn || !this.pose?.bones) return null;
    const q = this.bonePose?.[b.id] || b;
    return new THREE.Vector3(...(this.tool === 'move' && b.parent ? q.tail : q.head));
  }
  private boneStart: THREE.Matrix4 | null = null;
  onBoneDrag: ((d: BoneDrag) => void) | null = null;
  private dragBone(end: boolean) {
    this.pivot.updateMatrix();
    const turn = this.pivot.matrix.clone().multiply(this.boneStart!.clone().invert()).transpose().elements as unknown as M4;
    this.onBoneDrag?.(this.tool === 'rotate' ? { bone: this.boneSel, turn: [...turn], end } : { bone: this.boneSel, to: this.pivot.position.toArray() as Vec3, end });
  }
  private drawBones() {
    this.bones.clear();
    if (!this.bonesOn || !this.doc?.rig) return;
    for (const b of this.doc.rig.bones) {
      const q = this.bonePose?.[b.id] || b, a = new THREE.Vector3(...q.head), z = new THREE.Vector3(...q.tail), len = a.distanceTo(z);
      const geo = new THREE.ConeGeometry(len * 0.09, len, 4), m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: b.id === this.boneSel ? LIME : 0x7aa7ff, depthTest: false, transparent: true, opacity: b.id === this.boneSel ? 0.95 : 0.5 }));
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), z.clone().sub(a).normalize());
      m.position.copy(a).add(z).multiplyScalar(0.5);
      m.renderOrder = 8;
      m.userData.bone = b.id;
      this.bones.add(m);
    }
  }
  onBone: ((id: string) => void) | null = null;

  /* ---------- chọn ---------- */
  select(ids: string[]) { this.sel = ids; this.refreshSel(); this.touch(); }
  setTool(tool: Tool) { this.tool = tool; this.refreshSel(); this.touch(); }
  setSpace(space: 'local' | 'world') { this.gizmo.setSpace(space); this.touch(); }
  setSnap(on: boolean) { this.gizmo.setTranslationSnap(on ? 0.1 : null); this.gizmo.setRotationSnap(on ? 15 * D2R : null); this.gizmo.setScaleSnap(on ? 0.1 : null); }
  /** Các bộ phận được chọn, bỏ bộ phận con đã đi theo cha. */
  private tops() { const set = new Set(this.sel); return this.sel.filter(id => { for (let p = this.doc?.parts.find(x => x.id === id)?.parent; p; p = this.doc?.parts.find(x => x.id === p)?.parent) if (set.has(p)) return false; return this.nodes.has(id); }); }
  private refreshSel() {
    this.marks.clear();
    const dragging = this.gizmo.dragging;
    if (!this.edit) for (const id of this.sel) {
      const n = this.nodes.get(id), m = n && this.meshes.get(n.key);
      if (!n || !m || !n.mesh || n.bent) continue;
      const l = new THREE.LineSegments(m.sharp, new THREE.LineBasicMaterial({ color: LIME, transparent: true, opacity: 0.95 }));
      l.matrixAutoUpdate = false;
      l.matrix.copy(n.group.matrixWorld);
      this.marks.add(l);
    }
    if (dragging) return;
    this.gizmo.detach();
    if (this.tool === 'select') return;
    const grip = this.tool === 'scale' ? null : this.boneGrip();
    if (grip) { this.pivot.position.copy(grip); this.pivot.rotation.set(0, 0, 0); this.pivot.scale.set(1, 1, 1); this.gizmo.setMode(this.tool === 'move' ? 'translate' : 'rotate'); this.gizmo.attach(this.pivot); return; }
    this.gizmo.setMode(this.tool === 'move' ? 'translate' : this.tool);
    if (this.edit) { if (this.editVerts().length) { this.centerEdit(); this.gizmo.attach(this.pivot); } return; }
    const tops = this.tops().filter(id => !this.doc?.parts.find(p => p.id === id)?.locked);
    if (tops.length === 1) this.gizmo.attach(this.nodes.get(tops[0])!.group);
    else if (tops.length > 1) {
      const b = new THREE.Box3();
      for (const id of tops) b.expandByObject(this.nodes.get(id)!.group);
      this.pivot.position.copy(b.getCenter(new THREE.Vector3())); this.pivot.rotation.set(0, 0, 0); this.pivot.scale.set(1, 1, 1);
      this.gizmo.attach(this.pivot);
    }
  }
  private begin() {
    this.pivot.updateMatrixWorld(true);
    if (this.boneGrip() && this.gizmo.object === this.pivot) { this.boneStart = this.pivot.matrixWorld.clone(); return; }
    this.start = { pivot: this.pivot.matrixWorld.clone(), list: this.tops().map(id => ({ id, world: this.nodes.get(id)!.group.matrixWorld.clone() })) };
  }
  private dragging() {
    if (this.boneStart) { this.dragBone(false); this.touch(); return; }
    if (this.edit) { this.dragEdit(); this.touch(); return; }
    if (this.gizmo.object === this.pivot && this.start) {
      this.pivot.updateMatrixWorld(true);
      const delta = this.pivot.matrixWorld.clone().multiply(this.start.pivot.clone().invert());
      for (const s of this.start.list) {
        const g = this.nodes.get(s.id)!.group, w = delta.clone().multiply(s.world);
        w.premultiply(g.parent!.matrixWorld.clone().invert()).decompose(g.position, g.quaternion, g.scale);
      }
    }
    this.root.updateMatrixWorld(true);
    let i = 0;
    for (const id of this.sel) { const n = this.nodes.get(id); if (n?.mesh && this.meshes.get(n.key)) (this.marks.children[i++] as THREE.LineSegments | undefined)?.matrix.copy(n.group.matrixWorld); }
    this.touch();
  }
  private read(id: string) {
    const g = this.nodes.get(id)!.group;
    return { part: id, t: g.position.toArray().map(v => rnd(v)) as Vec3, r: [g.rotation.x, g.rotation.y, g.rotation.z].map(v => rnd(v / D2R, 1e3)) as Vec3, s: g.scale.toArray().map(v => rnd(v)) as Vec3 };
  }
  private commit() {
    if (this.boneStart) { this.dragBone(true); this.boneStart = null; this.refreshSel(); return; }
    if (this.edit) { this.commitEdit(); return; }
    const list = this.gizmo.object === this.pivot ? (this.start?.list || []).map(x => x.id) : this.tops().slice(0, 1);
    this.start = null;
    if (list.length) this.ev.onTransform(list.map(id => this.read(id)), this.tool);
  }

  /* ---------- chuột ---------- */
  private onDown = (e: PointerEvent) => { if (e.button === 0) this.down = { x: e.clientX, y: e.clientY, t: performance.now() }; };
  private onUp = (e: PointerEvent) => {
    const d = this.down;
    this.down = null;
    if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4 || this.gizmo.dragging || this.gizmo.axis) return;
    const ray = this.ray(e.clientX, e.clientY), add = e.shiftKey || e.ctrlKey;
    if (this.bonesOn && this.onBone) { const b = ray.intersectObjects(this.bones.children, false)[0]; if (b) { this.onBone(b.object.userData.bone); return; } }
    if (this.edit) { this.pickEdit(ray, e, add); return; }
    const hit = ray.intersectObjects(this.pickables(), false)[0];
    this.ev.onPick(hit ? hit.object.userData.part : null, add);
  };
  private pickables() { return [...this.nodes.values()].flatMap(n => (n.mesh ? [n.mesh] : [])); }
  private ray(x: number, y: number) {
    const r = this.renderer.domElement.getBoundingClientRect(), rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.cam);
    return rc;
  }
  partAt(x: number, y: number) { const h = this.ray(x, y).intersectObjects(this.pickables(), false)[0]; return h ? { part: h.object.userData.part as string, point: h.point.toArray() as Vec3 } : null; }
  brushPoint(id:string,x:number,y:number) {
    const mesh=this.nodes.get(id)?.mesh;
    if(!mesh)return null;
    const hit=this.ray(x,y).intersectObject(mesh,false)[0];
    return hit?mesh.worldToLocal(hit.point.clone()).toArray() as Vec3:null;
  }
  /** Điểm và hướng của mặt model dưới con trỏ (để vẽ thẳng lên bề mặt). */
  surfaceAt(x: number, y: number) {
    const h = this.ray(x, y).intersectObjects(this.pickables(), false)[0];
    return h?.face ? { part: h.object.userData.part as string, p: h.point.toArray() as Vec3, n: h.face.normal.clone().transformDirection(h.object.matrixWorld).toArray() as Vec3, uv: h.uv ? [h.uv.x, h.uv.y] as [number, number] : null } : null;
  }
  /** Lưới của một bộ phận trong không gian chung + UV, đã tách theo tam giác. */
  surface(part: string) {
    const m = this.data(part), g = m?.geo, uv = g?.getAttribute('uv');
    if (!m || !g || !uv) return null;
    const pos = new Float32Array(m.tri.length * 3), src = g.getAttribute('position'), v = new THREE.Vector3(), w = this.worldOf(part);
    for (let i = 0; i < m.tri.length; i++) v.fromBufferAttribute(src, i).applyMatrix4(w).toArray(pos, i * 3);
    return { pos, uv: (uv.array as Float32Array).slice() };
  }
  /** Bản đồ trọng số tạm, không sửa lưới dùng chung giữa các bộ phận. */
  weightView(part: string, colors: Float32Array) {
    const m = this.data(part);
    if (!m) return;
    const geo = new THREE.BufferGeometry(), attr = new THREE.BufferAttribute(colors, 3);
    geo.setAttribute('position', m.geo.getAttribute('position').clone());
    geo.setAttribute('color', attr);
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(this.worldOf(part));
    mesh.matrixWorldNeedsUpdate = true;
    this.scene.add(mesh);
    this.touch();
    const point = new THREE.Vector3();
    return {
      distance: (i: number, p: Vec3) => {
        m.point(i, point).applyMatrix4(mesh.matrix);
        return Math.hypot(point.x - p[0], point.y - p[1], point.z - p[2]);
      },
      update: () => { attr.needsUpdate = true; this.touch(); },
      dispose: () => { mesh.removeFromParent(); geo.dispose(); mat.dispose(); this.touch(); }
    };
  }
  get canvas() { return this.renderer.domElement; }
  private painted: { part: string; mat: THREE.Material; tex: THREE.CanvasTexture } | null = null;
  /** Cho một bộ phận hiện thẳng một canvas làm ảnh phủ trong lúc vẽ; null = trả về vật liệu thật. */
  paintOn(part: string | null, canvas?: HTMLCanvasElement) {
    this.painted?.mat.dispose(); this.painted?.tex.dispose(); this.painted = null;
    const p = part && this.doc?.parts.find(x => x.id === part);
    if (p && canvas) {
      const tex = new THREE.CanvasTexture(canvas), mat = this.material(this.doc!, p.material, this.data(p.id)).clone() as THREE.MeshStandardMaterial;
      tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 4;
      if (this.look.pixel) { tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false; }
      mat.map = tex; mat.needsUpdate = true;
      this.painted = { part: p.id, mat, tex };
    }
    if (this.doc) this.setDoc(this.doc);
  }
  refreshPaint() { if (this.painted) { this.painted.tex.needsUpdate = true; this.touch(); } }

  /* ---------- sửa điểm / cạnh / mặt ---------- */
  setEdit(e: { part: string; kind: EditKind } | null) {
    if (!e) this.edit = null;
    else if (!this.edit || this.edit.part !== e.part) this.edit = { ...e, verts: new Set(), faces: new Set(), edges: new Set() };
    else if (this.edit.kind !== e.kind) { const v = new Set(this.editVerts()); this.edit = { ...e, verts: v, faces: new Set(), edges: new Set() }; if (e.kind !== 'vert') this.edit.verts = new Set(); }
    this.drawEdit();
    this.refreshSel();
    this.emitEdit();
    this.touch();
  }
  clearEditSel() { if (!this.edit) return; this.edit.verts.clear(); this.edit.faces.clear(); this.edit.edges.clear(); this.drawEdit(); this.refreshSel(); this.emitEdit(); this.touch(); }
  selectAllEdit() {
    const m = this.edit && this.data(this.edit.part);
    if (!this.edit || !m) return;
    if (this.edit.kind === 'vert') for (let i = 0; i < m.nv; i++) this.edit.verts.add(i);
    else if (this.edit.kind === 'face') for (let i = 0; i < m.nf; i++) this.edit.faces.add(i);
    else for (let i = 0; i < m.edges.length; i += 2) this.edit.edges.add(`${m.edges[i]},${m.edges[i + 1]}`);
    this.drawEdit(); this.refreshSel(); this.emitEdit(); this.touch();
  }
  private edgeList(): [number, number][] { return this.edit ? [...this.edit.edges].map(k => k.split(',').map(Number) as [number, number]) : []; }
  private editVerts(): number[] {
    const e = this.edit, m = e && this.data(e.part);
    if (!e || !m) return [];
    if (e.kind === 'vert') return [...e.verts];
    if (e.kind === 'edge') return [...new Set(this.edgeList().flat())];
    const out = new Set<number>();
    for (let i = 0; i < m.poly.length; i++) if (e.faces.has(m.poly[i])) for (let k = 0; k < 3; k++) out.add(m.tri[i * 3 + k]);
    return [...out];
  }
  private emitEdit() { const e = this.edit; this.ev.onMeshEdit(e ? { kind: e.kind, verts: this.editVerts(), faces: [...e.faces], edges: this.edgeList() } : { kind: 'vert', verts: [], faces: [], edges: [] }); }
  private worldOf(part: string) { return this.nodes.get(part)!.group.matrixWorld; }
  private centerEdit() {
    const e = this.edit!, m = this.data(e.part)!, c = new THREE.Vector3(), v = new THREE.Vector3(), ids = this.editVerts(), w = this.worldOf(e.part);
    for (const i of ids) c.add(m.point(i, v));
    c.divideScalar(Math.max(1, ids.length));
    this.pivot.position.copy(c).applyMatrix4(w);
    const q = new THREE.Quaternion();
    w.decompose(new THREE.Vector3(), q, new THREE.Vector3());
    this.pivot.quaternion.copy(q);
    this.pivot.scale.set(1, 1, 1);
    this.pivot.updateMatrixWorld(true);
  }
  private pickEdit(ray: THREE.Raycaster, e: PointerEvent, add: boolean) {
    const ed = this.edit!, n = this.nodes.get(ed.part), m = this.data(ed.part);
    if (!n?.mesh || !m) return;
    const hit = ray.intersectObject(n.mesh, false)[0], r = this.renderer.domElement.getBoundingClientRect(), w = this.worldOf(ed.part), p = new THREE.Vector3();
    const toggle = <T,>(set: Set<T>, k: T) => { if (!add) { const only = set.size === 1 && set.has(k); set.clear(); if (!only) set.add(k); } else if (set.has(k)) set.delete(k); else set.add(k); };
    const screen = (v: number): [number, number, number] => { m.point(v, p).applyMatrix4(w); const d = p.distanceTo(this.cam.position); p.project(this.cam); return [(p.x + 1) / 2 * r.width + r.left, (1 - p.y) / 2 * r.height + r.top, d]; };
    const near = hit ? hit.distance * 1.03 + 1e-4 : Infinity;
    if (ed.kind === 'face') { if (hit) toggle(ed.faces, m.poly[hit.faceIndex!]); else if (!add) ed.faces.clear(); }
    else if (ed.kind === 'vert') {
      let best = -1, bd = 14;
      for (let i = 0; i < m.nv; i++) { const [x, y, d] = screen(i), k = Math.hypot(x - e.clientX, y - e.clientY); if (k < bd && d <= near + 0.02 * d) { bd = k; best = i; } }
      if (best >= 0) toggle(ed.verts, best); else if (!add) ed.verts.clear();
    } else {
      let best = '', bd = 10;
      for (let i = 0; i < m.edges.length; i += 2) {
        const [ax, ay, ad] = screen(m.edges[i]), [bx, by, dd] = screen(m.edges[i + 1]), L = (bx - ax) ** 2 + (by - ay) ** 2 || 1, u = Math.min(1, Math.max(0, ((e.clientX - ax) * (bx - ax) + (e.clientY - ay) * (by - ay)) / L));
        const k = Math.hypot(ax + u * (bx - ax) - e.clientX, ay + u * (by - ay) - e.clientY), d = ad + u * (dd - ad);
        if (k < bd && d <= near + 0.02 * d) { bd = k; best = `${m.edges[i]},${m.edges[i + 1]}`; }
      }
      if (best) toggle(ed.edges, best); else if (!add) ed.edges.clear();
    }
    this.drawEdit();
    this.refreshSel();
    this.emitEdit();
    this.touch();
  }
  private drawEdit(pos?: Float32Array) {
    for (const c of [...this.over.children]) { (c as THREE.Mesh).geometry.dispose(); ((c as THREE.Mesh).material as THREE.Material).dispose(); this.over.remove(c); }
    const e = this.edit, m = e && this.data(e.part);
    if (!e || !m) return;
    const P = pos || m.pos, w = this.worldOf(e.part), add = (o: THREE.Object3D) => { o.matrixAutoUpdate = false; o.matrix.copy(w); this.over.add(o); };
    const lines = new THREE.BufferGeometry();
    lines.setAttribute('position', new THREE.BufferAttribute(P.slice(), 3));
    lines.setIndex(new THREE.BufferAttribute(new Uint32Array(m.edges), 1));
    add(new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: 0x1d1d22, transparent: true, opacity: 0.85 })));
    const pick = (ids: number[]) => { const g = new THREE.BufferGeometry(), a = new Float32Array(ids.length * 3); ids.forEach((v, i) => a.set(P.subarray(v * 3, v * 3 + 3), i * 3)); g.setAttribute('position', new THREE.BufferAttribute(a, 3)); return g; };
    if (e.kind === 'vert') {
      if (m.nv <= 20000) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P.slice(), 3)); add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x26262b, size: 5, sizeAttenuation: false }))); }
      if (e.verts.size) add(new THREE.Points(pick([...e.verts]), new THREE.PointsMaterial({ color: LIME, size: 9, sizeAttenuation: false, depthTest: false })));
    } else if (e.kind === 'edge') { if (e.edges.size) add(new THREE.LineSegments(pick(this.edgeList().flat()), new THREE.LineBasicMaterial({ color: LIME, depthTest: false }))); }
    else if (e.faces.size) {
      const ids: number[] = [];
      for (let i = 0; i < m.poly.length; i++) if (e.faces.has(m.poly[i])) ids.push(m.tri[i * 3], m.tri[i * 3 + 1], m.tri[i * 3 + 2]);
      add(new THREE.Mesh(pick(ids), new THREE.MeshBasicMaterial({ color: LIME, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthTest: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })));
    }
  }
  private editDelta() {
    const e = this.edit!, w = this.worldOf(e.part), inv = w.clone().invert(), a = new THREE.Vector3().setFromMatrixPosition(this.start!.pivot).applyMatrix4(inv), b = this.pivot.position.clone().applyMatrix4(inv);
    return { center: a, d: b.sub(a), s: this.pivot.scale.clone() };
  }
  private dragEdit() {
    const e = this.edit!, m = this.data(e.part);
    if (!m || !this.start) return;
    const { center, d, s } = this.editDelta(), out = m.pos.slice();
    for (const v of this.editVerts()) for (let k = 0; k < 3; k++) { const i = v * 3 + k, c = center.getComponent(k); out[i] = this.tool === 'scale' ? c + (m.pos[i] - c) * s.getComponent(k) : m.pos[i] + d.getComponent(k); }
    m.fill(out);
    this.drawEdit(out);
  }
  private commitEdit() {
    const e = this.edit!, verts = this.editVerts(), m = this.data(e.part);
    if (!m || !this.start || !verts.length) return;
    const { d, s } = this.editDelta();
    this.start = null;
    const v = (this.tool === 'scale' ? s : d).toArray().map(x => rnd(x, 1e6)) as Vec3, still = this.tool === 'scale' ? v.every(x => x === 1) : v.every(x => x === 0);
    if (still) m.fill(m.pos); else this.ev.onMeshMove(verts, this.tool === 'scale' ? 'scale' : 'move', v);
  }
  /** Lệnh sửa lưới bị từ chối ⇒ trả lưới về như cũ. */
  resetEdit() { if (!this.edit) return; const m = this.data(this.edit.part); if (m) m.fill(m.pos); this.drawEdit(); this.refreshSel(); this.touch(); }
  /** Sau khi Blender dựng lại: lưới đổi số điểm/mặt thì lựa chọn cũ không còn đúng. */
  afterSync(sameTopology: boolean) { if (!this.edit) return; if (!sameTopology) { this.edit.verts.clear(); this.edit.faces.clear(); this.edit.edges.clear(); } this.drawEdit(); this.refreshSel(); this.emitEdit(); this.touch(); }

  /* ---------- góc nhìn ---------- */
  bounds(ids?: string[]) {
    const b = new THREE.Box3();
    if (ids?.length) { for (const id of ids) { const n = this.nodes.get(id); if (n) b.expandByObject(n.group); } } else b.expandByObject(this.root);
    return b;
  }
  /** Vị trí cục bộ của bộ phận nếu chuyển sang cha khác mà vẫn đứng nguyên chỗ. */
  localFor(part: string, parent: string | null) {
    const n = this.nodes.get(part), p = parent ? this.nodes.get(parent) : null;
    if (!n) return null;
    this.root.updateMatrixWorld(true);
    const m = n.group.matrixWorld.clone();
    if (p) m.premultiply(p.group.matrixWorld.clone().invert());
    const t = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), e = new THREE.Euler();
    m.decompose(t, q, s);
    e.setFromQuaternion(q, 'ZYX');
    return { t: t.toArray().map(v => rnd(v)) as Vec3, r: [e.x, e.y, e.z].map(v => rnd(v / D2R, 1e3)) as Vec3, s: s.toArray().map(v => rnd(v)) as Vec3 };
  }
  /** Độ dời theo hệ của cha tương ứng với một độ dời trong không gian chung. */
  offsetFor(part: string, d: Vec3): Vec3 {
    const g = this.nodes.get(part)?.group, p = this.doc?.parts.find(x => x.id === part);
    if (!g || !p) return d;
    const inv = g.parent!.matrixWorld.clone().invert(), a = new THREE.Vector3().applyMatrix4(inv), b = new THREE.Vector3(...d).applyMatrix4(inv).sub(a);
    return p.t.map((v, i) => rnd(v + b.getComponent(i))) as Vec3;
  }
  frame(selection = true) {
    const b = this.bounds(selection && this.sel.length ? this.sel : undefined);
    if (b.isEmpty()) return;
    const s = b.getBoundingSphere(new THREE.Sphere()), dir = this.cam.position.clone().sub(this.orbit.target).normalize(), r = Math.max(0.02, s.radius);
    this.orbit.target.copy(s.center);
    const aspect = Math.min(1, this.persp.aspect), dist = r / Math.sin((this.persp.fov * D2R) / 2) / aspect * 1.12;
    this.cam.position.copy(s.center).addScaledVector(dir, dist);
    this.ortho.userData.half = r * 1.25 / aspect;
    this.ortho.zoom = 1;
    this.persp.near = dist / 500; this.persp.far = dist * 100;
    this.persp.updateProjectionMatrix();
    this.fitOrtho();
    this.orbit.update();
    this.touch();
  }
  view(name: 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom' | 'free') {
    const free = name === 'free', dir: Record<string, Vec3> = { front: [0, -1, 0], back: [0, 1, 0], left: [-1, 0, 0], right: [1, 0, 0], top: [0, -0.0001, 1], bottom: [0, -0.0001, -1], free: [0.5, -0.8, 0.45] };
    const next = free ? this.persp : this.ortho, d = this.cam.position.distanceTo(this.orbit.target);
    next.position.copy(this.orbit.target).addScaledVector(new THREE.Vector3(...dir[name]).normalize(), d);
    if (next !== this.cam) { if (next === this.ortho) this.ortho.userData.half = d * Math.tan((this.persp.fov * D2R) / 2); this.ortho.zoom = 1; }
    this.cam = next;
    this.orbit.object = next;
    this.gizmo.camera = next;
    this.fitOrtho();
    this.orbit.update();
    this.touch();
  }
  /** Góc nhìn hiện tại để AI dựng đúng góc người dùng đang xem. */
  angle() { const d = this.cam.position.clone().sub(this.orbit.target); return { az: rnd(Math.atan2(d.x, -d.y) / D2R, 10), el: rnd(Math.asin(d.z / (d.length() || 1)) / D2R, 10) }; }
  shot(): string { this.gizmo.getHelper().visible = false; this.renderer.render(this.scene, this.cam); const u = this.renderer.domElement.toDataURL('image/png'); this.gizmo.getHelper().visible = true; this.touch(); return u; }

  dispose() {
    this.setNeighbors(null, null);
    this.ghostMaterials.forEach(m => m.dispose());
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.gizmo.detach();
    this.gizmo.dispose();
    this.orbit.dispose();
    this.renderer.domElement.removeEventListener('pointerdown', this.onDown);
    this.renderer.domElement.removeEventListener('pointerup', this.onUp);
    for (const m of this.meshes.values()) m.dispose();
    for (const t of this.textures.values()) t.dispose();
    this.clearMats();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
