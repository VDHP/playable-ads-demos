// devflow/test/release.test.js — real git repo in a temp dir, gh/push intercepted
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { loadConfig } = require('../core/config');
const { createRegistry } = require('../core/registry');
const { loadPlugins } = require('../core/loader');
const { makeLog } = require('../core/log');
const { run } = require('../core/exec');
const { runPipeline } = require('../core/runner');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

function makeRepo () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-release-'));
    git(dir, 'init', '-q');
    git(dir, 'config', 'user.email', 'devflow@users.noreply.github.com');
    git(dir, 'config', 'user.name', 'devflow');
    fs.mkdirSync(path.join(dir, 'devflow'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'devflow', 'placeholder.js'), '// core marker\n');
    fs.mkdirSync(path.join(dir, 'demo1-jumpdash', 'dist'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'demo1-jumpdash', 'dist', 'jump-dash-single.html'), '<html>1</html>');
    fs.writeFileSync(path.join(dir, 'demo1-jumpdash', 'dist', 'jump-dash.zip'), 'zip-bytes');
    fs.mkdirSync(path.join(dir, 'demos', 'jump-dash'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'demos', 'jump-dash', 'index.html'), '<html>web</html>');
    const cfg = {
        // absolute-path entry exercises §5.2 rule 4: path-form plugins load from anywhere in the temp repo
        plugins: [path.join(__dirname, '..', 'plugins', 'git-release', 'index.js')],
        pipelines: { deliver: ['version', 'changelog', 'release'] },
        targets: {
            'jump-dash': {
                slug: 'jump-dash',
                title: 'Jump Dash',
                artifacts: { packOutDir: 'demo1-jumpdash/dist', webDir: 'demos/jump-dash' },
                version: {
                    tagPrefix: 'jump-dash-v',
                    file: 'demos/jump-dash/version.json',
                    changelog: 'demos/jump-dash/CHANGELOG.md'
                },
                watch: ['demo1-jumpdash', 'demos/jump-dash']
            }
        }
    };
    fs.writeFileSync(path.join(dir, 'devflow.config.json'), JSON.stringify(cfg, null, 2));
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'feat: initial jump dash');
    return dir;
}

function boot (dir) {
    const cfg = loadConfig(path.join(dir, 'devflow.config.json'));
    const registry = createRegistry();
    loadPlugins(cfg, registry, { rootDir: cfg.root, loadConfig });
    const calls = [];
    const exec = async (cmd, args = [], opts = {}) => {
        calls.push([cmd, ...args].join(' '));
        if (/gh(\.exe)?$/.test(cmd)) { return { code: 0, stdout: '', stderr: '', tail: [], ms: 1, timedOut: false }; }
        if (cmd === 'git' && args[0] === 'push') { return { code: 0, stdout: '', stderr: '', tail: [], ms: 1, timedOut: false }; }
        return run(cmd, args, opts);
    };
    const log = makeLog({ stream: { write () {} } });
    const go = (flags = {}) => runPipeline({
        cfg, registry, targetNames: ['jump-dash'], pipelineName: 'deliver',
        flags: { pipeline: 'deliver', ...flags }, log, exec, env: { ...process.env }
    });
    return { cfg, calls, go };
}

