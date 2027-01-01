// PNG encode (RGBA / RGB / 8-bit palette) and decode, zlib only.
'use strict';
const zlib = require('node:zlib');
const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function chunk (type, data) {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'latin1');
    data.copy(out, 8);
    out.writeUInt32BE(zlib.crc32(out.subarray(4, 8 + data.length)) >>> 0, 8 + data.length);
    return out;
}

function file (w, h, colorType, raw, bpp, extra = [], filter = true) {
    const stride = w * bpp;
    const body = Buffer.alloc((stride + 1) * h);
    for (let y = 0; y < h; y++) {
        const o = y * (stride + 1);
        if (!filter) { raw.copy(body, o + 1, y * stride, (y + 1) * stride); continue; }
        body[o] = 4; // Paeth
        for (let i = 0; i < stride; i++) {
            const p = y * stride + i;
            const a = i >= bpp ? raw[p - bpp] : 0, b = y ? raw[p - stride] : 0, c = y && i >= bpp ? raw[p - stride - bpp] : 0;
            const e = a + b - c, pa = Math.abs(e - a), pb = Math.abs(e - b), pc = Math.abs(e - c);
            body[o + 1 + i] = raw[p] - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
        }
    }
    const head = Buffer.alloc(13);
    head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = colorType;
    return Buffer.concat([SIG, chunk('IHDR', head), ...extra, chunk('IDAT', zlib.deflateSync(body, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const encodeRGBA = (img) => file(img.w, img.h, 6, Buffer.from(img.data.buffer, img.data.byteOffset, img.data.length), 4);

// Median cut to <= 256 RGBA colours on premultiplied-ish distance (what pngquant does, simplified).
function encodePalette (img, max = 256) {
    const counts = new Map();
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
        const a = d[i + 3];
        const key = a < 4 ? 0 : ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | a) >>> 0;
        counts.set(key, (counts.get(key) || 0) + 1);
    }
    const un = (k) => [k >>> 24, (k >>> 16) & 255, (k >>> 8) & 255, k & 255];
    const range = (list) => {
        let best = 0, span = -1;
        for (let c = 0; c < 4; c++) {
            let lo = 255, hi = 0;
            for (const e of list) { if (e.c[c] < lo) { lo = e.c[c]; } if (e.c[c] > hi) { hi = e.c[c]; } }
            if (hi - lo > span) { span = hi - lo; best = c; }
        }
        let n = 0;
        for (const e of list) { n += e.n; }
        return { list, c: best, score: span * Math.sqrt(n), span };
    };
    let boxes = [range([...counts].map(([k, n]) => ({ k, n, c: un(k) })))];
    while (boxes.length < max) {
        boxes.sort((a, b) => b.score - a.score);
        const box = boxes[0];
        if (!box || box.span <= 0 || box.list.length < 2) { break; }
        box.list.sort((a, b) => a.c[box.c] - b.c[box.c]);
        const half = box.list.reduce((s, e) => s + e.n, 0) / 2;
        let acc = 0, cut = 0;
        while (cut < box.list.length - 1 && (acc += box.list[cut].n) < half) { cut++; }
        cut = Math.max(1, cut);
        boxes.splice(0, 1, range(box.list.slice(0, cut)), range(box.list.slice(cut)));
    }
    const index = new Map();
    const plte = Buffer.alloc(boxes.length * 3), trns = Buffer.alloc(boxes.length);
    boxes.forEach((box, i) => {
        const s = [0, 0, 0, 0]; let n = 0;
        for (const e of box.list) { index.set(e.k, i); n += e.n; for (let c = 0; c < 4; c++) { s[c] += e.c[c] * e.n; } }
        for (let c = 0; c < 3; c++) { plte[i * 3 + c] = Math.round(s[c] / n); }
        trns[i] = Math.round(s[3] / n);
    });
    const raw = Buffer.alloc(img.w * img.h);
    for (let i = 0; i < raw.length; i++) {
        const o = i * 4, a = d[o + 3];
        raw[i] = index.get(a < 4 ? 0 : ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | a) >>> 0);
    }
    return file(img.w, img.h, 3, raw, 1, [chunk('PLTE', plte), chunk('tRNS', trns)], false);
}

function decode (buf) {
    let o = 8, w = 0, h = 0, type = 0, plte = null, trns = null;
    const idat = [];
    while (o < buf.length) {
        const n = buf.readUInt32BE(o), t = buf.toString('latin1', o + 4, o + 8), d = buf.subarray(o + 8, o + 8 + n);
        if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); type = d[9]; }
        if (t === 'PLTE') { plte = d; } if (t === 'tRNS') { trns = d; } if (t === 'IDAT') { idat.push(d); }
        o += 12 + n;
    }
    const bpp = { 6: 4, 2: 3, 3: 1, 0: 1 }[type], stride = w * bpp;
    const src = zlib.inflateSync(Buffer.concat(idat)), raw = Buffer.alloc(stride * h);
    for (let y = 0; y < h; y++) {
        const f = src[y * (stride + 1)];
        for (let i = 0; i < stride; i++) {
            const p = y * stride + i, v = src[y * (stride + 1) + 1 + i];
            const a = i >= bpp ? raw[p - bpp] : 0, b = y ? raw[p - stride] : 0, c = y && i >= bpp ? raw[p - stride - bpp] : 0;
            const e = a + b - c, pa = Math.abs(e - a), pb = Math.abs(e - b), pc = Math.abs(e - c);
            raw[p] = v + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f];
        }
    }
    const data = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
        if (type === 3) { const k = raw[i]; data.set([plte[k * 3], plte[k * 3 + 1], plte[k * 3 + 2], trns && k < trns.length ? trns[k] : 255], i * 4); }
        else { data.set([raw[i * bpp], raw[i * bpp + 1], raw[i * bpp + 2], bpp === 4 ? raw[i * 4 + 3] : 255], i * 4); }
    }
    return { w, h, data, type };
}
module.exports = { encodeRGBA, encodePalette, decode };
