'use strict';
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const A = require('../../desktop/studio/anim.cjs');
const { chromium } = require('@playwright/test');

exports.reference = async (svc, id) => {
  const doc = svc.session(id).doc, check = await svc.worker.request('check', { doc });
  const { parts } = await svc.sync(id), textures = {};
  for (const { texture } of Object.values(doc.materials)) {
    if (texture) textures[texture] = svc.store.getBlob(texture).toString('base64');
  }
  const clips = doc.clips.filter(c => c.tracks.length).map((c, i) => ({
    name: svc._clips(doc).clips[i].name, loop: c.loop, duration: c.length / c.fps,
    frames: [0, .19, .47, .73, .94].map(q => {
      const p = A.poseAt(doc, c, q * c.length);
      const bones = p.bones ? A.boneEnds(doc.rig.bones, p.bones) : {};
      return { q, bones: Object.fromEntries(Object.entries(bones).map(([k, v]) => [k, v.head])),
        parts: Object.fromEntries(doc.parts.filter(x => !x.hidden && x.bone !== 'auto').map(({ id }) => {
          const m = p.parts[id];
          return [id, [m[3], m[7], m[11]]];
        })) };
    })
  }));
  return { name: doc.name, size: check.size, tris: check.tris, clips, parts, items: doc.parts,
    matrices: A.partMatrices(doc, { parts: {} }, null), materials: doc.materials, textures, pixel: !!svc.look(doc).pixel };
};

exports.browserCheck = async (cases, out) => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const rows = [], errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 720 } });
    const lib = path.resolve(path.dirname(require.resolve('three')), '..');
    const modules = {
      '/view.mjs': path.join(__dirname, 'studio-three.mjs'),
      '/three.module.js': path.join(lib, 'build/three.module.js'),
      '/three.core.js': path.join(lib, 'build/three.core.js')
    };
    for (const name of ['loaders/GLTFLoader.js', 'utils/BufferGeometryUtils.js', 'utils/SkeletonUtils.js']) {
      modules['/' + name] = path.join(lib, 'examples/jsm', name);
    }
    let current;
    page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
    await page.route('**/*', route => {
      const url = new URL(route.request().url()), key = url.pathname;
      if (url.origin !== 'http://localhost') return route.abort();
      if (key === '/') return route.fulfill({ contentType: 'text/html', body: `<!DOCTYPE html><meta charset="utf-8">
        <style>body{margin:0;display:grid;grid-template-columns:repeat(3,320px);font:16px/32px Arial;text-align:center;background:#171e2a;color:white}img{display:block}</style>
        <script type="importmap">{"imports":{"three":"/three.module.js"}}</script><script type="module" src="/view.mjs"></script>` });
      if (Object.hasOwn(modules, key)) return route.fulfill({ path: modules[key], contentType: 'text/javascript' });
      if (['/glb.glb', '/godot.glb'].includes(key)) return route.fulfill({ body: current[key.slice(1,-4)], contentType: 'model/gltf-binary' });
      return route.abort();
    });
    await page.goto('http://localhost/');
    await page.waitForFunction(() => !!window.check);
    for (const c of cases) {
      current = c;
      const result = await page.evaluate(ref => window.check(ref), c.ref);
      for (const row of result) {
        const { name, tris, clips } = c.ref;
        rows.push({ name, ...row });
        const fail = reason => errors.push(name + '/' + row.fmt + ' ' + reason);
        if (row.tris !== tris || row.sizeError > .001) fail('lưới hoặc kích thước');
        if (row.clips.length !== clips.length || Math.max(row.bones, row.parts) > Math.max(...row.size) * .02) fail('động tác');
        if (row.colors.some(x => x.mean > 6 || x.changed > .06)) fail('màu');
        if (out) console.log(name, row.fmt, row.sizeError.toFixed(5), row.maps, row.gradients, row.colors.map(x => x.mean.toFixed(2) + '/' + x.changed.toFixed(3)).join(' '), row.bones, row.parts);
      }
    }
    if (out) {
      fs.writeFileSync(path.join(out, 'three.json'), JSON.stringify(rows, null, 2));
      await page.evaluate(() => Promise.all([...document.images].map(img => img.decode())));
      await page.screenshot({ path: path.join(out, 'three.png'), fullPage: true });
    }
    assert.deepEqual(errors, []);
    return rows;
  } finally { await browser.close(); }
};


