// devflow/test/version.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCommit, bumpFor, nextVersion } = require('../plugins/git-release/lib/commits');

test('parseCommit: type, scope, breaking, summary; free-form subject is type null', () => {
    assert.deepEqual(parseCommit({ hash: 'a1', subject: 'feat(qa): add probe' }), { hash: 'a1', type: 'feat', scope: 'qa', breaking: false, summary: 'add probe', subject: 'feat(qa): add probe' });
    assert.equal(parseCommit({ hash: 'a2', subject: 'fix: crash on load' }).type, 'fix');
    assert.equal(parseCommit({ hash: 'a3', subject: 'feat!: drop node 18' }).breaking, true);
    assert.equal(parseCommit({ hash: 'a4', subject: 'chore: x', body: 'BREAKING CHANGE: y' }).breaking, true);
    const free = parseCommit({ hash: 'a5', subject: 'Regenerate QR codes' });
    assert.equal(free.type, null);
    assert.equal(free.summary, 'Regenerate QR codes');
});

test('bumpFor: breaking > feat > everything else', () => {
    const c = (type, breaking = false) => ({ type, breaking });
    assert.equal(bumpFor([c('fix'), c('docs')]), 'patch');
    assert.equal(bumpFor([c('fix'), c('feat')]), 'minor');
    assert.equal(bumpFor([c('feat'), c('chore', true)]), 'major');
    assert.equal(bumpFor([c(null)]), 'patch');
});

test('nextVersion: no tag -> 1.0.0 (bump ignored), tag -> bumped semver', () => {
    assert.equal(nextVersion({ prevTag: null, tagPrefix: 'jump-dash-v', bump: 'minor', hasCommits: true }), '1.0.0');
    assert.equal(nextVersion({ prevTag: 'jump-dash-v1.0.0', tagPrefix: 'jump-dash-v', bump: 'patch', hasCommits: true }), '1.0.1');
    assert.equal(nextVersion({ prevTag: 'jump-dash-v1.2.9', tagPrefix: 'jump-dash-v', bump: 'minor', hasCommits: true }), '1.3.0');
    assert.equal(nextVersion({ prevTag: 'bubble-pop-v1.9.9', tagPrefix: 'bubble-pop-v', bump: 'major', hasCommits: true }), '2.0.0');
});

test('nextVersion: refuses to parse a tag from another prefix', () => {
    assert.throws(() => nextVersion({ prevTag: 'other-v1.0.0', tagPrefix: 'jump-dash-v', bump: 'patch', hasCommits: true }),
        (e) => e.code === 'GIT_FAILED');
});
