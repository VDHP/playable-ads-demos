'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const plugin = require('../plugins/cocos-playable');
const { createRegistry } = require('../core/registry');

const registryWithCocos = () => {
    const registry = createRegistry();
    plugin.register(registry);
    return registry;
};

function makeTree ({ withVersion = true } = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-publish-'));
    const buildDir = path.join(root, 'demo1-jumpdash', 'build', 'web-mobile');
    fs.mkdirSync(path.join(buildDir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(buildDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(buildDir, 'index.html'), '<html>web</html>');
    fs.writeFileSync(path.join(buildDir, 'src', 'settings.json'), JSON.stringify({ splashScreen: { totalTime: 3000 } }));
    fs.writeFileSync(path.join(buildDir, 'assets', 'a.js'), '//a');
    const webDir = path.join(root, 'demos', 'jump-dash');
    fs.mkdirSync(webDir, { recursive: true });
    fs.writeFileSync(path.join(webDir, 'CHANGELOG.md'), '# Changelog\n\n## [1.0.0]\n');
    fs.writeFileSync(path.join(webDir, 'version.json'), '{"version":"1.0.0"}');
    fs.writeFileSync(path.join(webDir, 'stale.txt'), 'must be deleted');
    const target = {
        slug: 'jump-dash', title: 'Jump Dash',
        artifacts: { packOutDir: 'demo1-jumpdash/dist', webDir: 'demos/jump-dash' },
        watch: ['demo1-jumpdash']
    };
    if (withVersion) {
        target.version = {
            tagPrefix: 'jump-dash-v',
            file: 'demos/jump-dash/version.json',
            changelog: 'demos/jump-dash/CHANGELOG.md'
        };
    }
    const ctx = {
        root, targetName: 'jump-dash', target,
        paths: { buildDir, webDir },
        log: { info () {}, step () {}, warn () {}, error () {}, verbose () {} },
        timeouts: { buildMs: 1000, packMs: 1000, qaProbeMs: 1000, gitMs: 1000 },
        flags: {}, results: {}
    };
    return { root, buildDir, webDir, ctx };
}

test('publish-web: copies the build, keeps version.changelog + version.file, deletes stale files', async () => {
    const { buildDir, webDir, ctx } = makeTree();
    const stage = registryWithCocos().getStage('publish-web');
    const data = await stage.run(ctx);
    assert.equal(data.webDir, webDir);
    assert.ok(fs.existsSync(path.join(webDir, 'index.html')));
    assert.ok(fs.existsSync(path.join(webDir, 'assets', 'a.js')));
    assert.ok(fs.existsSync(path.join(webDir, 'CHANGELOG.md')), 'changelog must survive');
    assert.ok(fs.existsSync(path.join(webDir, 'version.json')), 'version.json must survive');
    assert.ok(!fs.existsSync(path.join(webDir, 'stale.txt')), 'stale file must be deleted');
    assert.equal(JSON.parse(fs.readFileSync(path.join(buildDir, 'src', 'settings.json'), 'utf8')).splashScreen.totalTime, 0);
});

test('publish-web: works standalone (--from publish-web) because it patches the splash itself', async () => {
    const { buildDir, ctx } = makeTree();
    const stage = registryWithCocos().getStage('publish-web');
    await stage.run(ctx);
    await stage.run(ctx);                               // second run must stay green (idempotent)
    assert.equal(JSON.parse(fs.readFileSync(path.join(buildDir, 'src', 'settings.json'), 'utf8')).splashScreen.totalTime, 0);
});

test('publish-web: without git-release (no version config) nothing is preserved', async () => {
    const { webDir, ctx } = makeTree({ withVersion: false });
    await registryWithCocos().getStage('publish-web').run(ctx);
    assert.ok(!fs.existsSync(path.join(webDir, 'CHANGELOG.md')));
    assert.ok(!fs.existsSync(path.join(webDir, 'stale.txt')));
    assert.ok(fs.existsSync(path.join(webDir, 'index.html')));
});

test('publish-web: missing index.html in the build raises PUBLISH_FAILED', async () => {
    const { buildDir, ctx } = makeTree();
    fs.rmSync(path.join(buildDir, 'index.html'));
    await assert.rejects(() => registryWithCocos().getStage('publish-web').run(ctx), (e) => e.code === 'PUBLISH_FAILED');
});

test('publish-web: missing buildDir raises PUBLISH_FAILED', async () => {
    const { buildDir, ctx } = makeTree();
    fs.rmSync(buildDir, { recursive: true, force: true });
    await assert.rejects(() => registryWithCocos().getStage('publish-web').run(ctx), (e) => e.code === 'PUBLISH_FAILED');
});

test('build: missing or malformed scene meta raises BUILD_FAILED, not CFG_INVALID', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-build-'));
    const ctx = {
        root, targetName: 'jump-dash',
        target: {
            slug: 'jump-dash', title: 'Jump Dash',
            artifacts: { packOutDir: 'dist', webDir: 'web' },
            cocos: { projectDir: 'proj', engine: process.execPath, sceneMeta: 'assets/scene/main.scene.meta', platform: 'web-mobile' },
            watch: ['proj']
        },
        paths: {
            projectDir: path.join(root, 'proj'), buildDir: path.join(root, 'proj', 'build', 'web-mobile'),
            packOutDir: path.join(root, 'dist'), webDir: path.join(root, 'web')
        },
        log: { info () {}, step () {}, warn () {}, error () {}, verbose () {} },
        timeouts: { buildMs: 1000, packMs: 1000, qaProbeMs: 1000, gitMs: 1000 },
        flags: {}, results: {}
    };
    await assert.rejects(() => registryWithCocos().getStage('build').run(ctx), (e) => e.code === 'BUILD_FAILED');
    fs.mkdirSync(path.join(ctx.paths.projectDir, 'assets', 'scene'), { recursive: true });
    fs.writeFileSync(path.join(ctx.paths.projectDir, 'assets', 'scene', 'main.scene.meta'), '{ not json');
    await assert.rejects(() => registryWithCocos().getStage('build').run(ctx), (e) => e.code === 'BUILD_FAILED');
});

test('build: Cocos CLI exit 36 counts as success (3.8), other non-zero codes raise BUILD_FAILED', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-build36-'));
    const projectDir = path.join(root, 'proj');
    fs.mkdirSync(path.join(projectDir, 'assets', 'scene'), { recursive: true });
    fs.writeFileSync(path.join(projectDir, 'assets', 'scene', 'main.scene.meta'), JSON.stringify({ uuid: 'abc-123' }));
    const buildDir = path.join(projectDir, 'build', 'web-mobile');
    fs.mkdirSync(buildDir, { recursive: true });
    fs.writeFileSync(path.join(buildDir, 'index.html'), '<html>web</html>');
    const ctx = {
        root, targetName: 'jump-dash',
        target: {
            slug: 'jump-dash', title: 'Jump Dash',
            artifacts: { packOutDir: 'dist', webDir: 'web' },
            cocos: { projectDir: 'proj', engine: process.execPath, sceneMeta: 'assets/scene/main.scene.meta', platform: 'web-mobile' },
            watch: ['proj']
        },
        paths: {
            projectDir, buildDir,
            packOutDir: path.join(root, 'dist'), webDir: path.join(root, 'web')
        },
        exec: async () => ({ code: 36, timedOut: false, tail: ['build Task (web-mobile) Finished'] }),
        log: { info () {}, step () {}, warn () {}, error () {}, verbose () {} },
        timeouts: { buildMs: 1000, packMs: 1000, qaProbeMs: 1000, gitMs: 1000 },
        flags: {}, results: {}
    };
    const ok = await registryWithCocos().getStage('build').run(ctx);
    assert.equal(ok.uuid, 'abc-123');

    // cocos.buildOptions được nối nguyên văn vào --build; không khai báo thì không đổi lệnh cũ
    const seen = [];
    ctx.exec = async (_cmd, args) => { seen.push(args[args.indexOf('--build') + 1]); return { code: 36, timedOut: false, tail: [] }; };
    await registryWithCocos().getStage('build').run(ctx);
    ctx.target.cocos.buildOptions = 'mangleProperties=true;inlineEnum=true';
    await registryWithCocos().getStage('build').run(ctx);
    assert.deepEqual(seen, [
        'platform=web-mobile;debug=false;startScene=abc-123',
        'platform=web-mobile;debug=false;startScene=abc-123;mangleProperties=true;inlineEnum=true'
    ]);
    ctx.exec = async () => ({ code: 34, timedOut: false, tail: ['build error'] });
    await assert.rejects(() => registryWithCocos().getStage('build').run(ctx), (e) => e.code === 'BUILD_FAILED' && /exit 34/.test(e.message));
});
