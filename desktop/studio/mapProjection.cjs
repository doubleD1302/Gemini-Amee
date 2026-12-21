'use strict';
// SINH TỰ ĐỘNG từ src/studio/lab/mapProjection.ts. Đừng sửa tay: chạy `node scripts/make-studio-anim.cjs`.
Object.defineProperty(exports, "__esModule", { value: true });
exports.isoSize = void 0;
exports.isoBounds = isoBounds;
exports.projectPoint = projectPoint;
exports.isoCell = isoCell;
exports.isoTransform = isoTransform;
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
    const neon = m.theme === 'neon' || m.theme === 'steel', cold = m.theme === 'frost', warm = ['volcano', 'autumn', 'dunes'].includes(m.theme);
    const night = neon || m.theme === 'twilight';
    const [top, bottom, far, near, accent] = night
        ? [0x191b47, 0xdd6697, 0x52438b, 0x282553, 0x69edf7]
        : warm
            ? [0xaa5174, 0xffce7c, 0xca775c, 0x884457, 0xffdf96]
            : cold
                ? [0x3f80c3, 0xe4fbff, 0x94c7dc, 0x618eba, 0xf6fcff]
                : [0x498dd4, 0xffe7b6, 0x7db9b7, 0x448487, 0xfffbcb];
    for (let y = 0; y < h; y += 8) {
        const f = Math.min(1, (y / h) * 1.5);
        const channel = (shift) => Math.round(((top >> shift) & 255) * (1 - f) + ((bottom >> shift) & 255) * f) << shift;
        rect(0, y, w, 8, channel(16) | channel(8) | channel(0));
    }
    const radius = Math.round(h * 0.095);
    for (let y = -radius; y <= radius; y += 3) {
        const half = Math.round(Math.sqrt(radius * radius - y * y));
        if (neon && y > 0 && y % 4 === 0)
            continue;
        rect(w * 0.73 - half, h * 0.26 + y, half * 2, 3, y < 0 ? 0xffecae : 0xffb36b);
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
            for (let x = 0; x < w; x += 4) {
                const y = Math.round(h *
                    (0.52 +
                        k * 0.19 +
                        0.09 * Math.sin(x * 0.017 + phase) +
                        0.039 * Math.cos(x * 0.032) +
                        0.03 * Math.sin(x * 0.051 + phase)));
                rect(x, y, 4, h, color);
                if (cold && !k)
                    rect(x, y, 4, Math.max(0, h * 0.49 - y), accent);
                if (k && roll(5) === 0)
                    for (let a = 0; a < 12; a++)
                        rect(x - a, y - 30 + a * 3, 2 * a + 1, 3, color);
            }
        }
    }
    return { w, h, data };
}
function isoAtlas(input) {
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
        if (id >= 128) {
            const size = 32;
            for (let y = 0; y < size; y++)
                for (let x = 0; x < size; x++)
                    paint(x + 8, y + 7, Math.floor((x * mapLayout_cjs_1.unit) / size), Math.floor((y * mapLayout_cjs_1.unit) / size));
            continue;
        }
        const rise = id % mapLayout_cjs_1.atlasCols === 1 ? 8 : 0;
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
