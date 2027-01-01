'use strict';
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const { encodeRGBA, encodePalette, decode } = require('./lib/png'); const { pack, plist } = require('./lib/atlas'); const { render, UI, BOSS } = require('./lib/art'); const dragon = require('./lib/dragon');

test('png round trip: RGBA exact, palette close', () => {
    const img = render(UI.coin, 64), a = decode(encodeRGBA(img)), b = decode(encodePalette(img));
    assert.deepStrictEqual(Buffer.from(a.data), Buffer.from(img.data));
    let err = 0, n = 0;
    for (let i = 0; i < img.data.length; i += 4) { if (img.data[i + 3] > 200) { err += Math.abs(img.data[i] - b.data[i]); n++; } }
    assert.ok(err / n < 8, `mean error ${err / n}`);
    assert.strictEqual(b.type, 3);
});
test('atlas frames stay inside, never overlap, and match the plist', () => {
    const imgs = {}; for (const [n, f] of Object.entries(UI)) { imgs[n] = render(f, 50, 30); }
    const a = pack(imgs), fr = Object.values(a.frames), xml = plist(a, 'x.png');
    fr.forEach((p, i) => {
        assert.ok(p.x >= 2 && p.y >= 2 && p.x + p.w + 2 <= a.w && p.y + p.h + 2 <= a.h);
        for (const q of fr.slice(i + 1)) { assert.ok(p.x + p.w + 4 <= q.x || q.x + q.w + 4 <= p.x || p.y + p.h + 4 <= q.y || q.y + q.h + 4 <= p.y); }
        assert.ok(xml.includes(`{{${p.x},${p.y}},{${p.w},${p.h}}}`));
    });
});
test('dragonbones references resolve and scale is uniform', () => {
    const bones = new Set(dragon.BONES.map((b) => b.name));
    for (const b of dragon.BONES) { if (b.parent) { assert.ok(bones.has(b.parent)); } }
    for (const [b, art] of dragon.SLOTS) { assert.ok(bones.has(b)); assert.ok(BOSS[art]); }
    for (const an of dragon.ANIM) { for (const b of an.bone) { assert.ok(bones.has(b.name)); const k = b.rotateFrame || b.translateFrame; assert.strictEqual(k.reduce((s, f) => s + f.duration, 0), an.duration, `${an.name}/${b.name}`); } }
    const wing = (s) => dragon.skeleton(s).armature[0].bone.find((b) => b.name === 'wingL').transform;
    assert.strictEqual(wing(2).x, wing(0.5).x * 4);
});
test('generated project files are valid', { skip: !fs.existsSync(path.join(__dirname, '../opt/assets/stage/world.png')) }, () => {
    const A = path.join(__dirname, '../opt/assets');
    const img = decode(fs.readFileSync(path.join(A, 'stage/world.png')));
    assert.ok(fs.readFileSync(path.join(A, 'stage/world.plist'), 'utf8').includes(`<string>{${img.w},${img.h}}</string>`));
});
