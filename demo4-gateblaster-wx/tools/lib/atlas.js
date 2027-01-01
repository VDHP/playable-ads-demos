// Small TexturePacker equivalent: shelf packing, 2 px edge extrusion, TexturePacker plist (format 3).
'use strict';
const PAD = 2;
function pack (images) { // { name: img }
    const items = Object.entries(images).map(([name, img]) => ({ name, img, w: img.w + PAD * 2, h: img.h + PAD * 2 })).sort((a, b) => b.h - a.h || b.w - a.w);
    let best = null;
    for (const W of [128, 256, 512, 1024, 2048]) {
        let x = 0, y = 0, shelf = 0, ok = true;
        const pos = [];
        for (const it of items) {
            if (it.w > W) { ok = false; break; }
            if (x + it.w > W) { x = 0; y += shelf; shelf = 0; }
            pos.push([x, y]); x += it.w; shelf = Math.max(shelf, it.h);
        }
        if (!ok) { continue; }
        let H = 128; while (H < y + shelf) { H *= 2; }
        if (H <= 2048 && (!best || W * H < best.w * best.h)) { best = { w: W, h: H, pos }; }
    }
    if (!best) { throw new Error('atlas does not fit 2048x2048'); }
    const data = new Uint8Array(best.w * best.h * 4);
    const frames = {};
    items.forEach((it, i) => {
        const [px, py] = best.pos[i], { w, h, data: src } = it.img;
        frames[it.name] = { x: px + PAD, y: py + PAD, w, h };
        for (let y = -PAD; y < h + PAD; y++) {
            for (let x = -PAD; x < w + PAD; x++) {
                const s = (Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))) * 4;
                data.set(src.subarray(s, s + 4), ((py + PAD + y) * best.w + px + PAD + x) * 4);
            }
        }
    });
    return { w: best.w, h: best.h, data, frames };
}
function plist (atlas, texture) {
    const f = Object.entries(atlas.frames).map(([n, r]) => `            <key>${n}.png</key>
            <dict>
                <key>spriteOffset</key><string>{0,0}</string>
                <key>spriteSize</key><string>{${r.w},${r.h}}</string>
                <key>spriteSourceSize</key><string>{${r.w},${r.h}}</string>
                <key>textureRect</key><string>{{${r.x},${r.y}},{${r.w},${r.h}}}</string>
                <key>textureRotated</key><false/>
            </dict>`).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple Computer//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
    <dict>
        <key>frames</key>
        <dict>
${f}
        </dict>
        <key>metadata</key>
        <dict>
            <key>format</key><integer>3</integer>
            <key>realTextureFileName</key><string>${texture}</string>
            <key>size</key><string>{${atlas.w},${atlas.h}}</string>
            <key>textureFileName</key><string>${texture}</string>
        </dict>
    </dict>
</plist>
`;
}
module.exports = { pack, plist };
