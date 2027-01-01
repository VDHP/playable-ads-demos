// Procedural art. Each picture is a function of (u, v) so both builds get the SAME art,
// only at different resolutions.
'use strict';
const fract = (x) => x - Math.floor(x);
const hash = (x, y) => fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);
function noise (x, y) {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
const fbm = (x, y) => noise(x, y) * 0.5 + noise(x * 2, y * 2) * 0.25 + noise(x * 4, y * 4) * 0.125 + noise(x * 16, y * 16) * 0.125;
const clamp = (v) => Math.max(0, Math.min(1, v));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const rr = (u, v, hw, hh, r) => { const x = Math.abs(u - 0.5) - hw + r, y = Math.abs(v - 0.5) - hh + r; return Math.hypot(Math.max(x, 0), Math.max(y, 0)) + Math.min(Math.max(x, y), 0) - r; };

// Painted metal panel with seams, rivets and wear.
function panel (base, accent, mark) {
    return (u, v) => {
        let c = base.map((k) => k * (0.72 + 0.4 * fbm(u * 9, v * 9)));
        const edge = Math.min(u, v, 1 - u, 1 - v);
        c = mix(c, [0.05, 0.06, 0.1], 1 - smooth(0.015, 0.04, edge));
        c = mix(c, accent, 0.85 * smooth(0.012, 0, Math.abs(edge - 0.1)));
        for (const px of [0.17, 0.83]) { for (const py of [0.17, 0.83]) { c = mix(c, [0.85, 0.88, 0.95], smooth(0.03, 0.018, Math.hypot(u - px, v - py))); } }
        c = mix(c, accent, smooth(0.012, 0, mark(u - 0.5, v - 0.5)));
        return [...c, 1];
    };
}
const ring = (r, w) => (x, y) => Math.abs(Math.hypot(x, y) - r) - w;
const cross = (r, w) => (x, y) => Math.max(Math.min(Math.abs(x), Math.abs(y)) - w, Math.max(Math.abs(x), Math.abs(y)) - r);
const tri = (r) => (x, y) => Math.max(Math.abs(x) * 0.866 + y * 0.5, -y) - r * 0.6;
const diamond = (r) => (x, y) => Math.abs(x) + Math.abs(y) - r;

const gate = (c) => (u, v) => {
    const s = 0.5 + 0.5 * Math.sin((u + v) * 40);
    const edge = Math.min(u, v, 1 - u, 1 - v);
    let k = c.map((q) => q * (0.55 + 0.25 * s + 0.2 * fbm(u * 8, v * 8)));
    k = mix(k, [1, 1, 1], 0.85 * smooth(0.05, 0.03, edge));
    const ar = Math.abs(Math.abs(u - 0.5) * 0.9 - (v - 0.32)) - 0.05;
    k = mix(k, [1, 1, 1], v > 0.25 && v < 0.78 ? smooth(0.012, 0, ar) : 0);
    return [...k, 1];
};
const shape = (sdf, fill) => (u, v) => { const d = sdf(u, v); const a = smooth(0.006, -0.006, d); return [...fill(u, v, d), a]; };

const WORLD = {
    enemy0: panel([0.95, 0.25, 0.36], [1, 0.85, 0.4], ring(0.2, 0.03)),
    enemy1: panel([0.96, 0.5, 0.2], [0.3, 0.1, 0.1], cross(0.2, 0.04)),
    enemy2: panel([0.62, 0.3, 0.92], [0.6, 1, 0.9], tri(0.22)),
    enemy3: panel([0.2, 0.62, 0.9], [1, 1, 1], diamond(0.22)),
    player: panel([0.18, 0.8, 0.6], [1, 0.84, 0.43], ring(0.15, 0.05)),
    rail: panel([0.25, 0.34, 0.6], [0.4, 0.9, 1], diamond(0.1)),
    bullet: (u, v) => [0.55 + 0.45 * smooth(0.5, 0, Math.abs(u - 0.5)), 0.95, 1, 1],
    spark: (u, v) => [1, 0.55 + 0.4 * fbm(u * 6, v * 6), 0.2 + 0.3 * fbm(v * 9, u * 9), 1],
    gate2: gate([0.18, 0.86, 0.47]), gate3: gate([0.22, 0.63, 1]), gate4: gate([0.69, 0.38, 1]), gate5: gate([1, 0.77, 0.24]),
};
// Tiles on both axes: everything is periodic in u and v except the fine grain.
const floor = (u, v) => {
    const g = Math.min(fract(u * 4), 1 - fract(u * 4), fract(v * 4), 1 - fract(v * 4));
    let c = mix([0.1, 0.15, 0.3], [0.15, 0.21, 0.4], 0.5 + 0.5 * Math.sin(u * Math.PI * 8) * Math.sin(v * Math.PI * 8));
    c = c.map((k) => k * (0.85 + 0.3 * noise(u * 128, v * 128)));
    c = mix(c, [0.25, 0.5, 0.9], 0.8 * smooth(0.03, 0.012, g));
    return [...c, 1];
};
const UI = {
    panel: shape((u, v) => rr(u, v, 0.49, 0.49, 0.1), (u, v, d) => mix(mix([0.08, 0.13, 0.3], [0.13, 0.2, 0.42], v).map((k) => k * (0.9 + 0.2 * fbm(u * 6, v * 6))), [0.4, 0.8, 1], smooth(-0.02, -0.01, d))),
    button: shape((u, v) => rr(u, v, 0.49, 0.45, 0.4), (u, v, d) => mix(mix([0.3, 0.95, 0.55], [0.1, 0.65, 0.35], v), [1, 1, 1], 0.8 * smooth(-0.03, -0.015, d))),
    hpbar: shape((u, v) => rr(u, v, 0.49, 0.4, 0.3), (u, v) => mix([1, 0.35, 0.35], [0.7, 0.1, 0.25], v)),
    coin: shape((u, v) => Math.hypot(u - 0.5, v - 0.5) - 0.46, (u, v, d) => mix([1, 0.8, 0.25], [0.8, 0.5, 0.1], smooth(-0.1, -0.08, d)).map((k) => k * (0.9 + 0.2 * fbm(u * 8, v * 8)))),
    gun: shape((u, v) => Math.min(rr(u, v + 0.12, 0.42, 0.11, 0.05), rr(u + 0.18, v - 0.14, 0.09, 0.2, 0.04)), (u, v) => mix([1, 0.85, 0.45], [0.75, 0.5, 0.2], v)),
};
const plate = (base, sdf) => shape(sdf, (u, v, d) => mix(base.map((k) => k * (0.7 + 0.5 * fbm(u * 7, v * 7))), [0.95, 0.9, 1], 0.7 * smooth(-0.035, -0.015, d)));
const BOSS = { // [art, width, height] in skeleton units
    body: [plate([0.45, 0.2, 0.65], (u, v) => Math.hypot((u - 0.5) * 1.05, (v - 0.5) * 1.1) - 0.48), 300, 260],
    wing: [plate([0.3, 0.18, 0.55], (u, v) => Math.max(Math.hypot(u - 0.05, v - 0.5) - 0.9, 0.42 * u + 0.06 - v, Math.abs(Math.sin(u * 9)) * 0.14 * u + v - 0.92)), 280, 200],
    eye: [shape((u, v) => Math.hypot(u - 0.5, v - 0.5) - 0.46, (u, v) => { const r = Math.hypot(u - 0.5, v - 0.55); return r < 0.13 ? [0.05, 0, 0.1] : r < 0.27 ? [1, 0.75, 0.1] : [1, 0.97, 0.9]; }), 110, 110],
    jaw: [plate([0.6, 0.25, 0.5], (u, v) => Math.max(rr(u, v, 0.48, 0.46, 0.2), v < 0.35 ? 0.35 - v - 0.3 * Math.abs(fract(u * 5) - 0.5) * 2 + 0.02 : -1)), 190, 80],
    horn: [plate([0.9, 0.85, 0.7], (u, v) => Math.abs(u - 0.5 - 0.15 * (1 - v)) - 0.4 * v), 60, 110],
};

function render (fn, w, h = w) {
    const data = new Uint8Array(w * h * 4);
    for (let y = 0, o = 0; y < h; y++) {
        for (let x = 0; x < w; x++, o += 4) {
            const c = fn((x + 0.5) / w, (y + 0.5) / h);
            const g = (hash(x, y) - 0.5) * 0.035; // film grain: what makes real art expensive to compress
            data[o] = clamp(c[0] + g) * 255; data[o + 1] = clamp(c[1] + g) * 255; data[o + 2] = clamp(c[2] + g) * 255; data[o + 3] = clamp(c[3]) * 255;
        }
    }
    return { w, h, data };
}
module.exports = { WORLD, UI, BOSS, floor, render };
