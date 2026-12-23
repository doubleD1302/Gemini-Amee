'use strict';
// SINH TỰ ĐỘNG từ src/studio/lab/mapVector.ts. Đừng sửa tay: chạy `node scripts/make-studio-anim.cjs`.
Object.defineProperty(exports, "__esModule", { value: true });
exports.fox = void 0;
exports.vectorImage = vectorImage;
const cache = new WeakMap();
exports.fox = {
    role: 'hero',
    name: 'Hồ Ly',
    size: 44,
    layers: [
        ['#432438', 'M45 84 Q6 98 4 58 Q12 60 17 55 Q36 41 45 84 Z'],
        ['#cf4732', 'M43 83 Q11 94 7 61 C19 66 26 36 43 83 Z'],
        ['#ff912e', 'M38 72 Q19 85 9 61 Q29 46 38 72 Z'],
        ['#fff4d5', 'M6 60 Q11 62 21 56 L19 65 L24 64 L23 71 L28 73 Q10 81 6 60 Z'],
        ['#342135', 'M35 52 L66 55 L74 87 L78 94 Q68 98 58 95 L53 85 L49 96 Q39 98 30 94 L36 81 Z'],
        ['#9b5441', 'M36 86 L47 86 L44 92 L33 92 Z M60 86 L70 85 L74 92 L63 92 Z'],
        ['#20283b', 'M37 49 L66 49 L79 78 L64 83 L51 80 L36 84 L22 76 Z'],
        ['#186770', 'M40 56 L67 57 L76 76 L59 80 L53 73 L38 80 L26 76 Z'],
        ['#39b9a8', 'M45 52 L58 58 L45 76 L33 77 Z M61 58 L68 58 L73 71 L60 73 Z'],
        ['#ffca65', 'M35 68 Q52 73 69 67 L70 70 Q53 75 34 71 Z'],
        ['#5c2b2a', 'M69 83 L92 36 L95 38 L73 87 Z'],
        ['#334e68', 'M84 46 L90 20 L95 11 L98 22 L90 49 Z'],
        ['#b2fcff', 'M86 45 L90 22 L95 12 L94 27 Z'],
        ['#ffe48b', 'M79 42 L95 49 L94 53 L77 46 Z'],
        ['#fff1ce', 'M67 62 Q72 53 79 59 Q87 65 79 70 Q70 73 67 62 Z M28 65 Q36 58 40 67 Q41 76 34 76 Q26 76 28 65 Z'],
        ['#882433', 'M41 47 L68 49 L65 62 L50 66 L39 60 Q27 49 7 54 Q15 36 41 47 Z'],
        ['#fa5441', 'M34 49 Q19 40 11 51 Q23 46 33 54 Z M41 56 L65 54 L55 62 Z'],
        [
            '#432438',
            'M23 37 Q16 18 19 4 Q31 6 42 17 Q52 13 63 17 Q74 7 83 5 Q88 22 81 35 L86 44 Q80 58 54 60 Q30 60 17 44 Z',
        ],
        ['#f77a30', 'M26 37 Q20 25 21 8 L41 20 Q54 16 64 20 L81 9 Q85 23 78 35 L82 44 Q69 58 53 56 Q31 56 21 43 Z'],
        ['#793348', 'M24 13 L37 22 L28 30 Z M68 22 L79 13 L77 29 Z'],
        ['#ffb1a0', 'M27 19 L34 23 L29 27 Z M71 23 L78 18 L76 26 Z'],
        ['#ffb241', 'M29 36 Q51 4 77 35 Q68 32 58 43 Q47 32 29 36 Z'],
        ['#fff2d6', 'M21 42 L32 43 L29 38 Q41 30 53 43 L59 44 Q68 32 79 37 L76 42 L82 43 Q76 56 54 57 Q32 57 21 42 Z'],
        [
            '#372336',
            'M39 42 C39 32 48 31 48 42 C48 50 39 51 39 42 Z M66 41 C66 32 73 32 73 41 C73 49 66 50 66 41 Z M52 46 Q57 44 61 46 L57 50 Z',
        ],
        ['#ffffff', 'M41 37 L44 37 L44 41 L41 41 Z M67 37 L70 37 L70 40 L67 40 Z'],
        ['#ef8875', 'M32 45 L39 45 L39 48 L32 48 Z M73 44 L78 44 L78 47 L73 47 Z'],
        ['#b52e38', 'M55 21 L60 27 L56 34 L51 27 Z'],
        ['#fff297', 'M55 24 L58 27 L56 31 L54 27 Z M56 60 L60 64 L56 69 L52 64 Z'],
    ],
};
function vectorImage(sprite) {
    const saved = cache.get(sprite);
    if (saved)
        return saved;
    const size = 512, data = new Uint8ClampedArray(size * size * 4);
    for (const [fill, path] of sprite.layers) {
        const rows = Array.from({ length: size }, () => []);
        const tokens = path.match(/[MLQCZ]|-?(?:\d+(?:\.\d*)?|\.\d+)/g);
        let i = 0, x = 0, y = 0, x0 = 0, y0 = 0;
        const n = () => (Number(tokens[i++]) * size) / 100;
        const line = (u, v) => {
            const start = Math.max(0, Math.ceil(Math.min(y, v) - 0.5));
            const end = Math.min(size, Math.ceil(Math.max(y, v) - 0.5));
            for (let j = start; j < end; j++)
                rows[j].push(x + ((u - x) * (j + 0.5 - y)) / (v - y));
            x = u;
            y = v;
        };
        while (i < tokens.length) {
            const op = tokens[i++];
            if (op === 'M') {
                x = x0 = n();
                y = y0 = n();
            }
            else if (op === 'Z')
                line(x0, y0);
            else if (op === 'L')
                line(n(), n());
            else {
                const a = x, b = y, c = n(), d = n(), e = n(), f = n(), cubic = op === 'C';
                const u = cubic ? n() : e, v = cubic ? n() : f;
                for (let k = 1; k <= 24; k++) {
                    const t = k / 24, s = 1 - t;
                    const curve = (a, b, c, d) => cubic
                        ? s ** 3 * a + 3 * s * s * t * b + 3 * s * t * t * c + t ** 3 * d
                        : s * s * a + 2 * s * t * b + t * t * d;
                    line(curve(a, c, e, u), curve(b, d, f, v));
                }
            }
        }
        const rgb = parseInt(fill.slice(1), 16);
        for (let row = 0; row < size; row++) {
            const points = rows[row].sort((a, b) => a - b);
            for (let j = 1; j < points.length; j += 2) {
                const right = Math.min(size, Math.ceil(points[j] - 0.5));
                for (let col = Math.max(0, Math.ceil(points[j - 1] - 0.5)); col < right; col++) {
                    const at = (row * size + col) * 4;
                    data[at] = rgb >> 16;
                    data[at + 1] = (rgb >> 8) & 255;
                    data[at + 2] = rgb & 255;
                    data[at + 3] = 255;
                }
            }
        }
    }
    const image = { w: size, h: size, data };
    cache.set(sprite, image);
    return image;
}
