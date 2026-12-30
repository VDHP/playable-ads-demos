'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeLog } = require('../core/log');

function capture () {
    const lines = [];
    return { stream: { write: (s) => { lines.push(String(s)); } }, lines };
}

test('log writes to the given stream and prefixes stage names', () => {
    const { stream, lines } = capture();
    const log = makeLog({ stream });
    log.step('build');
    log.child('qa').warn('frames low');
    assert.deepEqual(lines, ['• build\n', '[qa] warn: frames low\n']);
});

test('log.verbose is silent unless verbose:true', () => {
    const a = capture();
    makeLog({ stream: a.stream }).verbose('nope');
    assert.deepEqual(a.lines, []);

    const b = capture();
    makeLog({ stream: b.stream, verbose: true }).verbose('yes');
    assert.deepEqual(b.lines, ['· yes\n']);
});
