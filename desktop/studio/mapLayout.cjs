'use strict';
// SINH TỰ ĐỘNG từ src/studio/lab/mapLayout.ts. Đừng sửa tay: chạy `node scripts/make-studio-anim.cjs`.
Object.defineProperty(exports, "__esModule", { value: true });
exports.onRoad = exports.roadOnly = exports.suggestedTheme = exports.defaultProjection = exports.sideScroller = exports.terrainKind = exports.rowsForVersion = exports.atlasRows = exports.propBase = exports.terrainBase = exports.baseRows = exports.atlasCols = exports.unit = exports.slots = exports.solidProps = exports.props = exports.objectPacks = exports.ground = exports.anchors = exports.lockKeys = exports.lights = exports.styles = exports.projections = exports.themes = exports.genres = void 0;
exports.checkDesign = checkDesign;
exports.checkMap = checkMap;
exports.tileIndex = tileIndex;
exports.blocked = blocked;
exports.badMarkers = badMarkers;
exports.traceRoad = traceRoad;
exports.routeStops = routeStops;
exports.routeFor = routeFor;
exports.genres = [
    'adventure',
    'dungeon',
    'islands',
    'town',
    'arena',
    'defense',
    'circuit',
    'platform',
    'farm',
    'survival',
    'maze',
    'moba',
    'tactics',
    'heist',
    'station',
    'harbor',
    'city',
    'runner',
    'ascent',
    'mine',
    'citadel',
    'boss',
    'canyon',
    'shrines',
    'skyway',
    'valley',
];
exports.themes = [
    'grove',
    'autumn',
    'dunes',
    'frost',
    'twilight',
    'volcano',
    'harvest',
    'neon',
    'lagoon',
    'steel',
];
exports.projections = ['top', 'iso', 'side', 'oblique'];
exports.styles = ['storybook', 'facets', 'ink', 'synth', 'pixel'];
exports.lights = ['day', 'sunset', 'moon'];
exports.lockKeys = ['genre', 'projection', 'theme', 'style', 'light'];
exports.anchors = [
    'nw',
    'north',
    'ne',
    'west',
    'center',
    'east',
    'sw',
    'south',
    'se',
    'start',
    'midway',
    'exit',
];
exports.ground = ['ground', 'wall', 'water', 'road', 'sand', 'bridge', 'grass', 'soil'];
exports.objectPacks = [
    ['tree', 'rock', 'house', 'start', 'exit', 'enemy', 'chest', 'npc', 'crystal'],
    ['wheat', 'pumpkin', 'fence', 'windmill', 'well', 'hay'],
    ['campfire', 'tent', 'ore', 'mushroom', 'torch', 'key'],
    ['tower', 'crate', 'barrel', 'barricade', 'medkit', 'banner'],
    ['terminal', 'reactor', 'portal', 'laser', 'drone', 'battery'],
    ['lamp', 'car', 'boat', 'buoy', 'crane', 'sign'],
    ['coin', 'spikes', 'spring', 'ladder', 'checkpoint', 'door'],
];
exports.props = ['empty', ...exports.objectPacks.flat()];
exports.solidProps = [
    'tree',
    'rock',
    'house',
    'fence',
    'windmill',
    'well',
    'hay',
    'tent',
    'ore',
    'tower',
    'crate',
    'barrel',
    'barricade',
    'terminal',
    'reactor',
    'car',
    'crane',
];
const solids = new Set(exports.solidProps.map((p) => exports.props.indexOf(p)));
exports.slots = [...exports.ground, ...exports.props.slice(1)];
exports.unit = 24;
exports.atlasCols = 8, exports.baseRows = 22, exports.terrainBase = exports.baseRows * exports.atlasCols, exports.propBase = exports.terrainBase + 8 * exports.atlasCols, exports.atlasRows = exports.baseRows + 8 + 3;
const rowsForVersion = (version, style) => version === 1 ? 18 : style ? exports.atlasRows : exports.baseRows;
exports.rowsForVersion = rowsForVersion;
const terrainKind = (id) => (id < 128 || (id >= exports.terrainBase && id < exports.propBase) ? id % exports.atlasCols : -1);
exports.terrainKind = terrainKind;
const sideScroller = (genre) => ['platform', 'runner', 'ascent', 'skyway'].includes(genre);
exports.sideScroller = sideScroller;
const defaultProjection = (genre) => (0, exports.sideScroller)(genre)
    ? 'side'
    : ['citadel', 'canyon'].includes(genre)
        ? 'oblique'
        : ['tactics', 'moba', 'farm', 'city', 'harbor', 'shrines', 'valley'].includes(genre)
            ? 'iso'
            : 'top';
