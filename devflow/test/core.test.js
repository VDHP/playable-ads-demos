// devflow/test/core.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRegistry } = require('../core/registry');
const { loadPlugins, resolvePluginPath } = require('../core/loader');
const { buildPaths, createContext } = require('../core/context');
const { loadConfig } = require('../core/config');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const FIXTURE = path.join(REPO_ROOT, 'devflow', 'test', 'fixtures', 'devflow.fixture.json');

test('resolvePluginPath: bare name -> devflow/plugins/<name>/index.js, paths pass through', () => {
    assert.equal(resolvePluginPath('telegram', REPO_ROOT), path.join(REPO_ROOT, 'devflow', 'plugins', 'telegram', 'index.js'));
    assert.equal(resolvePluginPath('./devflow/test/fixtures/stub-plugin.js', REPO_ROOT), path.join(REPO_ROOT, 'devflow', 'test', 'fixtures', 'stub-plugin.js'));
    assert.equal(resolvePluginPath('/abs/p.js', REPO_ROOT), path.resolve('/abs/p.js'));
});

test('loadPlugins: loads the path-form fixture plugin and its stage', () => {
    const cfg = loadConfig(FIXTURE);
    const registry = createRegistry();
    const names = loadPlugins(cfg, registry, { rootDir: cfg.root, loadConfig });
    assert.deepEqual(names, ['stub']);
    assert.equal(registry.listStages().length, 1);
    assert.doesNotThrow(() => registry.validatePipeline('noop', cfg.pipelines.noop));
});

test('loadPlugins: missing file, bad shape, name mismatch and duplicates raise PLUGIN_LOAD_FAILED', () => {
    const base = loadConfig(FIXTURE);
    for (const plugins of [['./nope.js'], ['nope'], ['./devflow/test/fixtures/stub-plugin.js', './devflow/test/fixtures/stub-plugin.js']]) {
        const cfg = { ...base, plugins };
        assert.throws(() => loadPlugins(cfg, createRegistry(), { rootDir: cfg.root, loadConfig }), (e) => e.code === 'PLUGIN_LOAD_FAILED', JSON.stringify(plugins));
    }
    // name-form entry whose plugin declares a different name
    const mismatch = { ...base, plugins: ['stub'] };
    assert.throws(() => loadPlugins(mismatch, createRegistry(), { rootDir: base.root, loadConfig }), (e) => e.code === 'PLUGIN_LOAD_FAILED');
});

test('buildPaths: derive buildDir from cocos.platform and honour dirs.state (§5.3)', () => {
    const paths = buildPaths(
        { root: REPO_ROOT, dirs: { tools: 'tools', state: 'state-dir' } },
        {
            slug: 'jump-dash',
            cocos: { projectDir: 'demo1-jumpdash', platform: 'web-mobile' },
            artifacts: { packOutDir: 'demo1-jumpdash/dist', webDir: 'demos/jump-dash' }
        }
    );
    assert.equal(paths.buildDir, path.join(REPO_ROOT, 'demo1-jumpdash', 'build', 'web-mobile'));
    assert.equal(paths.webDir, path.join(REPO_ROOT, 'demos', 'jump-dash'));
    assert.equal(paths.state, path.join(REPO_ROOT, 'state-dir'));
    assert.equal(paths.qaDir, path.join(REPO_ROOT, 'state-dir', 'qa'));
    assert.equal(paths.runsDir, path.join(REPO_ROOT, 'state-dir', 'runs'));
    assert.equal(paths.tmpDir, path.join(REPO_ROOT, 'state-dir', 'tmp'));
    assert.equal(paths.chromeProfileDir, path.join(REPO_ROOT, 'state-dir', 'chrome-profile'));
});

test('buildPaths: target without cocos gets undefined projectDir/buildDir (§15)', () => {
    const paths = buildPaths({ root: REPO_ROOT, dirs: { tools: 'tools', state: '.devflow' } }, { slug: 'x', artifacts: { packOutDir: 'd', webDir: 'w' } });
    assert.equal(paths.projectDir, undefined);
    assert.equal(paths.buildDir, undefined);
});

test('createContext: resolves timeouts, exposes flags and an empty results bag', () => {
    const cfg = loadConfig(FIXTURE);
    const ctx = createContext({
        cfg, targetName: 'fake', flags: { pipeline: 'noop', push: false, dryRun: true, bump: null, from: null, only: null, json: false, verbose: false },
        log: { child: () => ({}) }, exec: async () => ({ code: 0, stdout: '', tail: [], ms: 0, timedOut: false }), env: {}
    });
    assert.equal(ctx.root, cfg.root);
    assert.equal(ctx.targetName, 'fake');
    assert.equal(ctx.timeouts.buildMs, 600000);
    assert.deepEqual(ctx.results, {});
    assert.equal(ctx.flags.pipeline, 'noop');
});
