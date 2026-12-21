'use strict';
// SINH TỰ ĐỘNG từ src/studio/lab/mapProjection.ts. Đừng sửa tay: chạy `node scripts/make-studio-anim.cjs`.
Object.defineProperty(exports, "__esModule", { value: true });
exports.isoSize = void 0;
exports.isoBounds = isoBounds;
exports.projectPoint = projectPoint;
exports.isoCell = isoCell;
exports.isoTransform = isoTransform;
exports.obliqueBounds = obliqueBounds;
exports.obliquePoint = obliquePoint;
exports.obliqueCell = obliqueCell;
exports.obliqueTransform = obliqueTransform;
exports.lighting = lighting;
exports.lightPixels = lightPixels;
exports.horizon = horizon;
exports.isoAtlas = isoAtlas;
exports.walkIso = walkIso;
const mapLayout_cjs_1 = require("./mapLayout.cjs");
exports.isoSize = mapLayout_cjs_1.unit * 2;
const pad = mapLayout_cjs_1.unit - 4;
function isoBounds({ cols, rows }) {
    return { width: (cols + rows) * mapLayout_cjs_1.unit, height: ((cols + rows) * mapLayout_cjs_1.unit) / 2 + mapLayout_cjs_1.unit };
}
function projectPoint({ rows }, x, y) {
    return [(rows + x - y) * mapLayout_cjs_1.unit, pad + ((x + y) * mapLayout_cjs_1.unit) / 2];
}
function isoCell(grid, x, y) {
    const dx = x / mapLayout_cjs_1.unit - grid.rows, dy = (y - pad) / mapLayout_cjs_1.unit;
    const col = Math.floor(dy + dx / 2), row = Math.floor(dy - dx / 2);
    return col >= 0 && col < grid.cols && row >= 0 && row < grid.rows ? row * grid.cols + col : -1;
}
function isoTransform(g, m) {
    g.transform(1, 0.5, -1, 0.5, m.rows * mapLayout_cjs_1.unit, pad);
}
function obliqueBounds({ cols, rows }) {
    return { width: (cols + rows / 2) * mapLayout_cjs_1.unit, height: rows * mapLayout_cjs_1.unit * 0.75 + mapLayout_cjs_1.unit };
}
function obliquePoint({ rows }, x, y) {
    return [(x + (rows - y) / 2) * mapLayout_cjs_1.unit, pad + y * mapLayout_cjs_1.unit * 0.75];
}
function obliqueCell(grid, x, y) {
    const depth = (y - pad) / (mapLayout_cjs_1.unit * 0.75);
    const col = Math.floor(x / mapLayout_cjs_1.unit - (grid.rows - depth) / 2), row = Math.floor(depth);
    return col >= 0 && col < grid.cols && row >= 0 && row < grid.rows ? row * grid.cols + col : -1;
}
function obliqueTransform(g, m) {
    g.transform(1, 0, -0.5, 0.75, (m.rows * mapLayout_cjs_1.unit) / 2, pad);
}
function lighting(m, skins, projected = false, showObjects = true) {
    if (!m.style || m.style === 'pixel' || m.projection === 'side')
        return;
    const { cols, rows, terrain, objects, seed } = m;
    const iso = projected && m.projection === 'iso', oblique = projected && m.projection === 'oblique';
    const { width: w, height: h } = iso
        ? isoBounds(m)
        : oblique
            ? obliqueBounds(m)
            : { width: cols * mapLayout_cjs_1.unit, height: rows * mapLayout_cjs_1.unit };
    const data = new Uint8ClampedArray(w * h * 4);
    const night = m.light === 'moon' || m.style === 'synth';
    const dusk = m.light === 'sunset';
    const scale = 6, stride = cols * scale + 1;
    const field = new Float32Array(stride * (rows * scale + 1));
    const skip = new Uint8Array(objects.length);
    const blocked = new Set(Object.keys(skins));
    const shade = m.style === 'ink' ? [72, 34, 15] : dusk ? [47, 19, 66] : [7, 21, 57];
    const shine = m.style === 'synth' ? [38, 255, 244] : dusk ? [255, 164, 49] : [255, 226, 125];
    for (let y = 0; y <= rows * scale; y++) {
        const v = y / scale;
        for (let x = 0; x <= cols * scale; x++) {
            const u = x / scale;
            const cloud = Math.sin(seed + u * 0.43 + v * 0.36) +
                Math.sin(u * 0.7 - v * 0.44) * 0.45 +
                Math.sin(u * 1.3 + v * 0.86 + seed) * 0.21;
            const edge = (u / cols - 0.5) ** 2 + (v / rows - 0.5) ** 2;
            field[y * stride + x] = (night ? -0.12 : 0.06) + cloud * (dusk ? 0.135 : 0.094) - 0.74 * edge;
        }
    }
    const spot = (u, v, rx, ry, value) => {
        for (let y = Math.max(0, Math.floor((v - ry) * scale)); y <= Math.min(rows * scale, (v + ry) * scale); y++)
            for (let x = Math.max(0, Math.floor((u - rx) * scale)); x <= Math.min(cols * scale, (u + rx) * scale); x++) {
                const d = 1 - ((x / scale - u) / rx) ** 2 - ((y / scale - v) / ry) ** 2;
                if (d > 0)
                    field[y * stride + x] += value * d * d;
            }
    };
    const luminous = new Set(['lamp', 'torch', 'campfire', 'start', 'exit', 'portal', 'reactor']);
    for (let i = 0; i < terrain.length; i++) {
        const p = showObjects ? mapLayout_cjs_1.props[objects[i]] : 'empty';
        if (blocked.has(mapLayout_cjs_1.ground[terrain[i]]) || blocked.has(p))
            skip[i] = 1;
        const x = i % cols, y = Math.floor(i / cols);
        if (terrain[i] === 1 && terrain[i + cols] !== 1)
            spot(x + 0.53, y + 1, 1.05, 0.61, -0.32);
        if (p === 'tree' || p === 'tower' || p === 'house')
            spot(x + 0.86, y + 0.92, 0.88, 0.52, -0.38);
        if (luminous.has(p) || (p === 'house' && night)) {
            const reach = night || dusk ? 2.15 : 1.2;
            spot(x + 0.5, y + 0.5, reach, reach, night ? 0.69 : 0.32);
        }
    }
    for (let y = 0; y < h; y++) {
        const dy = (y + 0.5 - pad) / mapLayout_cjs_1.unit;
        for (let x = 0; x < w; x++) {
            const dx = (x + 0.5) / mapLayout_cjs_1.unit;
            const v = iso ? dy - (dx - rows) / 2 : oblique ? dy / 0.75 : (y + 0.5) / mapLayout_cjs_1.unit;
            const u = iso ? dy + (dx - rows) / 2 : oblique ? dx - (rows - v) / 2 : dx;
            if (u < 0 || v < 0 || u >= cols || v >= rows || skip[Math.floor(v) * cols + Math.floor(u)])
                continue;
            const a = u * scale, b = v * scale, j = Math.floor(b) * stride + Math.floor(a);
            const fx = a % 1, fy = b % 1;
            const value = (field[j] * (1 - fx) + field[j + 1] * fx) * (1 - fy) +
                (field[j + stride] * (1 - fx) + field[j + stride + 1] * fx) * fy;
            const c = value >= 0 ? shine : shade;
            const i = (y * w + x) * 4;
            data[i] = c[0];
            data[i + 1] = c[1];
            data[i + 2] = c[2];
            data[i + 3] = Math.min(126, Math.abs(value) * 225);
        }
    }
    return { w, h, data };
}
function lightPixels(pixels, light) {
    if (!light)
        return;
    const layer = light.data;
    for (let i = 0; i < pixels.length; i += 4) {
        if (!pixels[i + 3] || !layer[i + 3])
            continue;
        const t = layer[i + 3] / 255;
        for (let k = 0; k < 3; k++)
            pixels[i + k] = Math.round(pixels[i + k] * (1 - t) + layer[i + k] * t);
    }
}
function horizon(m) {
    const w = m.cols * mapLayout_cjs_1.unit, h = m.rows * mapLayout_cjs_1.unit, data = new Uint8ClampedArray(w * h * 4);
    const pixels = new Uint32Array(data.buffer);
    let seed = m.seed;
    const roll = (n) => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return Math.floor((seed / 4294967296) * n);
    };
    function rect(x, y, a, b, rgb) {
        const color = 0xff000000 | ((rgb & 255) << 16) | (rgb & 65280) | (rgb >>> 16);
        const x1 = Math.max(0, Math.floor(x)), x2 = Math.min(w, Math.floor(x + a));
        if (x1 >= x2)
            return;
        for (let row = Math.max(0, Math.floor(y)); row < Math.min(h, Math.floor(y + b)); row++)
            pixels.fill(color, row * w + x1, row * w + x2);
    }
    const neon = m.style === 'synth' || m.theme === 'neon' || m.theme === 'steel', cold = m.theme === 'frost', warm = ['volcano', 'autumn', 'dunes'].includes(m.theme);
    const night = m.light === 'moon' || (m.light !== 'sunset' && (neon || m.theme === 'twilight'));
    const [top, bottom, far, near, accent] = m.light === 'moon'
        ? [0x0b1237, 0x7c94db, 0x384f92, 0x1d2754, 0xa2e8ff]
        : m.light === 'sunset'
            ? [0x613b87, 0xffc174, 0xb45a68, 0x66375f, 0xffe588]
            : m.style === 'ink'
                ? [0xcbaf86, 0xffeab9, 0xaf9465, 0x634937, 0xfff2c7]
                : night
                    ? [0x191b47, 0xdd6697, 0x52438b, 0x282553, 0x69edf7]
                    : warm
                        ? [0xaa5174, 0xffce7c, 0xca775c, 0x884457, 0xffdf96]
                        : cold
                            ? [0x3f80c3, 0xe4fbff, 0x94c7dc, 0x618eba, 0xf6fcff]
                            : [0x498dd4, 0xffe7b6, 0x7db9b7, 0x448487, 0xfffbcb];
    const stride = !m.style || m.style === 'pixel' ? 8 : 1;
    for (let y = 0; y < h; y += stride) {
        const f = Math.min(1, (y / h) * 1.5);
        const channel = (shift) => Math.round(((top >> shift) & 255) * (1 - f) + ((bottom >> shift) & 255) * f) << shift;
        rect(0, y, w, stride, channel(16) | channel(8) | channel(0));
    }
    const radius = Math.round(h * 0.095);
    const step = stride === 1 ? 1 : 3;
    for (let y = -radius; y <= radius; y += step) {
        const half = Math.round(Math.sqrt(radius * radius - y * y));
        if (neon && y > 0 && y % 4 === 0)
            continue;
        rect(w * 0.73 - half, h * 0.26 + y, half * 2, step, m.light === 'moon' ? 0xc4f4ff : y < 0 ? 0xffecae : 0xffb36b);
    }
    if (night) {
        for (let i = 0; i < w / 4; i++) {
            const x = roll(w), y = roll(h * 0.42);
            rect(x, y, 2, 2, 0xfff4e1);
            if (i % 11 === 0) {
                rect(x - 2, y, 6, 1, accent);
                rect(x, y - 2, 1, 6, accent);
            }
        }
    }
    else
        for (let i = 0; i < w / 95; i++) {
            const x = roll(w), y = roll(h * 0.35) + h * 0.06;
            for (let a = 0; a < 6; a++) {
                const b = roll(5) * 3;
                rect(x + a * 10, y - b, 17, b + 4, 0xfff0d8);
            }
        }
    if (stride === 1 && !neon) {
        for (let x = 0; x < w; x += 2) {
            const y = h * (0.49 + 0.058 * Math.sin(x / 61) - 0.085 * Math.abs(Math.sin(x / 85 + m.seed)));
            rect(x, y, 2, h, far);
        }
        for (let n = 0; n < w / 260; n++) {
            const x = roll(w), y = h * (0.17 + roll(16) / 100), size = 13 + roll(24);
            for (let j = -size; j < size; j++) {
                const f = 1 - Math.abs(j / size);
                rect(x + j, y, 1, size * (0.18 + f * 0.77) + roll(3), far);
                if (j % 6 === 0)
                    rect(x + j, y - size * f * 0.4, 5, size * f * 0.4 + 1, far);
            }
            rect(x - 3, y - size * 0.76, 6, size * 0.8, near);
            rect(x - 1, y - size * 0.76, 2, 4, accent);
        }
    }
    for (let k = 0; k < 2; k++) {
        const color = k ? near : far;
        if (neon) {
            for (let x = 0; x < w;) {
                const wide = 24 + roll(12) * 4, y = Math.floor(h * (0.34 + k * 0.2)) + roll(h * 0.27);
                rect(x, y, wide, h, color);
                rect(x + 8, y - 8, wide - 16, 10, color);
                if (roll(2)) {
                    rect(x + 10, y - 28, 3, 22, color);
                    rect(x + 10, y - 28, 3, 4, 0xff598e);
                }
                for (let v = y + 6; v < h; v += 11)
                    for (let u = x + 4; u < x + wide - 6; u += 10)
                        if (roll(5) < 2)
                            rect(u, v, 5, 4, roll(4) ? (k ? 0x574d9a : 0x9171be) : accent);
                x += wide + roll(8);
            }
        }
        else {
            const phase = roll(10);
            const dx = stride === 1 ? 2 : 4;
            for (let x = 0; x < w; x += dx) {
                const y = Math.round(h *
                    (0.52 +
                        k * 0.19 +
                        0.09 * Math.sin(x * 0.017 + phase) +
                        0.039 * Math.cos(x * 0.032) +
                        0.03 * Math.sin(x * 0.051 + phase)));
                rect(x, y, dx, h, color);
                if (cold && !k)
                    rect(x, y, 4, Math.max(0, h * 0.49 - y), accent);
                if (k && roll(5) === 0) {
                    const size = stride === 1 ? 6 + roll(18) : 12;
                    for (let a = 0; a < size; a++)
                        rect(x - a, y - size * 3 + 6 + a * 3, 2 * a + 1, 3, color);
                }
            }
        }
    }
    return { w, h, data };
}
function isoAtlas(input, oblique = false) {
    const width = mapLayout_cjs_1.atlasCols * mapLayout_cjs_1.unit;
    const out = new Uint8ClampedArray(input.length * 4);
    const n = input.length / 4 / mapLayout_cjs_1.unit / mapLayout_cjs_1.unit;
    for (let id = 0; id < n; id++) {
        const sx = (id % mapLayout_cjs_1.atlasCols) * mapLayout_cjs_1.unit, sy = Math.floor(id / mapLayout_cjs_1.atlasCols) * mapLayout_cjs_1.unit;
        function paint(x, y, u, v, shade = 1) {
            const src = ((sy + v) * width + sx + u) * 4;
            const dst = ((sy * 2 + y) * width * 2 + sx * 2 + x) * 4;
            for (let k = 0; k < 3; k++)
                out[dst + k] = input[src + k] * shade;
            out[dst + 3] = input[src + 3];
        }
        const kind = (0, mapLayout_cjs_1.terrainKind)(id);
        if (kind < 0) {
            const size = oblique ? 28 : 32;
            for (let y = 0; y < size; y++)
                for (let x = 0; x < size; x++)
                    paint(x + (oblique ? 4 : 8), y + (oblique ? 6 : 7), Math.floor((x * mapLayout_cjs_1.unit) / size), Math.floor((y * mapLayout_cjs_1.unit) / size));
            continue;
        }
        const rise = kind === 1 ? 8 : 0;
        if (oblique) {
            for (let y = 0; y < 18; y++) {
                const left = Math.floor(12 - ((y + 0.5) * 2) / 3);
                for (let x = 0; x < mapLayout_cjs_1.unit; x++) {
                    const v = Math.floor(((y + 0.5) * 4) / 3);
                    paint(x + left, y + pad - rise, x, v);
                    if (x === mapLayout_cjs_1.unit - 1 || y === 17)
                        for (let k = 1; k <= 4 + rise; k++)
                            paint(x + left, y + pad - rise + k, x, v, y === 17 ? 0.78 : 0.53);
                }
            }
            continue;
        }
        for (let x = 0; x < exports.isoSize; x++) {
            const dx = (x + 0.5 - mapLayout_cjs_1.unit) / 2;
            for (let y = 0; y < mapLayout_cjs_1.unit; y++) {
                const u = Math.floor(y + 0.5 + dx), v = Math.floor(y + 0.5 - dx);
                if (u < 0 || u >= mapLayout_cjs_1.unit || v < 0 || v >= mapLayout_cjs_1.unit)
                    continue;
                paint(x, y + pad - rise, u, v);
                if (u === mapLayout_cjs_1.unit - 1 || v === mapLayout_cjs_1.unit - 1) {
                    for (let k = 1; k <= 4 + rise; k++)
                        paint(x, y + pad - rise + k, u, v, x < mapLayout_cjs_1.unit ? 0.62 : 0.8);
                }
            }
        }
    }
    return { data: out, w: width * 2, h: out.length / 4 / (width * 2) };
}
function walkIso(m, objects, stamp) {
    function draw(layer) {
        if (m.projection === 'oblique') {
            for (let y = 0; y < m.rows; y++)
                for (let x = 0; x < m.cols; x++) {
                    const id = (0, mapLayout_cjs_1.tileIndex)(m, y * m.cols + x, layer);
                    if (id >= 0)
                        stamp(id, (x + (m.rows - 1 - y) / 2) * mapLayout_cjs_1.unit, y * 18);
                }
            return;
        }
        for (let s = 0; s < m.rows + m.cols - 1; s++) {
            for (let x = Math.max(0, s - m.rows + 1); x <= Math.min(s, m.cols - 1); x++) {
                const y = s - x, id = (0, mapLayout_cjs_1.tileIndex)(m, y * m.cols + x, layer);
                if (id >= 0)
                    stamp(id, (m.rows - 1 + x - y) * mapLayout_cjs_1.unit, (s * mapLayout_cjs_1.unit) / 2);
            }
        }
    }
    draw('terrain');
    if (objects)
        draw('objects');
}