exports.defaultProjection = defaultProjection;
exports.suggestedTheme = {
    adventure: 'grove',
    dungeon: 'twilight',
    islands: 'lagoon',
    town: 'grove',
    arena: 'dunes',
    defense: 'grove',
    circuit: 'steel',
    platform: 'grove',
    valley: 'grove',
    citadel: 'autumn',
    boss: 'volcano',
    canyon: 'dunes',
    shrines: 'lagoon',
    skyway: 'twilight',
    farm: 'harvest',
    survival: 'grove',
    maze: 'twilight',
    moba: 'grove',
    tactics: 'dunes',
    heist: 'steel',
    station: 'neon',
    harbor: 'lagoon',
    city: 'steel',
    runner: 'neon',
    ascent: 'frost',
    mine: 'volcano',
};
function checkDesign(d) {
    const fail = () => {
        throw Error('Map Studio · Invalid agent artwork');
    };
    const label = (s) => (typeof s === 'string' && s.trim() ? s.trim().slice(0, 80) : fail());
    const color = (s) => (typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s) ? s : fail());
    if (!d ||
        !Array.isArray(d.palette) ||
        d.palette.length !== 6 ||
        !Array.isArray(d.assets) ||
        !d.assets.length ||
        d.assets.length > 24)
        return fail();
    const roles = new Set();
    let remaining = 48000;
    const assets = d.assets.map((a) => {
        if (!a ||
            (a.role !== 'hero' && exports.props.indexOf(a.role) < 1) ||
            roles.has(a.role) ||
            !Number.isInteger(a.size) ||
            a.size < 12 ||
            a.size > 96 ||
            !Array.isArray(a.layers) ||
            !a.layers.length ||
            a.layers.length > 48)
            return fail();
        roles.add(a.role);
        const layers = a.layers.map((layer) => {
            if (!Array.isArray(layer) || layer.length !== 2)
                return fail();
            const [fill, path] = layer;
            if (typeof path !== 'string' ||
                path.length > 1500 ||
                (remaining -= path.length) < 0 ||
                !/^M[0-9MLQCZ.,\s-]+Z$/u.test(path))
                return fail();
            const tokens = path.match(/[MLQCZ]|-?(?:\d+(?:\.\d*)?|\.\d+)/g);
            if (tokens.join('') !== path.replace(/[,\s]/g, ''))
                return fail();
            let open = false;
            for (let i = 0; i < tokens.length;) {
                const op = tokens[i++];
                if ((op === 'M') === open)
                    return fail();
                open = op !== 'Z';
                const count = op === 'M' || op === 'L' ? 2 : op === 'Q' ? 4 : op === 'C' ? 6 : op === 'Z' ? 0 : fail();
                for (let j = 0; j < count; j++) {
                    const n = Number(tokens[i++]);
                    if (!Number.isFinite(n) || n < -100 || n > 200)
                        return fail();
                }
            }
            return [color(fill), path];
        });
        return { role: a.role, name: label(a.name), size: a.size, layers };
    });
    return { name: label(d.name), palette: d.palette.map(color), assets };
}
function checkMap(data) {
    const fail = () => {
        throw Error('Map Studio · Invalid map data');
    };
    const integer = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
    const { version, atlas, cols, rows, genre, theme, seed, density, terrain, objects } = data;
    const projection = version === 1 ? (genre === 'platform' ? 'side' : 'top') : data.projection;
    const { style, light } = data;
    if ((version !== 1 && version !== 2) ||
        !exports.projections.includes(projection) ||
        (style !== undefined && !exports.styles.includes(style)) ||
        (light !== undefined && (!style || !exports.lights.includes(light))) ||
        (data.landscape !== undefined && ![1, 2].includes(data.landscape)) ||
        (version === 1 && (exports.genres.indexOf(genre) >= 8 || exports.themes.indexOf(theme) >= 6)) ||
        typeof atlas !== 'string' ||
        !/^[a-f0-9]{64}$/.test(atlas) ||
        !integer(cols, 20, 80) ||
        !integer(rows, 14, 48) ||
        !integer(seed, 1, 999) ||
        !integer(density, 0, 100) ||
        !exports.genres.includes(genre) ||
        !exports.themes.includes(theme))
        fail();
    const valid = (values, length) => Array.isArray(values) &&
        values.length === cols * rows &&
        Array.from(values).every((v) => integer(v, 0, length - 1));
    if (!valid(terrain, exports.ground.length) || !valid(objects, version === 1 ? 10 : exports.props.length))
        fail();
    for (const marker of [4, 5])
        if (objects.indexOf(marker) < 0 || objects.indexOf(marker) !== objects.lastIndexOf(marker))
            fail();
    const skins = {};
    for (const key of version === 1 ? exports.slots.slice(0, 17) : exports.slots) {
        const name = data.skins?.[key];
        if (typeof name === 'string' && name.trim())
            skins[key] = name.trim().slice(0, 80);
    }
    return {
        version,
        projection,
        ...(version === 2 && style ? { style, ...(light && { light }) } : {}),
        ...(data.landscape ? { landscape: data.landscape } : {}),
        ...(data.design !== undefined ? { design: checkDesign(data.design) } : {}),
        atlas,
        cols,
        rows,
        genre,
        theme,
        seed,
        density,
        terrain: terrain.slice(),
        objects: objects.slice(),
        skins,
    };
}
function tileIndex(m, i, layer) {
    const variant = () => Math.imul(i ^ (m.seed * 193), 0x9e3779b1) >>> 29;
    if (layer === 'objects') {
        const p = m.objects[i];
        if (m.style && p >= 1 && p <= 3)
            return exports.propBase + (p - 1) * exports.atlasCols + variant();
        return p ? 127 + p : -1;
    }
    const { cols: w, terrain: a } = m, v = a[i];
    const borders = Number(i >= w && a[i - w] !== v) +
        2 * Number(i % w < w - 1 && a[i + 1] !== v) +
        4 * Number(i + w < a.length && a[i + w] !== v) +
        8 * Number(i % w > 0 && a[i - 1] !== v);
    return m.style && !borders ? exports.terrainBase + variant() * exports.atlasCols + v : borders * exports.atlasCols + v;
}
function blocked(m, i) {
    const tile = m.terrain[i];
    return tile === 1 || tile === 2 || ((0, exports.sideScroller)(m.genre) && tile === 5) || solids.has(m.objects[i]);
}
function badMarkers(map) {
    return [4, 5].some((v) => {
        const i = map.objects.indexOf(v);
        return i < 0 || blocked(map, i) || ((0, exports.sideScroller)(map.genre) && ![1, 5].includes(map.terrain[i + map.cols]));
    });
}
const roadOnly = (genre) => genre === 'circuit' || genre === 'defense';
exports.roadOnly = roadOnly;
const onRoad = (m, i) => m.terrain[i] === 3 || m.terrain[i] === 5;
exports.onRoad = onRoad;
function traceRoad(x, y, u, v, draw) {
    const steps = Math.max(1, Math.abs(u - x), Math.abs(v - y));
    let previous = x;
    for (let k = 0; k <= steps; k++) {
        const col = Math.round(x + ((u - x) * k) / steps);
        const row = Math.round(y + ((v - y) * k) / steps);
        if (previous !== col)
            draw(previous, row);
        draw(col, row);
        previous = col;
    }
}
function routeStops(m) {
    const { cols: w, objects, genre } = m;
    const start = objects.indexOf(4), end = objects.indexOf(5);
    const stops = [];
    if (genre === 'circuit') {
        const angle = (i) => Math.atan2(Math.floor(i / w) - (m.rows - 1) / 2, (i % w) - (w - 1) / 2);
        const turn = (i) => (angle(i) - angle(start) + 2 * Math.PI) % (2 * Math.PI);
        objects.forEach((v, i) => {
            if (v === 9 && (0, exports.onRoad)(m, i))
                stops.push(i);
        });
        if (stops.length > 64)
            return [];
        stops.sort((a, b) => turn(a) - turn(b));
    }
    stops.push(end);
    return stops;
}
function routeFor(m) {
    const { cols: w, objects, genre } = m;
    const start = objects.indexOf(4), end = objects.indexOf(5);
    const open = (i) => (!(0, exports.roadOnly)(genre) || (0, exports.onRoad)(m, i)) && !blocked(m, i);
    if ((0, exports.sideScroller)(genre) || start < 0 || end < 0 || !open(start) || !open(end))
        return [];
    const stops = routeStops(m);
    if (!stops.length)
        return [];
    const path = [start];
    const parent = new Int32Array(objects.length);
    for (const target of stops) {
        const from = path.at(-1);
        const queue = [from];
        parent.fill(-1);
        parent[from] = from;
        for (const i of queue) {
            if (i === target)
                break;
            for (const j of [i - 1, i + 1, i - w, i + w]) {
                if (j < 0 || j >= objects.length || Math.abs((i % w) - (j % w)) > 1 || parent[j] !== -1 || !open(j))
                    continue;
                parent[j] = i;
                queue.push(j);
            }
        }
        if (parent[target] === -1)
            return [];
        const leg = [];
        for (let i = target; i !== from; i = parent[i])
            leg.push(i);
        path.push(...leg.reverse());
    }
    return path;
}
