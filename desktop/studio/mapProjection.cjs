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
exports.landscape = landscape;
exports.spriteSize = spriteSize;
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
function landscape(m, skins, atlas, projected = false, earth, scale = 1) {
    if (!m.landscape || m.style !== 'storybook' || m.projection === 'side')
        return;
    const { cols, rows, terrain, seed } = m;
    const iso = projected && m.projection === 'iso', oblique = projected && m.projection === 'oblique';
    const { width, height } = iso
        ? isoBounds(m)
        : oblique
            ? obliqueBounds(m)
            : { width: cols * mapLayout_cjs_1.unit, height: rows * mapLayout_cjs_1.unit };
    const w = width * scale, h = height * scale;
    const data = new Uint8ClampedArray(w * h * 4);
    const fixed = mapLayout_cjs_1.ground.map((key) => key in skins || key === 'wall' || key === 'bridge');
    const garden = ['town', 'farm', 'city', 'heist', 'station', 'citadel', 'tactics'].includes(m.genre);
    const custom = m.design?.palette.map((c) => parseInt(c.slice(1), 16));
    const tone = custom && [custom[0], 0, custom[3], custom[4], custom[4], 0, custom[2], custom[1]];
    const meadow = earth && ['grove', 'autumn', 'lagoon', 'harvest'].includes(m.theme);
    const wetland = earth && !['volcano', 'steel', 'neon', 'twilight'].includes(m.theme);
    const autumn = m.theme === 'autumn';
    const daylight = m.light !== 'moon';
    const warm = m.light === 'sunset';
    const mirror = (n) => 6 + Math.abs((n % 1228) - 614);
    const brushX = Float32Array.from({ length: cols * mapLayout_cjs_1.unit }, (_, x) => 3.4 * x + 24 * Math.sin(x * 0.029 + seed));
    const brushY = Float32Array.from({ length: rows * mapLayout_cjs_1.unit }, (_, y) => 3.4 * y + 18 * Math.cos(y * 0.034 - seed));
    const waves = (n, phase) => Float32Array.from({ length: n * mapLayout_cjs_1.unit }, (_, i) => Math.sin(i * 0.087 + phase) * 0.055 + Math.cos(i * 0.24 + phase * 2) * 0.023 + Math.sin(i * 0.59) * 0.01);
    const rippleX = waves(cols, seed), rippleY = waves(rows, -seed);
    const stride = mapLayout_cjs_1.atlasCols * mapLayout_cjs_1.unit;
    const offsets = terrain.map((_, i) => (mapLayout_cjs_1.terrainBase + (Math.imul(i ^ (seed * 193), 0x9e3779b1) >>> 29) * mapLayout_cjs_1.atlasCols) * mapLayout_cjs_1.unit * mapLayout_cjs_1.unit);
    const weights = new Float32Array(mapLayout_cjs_1.ground.length);
    const clamp = (v) => Math.max(0, Math.min(1, v));
    const smooth = (v) => v * v * (3 - 2 * v);
    const water = m.theme !== 'volcano';
    for (let y = 0; y < h; y++) {
        const dy = ((y + 0.5) / scale - pad) / mapLayout_cjs_1.unit;
        for (let x = 0; x < w; x++) {
            const dx = (x + 0.5) / (mapLayout_cjs_1.unit * scale);
            const v = iso ? dy - (dx - rows) / 2 : oblique ? dy / 0.75 : (y + 0.5) / (mapLayout_cjs_1.unit * scale);
            const u = iso ? dy + (dx - rows) / 2 : oblique ? dx - (rows - v) / 2 : dx;
            if (u < 0 || v < 0 || u >= cols || v >= rows)
                continue;
            const cx = Math.floor(u), cy = Math.floor(v), i = cy * cols + cx, t = terrain[i];
            if (fixed[t])
                continue;
            if (projected &&
                ((cy > 0 && terrain[i - cols] === 1) ||
                    (cx > 0 && terrain[i - 1] === 1) ||
                    (cx && cy && terrain[i - cols - 1] === 1)))
                continue;
            const px = Math.floor(u * mapLayout_cjs_1.unit), py = Math.floor(v * mapLayout_cjs_1.unit);
            const a = u - 0.5 + rippleY[py] * (garden ? 0.32 : 1) * Math.abs(2 * (u - cx) - 1);
            const b = v - 0.5 + rippleX[px] * (garden ? 0.32 : 1) * Math.abs(2 * (v - cy) - 1);
            const l = Math.floor(a), top = Math.floor(b);
            const left = Math.max(0, l), right = Math.min(cols - 1, l + 1);
            const north = Math.max(0, top) * cols, south = Math.min(rows - 1, top + 1) * cols;
            const nw = terrain[north + left], ne = terrain[north + right];
            const sw = terrain[south + left], se = terrain[south + right];
            const fx = a - l, fy = b - top;
            weights.fill(0);
            weights[fixed[nw] ? t : nw] += (1 - fx) * (1 - fy);
            weights[fixed[ne] ? t : ne] += fx * (1 - fy);
            weights[fixed[sw] ? t : sw] += (1 - fx) * fy;
            weights[fixed[se] ? t : se] += fx * fy;
            const dst = (y * w + x) * 4;
            const src = (offsets[i] + (py % mapLayout_cjs_1.unit) * stride + (px % mapLayout_cjs_1.unit)) * 4;
            const soil = earth
                ? (Math.floor(mirror(brushY[py] + seed * 7 + (scale > 1 ? (v * mapLayout_cjs_1.unit - py) * 3.4 : 0))) * earth.w +
                    Math.floor(mirror(brushX[px] + seed * 13 + (scale > 1 ? (u * mapLayout_cjs_1.unit - px) * 3.4 : 0)))) *
                    4
                : 0;
            let r = 0, g = 0, blue = 0, total = 0;
            for (let k = 0; k < weights.length; k++) {
                if (!weights[k])
                    continue;
                const weight = weights[k] ** (k === 0 || k === 6 ? (meadow ? 1.25 : 2) : 3);
                const j = src + k * mapLayout_cjs_1.unit * 4;
                let red = atlas[j], green = atlas[j + 1], b = atlas[j + 2];
                if (earth && ((meadow && k !== 2) || (wetland && k === 2))) {
                    const lower = k !== 0 && k !== 6;
                    const idx = soil + (lower ? 627 * earth.w * 4 : 0) + (k === 6 || (lower && k !== 2) ? 627 * 4 : 0);
                    const tex = earth.data;
                    const f = k === 7 ? 0.44 : k === 4 ? 0.36 : k === 2 ? 0.78 : 0.72;
                    const intensity = k === 7 ? 0.69 : k === 6 ? 1.13 : 1;
                    const foliage = autumn && !lower;
                    red = red * (1 - f) + (foliage ? tex[idx + 1] * 1.19 : tex[idx]) * intensity * f;
                    green = green * (1 - f) + tex[idx + 1] * intensity * f * (foliage ? 0.71 : 1);
                    b = b * (1 - f) + tex[idx + 2] * intensity * f;
                    if (!daylight) {
                        red *= 0.48;
                        green *= 0.59;
                        b = b * 0.88 + 32;
                    }
                    if (warm) {
                        red *= 1.16;
                        green *= 0.78;
                        b *= 0.81;
                    }
                }
                if (tone) {
                    const rgb = tone[k];
                    const shade = (red * 0.25 + green * 0.6 + b * 0.15 - (k === 3 || k === 4 ? 190 : k === 6 || k === 7 ? 103 : 139)) * 0.68;
                    red = (rgb >> 16) + shade;
                    green = ((rgb >> 8) & 255) + shade;
                    b = (rgb & 255) + shade;
                }
                r += red * weight;
                g += green * weight;
                blue += b * weight;
                total += weight;
            }
            r /= total;
            g /= total;
            blue /= total;
            const wet = weights[2], path = weights[3];
            if (wet > 0.06) {
                const lip = clamp(1 - Math.abs(wet - 0.43) * 9) * 0.34;
                const foam = clamp(1 - Math.abs(wet - 0.54) * 21) * 0.88;
                const shallow = smooth(clamp(1 - Math.abs(wet - 0.65) * 3.5));
                r = r * (1 - lip) + foam * 161 + shallow * (water ? 3 : 45);
                g = g * (1 - lip) + foam * 126 + shallow * (water ? 52 : 72);
                blue = blue * (1 - lip) + foam * (water ? 103 : 32) + shallow * (water ? 28 : 9);
            }
            else if (path > 0.1 && path < 0.84) {
                const rim = clamp(1 - Math.abs(path - 0.42) * 7) * 0.21;
                r *= 1 - rim;
                g *= 1 - rim;
                blue *= 1 - rim;
            }
            data[dst] = r;
            data[dst + 1] = g;
            data[dst + 2] = blue;
            data[dst + 3] = 255;
        }
    }
    return { w, h, data };
}
function spriteSize(m, skins, id) {
    if (!m.landscape || m.style !== 'storybook' || m.projection === 'side')
        return mapLayout_cjs_1.unit;
    const key = mapLayout_cjs_1.props[id >= mapLayout_cjs_1.propBase ? 1 + Math.floor((id - mapLayout_cjs_1.propBase) / mapLayout_cjs_1.atlasCols) : id - 127];
    if (key in skins)
        return mapLayout_cjs_1.unit;
    if (key === 'tree')
        return 31 + (id % 4) * 2;
    if (key === 'house' || key === 'tower' || key === 'windmill')
        return 40;
    return mapLayout_cjs_1.unit;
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
function isoAtlas(input, oblique = false, map, skins = {}) {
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
            const natural = map ? spriteSize(map, skins, id) : mapLayout_cjs_1.unit;
            const size = natural === mapLayout_cjs_1.unit ? (oblique ? 28 : 32) : Math.min(oblique ? 36 : 44, natural + (oblique ? 0 : 8));
            const x0 = (oblique ? 18 : 24) - Math.floor(size / 2);
            const y0 = Math.max(0, (oblique ? 34 : 39) - size);
            for (let y = 0; y < size; y++)
                for (let x = 0; x < size; x++)
                    paint(x + x0, y + y0, Math.floor((x * mapLayout_cjs_1.unit) / size), Math.floor((y * mapLayout_cjs_1.unit) / size));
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
function walkIso(m, objects, stamp, beforeObjects) {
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
    beforeObjects?.();
    if (objects)
        draw('objects');
}
