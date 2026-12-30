// devflow/test/registry.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRegistry } = require('../core/registry');

const noop = async () => ({});

test('registers stage/check/command and two onError hooks', () => {
    const r = createRegistry();
    r.stage({ name: 'build', title: 'Build', run: noop });
    r.check({ name: 'git', severity: 'fail', hint: 'cài git', detect: () => ({ ok: true }) });
    r.command({ name: 'notify', run: () => 0 });
    r.hook('onError', () => {});
    r.hook('onError', () => {});
    assert.deepEqual(r.listStages().map((s) => s.name), ['build']);
    assert.equal(r.listHooks().length, 2);
    assert.equal(r.listChecks()[0].severity, 'fail');
});

test('duplicate names raise the documented codes (§5.2 rule 2)', () => {
    const r = createRegistry();
    r.stage({ name: 'build', run: noop });
    assert.throws(() => r.stage({ name: 'build', run: noop }), (e) => e.code === 'DUPLICATE_STAGE');
    r.check({ name: 'git', detect: () => ({ ok: true }) });
    assert.throws(() => r.check({ name: 'git', detect: () => ({ ok: true }) }), (e) => e.code === 'DUPLICATE_CHECK');
    r.command({ name: 'notify', run: () => 0 });
    assert.throws(() => r.command({ name: 'notify', run: () => 0 }), (e) => e.code === 'DUPLICATE_COMMAND');
});

test('commands may not shadow built-in CLI verbs', () => {
    const r = createRegistry();
    for (const verb of ['run', 'list', 'doctor', 'stage']) {
        assert.throws(() => r.command({ name: verb, run: () => 0 }), (e) => e.code === 'DUPLICATE_COMMAND', verb);
    }
});

test('bad shapes and unknown hook events are rejected', () => {
    const r = createRegistry();
    assert.throws(() => r.stage({ run: noop }), (e) => e.code === 'PLUGIN_LOAD_FAILED');
    assert.throws(() => r.stage({ name: 'x' }), (e) => e.code === 'PLUGIN_LOAD_FAILED');
    assert.throws(() => r.hook('afterStage', () => {}), (e) => e.code === 'CFG_INVALID');
});

test('validatePipeline: unknown stage raises CFG_INVALID (§5.2 rule 5)', () => {
    const r = createRegistry();
    r.stage({ name: 'build', run: noop });
    assert.doesNotThrow(() => r.validatePipeline('deliver', ['build']));
    assert.throws(() => r.validatePipeline('deliver', ['build', 'qa']), (e) => e.code === 'CFG_INVALID' && /qa/.test(e.message));
});
