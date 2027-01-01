// node tools/make.js <heavy|opt> [--scripts]  (--scripts: refresh code only)
// generate one Cocos project (scene, settings, assets, scripts).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const art = require('./lib/art'); const png = require('./lib/png'); const { pack, plist } = require('./lib/atlas');
const { SOUNDS, wavStereo, mp3Mono } = require('./lib/audio'); const dragon = require('./lib/dragon');

const ROOT = path.resolve(__dirname, '..');
const IDS = {
    heavy: ['7d1f0a31-52c4-4b7e-8a10-3c5e9b2f6d01', '2b8e4c60-91d3-4f5a-b6c7-0e1f2a3b4c5d', '5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f70819'],
    opt: ['8e2f1b42-63d5-4c8f-9b21-4d6fac307e12', '3c9f5d71-a2e4-4a6b-87d8-1f203b4c5d6e', '6f708b9c-ad1e-4f20-b3c4-d5e6f708192a'],
};
const OPT_MODULES = ['base', 'gfx-webgl', 'gfx-webgl2', '3d', '2d', 'ui', 'graphics', 'affine-transform', 'primitive', 'audio', 'dragon-bones', 'custom-pipeline'];
// Roughly what a project gets when nobody reviews Project Settings > Feature Cropping.
const HEAVY_MODULES = [...OPT_MODULES, 'animation', 'skeletal-animation', 'mask', 'rich-text', 'particle', 'particle-2d', 'physics-ammo', 'physics-2d-box2d', 'intersection-2d', 'tween', 'video', 'webview', 'websocket', 'terrain', 'light-probe', 'tiled-map', 'spine-3.8', 'profiler', 'geometry-renderer'];

async function main (variant, scriptsOnly) {
    if (!IDS[variant]) { throw new Error('usage: make.js <heavy|opt>'); }
    const heavy = variant === 'heavy', dir = path.join(ROOT, variant), A = path.join(dir, 'assets');
    const put = (rel, data) => { const f = path.join(A, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };
    const scripts = () => {
        for (const f of ['Sim', 'Backend', 'Meshes', 'Hud', 'Boss', 'Game', heavy ? 'HeavyBackend' : 'OptBackend']) { put(`scripts/${f}.ts`, fs.readFileSync(path.join(ROOT, 'src', `${f}.ts`))); }
        const cls = heavy ? 'HeavyBackend' : 'OptBackend';
        put('scripts/Variant.ts', `import { ${cls} } from './${cls}';\nexport const createBackend = (): ${cls} => new ${cls}();\n`);
    };
    if (scriptsOnly) { scripts(); console.log(`[make] ${variant} scripts refreshed`); return; }
    fs.rmSync(A, { recursive: true, force: true });
    execFileSync(process.execPath, [path.join(ROOT, '..', 'tools', 'gen_project3d.js'), dir, 'Game', IDS[variant][0], IDS[variant][1], IDS[variant][2], `gb-${variant}`], { stdio: 'ignore' });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: `gb-${variant}`, uuid: IDS[variant][2], version: '3.0.0', creator: { version: '3.8.8' } }, null, 2));

    const engineFile = path.join(dir, 'settings/v2/packages/engine.json');
    const engine = JSON.parse(fs.readFileSync(path.join(ROOT, '../demo3-gateblaster/settings/v2/packages/engine.json'), 'utf8'));
    const cfg = engine.modules.configs.defaultConfig, mods = heavy ? HEAVY_MODULES : OPT_MODULES;
    for (const k of Object.keys(cfg.cache)) { cfg.cache[k]._value = mods.includes(k) || mods.some((m) => cfg.cache[k]._option === m); }
    cfg.includeModules = [...mods].sort();
    fs.writeFileSync(engineFile, JSON.stringify(engine, null, 2));

    scripts();

    if (heavy) {
        const SIZE = 512; // shown at 30-150 px on a phone
        for (const [n, f] of Object.entries(art.WORLD)) { put(`resources/world/${n}.png`, png.encodeRGBA(art.render(f, n === 'bullet' || n === 'spark' ? 256 : SIZE))); }
        put('resources/world/floor.png', png.encodeRGBA(art.render(art.floor, 1024)));
        for (const [n, f] of Object.entries(art.UI)) { put(`resources/ui/${n}.png`, png.encodeRGBA(art.render(f, SIZE))); }
        for (const [n, pcm] of Object.entries(SOUNDS)) { put(`resources/audio/${n}.wav`, wavStereo(pcm)); }
    } else {
        const bundle = (name, priority) => fs.writeFileSync(path.join(A, `${name}.meta`), JSON.stringify({
            ver: '1.2.0', importer: 'directory', imported: true, uuid: name === 'stage' ? 'c1d2e3f4-0a1b-4c2d-8e3f-4a5b6c7d8e9f' : 'd2e3f405-1b2c-4d3e-9f40-5b6c7d8e9fa0', files: [], subMetas: {},
            userData: { isBundle: true, bundleConfigID: 'sub', bundleName: name, priority },
        }, null, 2));
        const world = {};
        for (const [n, f] of Object.entries(art.WORLD)) { world[n] = art.render(f, n === 'bullet' || n === 'spark' ? 32 : n.startsWith('gate') ? 160 : 120); }
        const wa = pack(world), ui = {};
        put('stage/world.png', png.encodePalette(wa)); put('stage/world.plist', plist(wa, 'world.png'));
        for (const [n, f] of Object.entries(art.UI)) { ui[n] = art.render(f, n === 'panel' ? 192 : n === 'button' ? 160 : 72); }
        const ua = pack(ui);
        put('stage/ui.png', png.encodePalette(ua)); put('stage/ui.plist', plist(ua, 'ui.png'));
        put('stage/floor.png', png.encodePalette(art.render(art.floor, 256)));
        for (const [n, pcm] of Object.entries(SOUNDS)) { put(`stage/${n}.mp3`, await mp3Mono(pcm, n === 'bgm' ? 48 : 32)); }
        bundle('stage', 5); bundle('boss', 4);
        const item = (t) => ({ preferredOptions: { isRemote: false, compressionType: t } });
        fs.writeFileSync(path.join(dir, 'settings/v2/packages/builder.json'), JSON.stringify({
            __version__: '1.3.9',
            bundleConfig: { custom: { sub: { displayName: 'subpackage', configs: { native: item('merge_dep'), web: item('merge_all_json'), miniGame: item('subpackage') } } } },
        }, null, 2));
    }
    const scale = heavy ? 2 : 0.5, parts = {};
    for (const [n, [f, w, h]] of Object.entries(art.BOSS)) { parts[n] = art.render(f, w * scale, h * scale); }
    const ba = pack(parts), b = heavy ? 'resources/boss' : 'boss';
    put(`${b}/boss_tex.png`, heavy ? png.encodeRGBA(ba) : png.encodePalette(ba));
    put(`${b}/boss_tex.json`, JSON.stringify(dragon.texture(ba)));
    put(`${b}/boss_ske.json`, JSON.stringify(dragon.skeleton(scale)));
    console.log(`[make] ${variant} ready`);
}
if (require.main === module) { main(process.argv[2], process.argv.includes('--scripts')).catch((e) => { console.error(e); process.exit(1); }); }
