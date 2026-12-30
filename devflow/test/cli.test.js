// devflow/test/cli.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { parseArgv, main } = require('../cli');
const { makeLog } = require('../core/log');

const FIXTURE = path.join(__dirname, 'fixtures', 'devflow.fixture.json');

test('parseArgv: global flags accepted before and after the command', () => {
    const a = parseArgv(['--config', 'x.json', 'run', 'fake', '--push', '--json']);
    const b = parseArgv(['run', 'fake', '--config', 'x.json', '--push', '--json']);
    for (const parsed of [a, b]) {
        assert.equal(parsed.command, 'run');
        assert.equal(parsed.config, 'x.json');
        assert.equal(parsed.positional[0], 'fake');
        assert.equal(parsed.flags.push, true);
        assert.equal(parsed.flags.json, true);
    }
});

test('parseArgv: --bump and --from/--only take values; unknown flag raises CLI_USAGE', () => {
    const parsed = parseArgv(['run', 'fake', '--bump', 'minor', '--from', 'build']);
    assert.equal(parsed.flags.bump, 'minor');
    assert.equal(parsed.flags.from, 'build');
    assert.throws(() => parseArgv(['run', 'fake', '--nope']), (e) => e.code === 'CLI_USAGE');
    assert.throws(() => parseArgv(['run', 'fake', '--bump', 'huge']), (e) => e.code === 'CLI_USAGE');
});

test('list --config <fixture> prints the loaded plugin/stage/pipeline set', async () => {
    const out = [];
    const code = await main(['--config', FIXTURE, 'list'], { stdout: { write: (s) => out.push(String(s)) }, stderr: { write () {} } });
    assert.equal(code, 0);
    const text = out.join('');
    assert.match(text, /plugins: stub/);
    assert.match(text, /stages: echo/);
    assert.match(text, /pipelines: noop/);
});

test('doctor on the fixture reports the stub check and exits 0 (warn severity)', async () => {
    const out = [];
    const err = [];
    const code = await main(['--config', FIXTURE, 'doctor'], { stdout: { write: (s) => out.push(String(s)) }, stderr: { write: (s) => err.push(String(s)) } });
    assert.equal(code, 0);
    assert.match(err.join(''), /fake: stub-check — ok — stub/);
});

test('run --dry-run on the fixture runs nothing, logs the stage order and exits 0', async () => {
    const err = [];
    const code = await main(['--config', FIXTURE, 'run', 'fake', '--pipeline', 'noop', '--dry-run'], { stdout: { write () {} }, stderr: { write: (s) => err.push(String(s)) } });
    assert.equal(code, 0);
    assert.match(err.join(''), /echo/);
    assert.match(err.join(''), /dry-run fake: webDir=/);
});

test('unknown target and unsupported --from raise CLI_USAGE (exit 2)', async () => {
    await assert.rejects(() => main(['--config', FIXTURE, 'run', 'nope'], { stdout: { write () {} }, stderr: { write () {} } }), (e) => e.code === 'CLI_USAGE');
    await assert.rejects(
        () => main(['--config', FIXTURE, 'run', 'fake', '--from', 'release'], { stdout: { write () {} }, stderr: { write () {} } }),
        (e) => e.code === 'CLI_USAGE'
    );
});

test('makeVerboseExec: streams child output through log.verbose (only with verbose)', async () => {
    const { makeVerboseExec } = require('../cli');
    const printer = path.join(__dirname, 'fixtures', 'printer.js');

    const loud = [];
    const loudExec = makeVerboseExec(makeLog({ stream: { write: (s) => loud.push(String(s)) }, verbose: true }));
    const res = await loudExec(process.execPath, [printer, '0']);
    assert.equal(res.code, 0);
    assert.ok(loud.join('').includes('line 1'), 'verbose phải echo output của tiến trình con');

    const silent = [];
    const silentExec = makeVerboseExec(makeLog({ stream: { write: (s) => silent.push(String(s)) } }));
    await silentExec(process.execPath, [printer, '0']);
    assert.equal(silent.join(''), '', 'không verbose thì không echo gì');
});
