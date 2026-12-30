// devflow/test/exec.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { run } = require('../core/exec');
const { DevflowError } = require('../core/errors');

const FIX = path.join(__dirname, 'fixtures');

test('run: captures exit code and keeps only the last 30 lines in tail', async () => {
    const res = await run(process.execPath, [path.join(FIX, 'printer.js'), '0']);
    assert.equal(res.code, 0);
    assert.equal(res.timedOut, false);
    assert.equal(res.tail.length, 30);
    assert.equal(res.tail[res.tail.length - 1], 'line 50');
    assert.ok(res.stdout.includes('line 1'));
    assert.ok(res.ms >= 0);
});

test('run: non-zero exit is returned, not thrown', async () => {
    const res = await run(process.execPath, [path.join(FIX, 'printer.js'), '3']);
    assert.equal(res.code, 3);
});

test('run: timeout kills the process and reports timedOut', async () => {
    const res = await run(process.execPath, [path.join(FIX, 'sleeper.js')], { timeoutMs: 400 });
    assert.equal(res.timedOut, true);
    assert.notEqual(res.code, 0);
    assert.ok(res.ms < 5000, `should be killed fast, took ${res.ms}`);
});

test('run: missing binary throws TOOL_MISSING', async () => {
    await assert.rejects(
        () => run('definitely-not-a-real-binary-xyz', ['--version']),
        (e) => e instanceof DevflowError && e.code === 'TOOL_MISSING'
    );
});
