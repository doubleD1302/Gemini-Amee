import { useEffect, useRef, useState } from 'react';
import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RotateCcw } from 'lucide-react';
import { tr } from '../UI';
import { atlasCols, unit, props, sideScroller, tileIndex, type Layout } from '../mapLayout';
import { colors, skyImage, terrainCanvas, type Skins } from './art';
import { move, solid, spawn } from './walk';
import { obstacle, scenery } from './obstacles';
import { atmosphere } from './atmosphere';
import { palette } from './illustration';
import { random } from '../terrain';

export type CameraMode = 'orbit' | 'first' | 'third' | 'ortho';
type Props = { map: Layout; atlas: HTMLCanvasElement; skins: Skins; mode: CameraMode };
type Batch = { shape: T.BufferGeometry; material: T.Material; transforms: T.Matrix4[] };
const shape = (kind: string) => {
  switch (kind) {
    case 'cone':
      return new T.ConeGeometry(0.5, 1, 7);
    case 'roof':
      return new T.ConeGeometry(0.7, 1, 4).rotateY(Math.PI / 4);
    case 'rock':
      return new T.DodecahedronGeometry(0.55);
    case 'cylinder':
      return new T.CylinderGeometry(0.5, 0.5, 1, 12);
    case 'tent':
      // Centre a triangular prism with a flat base inside a unit cube.
      return new T.CylinderGeometry(1 / Math.sqrt(3), 1 / Math.sqrt(3), 1, 3)
        .rotateX(-Math.PI / 2)
        .scale(1, 2 / Math.sqrt(3), 1)
        .translate(0, -1 / 6, 0);
    case 'shadow':
      return new T.CircleGeometry(0.5, 10).rotateX(-Math.PI / 2);
    case 'sprite':
      return new T.PlaneGeometry(1, 1);
    default:
      return new T.BoxGeometry(1, 1, 1);
  }
};
function geometry(scene: T.Scene, { map: m, atlas, skins, mode }: Props) {
  const groups = new Map<string, Batch>(),
    tex = new T.CanvasTexture(atlas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.magFilter = m.style === 'pixel' ? T.NearestFilter : T.LinearFilter;
  tex.minFilter = T.NearestMipmapLinearFilter;
  const p = palette(colors[m.theme], m.style ?? 'pixel', m.light ?? 'day');
  const stone = p[8],
    rnd = random(m.seed);
  const side = sideScroller(m.genre);
  // One continuous material covers meadows, water and paths in all four
  // cameras. Walls, bridges and imported tiles keep their own geometry.
  const floor = !side && terrainCanvas(m, skins, atlas, false, false);
  let floorTexture: T.CanvasTexture | undefined;
  if (floor) {
    floorTexture = new T.CanvasTexture(floor);
    floorTexture.colorSpace = T.SRGBColorSpace;
    const plane = new T.Mesh(
      new T.PlaneGeometry(m.cols, m.rows),
      new T.MeshLambertMaterial({ map: floorTexture, alphaTest: 0.5 }),
    );
    plane.position.set(m.cols / 2, 0.004, m.rows / 2);
    plane.rotation.x = -Math.PI / 2;
    plane.receiveShadow = true;
    scene.add(plane);
  }
  const dummy = new T.Object3D(),
    billboards: T.InstancedMesh[] = [];
  function add(
    kind: string,
    color: string | number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    tilt = 0,
  ) {
    const key = kind + '-' + color;
    let batch = groups.get(key);
    if (!batch) {
      const geo = shape(kind);
      let material: T.Material;
      if (typeof color === 'number') {
        const uv = geo.getAttribute('uv');
        for (let i = 0; i < uv.count; i++) {
          const u = ((color % atlasCols) + 0.02 + uv.getX(i) * 0.96) / atlasCols;
          const v = 1 - ((Math.floor(color / atlasCols) + 0.98 - uv.getY(i) * 0.96) * unit) / atlas.height;
          uv.setXY(i, u, v);
        }
        material =
          kind === 'sprite'
            ? new T.MeshBasicMaterial({ map: tex, side: T.DoubleSide, alphaTest: 0.38 })
            : new T.MeshLambertMaterial({ map: tex, alphaTest: 0.25 });
      } else
        material =
          kind === 'shadow'
            ? new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.26, depthWrite: false })
            : new T.MeshLambertMaterial({
                color,
                flatShading: true,
                emissive: ['#ffeb99', '#ffb7ff', '#63fcff'].includes(color) ? color : 0,
              });
      batch = { shape: geo, material, transforms: [] };
      groups.set(key, batch);
    }
    dummy.position.set(x, y, z);
    dummy.scale.set(w, h, d);
    dummy.rotation.z = tilt;
    dummy.updateMatrix();
    batch.transforms.push(dummy.matrix.clone());
  }
  for (let i = 0; i < m.terrain.length; i++) {
    const x = (i % m.cols) + 0.5,
      row = Math.floor(i / m.cols),
      z = row + 0.5,
      t = m.terrain[i],
      id = tileIndex(m, i, 'terrain');
    const prop = props[m.objects[i]],
      sprite = tileIndex(m, i, 'objects');
    if (side) {
      const y = m.rows - row - 0.5;
      if (t !== 0 || skins.ground) add('box', id, x, y, 0, 1, 1, t === 1 ? 1.15 : 0.32);
      if (sprite >= 0) add('sprite', sprite, x, y, 0.65, 1, 1, 1);
      continue;
    }
    const top = t === 1 ? 1.5 : t === 2 && !floor ? -0.09 : t === 5 ? 0.055 : 0;
    add('box', id, x, (top - 0.42) / 2, z, 1, top + 0.42, 1);
    if (
      ((t === 6 && !skins.grass) || (t === 0 && !skins.ground && rnd() < 0.09)) &&
      prop === 'empty' &&
      m.style !== 'synth'
    ) {
      const u = x + rnd() * 0.68 - 0.34,
        v = z + rnd() * 0.68 - 0.34;
      for (const s of [-1, 0, 1])
        add('cone', s ? p[3] : p[2], u + s * 0.07, 0.08, v, 0.075, 0.16 + rnd() * 0.16, 0.065, -s * 0.38);
      if (rnd() < 0.22) add('rock', '#ffdca4', u, 0.23, v, 0.1, 0.08, 0.1);
    }
    if (prop === 'empty') continue;
    if (t !== 2) add('shadow', '#181432', x, top + 0.012, z, 0.9, 1, 0.66);
    const custom = !skins[prop] && m.design?.assets.find((a) => a.role === prop);
    const solidModel = !skins[prop] && !custom;
    if (solidModel && prop === 'start' && (mode === 'first' || mode === 'third')) {
      // A flat ring keeps the flag from cutting through the player at spawn.
      add('cylinder', '#48efdd', x, top + 0.016, z, 0.84, 0.03, 0.84);
      add('cylinder', stone, x, top + 0.024, z, 0.61, 0.03, 0.61);
    } else {
      if (
        solidModel &&
        (obstacle(prop, p, x, top, z, add, m.theme === 'frost', sprite, m.genre === 'valley') ||
          scenery(prop, x, top, z, add))
      )
        continue;
      const scale = custom
        ? custom.size / unit
        : ['windmill', 'crane', 'reactor', 'portal', 'door', 'lamp'].includes(prop)
          ? 1.48
          : ['wheat', 'mushroom', 'coin', 'pumpkin', 'key'].includes(prop)
            ? 0.67
            : 1;
      add('sprite', sprite, x, top + scale * 0.45, z, scale, scale, 1);
    }
  }
  for (const [key, b] of groups) {
    const mesh = new T.InstancedMesh(b.shape, b.material, b.transforms.length);
    if (!side && !key.startsWith('sprite-') && !key.startsWith('shadow-')) {
      mesh.receiveShadow = true;
      mesh.castShadow = true;
    }
    b.transforms.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    if (key.startsWith('sprite-') && !side) billboards.push(mesh);
    scene.add(mesh);
  }
  const rotation = new T.Quaternion(),
    axis = new T.Vector3(0, 1, 0);
  const matrix = new T.Matrix4(),
    position = new T.Vector3(),
    scale = new T.Vector3();
  let last = Infinity;
  const face = (angle: number) => {
    if (Math.abs(angle - last) < 0.001) return;
    last = angle;
    for (const mesh of billboards) {
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        matrix.decompose(position, rotation, scale);
        rotation.setFromAxisAngle(axis, angle);
        mesh.setMatrixAt(i, matrix.compose(position, rotation, scale));
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  };
  return { face, tex, floorTexture };
}

