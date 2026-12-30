'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { patchSplash } = require('../plugins/cocos-playable/lib/splash');

function buildDir (splashTotalTime) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-splash-'));
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'settings.json'), JSON.stringify({ splashScreen: { totalTime: splashTotalTime }, other: 1 }));
    return dir;
}

const read = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'src', 'settings.json'), 'utf8'));

test('patchSplash: sets totalTime to 0 and reports patched once', () => {
    const dir = buildDir(3000);
    assert.deepEqual(patchSplash(dir), { patched: true });
    assert.equal(read(dir).splashScreen.totalTime, 0);
    assert.equal(read(dir).other, 1, 'other settings must be untouched');
});

test('patchSplash: idempotent — second call is a no-op (§7)', () => {
    const dir = buildDir(3000);
    patchSplash(dir);
    const mtime = fs.statSync(path.join(dir, 'src', 'settings.json')).mtimeMs;
    assert.deepEqual(patchSplash(dir), { patched: false, reason: 'already 0' });
    assert.equal(fs.statSync(path.join(dir, 'src', 'settings.json')).mtimeMs, mtime);
});

test('patchSplash: missing file or missing block is a no-op, not an error', () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-splash-'));
    assert.equal(patchSplash(empty).patched, false);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-splash-'));
    fs.mkdirSync(path.join(dir, 'src'));
    fs.writeFileSync(path.join(dir, 'src', 'settings.json'), JSON.stringify({ launched: true }));
    assert.equal(patchSplash(dir).patched, false);
});
