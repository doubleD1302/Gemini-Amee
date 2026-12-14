'use strict';
// SINH TỰ ĐỘNG từ src/studio/lab/kitArt.ts. Đừng sửa tay: chạy `node scripts/make-studio-anim.cjs`.
Object.defineProperty(exports, "__esModule", { value: true });
exports.art = art;
const gameplay_cjs_1 = require("./gameplay.cjs");
const ink = '#16192d', white = '#fff6d8', gold = '#ffc756', pink = '#ff89ab';
function bitmap(w, h) {
    const data = new Uint8ClampedArray(w * h * 4);
    const cache = new Map();
    const rgb = (c) => {
        let color = cache.get(c);
        if (!color) {
            color = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
            cache.set(c, color);
        }
        return color;
    };
    function rect(x, y, a, b, c) {
        const [r, g, blue] = rgb(c);
        for (let j = Math.max(0, Math.round(y)); j < Math.min(h, Math.round(y + b)); j++)
            for (let i = Math.max(0, Math.round(x)); i < Math.min(w, Math.round(x + a)); i++) {
                const p = 4 * (j * w + i);
                data[p] = r;
                data[p + 1] = g;
                data[p + 2] = blue;
                data[p + 3] = 255;
            }
    }
    function oval(x, y, a, b, c) {
        for (let j = -Math.round(b); j <= Math.round(b); j++) {
            const d = Math.floor(a * Math.sqrt(Math.max(0, 1 - (j * j) / (b * b))));
            rect(x - d, y + j, 2 * d + 1, 1, c);
        }
    }
    function gem(x, y, a, b, c) {
        for (let j = -b; j <= b; j++) {
            const d = Math.floor(a * (1 - Math.abs(j) / b));
            rect(x - d, y + j, 2 * d + 1, 1, c);
        }
    }
    function star(x, y, n, c) {
        rect(x - n, y, n * 2 + 1, 1, c);
        rect(x, y - n, 1, n * 2 + 1, c);
        if (n >= 3)
            rect(x - 1, y - 1, 3, 3, c);
    }
    function shade(c, t) {
        return ('#' +
            rgb(c)
                .map((v) => Math.round(t >= 0 ? v + (255 - v) * t : v * (1 + t))
                .toString(16)
                .padStart(2, '0'))
                .join(''));
    }
    return { img: { w, h, data }, rect, oval, gem, star, shade };
}
function art(k, frame = 0) {
    const { kind, variant: v, color: c, stats } = k;
    const n = gameplay_cjs_1.recipes[kind].frames, angle = (2 * Math.PI * frame) / n, t = frame / (n - 1 || 1), bob = Math.round(1.5 * Math.sin(angle));
    if (kind === 'map')
        return terrainArt(k);
    const { img, rect, oval, gem, star, shade } = bitmap(kind === 'hud' ? 128 : 48, kind === 'hud' ? 32 : 48);
    const dark = shade(c, -0.48), glow = shade(c, 0.52);
    const ring = (x, y, r, f, color) => {
        for (let i = 0; i < 140; i++) {
            const a = (i * Math.PI) / 70;
            rect(x + Math.cos(a) * r, y + Math.sin(a) * r * f, 1, 1, color);
        }
    };
    if (kind === 'skill' || kind === 'effect') {
        const skill = kind === 'skill', p = skill ? Math.sin(Math.PI * t) : 1;
        const radius = skill ? 6 + 15 * Math.pow(t, 0.65) : v === 0 ? 11 + 8 * Math.sin(angle * stats.speed) : 15 + bob;
        const spin = angle * (stats.speed || 1), count = skill ? 12 : stats.count;
        const squash = !skill && v === 1 ? 0.55 : 1;
        ring(23, 23, radius, squash, c);
        ring(23, 23, radius - 2, squash, dark);
        for (let j = 0; j < count; j++) {
            const a = (2 * Math.PI * j) / count + spin, r = radius + ((j % 3) - 1) * 3;
            const x = 23 + Math.cos(a) * r, y = 23 + Math.sin(a) * r * squash;
            star(x, y, j % 3 === 0 ? Math.round(1 + 2 * p) : 0, j % 2 ? glow : c);
        }
        if (skill && v === 1) {
            rect(20, 13, 7, 21, c);
            rect(13, 20, 21, 7, c);
            rect(22, 14, 3, 18, white);
            rect(14, 22, 18, 3, white);
        }
        else if (skill && v === 2) {
            gem(23, 23, 9, 12, c);
            gem(23, 23, 6, 9, dark);
            star(23, 23, 5, white);
        }
        else if (skill) {
            const w = 3 + Math.round(p * 8);
            gem(23, 23, w, w, c);
            star(23, 23, w + 1, white);
        }
        else if (v === 1)
            oval(23, 23, 9, 3, dark);
    }
    else if (kind === 'hero' || kind === 'npc' || kind === 'enemy') {
        const monster = kind === 'enemy', y = 23 + bob;
        oval(24, 41, 16, 3, ink);
        if (!monster) {
            rect(14, 29, 20, 12, ink);
            rect(16, 30, 16, 9, dark);
            rect(21, 32, 6, 7, c);
            rect(14, 39, 7, 3, c);
            rect(27, 39, 7, 3, c);
            for (const x of [11, 30]) {
                const h = v === 2 ? 13 : 8;
                rect(x, y - 9 - h, 7, h + 7, ink);
                rect(x + 2, y - 7 - h, 3, h + 3, c);
                rect(x + 3, y - 5 - h, 2, h - 2, pink);
            }
        }
        else if (v === 1) {
            for (const x of [3, 34]) {
                gem(x + 5, y, 6, 9, ink);
                gem(x + 5, y - 1, 4, 7, c);
            }
        }
        const rx = monster ? 16 : 15, ry = monster ? 13 + bob : 12;
        oval(23, y, rx + 2, ry + 2, ink);
        oval(23, y, rx, ry, dark);
        oval(22, y - 2, rx - 1, ry - 2, c);
        oval(16, y - 8, 4, 2, glow);
        rect(13, y - 9, 3, 1, white);
        if (!monster) {
            oval(23, y + 2, 12, 8, ink);
            rect(11, y + 9, 25, 3, kind === 'npc' ? pink : gold);
            rect(30, y + 10, 4, 6, kind === 'npc' ? pink : gold);
        }
        for (const x of [16, 28]) {
            rect(x, y, 3, frame === 4 ? 1 : 5, monster ? ink : white);
            rect(x - 2, y + 6, 5, 1, pink);
            if (!monster && kind === 'npc' && v === 0)
                ring(x + 1, y + 2, 5, 1, gold);
        }
        rect(22, y + 5, 3, 2, monster ? ink : gold);
        if (monster && v === 2) {
            rect(14, y - 16, 19, 7, gold);
            for (const x of [14, 21, 29])
                rect(x, y - 20, 4, 7, gold);
            gem(23, y - 13, 2, 3, pink);
        }
    }
    else if (kind === 'item' && v !== 2) {
        oval(24, 28, 15, 15, ink);
        rect(17, 9, 15, 13, ink);
        oval(24, 28, 13, 13, glow);
        rect(19, 10, 11, 11, glow);
        oval(24, 29, 11, 11, dark);
        oval(23, 28, 10, 9, c);
        oval(24, 22, 10, 3, glow);
        rect(19, 6, 11, 8, ink);
        rect(21, 7, 7, 5, gold);
        rect(16, 13, 17, 3, white);
        rect(15, 23, 2, 8, white);
        star(25, 30, 4, white);
        star(37, 11, 3, gold);
    }
    else if (kind === 'relic' || kind === 'item') {
        const y = 23 + bob;
        ring(23, y, 19, 1, dark);
        ring(23, y, 17, 1, gold);
        if (v === 0) {
            oval(23, y, 13, 13, ink);
            oval(23, y, 11, 11, dark);
            oval(21, y - 2, 9, 9, c);
            star(22, y - 2, 7, white);
        }
        else if (v === 1) {
            for (let j = -12; j <= 12; j++) {
                const a = Math.round(Math.sqrt(144 - j * j));
                rect(23 - a, y + j, Math.min(2 * a + 1, 6 + Math.abs(j)), 1, c);
            }
            star(28, y, 6, white);
        }
        else {
            gem(23, y, 12, 16, ink);
            gem(23, y, 10, 14, c);
            gem(23, y, 6, 12, dark);
            gem(20, y - 4, 3, 7, glow);
        }
        for (let i = 0; i < 3; i++) {
            const a = angle + (2 * Math.PI * i) / 3;
            star(23 + Math.cos(a) * 18, y + Math.sin(a) * 18, 3, white);
        }
    }
    else if (kind === 'quest') {
        rect(10, 6, 29, 36, ink);
        rect(12, 8, 25, 31, glow);
        rect(7, 5, 33, 7, ink);
        rect(9, 6, 29, 4, c);
        rect(7, 36, 33, 7, ink);
        rect(9, 37, 29, 4, c);
        for (let j = 0; j < 3; j++)
            rect(15, 16 + j * 5, 17 - j * 3, 2, dark);
        gem(31, 30, 8, 8, ink);
        gem(31, 30, 6, 6, pink);
        star(31, 30, 3, white);
    }
    else if (kind === 'shop') {
        rect(7, 17, 34, 24, ink);
        rect(10, 21, 28, 17, dark);
        rect(19, 26, 10, 14, ink);
        for (let i = 0; i < 5; i++) {
            const x = 4 + 8 * i;
            rect(x, 9, 8, 10, i % 2 ? white : c);
            oval(x + 4, 18, 4, 3, i % 2 ? glow : dark);
        }
        rect(6, 7, 36, 3, ink);
        star(24, 30, 3, gold);
    }
    else if (kind === 'hud') {
        const color = frame === 3 && v ? '#8692a8' : v && frame === 1 ? glow : v && frame === 2 ? dark : c;
        rect(3, 4, 122, 24, ink);
        rect(5, 6, 118, 20, dark);
        rect(7, 8, 114, 16, ink);
        if (v) {
            rect(8, 9, 112, 14, color);
            star(63, 16, 5, white);
        }
        else {
            const width = 96 / stats.segments;
            for (let i = 0; i < Math.ceil(stats.segments * (1 - frame / 4)); i++) {
                rect(23 + i * width, 10, width - 1, 12, color);
                rect(23 + i * width, 10, width - 1, 3, glow);
            }
            gem(14, 16, 12, 14, ink);
            gem(14, 16, 9, 11, gold);
            gem(14, 16, 6, 8, color);
        }
    }
    else {
        for (let i = 0; i < 20; i++) {
            const h = 2 + Math.round(15 * Math.abs(Math.sin((i * stats.hz) / 500)) * (1 - i / 24));
            rect(4 + i * 2, 24 - h, 1, h * 2, i % 3 ? c : white);
        }
    }
    return img;
}
function terrainArt(k) {
    const { img, rect, oval, shade } = bitmap(gameplay_cjs_1.cols * 16, gameplay_cjs_1.rows * 16);
    const c = k.color, base = shade(c, -0.22), edge = shade(c, -0.48), stone = ['#62708c', '#9b6462', '#676293'][k.variant];
    k.cells.forEach((tile, i) => {
        const x = (i % gameplay_cjs_1.cols) * 16, y = Math.floor(i / gameplay_cjs_1.cols) * 16, seed = (i * 997 + k.stats.seed * 491) % 113;
        rect(x, y, 16, 16, seed % 3 === 0 ? shade(base, 0.05) : base);
        rect(x + 2 + (seed % 7), y + 3 + (seed % 9), 3, 1, edge);
        if (seed % 4 === 0) {
            rect(x + 10, y + 4, 1, 3, c);
            rect(x + 12, y + 3, 1, 3, c);
        }
        if (tile === 1) {
            rect(x, y, 16, 16, edge);
            rect(x + 1, y + 1, 14, 14, ink);
            rect(x + 1, y + 1, 14, 11, stone);
            rect(x + 2, y + 1, 12, 2, shade(stone, 0.36));
            rect(x + 3, y + 6, 4, 2, shade(stone, -0.14));
            rect(x + 11, y + 8, 3, 2, shade(stone, -0.22));
        }
        else if (tile === 2) {
            rect(x, y, 16, 16, '#33659c');
            rect(x, y + 2, 16, 14, '#3889b3');
            rect(x + (seed % 8), y + 4, 6, 1, '#82e2ff');
            rect(x + 7, y + 10, 5, 1, '#37679e');
        }
        else if (tile === 4) {
            oval(x + 8, y + 10, 7, 5, ink);
            oval(x + 8, y + 9, 7, 5, gold);
            oval(x + 8, y + 9, 5, 3, '#524095');
            rect(x + 7, y + 1, 3, 9, white);
        }
    });
    return img;
}
