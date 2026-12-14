// Trang độc lập. Chỉ dùng three và GLTFLoader, không nhập mã giao diện Amee.
import * as T from 'three';
import { GLTFLoader } from './loaders/GLTFLoader.js';

const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
const N = 320;
renderer.setSize(N, N);
const scene = new T.Scene(), light = new T.DirectionalLight(0xfff4e6, 2.1);
light.position.set(3, 6, 4);
scene.background = new T.Color(0x273041);
scene.add(light, new T.HemisphereLight(0xffffff, 0xbbc0cd, 2.05));
const v = () => new T.Vector3();
const axis = ([x, y, z]) => new T.Vector3(x, z, -y);
const bytes = b => Uint8Array.from(atob(b), c => c.charCodeAt(0)).buffer;
const context = document.createElement('canvas');
context.width = context.height = N;
const ctx = context.getContext('2d', { willReadFrequently: true });

// Lưới gốc do Studio đồng bộ, trước khi xuất. Mỗi góc của tam giác có màu và UV riêng.
async function original(ref) {
  const root = new T.Group(), textures = {}, cache = {};
  root.rotation.x = -Math.PI / 2;
  for (const [id, png] of Object.entries(ref.textures)) {
    const map = await new T.TextureLoader().loadAsync('data:image/png;base64,' + png);
    map.colorSpace = T.SRGBColorSpace;
    map.wrapS = map.wrapT = T.RepeatWrapping;
    if (ref.pixel) map.magFilter = map.minFilter = T.NearestFilter;
    textures[id] = map;
  }
  for (const { id, mesh, key } of ref.parts) {
    const raw = cache[key] ||= mesh, p = ref.items.find(x => x.id === id);
    if (!raw || p.hidden) continue;
    const g = new T.BufferGeometry(), positions = new Float32Array(bytes(raw.pos)), indices = new Uint32Array(bytes(raw.tri));
    const a = new Float32Array(indices.length * 3);
    indices.forEach((i, k) => a.set(positions.subarray(3*i, 3*i+3), 3*k));
    g.setAttribute('position', new T.BufferAttribute(a, 3));
    for (const [src, attr, size] of [['nor','normal',3], ['col','color',3], ['uv','uv',2]]) {
      if (raw[src]) g.setAttribute(attr, new T.BufferAttribute(new Float32Array(bytes(raw[src])), size));
    }
    const d = ref.materials[p.material] || { color: '#b8b8b8', roughness: .7, metallic: 0, alpha: 1, emission: 0 };
    const m = new T.MeshStandardMaterial({ color: d.color, vertexColors: !!raw.col, map: raw.uv && textures[d.texture] || null,
      roughness: d.roughness, metalness: d.metallic, emissive: d.color, emissiveIntensity: d.emission, opacity: d.alpha, transparent: d.alpha < 1 });
    const ob = new T.Mesh(g, m);
    ob.name = id;
    ob.matrix.set(...ref.matrices[id]);
    ob.matrixAutoUpdate = false;
    ob.matrixWorldNeedsUpdate = true;
    root.add(ob);
  }
  return root;
}

function render(root, cam, label) {
  scene.add(root);
  renderer.render(scene, cam);
  scene.remove(root);
  ctx.drawImage(renderer.domElement, 0, 0);
  if (label) {
    const cell = document.createElement('div'), img = document.createElement('img');
    img.src = context.toDataURL();
    cell.append(img, label);
    document.body.append(cell);
  }
  return ctx.getImageData(0, 0, N, N).data;
}

function compare(a, b) {
  let count = 0, sum = 0, changed = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i] === 39 && a[i+1] === 48 && a[i+2] === 65 && b[i] === 39 && b[i+1] === 48 && b[i+2] === 65) continue;
    const diff = (Math.abs(a[i]-b[i]) + Math.abs(a[i+1]-b[i+1]) + Math.abs(a[i+2]-b[i+2])) / 3;
    sum += diff;
    if (diff > 25) changed++;
    count++;
  }
  if (!count) throw Error('Ảnh trống');
  return { mean: sum / count, changed: changed / count };
}

window.check = async ref => {
  const source = await original(ref);
  source.updateMatrixWorld(true);
  const box = new T.Box3().setFromObject(source, true);
  if (box.getSize(v()).distanceTo(new T.Vector3(ref.size[0], ref.size[2], ref.size[1])) > .001) throw Error('Sai cỡ tham chiếu ' + ref.name);
  const center = box.getCenter(v()), r = box.getSize(v()).length() * .52;
  const cams = [[3,2,5], [-4,3,-5], [1,-2,4]].map(d => {
    const cam = new T.OrthographicCamera(-r, r, r, -r, .001, 12*r);
    cam.position.copy(center).addScaledVector(v().fromArray(d).normalize(), 5*r);
    cam.lookAt(center);
    return cam;
  });
  const result = [], roots = [source];
  render(source, cams[0], ref.name + ' · Studio');
  for (const fmt of ['glb', 'godot']) {
    const { scene: root, animations } = await new GLTFLoader().loadAsync('/' + fmt + '.glb');
    roots.push(root);
    const size = new T.Box3().setFromObject(root, true).getSize(v());
    const row = { fmt, size: size.toArray(), sizeError: size.distanceTo(new T.Vector3(ref.size[0], ref.size[2], ref.size[1])),
      tris: 0, maps: 0, gradients: 0, clips: animations.map(a => a.name), samples: 0, bones: 0, parts: 0 };
    result.push(row);
    root.traverse(o => {
      if (!o.isMesh) return;
      row.tris += (o.geometry.index || o.geometry.attributes.position).count / 3;
      if (o.material.map) row.maps++;
      if (o.material.vertexColors) row.gradients++;
    });
    render(root, cams[0], fmt + ' · ' + row.tris + ' tam giác');
    for (const c of ref.clips) {
      const name = c.name + (fmt === 'godot' && c.loop ? '-loop' : '');
      const clip = animations.find(a => a.name === name);
      if (!clip || Math.abs(c.duration - clip.duration) > .001) throw Error('Thiếu hoặc sai thời lượng ' + name);
      const mixer = new T.AnimationMixer(root);
      mixer.clipAction(clip).play();
      for (const f of c.frames) {
        mixer.setTime(f.q * c.duration);
        root.updateMatrixWorld(true);
        for (const kind of ['bones', 'parts']) for (const [id, pos] of Object.entries(f[kind])) {
          const node = root.getObjectByName(id);
          if (!node || (kind === 'bones' && !node.isBone)) throw Error('Thiếu ' + kind + ' ' + id);
          row[kind] = Math.max(row[kind], node.getWorldPosition(v()).distanceTo(axis(pos)));
          row.samples++;
        }
        if (fmt === 'godot' && f.q === .47) render(root, cams[0], name + ' · 47%');
      }
      mixer.stopAllAction();
    }
  }
  // Bỏ ánh sáng ở cả ba bản để đo riêng màu vật liệu × màu đỉnh × ảnh phủ.
  for (const root of roots) root.traverse(o => {
    if (!o.isMesh) return;
    const { color, map, vertexColors } = o.material;
    o.material.dispose();
    o.material = new T.MeshBasicMaterial({ color, map, vertexColors, side: T.DoubleSide });
  });
  const base = cams.map(cam => render(source, cam));
  result.forEach((row, i) => { row.colors = cams.map((cam, j) => compare(base[j], render(roots[i+1], cam))); });
  for (const root of roots) root.traverse(o => {
    if (o.isMesh) { o.geometry.dispose(); o.material.map?.dispose(); o.material.dispose(); }
  });
  return result;
};
