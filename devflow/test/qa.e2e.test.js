// devflow/test/qa.e2e.test.js
// Server tests always run. Chrome probes only run with DEVFLOW_E2E=1.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startServer, contentTypeFor } = require('../plugins/qa-browser/lib/server');
const plugin = require('../plugins/qa-browser');
const { createRegistry } = require('../core/registry');
const { loadConfig } = require('../core/config');
const { buildPaths } = require('../core/context');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const E2E = process.env.DEVFLOW_E2E === '1';
// Two probes need this repo's devflow.config.json + real build artifacts. When the framework
// is vendored into another project (no config at the repo root) those two skip instead.
const HAS_REPO_CONFIG = fs.existsSync(path.join(REPO_ROOT, 'devflow.config.json'));
const SKIP_ARTIFACTS = E2E ? (HAS_REPO_CONFIG ? false : 'no devflow.config.json at repo root') : 'set DEVFLOW_E2E=1';

test('contentTypeFor: explicit MIME map, unknown -> octet-stream, query string ignored', () => {
    assert.equal(contentTypeFor('/index.html'), 'text/html; charset=utf-8');
    assert.equal(contentTypeFor('/index.js?v=2'), 'text/javascript; charset=utf-8');
    assert.equal(contentTypeFor('/x.wasm'), 'application/wasm');
    assert.equal(contentTypeFor('/whatever.xyz'), 'application/octet-stream');
});

test('startServer: serves files, 404s missing ones and blocks traversal', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-server-'));
    fs.writeFileSync(path.join(dir, 'index.html'), '<html>ok</html>');
    const server = await startServer(dir);
    try {
        const ok = await fetch(server.url);
        assert.equal(ok.status, 200);
        assert.equal(await ok.text(), '<html>ok</html>');
        assert.equal((await fetch(`${server.url}missing.html`)).status, 404);
        assert.equal((await fetch(`${server.url}..%2f..%2fpackage.json`)).status, 403);
    } finally {
        await server.close();
    }
});

function qaCtx ({ webDir, packOutDir, slug, singleFile = true, maxBytes = 2097152, minFrames = 60 }) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-qa-'));
    const state = path.join(root, '.devflow');
    const target = {
        slug, title: slug,
        artifacts: { packOutDir: 'pack', webDir: 'web' },
        watch: [slug],
        qa: { maxBytes, minFrames, singleFileMinFrames: 30, timeoutMs: 60000, singleFile, ignoreConsole: [] }
    };
    return {
        root, targetName: slug, target,
        paths: {
            packOutDir, webDir, state,
            qaDir: path.join(state, 'qa'), tmpDir: path.join(state, 'tmp'),
            chromeProfileDir: path.join(state, 'chrome-profile'), runsDir: path.join(state, 'runs')
        },
        log: { info () {}, step () {}, warn () {}, error () {}, verbose () {} },
        env: { ...process.env },
        timeouts: { buildMs: 1000, packMs: 1000, qaProbeMs: 120000, gitMs: 1000 },
        flags: {}, results: {}
    };
}

test('qa: single-file over maxBytes fails before launching Chrome', { skip: SKIP_ARTIFACTS }, async () => {
    const cfg = loadConfig(path.join(REPO_ROOT, 'devflow.config.json'));
    const paths = buildPaths(cfg, cfg.targets['jump-dash']);
    const ctx = qaCtx({ webDir: paths.webDir, packOutDir: paths.packOutDir, slug: 'jump-dash', maxBytes: 1024 });
    const registry = createRegistry();
    plugin.register(registry);
    await assert.rejects(() => registry.getStage('qa').run(ctx), (e) => e.code === 'QA_FAILED' && /maxBytes/.test(e.message));
});

test('qa: real artifacts pass both probes (http + file)', { skip: SKIP_ARTIFACTS, timeout: 180000 }, async () => {
    const cfg = loadConfig(path.join(REPO_ROOT, 'devflow.config.json'));
    const paths = buildPaths(cfg, cfg.targets['jump-dash']);
    const ctx = qaCtx({ webDir: paths.webDir, packOutDir: paths.packOutDir, slug: 'jump-dash' });
    const registry = createRegistry();
    plugin.register(registry);
    const data = await registry.getStage('qa').run(ctx);
    assert.equal(data.sizeOk, true);
    assert.ok(data.http.frames >= 60, `http frames=${data.http.frames}`);
    assert.ok(data.file.frames >= 30, `file frames=${data.file.frames}`);
    assert.deepEqual(data.http.consoleErrors, []);
    assert.equal(data.screenshots.length, 2);
    for (const shot of data.screenshots) { assert.ok(fs.existsSync(shot), shot); }
});

test('qa: a page that throws fails with QA_FAILED', { skip: !E2E, timeout: 180000 }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-qafail-'));
    const webDir = path.join(dir, 'web');
    const packOutDir = path.join(dir, 'pack');
    fs.mkdirSync(webDir, { recursive: true });
    fs.mkdirSync(packOutDir, { recursive: true });
    const broken = fs.readFileSync(path.join(__dirname, 'fixtures', 'broken.html'), 'utf8');
    fs.writeFileSync(path.join(webDir, 'index.html'), broken);
    fs.writeFileSync(path.join(packOutDir, 'broken-single.html'), broken);
    const ctx = qaCtx({ webDir, packOutDir, slug: 'broken', singleFile: false });
    const registry = createRegistry();
    plugin.register(registry);
    await assert.rejects(() => registry.getStage('qa').run(ctx), (e) => e.code === 'QA_FAILED');
});
