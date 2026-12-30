// devflow/test/runner.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRegistry } = require('../core/registry');
const { makeLog } = require('../core/log');
const { runPipeline } = require('../core/runner');
const { DevflowError } = require('../core/errors');

function cfgFor (root, targets, pipeline) {
    return {
        root,
        configPath: path.join(root, 'devflow.config.json'),
        dirs: { tools: 'tools', state: '.devflow' },
        git: { branch: 'master', remote: 'origin', skipCiMarker: '[skip ci]' },
        timeouts: { buildMs: 1000, packMs: 1000, qaProbeMs: 1000, gitMs: 1000 },
        pipelines: { deliver: pipeline },
        targets: Object.fromEntries(targets.map((name) => [name, {
            slug: name, title: name,
            artifacts: { packOutDir: `out/${name}`, webDir: `web/${name}` },
            watch: [name],
            qa: { maxBytes: 2097152, minFrames: 60, singleFileMinFrames: 30, timeoutMs: 60000, singleFile: true, ignoreConsole: [] },
            notify: { label: name }
        }]))
    };
}

const mkRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-run-'));
const quiet = () => makeLog({ stream: { write () {} } });
const fakeExec = async () => ({ code: 0, stdout: '', tail: [], ms: 0, timedOut: false });

test('runs stages in order and passes results downstream', async () => {
    const root = mkRoot();
    const seen = [];
    const registry = createRegistry();
    registry.stage({ name: 'a', run: async () => ({ v: 1 }) });
    registry.stage({ name: 'b', run: async (ctx) => { seen.push(ctx.results.a.v); return { v: 2 }; } });
    const report = await runPipeline({
        cfg: cfgFor(root, ['x'], ['a', 'b']), registry, targetNames: ['x'], pipelineName: 'deliver',
        flags: { pipeline: 'deliver', dryRun: false }, log: quiet(), exec: fakeExec, env: {}
    });
    assert.deepEqual(seen, [1]);
    assert.equal(report.ok, true);
    assert.deepEqual(report.targets[0].stages.map((s) => s.name), ['a', 'b']);
});

test('fatal error stops the pipeline, fires onError and marks the run not ok', async () => {
    const root = mkRoot();
    let hookCalls = 0;
    const registry = createRegistry();
    registry.hook('onError', () => { hookCalls += 1; });
    registry.stage({ name: 'a', run: async () => { throw new DevflowError('QA_FAILED', 'boom', { hint: 'xem screenshot' }); } });
    registry.stage({ name: 'b', run: async () => { throw new Error('must not run'); } });
    const report = await runPipeline({
        cfg: cfgFor(root, ['x', 'y'], ['a', 'b']), registry, targetNames: ['x', 'y'], pipelineName: 'deliver',
        flags: { pipeline: 'deliver', dryRun: false }, log: quiet(), exec: fakeExec, env: {}
    });
    assert.equal(report.ok, false);
    assert.equal(hookCalls, 1);
    assert.equal(report.targets.length, 1);
    assert.deepEqual(report.notReached, ['y']);
    assert.equal(report.targets[0].stages[0].error.code, 'QA_FAILED');
    assert.equal(report.targets[0].stages.length, 1);
});

test('non-fatal error only warns, continues and keeps ok true', async () => {
    const root = mkRoot();
    const registry = createRegistry();
    registry.stage({ name: 'a', run: async () => { throw new DevflowError('NOTIFY_FAILED', '401', { fatal: false }); } });
    registry.stage({ name: 'b', run: async () => ({ done: true }) });
    const report = await runPipeline({
        cfg: cfgFor(root, ['x'], ['a', 'b']), registry, targetNames: ['x'], pipelineName: 'deliver',
        flags: { pipeline: 'deliver', dryRun: false }, log: quiet(), exec: fakeExec, env: {}
    });
    assert.equal(report.ok, true);
    assert.deepEqual(report.targets[0].stages.map((s) => s.name), ['a', 'b']);
    assert.equal(report.targets[0].stages[0].ok, false);
    assert.equal(report.targets[0].stages[0].fatal, false);
});

