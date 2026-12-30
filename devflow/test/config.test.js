// devflow/test/config.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadConfig, resolveTimeouts, DEFAULT_TIMEOUTS } = require('../core/config');

function writeCfg (obj) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-cfg-'));
    const file = path.join(dir, 'devflow.config.json');
    fs.writeFileSync(file, typeof obj === 'string' ? obj : JSON.stringify(obj));
    return file;
}

const BASE = {
    plugins: ['cocos-playable', 'git-release'],
    pipelines: { deliver: ['build'] },
    targets: {
        'jump-dash': {
            slug: 'jump-dash',
            cocos: { projectDir: 'demo1-jumpdash', engine: 'C:/c.exe', sceneMeta: 'assets/scene/main.scene.meta' },
            artifacts: { packOutDir: 'demo1-jumpdash/dist', webDir: 'demos/jump-dash' },
            version: { tagPrefix: 'jump-dash-v', file: 'demos/jump-dash/version.json', changelog: 'demos/jump-dash/CHANGELOG.md' },
            watch: ['demo1-jumpdash']
        }
    }
};

test('loadConfig: fills every default of §6.2', () => {
    const cfg = loadConfig(writeCfg(BASE));
    assert.deepEqual(cfg.dirs, { tools: 'tools', state: '.devflow' });
    assert.deepEqual(cfg.git, { branch: 'master', remote: 'origin', skipCiMarker: '[skip ci]' });
    assert.deepEqual(cfg.timeouts, DEFAULT_TIMEOUTS);
    const t = cfg.targets['jump-dash'];
    assert.equal(t.title, 'jump-dash');                       // title defaults to slug
    assert.equal(t.cocos.platform, 'web-mobile');
    assert.equal(t.cocos.buildDir, path.join('demo1-jumpdash', 'build', 'web-mobile'));
    assert.deepEqual(t.qa, { maxBytes: 2097152, minFrames: 60, singleFileMinFrames: 30, timeoutMs: 60000, singleFile: true, ignoreConsole: [] });
    assert.equal(t.notify.label, 'jump-dash');
    assert.equal(path.resolve(cfg.root), path.resolve(path.dirname(cfg.configPath)));
});

test('loadConfig: missing file and broken JSON both raise CFG_INVALID', () => {
    assert.throws(() => loadConfig('/no/such/devflow.config.json'), (e) => e.code === 'CFG_INVALID');
    assert.throws(() => loadConfig(writeCfg('{ not json')), (e) => e.code === 'CFG_INVALID');
});

test('loadConfig: required fields and types', () => {
    const cases = [
        [{ ...BASE, plugins: 'nope' }, /plugins/],
        [{ ...BASE, pipelines: {} }, /pipelines/],
        [{ ...BASE, pipelines: { deliver: [] } }, /pipelines.deliver/],
        [{ ...BASE, targets: {} }, /targets/],
        [{ ...BASE, targets: { x: { ...BASE.targets['jump-dash'], slug: '' } } }, /slug/],
        [{ ...BASE, targets: { x: { ...BASE.targets['jump-dash'], watch: [] } } }, /watch/],
        [{ ...BASE, targets: { x: { ...BASE.targets['jump-dash'], artifacts: { packOutDir: 'd' } } } }, /webDir/],
        [{ ...BASE, targets: { x: { ...BASE.targets['jump-dash'], cocos: { projectDir: 'p', engine: 'e' } } } }, /sceneMeta/],
        [{ ...BASE, targets: { x: { ...BASE.targets['jump-dash'], version: { tagPrefix: 'x-v' } } } }, /version.file/],
        [{ ...BASE, timeouts: { buildMs: 'ten minutes' } }, /timeouts.buildMs/]
    ];
    for (const [cfg, pattern] of cases) {
        assert.throws(() => loadConfig(writeCfg(cfg)), (e) => e.code === 'CFG_INVALID' && pattern.test(e.message + ' ' + (e.hint || '')));
    }
});

test('loadConfig: version.file/changelog outside artifacts.webDir raise CFG_INVALID', () => {
    const cfg = JSON.parse(JSON.stringify(BASE));
    cfg.targets['jump-dash'].version.file = 'elsewhere/version.json';
    assert.throws(() => loadConfig(writeCfg(cfg)), (e) => e.code === 'CFG_INVALID' && /webDir/.test(e.hint || ''));
});

test('resolveTimeouts: shallow merge, target wins per field', () => {
    const cfg = loadConfig(writeCfg({ ...BASE, timeouts: { buildMs: 1000 }, targets: { 'jump-dash': { ...BASE.targets['jump-dash'], timeouts: { packMs: 500 } } } }));
    const t = resolveTimeouts(cfg, cfg.targets['jump-dash']);
    assert.equal(t.buildMs, 1000);
    assert.equal(t.packMs, 500);
    assert.equal(t.qaProbeMs, DEFAULT_TIMEOUTS.qaProbeMs);
});