test('first release: 1.0.0, commit with skip marker, annotated tag, changelog + version.json written, no push', async () => {
    const dir = makeRepo();
    const { calls, go } = boot(dir);
    const report = await go();
    assert.equal(report.ok, true, JSON.stringify(report.targets[0].stages, null, 2));
    assert.equal(git(dir, 'log', '-1', '--format=%s'), 'release(jump-dash): v1.0.0 [skip ci]');
    assert.match(git(dir, 'tag', '--list', 'jump-dash-v*'), /jump-dash-v1\.0\.0/);
    const version = JSON.parse(fs.readFileSync(path.join(dir, 'demos', 'jump-dash', 'version.json'), 'utf8'));
    assert.equal(version.version, '1.0.0');
    assert.equal(version.tag, 'jump-dash-v1.0.0');
    assert.equal(version.bytes.single, '<html>1</html>'.length);
    assert.ok(version.sourceCommit, 'sourceCommit must be the pre-release commit');
    assert.ok(!calls.some((c) => c.startsWith('git push')), 'no push without --push');
    assert.ok(!calls.some((c) => /gh(\.exe)? release/.test(c)), 'no gh release without --push');
    const changelog = fs.readFileSync(path.join(dir, 'demos', 'jump-dash', 'CHANGELOG.md'), 'utf8');
    assert.match(changelog, /## \[1\.0\.0\]/);
    assert.match(changelog, /### Added/);
});

test('second release after "fix:" commit bumps to 1.0.1', async () => {
    const dir = makeRepo();
    const { go } = boot(dir);
    await go();
    fs.writeFileSync(path.join(dir, 'demo1-jumpdash', 'dist', 'jump-dash-single.html'), '<html>2</html>');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'fix: smaller bundle');
    const report = await go();
    assert.equal(report.ok, true);
    assert.match(git(dir, 'tag', '--list', 'jump-dash-v*'), /jump-dash-v1\.0\.1/);
});

test('no new commits: version stage returns stop:true, exit 0, no new tag', async () => {
    const dir = makeRepo();
    const { go } = boot(dir);
    await go();
    const tagsBefore = git(dir, 'tag', '--list');
    const report = await go();
    assert.equal(report.ok, true);
    assert.equal(report.exitCode, 0);
    const versionStage = report.targets[0].stages[0];
    assert.equal(versionStage.stop, true);
    assert.equal(versionStage.data.changed, false);
    assert.equal(git(dir, 'tag', '--list'), tagsBefore);
});

test('--push: pushes with --follow-tags and creates the gh release from the notes file', async () => {
    const dir = makeRepo();
    const { calls, go } = boot(dir);
    const report = await go({ push: true });
    assert.equal(report.ok, true, JSON.stringify(report.targets[0].stages, null, 2));
    assert.ok(calls.some((c) => c.startsWith('git push origin master --follow-tags')));
    const ghCall = calls.find((c) => /gh(\.exe)? release create/.test(c));
    assert.ok(ghCall, 'gh release create must run');
    assert.match(ghCall, /jump-dash-v1\.0\.0/);
    assert.match(ghCall, /--notes-file/);
    const notesPath = path.join(dir, '.devflow', 'tmp', 'notes-jump-dash.md');
    assert.ok(fs.existsSync(notesPath), `expected notes file at ${notesPath}`);
    assert.match(fs.readFileSync(notesPath, 'utf8'), /## \[1\.0\.0\]/);
});

test('doctor checks git and gh report ok', async () => {
    const dir = makeRepo();
    const { cfg, calls } = boot(dir);
    const registry = createRegistry();
    loadPlugins(cfg, registry, { rootDir: cfg.root, loadConfig });
    const ctx = { root: dir, exec: async (cmd, args, opts) => ({ code: 0, stdout: 'git version 2.45.1\n', stderr: '', tail: [], ms: 1, timedOut: false }) };
    for (const check of registry.listChecks()) {
        const res = await check.detect(ctx);
        assert.equal(res.ok, true, check.name);
    }
    void calls;
});

test('empty commits do not count as changes (no phantom bump after a merge/--allow-empty)', async () => {
    const dir = makeRepo();
    const { go } = boot(dir);
    await go();
    git(dir, 'commit', '--allow-empty', '-q', '-m', 'chore: noop');
    const tagsBefore = git(dir, 'tag', '--list');
    const report = await go();
    assert.equal(report.ok, true);
    const versionStage = report.targets[0].stages[0];
    assert.equal(versionStage.stop, true);
    assert.equal(versionStage.data.changed, false);
    assert.equal(git(dir, 'tag', '--list'), tagsBefore);
});

test('doctor checks use ctx.timeouts.gitMs instead of a hardcoded timeout', async () => {
    const dir = makeRepo();
    const { cfg } = boot(dir);
    const registry = createRegistry();
    loadPlugins(cfg, registry, { rootDir: cfg.root, loadConfig });
    const seen = [];
    const ctx = {
        root: dir,
        timeouts: { gitMs: 1234 },
        exec: async (cmd, args, opts) => { seen.push(opts && opts.timeoutMs); return { code: 0, stdout: 'x 1\n', stderr: '', tail: [], ms: 1, timedOut: false }; }
    };
    for (const check of registry.listChecks()) { await check.detect(ctx); }
    assert.ok(seen.length >= 2, 'both checks must exec something');
    assert.ok(seen.every((t) => t === 1234), `timeouts: ${seen.join(',')}`);
});

test('failed push raises PUSH_FAILED with a hint naming the pushed ref, and keeps commit+tag local', async () => {
    const dir = makeRepo();
    const cfg = loadConfig(path.join(dir, 'devflow.config.json'));
    const registry = createRegistry();
    loadPlugins(cfg, registry, { rootDir: cfg.root, loadConfig });
    const failingExec = async (cmd, args = [], opts = {}) => {
        if (cmd === 'git' && args[0] === 'push') { return { code: 1, stdout: '', stderr: 'rejected\n', tail: ['rejected'], ms: 1, timedOut: false }; }
        return run(cmd, args, opts);
    };
    const log = makeLog({ stream: { write () {} } });
    const report = await runPipeline({
        cfg, registry, targetNames: ['jump-dash'], pipelineName: 'deliver',
        flags: { pipeline: 'deliver', push: true }, log, exec: failingExec, env: { ...process.env }
    });
    assert.equal(report.ok, false);
    const releaseStage = report.targets[0].stages.find((s) => s.name === 'release');
    assert.equal(releaseStage.error.code, 'PUSH_FAILED');
    assert.match(releaseStage.error.hint, /master/);
    assert.match(git(dir, 'tag', '--list', 'jump-dash-v*'), /jump-dash-v1\.0\.0/);
});
