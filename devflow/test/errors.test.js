'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DevflowError, exitCodeFor } = require('../core/errors');

test('DevflowError: fatal defaults to true, hint undefined, code kept', () => {
    const e = new DevflowError('QA_FAILED', 'boom');
    assert.equal(e.name, 'DevflowError');
    assert.equal(e.code, 'QA_FAILED');
    assert.equal(e.fatal, true);
    assert.equal(e.hint, undefined);
});

test('DevflowError: fatal:false is preserved (non-fatal path, §5.1)', () => {
    const e = new DevflowError('NOTIFY_FAILED', 'telegram 401', { hint: 'kiểm token', fatal: false });
    assert.equal(e.fatal, false);
    assert.equal(e.hint, 'kiểm token');
});

test('exitCodeFor: config/plugin/CLI codes give 2, everything else 1', () => {
    for (const code of ['CFG_INVALID', 'CLI_USAGE', 'PLUGIN_LOAD_FAILED', 'DUPLICATE_STAGE', 'DUPLICATE_CHECK', 'DUPLICATE_COMMAND']) {
        assert.equal(exitCodeFor(new DevflowError(code, 'x')), 2, code);
    }
    for (const code of ['TOOL_MISSING', 'BUILD_FAILED', 'QA_FAILED', 'GIT_FAILED', 'PUSH_FAILED', 'VERSION_MISSING', 'STAGE_FAILED', 'NOTIFY_FAILED']) {
        assert.equal(exitCodeFor(new DevflowError(code, 'x')), 1, code);
    }
    assert.equal(exitCodeFor(new Error('plain')), 1);
});
