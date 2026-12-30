'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { selectChangedTargets, matchesWatch } = require('../core/select');

function git (cwd, ...args) {
    execFileSync('git', args, { cwd, stdio: 'ignore' });
}

function tmpRepo () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-changed-'));
    git(dir, 'init', '-q');
    git(dir, 'config', 'user.email', 't@t.test');
    git(dir, 'config', 'user.name', 't');
    fs.mkdirSync(path.join(dir, 'demoA'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'demoB'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'devflow.config.json'), '{}');
    fs.writeFileSync(path.join(dir, 'demoA', 'a.txt'), '1');
    fs.writeFileSync(path.join(dir, 'demoB', 'b.txt'), '1');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'init');
    return dir;
}

const cfgOf = (root, watchA = ['demoA'], watchB = ['demoB']) => ({
    root,
    configPath: path.join(root, 'devflow.config.json'),
    dirs: { tools: 'tools', state: '.devflow' },
    targets: {
        a: { slug: 'a', watch: watchA },
        b: { slug: 'b', watch: watchB }
    }
});

test('matchesWatch: segment-prefix matching (§7.2)', () => {
    assert.equal(matchesWatch('demoA/a.txt', ['demoA']), true);
    assert.equal(matchesWatch('demoA/sub/a.txt', ['demoA']), true);
    assert.equal(matchesWatch('demoAB/a.txt', ['demoA']), false);
    assert.equal(matchesWatch('tools/pack.js', ['tools/pack.js']), true);
    assert.equal(matchesWatch('tools/pack.js.bak', ['tools/pack.js']), false);
});

test('selectChangedTargets: only targets whose watch matches the diff', () => {
    const root = tmpRepo();
    fs.writeFileSync(path.join(root, 'demoA', 'a.txt'), '2');
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'touch a');
    assert.deepEqual(selectChangedTargets({ cfg: cfgOf(root) }), ['a']);
});

test('selectChangedTargets: touching devflow/ or the config selects every target', () => {
    const root = tmpRepo();
    fs.mkdirSync(path.join(root, 'devflow'), { recursive: true });
    fs.writeFileSync(path.join(root, 'devflow', 'x.js'), '1');
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'touch devflow');
    assert.deepEqual(selectChangedTargets({ cfg: cfgOf(root) }), ['a', 'b']);

    const root2 = tmpRepo();
    fs.writeFileSync(path.join(root2, 'devflow.config.json'), '{"x":1}');
    git(root2, 'add', '-A');
    git(root2, 'commit', '-q', '-m', 'touch config');
    assert.deepEqual(selectChangedTargets({ cfg: cfgOf(root2) }), ['a', 'b']);
});

test('selectChangedTargets: empty diff -> [] and a missing HEAD~1 selects every target', () => {
    const root = tmpRepo();
    git(root, 'commit', '--allow-empty', '-q', '-m', 'noop');                  // 2 commits so HEAD~1 resolves
    assert.deepEqual(selectChangedTargets({ cfg: cfgOf(root) }), []);          // nothing changed
    const single = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-single-'));
    git(single, 'init', '-q');
    git(single, 'config', 'user.email', 't@t.test');
    git(single, 'config', 'user.name', 't');
    fs.writeFileSync(path.join(single, 'f.txt'), '1');
    git(single, 'add', '-A');
    git(single, 'commit', '-q', '-m', 'only commit');
    assert.deepEqual(selectChangedTargets({ cfg: cfgOf(single) }), ['a', 'b']); // HEAD~1 does not resolve
});
