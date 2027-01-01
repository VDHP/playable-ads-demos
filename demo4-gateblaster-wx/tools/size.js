// node tools/size.js — package report for the WeChat builds + texture memory table (PNG vs ASTC).
'use strict';
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const { execFileSync } = require('node:child_process');
const { decode } = require('./lib/png');
const ROOT = path.resolve(__dirname, '..'), LIMIT = 4 * 1024 * 1024;
const ASTC = 'C:/ProgramData/cocos/editors/Creator/3.8.8/resources/tools/astc-encoder/astcenc.exe';
const walk = (d, b = d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name), b) : [{ f: path.relative(b, path.join(d, e.name)).split(path.sep).join('/'), n: fs.statSync(path.join(d, e.name)).size }]));
const sum = (l) => l.reduce((s, x) => s + x.n, 0);
const kind = (f) => (/\.(png|jpg|webp)$/.test(f) ? 'image' : /\.(mp3|wav)$/.test(f) ? 'audio' : /cocos-js\/|engine-adapter|web-adapter|\.wasm/.test(f) ? 'engine' : /\.(js)$/.test(f) ? 'script' : 'data');
const out = {};
for (const v of ['heavy', 'opt']) {
    const dir = path.join(ROOT, v, 'build/wechatgame'), files = walk(dir).filter((x) => !/^project\.(private\.)?config\.json$/.test(x.f));
    const subs = (JSON.parse(fs.readFileSync(path.join(dir, 'game.json'), 'utf8')).subpackages || []).map((s) => ({ name: s.name, root: s.root.replace(/\/?$/, '/') }));
    const inSub = (f) => subs.find((s) => f.startsWith(s.root)), main = files.filter((x) => !inSub(x.f));
    const by = {}; for (const x of files) { by[kind(x.f)] = (by[kind(x.f)] || 0) + x.n; }
    out[v] = { total: sum(files), main: sum(main), fitsMain: sum(main) <= LIMIT, subpackages: Object.fromEntries(subs.map((s) => [s.name, sum(files.filter((x) => x.f.startsWith(s.root)))])), byKind: by, largest: files.sort((a, b) => b.n - a.n).slice(0, 6) };
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-astc-'));
for (const v of ['heavy', 'opt']) {
    const t = out[v].textures = { count: 0, png: 0, rgba: 0 };
    for (const x of walk(path.join(ROOT, v, 'assets')).filter((q) => q.f.endsWith('.png'))) {
        const file = path.join(ROOT, v, 'assets', x.f), img = decode(fs.readFileSync(file));
        t.count++; t.png += x.n; t.rgba += img.w * img.h * 4;
        if (v === 'opt') { const o = path.join(tmp, `${path.basename(x.f)}.astc`); execFileSync(ASTC, ['-cs', file, o, '6x6', '-medium', '-silent']); t.astc6x6 = (t.astc6x6 || 0) + fs.statSync(o).size; }
    }
}
fs.rmSync(tmp, { recursive: true, force: true });
fs.writeFileSync(path.join(ROOT, 'report/size.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1));
