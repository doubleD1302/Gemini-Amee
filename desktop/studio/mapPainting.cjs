'use strict';
// SINH TỰ ĐỘNG từ src/studio/lab/mapPainting.ts. Đừng sửa tay: chạy `node scripts/make-studio-anim.cjs`.
Object.defineProperty(exports, "__esModule", { value: true });
exports.illustrated = exports.hasScenery = void 0;
exports.paintedTile = paintedTile;
exports.paintedFloor = paintedFloor;
exports.sourceSprite = sourceSprite;
exports.paintedProps = paintedProps;
const mapLayout_cjs_1 = require("./mapLayout.cjs");
const mapProjection_cjs_1 = require("./mapProjection.cjs");
const mapVector_cjs_1 = require("./mapVector.cjs");
const frames = [
    [0, 8, 310, 308],
    [325, 12, 614, 305],
    [619, 9, 937, 309],
    [951, 0, 1241, 310],
    [10, 314, 308, 615],
    [320, 366, 616, 573],
    [623, 344, 926, 569],
    [932, 353, 1243, 575],
    [0, 640, 313, 930],
    [331, 620, 608, 935],
    [619, 647, 937, 920],
    [947, 620, 1254, 929],
    [29, 987, 282, 1217],
    [362, 945, 573, 1245],
    [646, 940, 907, 1243],
    [989, 968, 1221, 1236],
    [38, 18, 311, 310],
    [345, 49, 601, 303],
    [653, 22, 910, 311],
    [965, 20, 1228, 314],
    [47, 316, 279, 637],
    [339, 315, 603, 639],
    [651, 340, 913, 630],
    [940, 339, 1254, 617],
    [26, 644, 295, 905],
    [338, 642, 590, 911],
    [631, 696, 925, 876],
    [940, 648, 1254, 904],
    [7, 939, 305, 1226],
    [313, 996, 631, 1183],
    [636, 964, 927, 1197],
    [933, 926, 1246, 1227],
    [18, 18, 239, 246],
    [253, 38, 490, 241],
    [506, 26, 747, 247],
    [763, 24, 989, 246],
    [1073, 0, 1185, 251],
    [14, 261, 240, 505],
    [279, 263, 476, 503],
    [506, 260, 747, 504],
    [750, 266, 990, 494],
    [1022, 263, 1249, 501],
    [22, 508, 227, 751],
    [272, 508, 477, 751],
    [510, 504, 743, 750],
    [793, 496, 960, 750],
    [1004, 507, 1254, 737],
    [58, 760, 198, 991],
    [248, 765, 502, 984],
    [537, 751, 711, 997],
    [751, 752, 990, 1001],
    [1023, 763, 1228, 992],
    [9, 1029, 243, 1233],
    [282, 1015, 462, 1245],
    [550, 1002, 698, 1253],
    [764, 1004, 988, 1249],
    [1007, 1001, 1247, 1254],
];
const items = {
    chest: [12, 26],
    lamp: [13, 31],
    crystal: [14, 30],
    sign: [15, 26],
    npc: [16, 36],
    enemy: [17, 30],
    start: [18, 42],
    exit: [19, 44],
    tower: [20, 59],
    windmill: [21, 70],
    well: [22, 38],
    tent: [23, 46],
    campfire: [24, 28],
    key: [25, 22],
    fence: [26, 26],
    boat: [27, 43],
    mushroom: [7, 20],
    wheat: [32, 19],
    pumpkin: [33, 18],
    hay: [34, 30],
    ore: [35, 25],
    torch: [36, 28],
    crate: [37, 24],
    barrel: [38, 23],
    barricade: [39, 25],
    medkit: [40, 21],
    banner: [41, 29],
    terminal: [42, 28],
    reactor: [43, 36],
    portal: [44, 45],
    laser: [45, 28],
    drone: [46, 25],
    battery: [47, 19],
    car: [48, 34],
    buoy: [49, 27],
    crane: [50, 59],
    coin: [51, 16],
    spikes: [52, 22],
    spring: [53, 22],
    ladder: [54, 24],
    checkpoint: [55, 29],
    door: [56, 34],
};
const treeArt = (valley, variant) => valley ? [0, 1, 0, 2, 3, 1, 0, 2][variant] : variant % 3 === 1 ? 1 : 0;
function paintedTile(kit, key, variant, genre, theme, light) {
    const valley = genre === 'valley';
    const id = key === 'tree'
        ? treeArt(valley, variant)
        : key === 'house'
            ? valley
                ? 8
                : 11
            : key === 'rock'
                ? 5
                : valley && key === 'tower'
                    ? 9
                    : items[key]?.[0];
    if (id === undefined)
        return;
    const out = { w: mapLayout_cjs_1.unit, h: mapLayout_cjs_1.unit, data: new Uint8ClampedArray(mapLayout_cjs_1.unit * mapLayout_cjs_1.unit * 4) };
    painter(out, kit, { theme, light }).stamp(id, mapLayout_cjs_1.unit / 2, mapLayout_cjs_1.unit, mapLayout_cjs_1.unit);
    return out.data;
}
const hasScenery = (m) => (0, exports.illustrated)(m) || !!m.design;
exports.hasScenery = hasScenery;
const illustrated = (m) => m.landscape === 2 && m.style === 'storybook' && m.projection !== 'side';
exports.illustrated = illustrated;
function canvas(m, projected) {
    const iso = projected && m.projection === 'iso';
    const { width: w, height: h } = !projected
        ? { width: m.cols * mapLayout_cjs_1.unit, height: m.rows * mapLayout_cjs_1.unit }
        : iso
            ? (0, mapProjection_cjs_1.isoBounds)(m)
            : (0, mapProjection_cjs_1.obliqueBounds)(m);
    const point = (x, y) => !projected ? [x * mapLayout_cjs_1.unit, y * mapLayout_cjs_1.unit] : iso ? (0, mapProjection_cjs_1.projectPoint)(m, x, y) : (0, mapProjection_cjs_1.obliquePoint)(m, x, y);
    return { w, h, point, iso };
}
const spriteCaches = new WeakMap();
function painter(out, kit, m) {
    const cacheKey = m.design ?? kit;
    const cache = spriteCaches.get(cacheKey) ?? new Map();
    spriteCaches.set(cacheKey, cache);
    const frame = (id) => (id < 0 ? [0, 0, 512, 512] : frames[id]);
    function blend(x, y, r, g, b, a) {
        if (!a || x < 0 || y < 0 || x >= out.w || y >= out.h)
            return;
        const j = (y * out.w + x) * 4, p = out.data;
        const under = p[j + 3] * (1 - a / 255), alpha = a + under;
        p[j] = (r * a + p[j] * under) / alpha;
        p[j + 1] = (g * a + p[j + 1] * under) / alpha;
        p[j + 2] = (b * a + p[j + 2] * under) / alpha;
        p[j + 3] = alpha;
    }
    function sprite(id, w, h) {
        const key = [m.theme, m.light, id, w, h].join('/');
        const cached = cache.get(key);
        if (cached)
            return cached;
        const sheet = id < 0 ? (0, mapVector_cjs_1.vectorImage)(m.design.assets[-id - 1]) : id < 16 ? kit.garden : id < 32 ? kit.village : kit.items;
        const [l, t, r, b] = frame(id);
        const data = new Uint8ClampedArray(w * h * 4);
        const nx = Math.min(6, Math.ceil((r - l) / w)), ny = Math.min(6, Math.ceil((b - t) / h));
        for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++) {
                let rr = 0, gg = 0, bb = 0, aa = 0;
                for (let i = 0; i < ny; i++)
                    for (let k = 0; k < nx; k++) {
                        const u = l + Math.floor(((x + (k + 0.5) / nx) * (r - l)) / w);
                        const v = t + Math.floor(((y + (i + 0.5) / ny) * (b - t)) / h);
                        const j = (v * sheet.w + u) * 4, a = sheet.data[j + 3];
                        if (a < 16)
                            continue;
                        rr += sheet.data[j] * a;
                        gg += sheet.data[j + 1] * a;
                        bb += sheet.data[j + 2] * a;
                        aa += a;
                    }
                if (!aa)
                    continue;
                const j = (y * w + x) * 4;
                let red = rr / aa, green = gg / aa, blue = bb / aa;
                if (id >= 0 && id < 8 && green > red && green > blue) {
                    if (m.theme === 'autumn' || m.theme === 'harvest') {
                        red = green * 1.3;
                        green *= 0.71;
                    }
                    if (m.theme === 'frost') {
                        red = green * 0.9 + 42;
                        green = green * 0.9 + 56;
                        blue = green + 18;
                    }
                }
                if (m.light === 'moon') {
                    red *= 0.57;
                    green *= 0.68;
                    blue = blue * 0.95 + 32;
                }
                if (m.light === 'sunset') {
                    red *= 1.12;
                    green *= 0.83;
                    blue *= 0.88;
                }
                data[j] = red;
                data[j + 1] = green;
                data[j + 2] = blue;
                data[j + 3] = aa / (nx * ny);
            }
        const result = { w, h, data };
        if (cache.size >= 512)
            cache.delete(cache.keys().next().value);
        cache.set(key, result);
        return result;
    }
    function stamp(id, cx, foot, size, width, height) {
        const [l, t, r, b] = frame(id), scale = size / Math.max(r - l, b - t);
        const w = Math.round(width ?? (r - l) * scale), h = Math.round(height ?? (b - t) * scale);
        const img = sprite(id, w, h), left = Math.round(cx - w / 2), top = Math.round(foot - h);
        if (id !== 28 && id !== 29) {
            const rx = w * 0.51, ry = Math.max(3, rx * 0.36);
            for (let y = -Math.ceil(ry); y <= ry; y++)
                for (let x = -Math.ceil(rx); x <= rx; x++) {
                    const a = 1 - (x / rx) ** 2 - (y / ry) ** 2;
                    if (a > 0)
                        blend(Math.round(cx + w * 0.04) + x, Math.round(foot - h * 0.13) + y, 12, 31, 47, a * 139);
                }
        }
        for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++) {
                const j = (y * w + x) * 4;
                blend(left + x, top + y, img.data[j], img.data[j + 1], img.data[j + 2], img.data[j + 3]);
            }
    }
    return { stamp, blend };
}
function paintedFloor(m, skins, atlas, projected, kit, drawBridges = true, scale = 1) {
    if (!kit || !(0, exports.illustrated)(m))
        return (0, mapProjection_cjs_1.landscape)(m, skins, atlas, projected);
    const spans = [];
    const terrain = m.terrain.slice();
    if (drawBridges &&
        !('bridge' in skins) &&
        !('water' in skins) &&
        ['adventure', 'town', 'valley', 'moba', 'tactics'].includes(m.genre)) {
        for (let i = 0; i < terrain.length; i++) {
            if (terrain[i] !== 5)
                continue;
            const x = i % m.cols;
            let n = 1;
            while (x + n < m.cols && terrain[i + n] === 5)
                n++;
            if (x > 0 && x + n < m.cols && terrain[i - 1] === 3 && terrain[i + n] === 3 && n <= 11) {
                terrain.fill(2, i, i + n);
                spans.push([x + n / 2, Math.floor(i / m.cols) + 0.5, n]);
            }
            i += n - 1;
        }
    }
    const out = (0, mapProjection_cjs_1.landscape)({ ...m, terrain }, skins, atlas, projected, kit.earth, scale);
    const { point, iso } = canvas(m, projected);
    const { stamp } = painter(out, kit, m);
    for (const [x, y, n] of spans) {
        const [cx, cy] = point(x, y);
        const width = (n + 0.88) * mapLayout_cjs_1.unit;
        const height = iso ? width / 2 + 29 : 40;
        stamp(iso ? 28 : 29, cx * scale, (cy + height / 2 - 5) * scale, 1, width * scale, height * scale);
    }
    return out;
}
function sourceSprite(kit, m, role, size = 256) {
    const custom = m.design?.assets.find((a) => a.role === role);
    if (custom)
        return (0, mapVector_cjs_1.vectorImage)(custom);
    if (role === 'hero')
        return (0, mapVector_cjs_1.vectorImage)(mapVector_cjs_1.fox);
    const valley = m.genre === 'valley';
    const id = role === 'tree'
        ? 0
        : role === 'house'
            ? valley
                ? 8
                : 11
            : role === 'rock'
                ? 5
                : valley && role === 'tower'
                    ? 9
                    : valley && role === 'exit'
                        ? 10
                        : items[role]?.[0];
    if (id === undefined)
        return;
    const out = { w: size, h: size, data: new Uint8ClampedArray(size * size * 4) };
    painter(out, kit, m).stamp(id, size / 2, size, size);
    return out;
}
function paintedProps(m, skins, atlas, projected, kit, scale = 1) {
    if (!kit || !(0, exports.hasScenery)(m))
        return;
    const story = (0, exports.illustrated)(m);
    const { w, h, point, iso } = canvas(m, projected);
    const out = { w: w * scale, h: h * scale, data: new Uint8ClampedArray(w * h * 4 * scale * scale) };
    const { stamp, blend } = painter(out, kit, m);
    const valley = m.genre === 'valley';
    const forest = story && (valley || ['adventure', 'town', 'survival', 'islands', 'shrines', 'defense'].includes(m.genre));
    const sprites = [];
    for (let i = 0; i < m.terrain.length; i++) {
        const col = i % m.cols, row = Math.floor(i / m.cols), t = m.terrain[i], key = mapLayout_cjs_1.props[m.objects[i]];
        const [x, y] = point(col + 0.5, row + 0.5);
        const hash = Math.imul(i ^ (m.seed * 397), 0x9e3779b1) >>> 0;
        const variant = hash >>> 29;
        const rim = Math.min(col, m.cols - col - 1, row, m.rows - row - 1);
        let art = items[key];
        if (key === 'empty') {
            if (!forest || t === 1 || t === 3 || t === 5 || m.density === 0)
                continue;
            if (t === 2 && !('water' in skins) && m.theme !== 'volcano' && hash % 13 === 0)
                art = [30, 18];
            else if (t === 6 && !('grass' in skins) && hash % 8 === 0)
                art = [6, 24];
            else if (t === 0 && !('ground' in skins) && hash % 15 === 0)
                art = [6, 17];
            else
                continue;
        }
        if (key === 'tree') {
            const tree = treeArt(valley, variant);
            art = forest && rim < 2 && variant === 4 ? [4, 76] : [tree, forest ? 44 + 6 * (variant % 4) : 36];
        }
        if (key === 'rock')
            art = forest && rim < 3 ? [4, 66] : [5, 28 + (variant % 3) * 5];
        if (key === 'house')
            art = [valley ? 8 : 11, m.genre === 'city' ? 42 : m.genre === 'town' ? 64 : 76];
        if (valley && key === 'tower')
            art = [9, 83];
        if (valley && key === 'exit')
            art = [10, 64];
        const custom = m.design?.assets.findIndex((a) => a.role === key) ?? -1;
        if (!story)
            art = undefined;
        if (custom >= 0)
            art = [-custom - 1, m.design.assets[custom].size];
        if (key in skins)
            art = undefined;
        const priority = key === 'start' || key === 'exit' || key in skins
            ? 2
            : key === 'tree' || key === 'rock' || key === 'empty'
                ? 0
                : 1;
        sprites.push({ i, x, y, priority, art });
    }
    sprites.sort((a, b) => a.priority - b.priority || a.y - b.y || a.x - b.x);
    for (const { i, x, y, art } of sprites) {
        if (art) {
            const size = iso
                ? Math.max(10, Math.min(art[1] * 1.27, (y - 2) * 1.17, (Math.min(x, w - x) - 1) * 1.94))
                : art[1];
            stamp(art[0], x * scale, Math.min(h - 1, y + Math.min(15, size * 0.19)) * scale, size * scale);
            if (art[0] === 10 && valley && mapLayout_cjs_1.props[m.objects[i]] === 'exit')
                stamp(19, (x + size * 0.39) * scale, (y + 10) * scale, 34 * scale);
        }
        else {
            const id = (0, mapLayout_cjs_1.tileIndex)(m, i, 'objects');
            if (id < 0)
                continue;
            const size = (projected ? (iso ? 32 : 28) : mapLayout_cjs_1.unit) * scale;
            for (let v = 0; v < size; v++)
                for (let u = 0; u < size; u++) {
                    const sx = (id % mapLayout_cjs_1.atlasCols) * mapLayout_cjs_1.unit + Math.floor((u * mapLayout_cjs_1.unit) / size);
                    const sy = Math.floor(id / mapLayout_cjs_1.atlasCols) * mapLayout_cjs_1.unit + Math.floor((v * mapLayout_cjs_1.unit) / size);
                    const j = (sy * mapLayout_cjs_1.atlasCols * mapLayout_cjs_1.unit + sx) * 4;
                    blend(Math.round(x * scale - size / 2) + u, Math.round((y + (projected ? 7 : 12)) * scale - size) + v, atlas[j], atlas[j + 1], atlas[j + 2], atlas[j + 3]);
                }
        }
    }
    return out;
}
