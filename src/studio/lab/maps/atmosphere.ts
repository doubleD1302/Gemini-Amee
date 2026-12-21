import * as T from 'three';
import { make, ctx2 } from '../../canvas';
import type { Layout } from '../mapLayout';
import { random } from '../terrain';

export function atmosphere(scene: T.Scene, m: Layout, orbit: boolean, side: boolean) {
  const sunset = m.light === 'sunset';
  const night = m.light === 'moon' || (!sunset && (m.style === 'synth' || ['twilight', 'neon'].includes(m.theme)));
  const [zenith, horizon, ridge, sun] = night
    ? ['#100f35', '#8370b7', '#3c396d', '#b4f1ff']
    : sunset
      ? ['#583481', '#ffbe80', '#aa6066', '#fff8b3']
      : m.style === 'ink'
        ? ['#a58b68', '#ffefcc', '#967662', '#fff5be']
        : ['#2d81cb', '#fff2cb', '#5492a0', '#fff8cc'];
  const w = orbit ? 512 : 3072,
    h = orbit ? 512 : 1024;
  const c = make(w, h),
    g = ctx2(c);
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, zenith);
  sky.addColorStop(orbit ? 0.6 : 0.48, horizon);
  sky.addColorStop(1, ridge);
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  const rand = random(m.seed);
  if (!orbit) {
    if (night) {
      g.fillStyle = '#fff9d4';
      for (let i = 0; i < 1800; i++) g.fillRect(rand() * w, rand() * h * 0.46, 1.5, 1.5);
    }
    // Sun disc with two falloff regions. The panorama wraps around the player.
    const x = w * 0.448,
      y = h * (sunset ? 0.427 : 0.37);
    const halo = g.createRadialGradient(x, y, 15, x, y, 140);
    halo.addColorStop(0, sun);
    halo.addColorStop(0.05, sun + 'aa');
    halo.addColorStop(0.36, sun + '50');
    halo.addColorStop(1, sun + '00');
    g.fillStyle = halo;
    g.fillRect(x - 140, y - 140, 280, 280);
    g.fillStyle = night ? '#aeaeff28' : '#fff5e2a8';
    for (let i = 0; i < 48; i++) {
      const u = rand() * w,
        v = 220 + rand() * 230;
      g.beginPath();
      for (let j = 0; j < 7; j++) {
        const a = u + j * 14;
        g.moveTo(a, v);
        g.ellipse(a, v, 12 + rand() * 32, 3 + rand() * 11, 0, 0, Math.PI * 2);
      }
      g.fill();
    }
    for (let k = 0; k < 3; k++) {
      g.fillStyle = ridge + ['62', 'a6', 'ff'][k];
      g.beginPath();
      g.moveTo(0, h);
      for (let u = 0; u <= w; u += 12) {
        const a = (u / w) * 2 * Math.PI;
        const peaks = Math.abs(Math.sin(a * 7 + k) * 29 + Math.sin(a * 19 + k) * 19 + Math.sin(a * 36) * 10);
        g.lineTo(u, 473 + k * 23 - peaks);
      }
      g.lineTo(w, h);
      g.fill();
    }
    scene.fog = new T.Fog(ridge, 7, Math.min(35, Math.max(m.cols, m.rows) * 0.88));
  }
  const texture = new T.CanvasTexture(c);
  texture.colorSpace = T.SRGBColorSpace;
  if (orbit) scene.background = texture;
  else {
    const dome = new T.Mesh(
      new T.SphereGeometry(170, 64, 32),
      new T.MeshBasicMaterial({
        map: texture,
        side: T.BackSide,
        fog: false,
        depthWrite: false,
      }),
    );
    dome.position.set(m.cols / 2, 0, m.rows / 2);
    dome.renderOrder = -1;
    scene.add(dome);
  }

  const key = new T.DirectionalLight(night ? '#a7caff' : sunset ? '#ffb579' : '#fff0d1', night ? 1.8 : 2.25);
  const span = Math.hypot(m.cols, m.rows) / 2 + 3;
  key.target.position.set(m.cols / 2, 0, m.rows / 2);
  key.position.copy(key.target.position).add(new T.Vector3(-span, span * (sunset ? 0.85 : 1.5), span * 0.6));
  key.castShadow = !side;
  Object.assign(key.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 0.2, far: span * 4 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.mapSize.setScalar(span > 36 ? 2048 : 1024);
  key.shadow.normalBias = 0.025;
  key.shadow.bias = -0.00024;
  const fill = new T.HemisphereLight(
    night ? '#c5cbff' : '#fff6eb',
    sunset ? '#a389d9' : '#b8bcdf',
    night ? 1.35 : 1.66,
  );
  scene.add(key.target, key, fill);
  return () => {
    texture.dispose();
    key.shadow.dispose();
  };
}