// Simple original explorer, facing down the local -Z axis.
function explorer() {
  const group = new T.Group();
  function part(x: number, y: number, z: number, w: number, h: number, d: number, color: string) {
    const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshLambertMaterial({ color }));
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  }
  const ink = '#232647',
    coat = '#f68134',
    suit = '#fcddad';
  part(0, 0.58, 0, 0.39, 0.42, 0.26, coat);
  part(0, 0.9, 0, 0.45, 0.36, 0.4, suit);
  part(0, 0.91, -0.19, 0.4, 0.18, 0.08, ink);
  part(0, 1.09, 0, 0.5, 0.12, 0.49, coat);
  part(0, 0.6, 0.165, 0.29, 0.33, 0.15, ink);
  part(0, 0.61, 0.23, 0.21, 0.16, 0.05, '#57e9c1');
  const limbs = [-1, 1].map((s) => ({
    arm: part(s * 0.255, 0.57, 0, 0.13, 0.35, 0.17, suit),
    leg: part(s * 0.109, 0.23, 0, 0.17, 0.36, 0.2, ink),
  }));
  return {
    group,
    step: (phase: number) =>
      limbs.forEach(({ arm, leg }, i) => {
        arm.rotation.x = Math.sin(phase) * (i ? 1 : -1) * 0.52;
        leg.rotation.x = -arm.rotation.x;
        leg.position.z = arm.rotation.x * 0.22;
        arm.position.z = -leg.position.z;
      }),
  };
}
function mount(canvas: HTMLCanvasElement, props: Props) {
  const { mode, map: m } = props,
    orbit = mode === 'orbit' || mode === 'ortho',
    third = mode === 'third',
    side = sideScroller(m.genre);
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(1.75, window.devicePixelRatio));
  renderer.shadowMap.enabled = !side;
  renderer.shadowMap.type = T.PCFShadowMap;
  // Only fixed instances cast shadows. Reuse the depth pass as the camera moves.
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  const scene = new T.Scene(),
    camera =
      mode === 'ortho'
        ? new T.OrthographicCamera(-1, 1, 1, -1, 0.035, 450)
        : new T.PerspectiveCamera(orbit ? 43 : 68, 1, 0.035, 450);
  const world = geometry(scene, props);
  let backdrop: T.CanvasTexture | undefined;
  if (side && m.projection === 'side' && !props.skins.ground) {
    backdrop = new T.CanvasTexture(skyImage(m));
    backdrop.colorSpace = T.SRGBColorSpace;
    const plane = new T.Mesh(new T.PlaneGeometry(m.cols, m.rows), new T.MeshBasicMaterial({ map: backdrop }));
    plane.position.set(m.cols / 2, m.rows / 2, -0.66);
    scene.add(plane);
  }
  const clearSky = atmosphere(scene, m, orbit, side);
  const player = spawn(m),
    avatar = third ? explorer() : null;
  if (avatar) scene.add(avatar.group);
  const controls = orbit ? new OrbitControls(camera, canvas) : null;
  const target = new T.Vector3(m.cols / 2, side ? m.rows / 2 : 0, side ? 0 : m.rows / 2);
  const keys = new Set<string>();
  let pointer = -1,
    px = 0,
    py = 0,
    frame = 0,
    phase = 0,
    prev = 0;
  function render() {
    if (orbit) {
      world.face(Math.atan2(camera.position.x - controls!.target.x, camera.position.z - controls!.target.z));
    } else {
      const { x, z, yaw, pitch } = player,
        s = Math.sin(yaw),
        c = Math.cos(yaw);
      const floor = m.terrain[Math.floor(z) * m.cols + Math.floor(x)] === 5 ? 0.06 : 0;
      if (avatar) {
        avatar.group.position.set(x, floor, z);
        avatar.group.rotation.y = -yaw;
        avatar.step(phase);
        let back = 0.25;
        while (back < 3.7 && !solid(m, x - s * (back + 0.12), z + c * (back + 0.12))) back += 0.12;
        camera.position.set(x - s * back, floor + 1.65 + back * (0.32 - pitch * 0.45), z + c * back);
        camera.lookAt(x + s * 0.65, floor + 0.77 + pitch, z - c * 0.65);
      } else {
        camera.position.set(x, floor + 0.96, z);
        camera.rotation.set(pitch, -yaw, 0, 'YXZ');
      }
      world.face(-yaw);
      canvas.dataset.cell = Math.floor(x) + ',' + Math.floor(z);
    }
    renderer.render(scene, camera);
  }
  let previousFit = 0;
  function resize() {
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    const aspect = width / height;
    if (camera instanceof T.PerspectiveCamera) camera.aspect = aspect;
    camera.updateProjectionMatrix();
    if (controls) {
      const axis = (
        side ? new T.Vector3(0.2, 0.12, 1) : mode === 'ortho' ? new T.Vector3(1, 1, 1) : new T.Vector3(0.57, 0.98, 0.94)
      ).normalize();
      const right = new T.Vector3().crossVectors(camera.up, axis).normalize();
      const up = new T.Vector3().crossVectors(axis, right);
      const tangent = Math.tan(T.MathUtils.degToRad(43 / 2));
      let d = 0;
      let extent = 0;
      // Fit all eight corners, including the nearer edge of a tilted scene.
      for (const x of [0, m.cols])
        for (const y of side ? [0, m.rows] : [-0.42, 2.1])
          for (const z of side ? [-0.66, 0.66] : [0, m.rows]) {
            const v = new T.Vector3(x, y, z).sub(target);
            const half = Math.max(Math.abs(v.dot(up)), Math.abs(v.dot(right)) / aspect) * 1.04;
            extent = Math.max(extent, half);
            d = Math.max(d, v.dot(axis) + half / tangent);
          }
      if (camera instanceof T.OrthographicCamera) {
        camera.left = -extent * aspect;
        camera.right = extent * aspect;
        camera.top = extent;
        camera.bottom = -extent;
        camera.updateProjectionMatrix();
        controls.minZoom = 0.55;
        controls.maxZoom = 16;
      }
      if (!previousFit) {
        controls.target.copy(target);
        camera.position.copy(target).addScaledVector(axis, d);
      } else
        camera.position
          .sub(controls.target)
          .multiplyScalar(d / previousFit)
          .add(controls.target);
      previousFit = d;
      controls.maxDistance = d * 2;
      controls.minDistance = 2;
      controls.maxPolarAngle = side ? Math.PI * 0.86 : Math.PI * 0.49;
      controls.update();
    }
    render();
  }
  function tick(now: number) {
    frame = 0;
    const dt = Math.min(0.05, (now - (prev || now - 16)) / 1000);
    prev = now;
    const held = (key: string) => Number(keys.has(key));
    player.yaw += (held('ArrowRight') - held('ArrowLeft')) * dt * 2;
    const forward = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'));
    const right = held('KeyD') - held('KeyA'),
      amount = (dt * 3.45) / Math.max(1, Math.hypot(forward, right));
    const x = player.x,
      z = player.z;
    move(m, player, forward * amount, right * amount);
    phase += Math.hypot(x - player.x, z - player.z) * 4.4;
    if (!keys.size) {
      phase = prev = 0;
    } else frame = requestAnimationFrame(tick);
    render();
  }
  function key(e: KeyboardEvent) {
    if (
      orbit ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      !['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)
    )
      return;
    e.stopPropagation();
    e.preventDefault();
    if (e.type === 'keydown') keys.add(e.code);
    else keys.delete(e.code);
    if (!frame) frame = requestAnimationFrame(tick);
  }
  const blur = () => {
    keys.clear();
    pointer = -1;
  };
  const down = (e: PointerEvent) => {
    canvas.focus({ preventScroll: true });
    if (orbit || !e.isPrimary) return;
    canvas.setPointerCapture(e.pointerId);
    pointer = e.pointerId;
    px = e.clientX;
    py = e.clientY;
  };
  const drag = (e: PointerEvent) => {
    if (pointer !== e.pointerId) return;
    player.yaw += (e.clientX - px) * 0.007;
    player.pitch = T.MathUtils.clamp(player.pitch - (e.clientY - py) * 0.005, -0.85, 0.7);
    px = e.clientX;
    py = e.clientY;
    render();
  };
  const up = () => {
    pointer = -1;
  };
  const observer = new ResizeObserver(resize);
  resize();
  observer.observe(canvas);
  controls?.addEventListener('change', render);
  canvas.addEventListener('keydown', key);
  canvas.addEventListener('keyup', key);
  canvas.addEventListener('blur', blur);
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', drag);
  canvas.addEventListener('lostpointercapture', up);
  if (!orbit) canvas.focus({ preventScroll: true });
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    controls?.removeEventListener('change', render);
    controls?.dispose();
    canvas.removeEventListener('keydown', key);
    canvas.removeEventListener('keyup', key);
    canvas.removeEventListener('blur', blur);
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', drag);
    canvas.removeEventListener('lostpointercapture', up);
    scene.traverse((item) => {
      if (item instanceof T.Mesh) {
        item.geometry.dispose();
        item.material.dispose();
        if (item instanceof T.InstancedMesh) item.dispose();
      }
    });
    world.tex.dispose();
    world.floorTexture?.dispose();
    backdrop?.dispose();
    clearSky();
    renderer.dispose();
  };
}
export default function MapWorld(props: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [error, fail] = useState(false),
    [reset, restart] = useState(0);
  const { map, atlas, skins, mode } = props;
  useEffect(() => {
    fail(false);
    try {
      return mount(ref.current!, { map, atlas, skins, mode });
    } catch (e) {
      console.error(e);
      fail(true);
    }
  }, [map, atlas, skins, mode, reset]);
  return (
    <>
      <div className="ms-preview">
        <canvas tabIndex={0} ref={ref} aria-label={tr('Xem cảnh 3D', '3D scene')} />
        {error && (
          <p role="alert">
            {tr('Không mở được WebGL. Hãy quay lại góc nhìn 2D.', 'WebGL is unavailable. Choose a 2D view.')}
          </p>
        )}
        {mode === 'first' && !error && <i />}
      </div>
      <div className="ms-row ms-guide">
        <small>
          {mode === 'orbit' || mode === 'ortho'
            ? tr(
                'Kéo để xoay · Lăn để zoom · Kéo chuột phải để di chuyển',
                'Drag to orbit · Scroll to zoom · Right drag to pan',
              )
            : tr('Nhấp vào cảnh · WASD di chuyển · Kéo để nhìn quanh', 'Click scene · WASD to move · Drag to look')}
        </small>
        <button className="st-tool" onClick={() => restart(reset + 1)}>
          <RotateCcw size={14} />
          {tr('Đặt lại', 'Reset')}
        </button>
      </div>
    </>
  );
}