test('stop:true ends the pipeline with exit 0 and no onError', async () => {
    const root = mkRoot();
    let hookCalls = 0;
    const registry = createRegistry();
    registry.hook('onError', () => { hookCalls += 1; });
    registry.stage({ name: 'a', run: async () => ({ changed: false, stop: true, reason: 'no changes for x' }) });
    registry.stage({ name: 'b', run: async () => { throw new Error('must not run'); } });
    const report = await runPipeline({
        cfg: cfgFor(root, ['x'], ['a', 'b']), registry, targetNames: ['x'], pipelineName: 'deliver',
        flags: { pipeline: 'deliver', dryRun: false }, log: quiet(), exec: fakeExec, env: {}
    });
    assert.equal(report.ok, true);
    assert.equal(hookCalls, 0);
    assert.equal(report.targets[0].stages.length, 1);
    assert.equal(report.targets[0].stages[0].stop, true);
});

test('--dry-run never calls stage.run and writes no report file', async () => {
    const root = mkRoot();
    let ran = 0;
    const registry = createRegistry();
    registry.stage({ name: 'a', run: async () => { ran += 1; return {}; } });
    const report = await runPipeline({
        cfg: cfgFor(root, ['x'], ['a']), registry, targetNames: ['x'], pipelineName: 'deliver',
        flags: { pipeline: 'deliver', dryRun: true }, log: quiet(), exec: fakeExec, env: {}
    });
    assert.equal(ran, 0);
    assert.equal(report.targets[0].stages[0].data.dryRun, true);
    assert.equal(fs.existsSync(path.join(root, '.devflow', 'runs')), false);
});

test('--from skips earlier stages; --only runs exactly one', async () => {
    const root = mkRoot();
    const ran = [];
    const registry = createRegistry();
    for (const name of ['a', 'b', 'c']) { registry.stage({ name, run: async () => { ran.push(name); return {}; } }); }
    await runPipeline({
        cfg: cfgFor(root, ['x'], ['a', 'b', 'c']), registry, targetNames: ['x'], pipelineName: 'deliver',
        flags: { pipeline: 'deliver', from: 'b' }, log: quiet(), exec: fakeExec, env: {}
    });
    assert.deepEqual(ran, ['b', 'c']);

    ran.length = 0;
    await runPipeline({
        cfg: cfgFor(root, ['x'], ['a', 'b', 'c']), registry, targetNames: ['x'], pipelineName: 'deliver',
        flags: { pipeline: 'deliver', only: 'c' }, log: quiet(), exec: fakeExec, env: {}
    });
    assert.deepEqual(ran, ['c']);
});

test('report file is written under paths.runsDir with the §11.2 shape', async () => {
    const root = mkRoot();
    const registry = createRegistry();
    registry.stage({ name: 'a', run: async () => ({}) });
    const report = await runPipeline({
        cfg: cfgFor(root, ['x'], ['a']), registry, targetNames: ['x'], pipelineName: 'deliver',
        flags: { pipeline: 'deliver' }, log: quiet(), exec: fakeExec, env: {}
    });
    assert.match(report.reportPath, /runs[\\/]\d{8}-\d{6}\.json$/);
    const onDisk = JSON.parse(fs.readFileSync(report.reportPath, 'utf8'));
    assert.deepEqual(Object.keys(onDisk).sort(), ['finishedAt', 'notReached', 'ok', 'startedAt', 'targets']);
    assert.deepEqual(onDisk.targets[0].pipeline, 'deliver');
    assert.deepEqual(onDisk.notReached, []);
});

test('stop:true logs the reason (§5.1)', async () => {
    const root = mkRoot();
    const lines = [];
    const log = makeLog({ stream: { write: (s) => lines.push(String(s)) } });
    const registry = createRegistry();
    registry.stage({ name: 'a', run: async () => ({ changed: false, stop: true, reason: 'no changes for x' }) });
    const report = await runPipeline({
        cfg: cfgFor(root, ['x'], ['a']), registry, targetNames: ['x'], pipelineName: 'deliver',
        flags: { pipeline: 'deliver', dryRun: false }, log, exec: fakeExec, env: {}
    });
    assert.equal(report.ok, true);
    assert.ok(lines.join('').includes('no changes for x'), `log phải chứa reason, got: ${lines.join('')}`);
});
