// devflow/plugins/git-release/index.js — stages version/changelog/release + checks git/gh (§8)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DevflowError } = require('../../core/errors');
const { matchesWatch } = require('../../core/select');
const { parseCommit, bumpFor, nextVersion, renderSection, prependChangelog, CHANGELOG_TITLE } = require('./lib/commits');

async function gitRaw (ctx, args, { code = 'GIT_FAILED', env } = {}) {
    // config checks run before ctx.timeouts exists (doctor builds a full ctx, but tests may not) — fall back to gitMs default
    const timeoutMs = (ctx.timeouts && ctx.timeouts.gitMs) || 120000;
    return ctx.exec('git', args, { cwd: ctx.root, timeoutMs, env: { ...ctx.env, ...(env || {}) } });
}

async function mustGit (ctx, args, code = 'GIT_FAILED', hintExtra = '') {
    const res = await gitRaw(ctx, args, { code });
    if (res.code !== 0) {
        const tail = res.tail.slice(-3).join(' | ') || 'Chạy lệnh trên bằng tay để xem lỗi.';
        throw new DevflowError(code, `git ${args.join(' ')} thất bại (exit ${res.code})`, {
            hint: hintExtra ? `${tail} — ${hintExtra}` : tail
        });
    }
    return res;
}

function resolveIn (ctx, p) { return path.resolve(ctx.root, p); }

function artifactPaths (ctx) {
    const slug = ctx.target.slug;
    return {
        single: path.join(ctx.paths.packOutDir, `${slug}-single.html`),
        zip: path.join(ctx.paths.packOutDir, `${slug}.zip`)
    };
}

function readBytes (ctx) {
    const { single, zip } = artifactPaths(ctx);
    for (const file of [single, zip]) {
        if (!fs.existsSync(file)) {
            throw new DevflowError('PACK_FAILED', `Thiếu artifact để tính \`bytes\`: ${file}`, {
                hint: 'Chạy lại stage `pack` (hoặc `--from pack`).'
            });
        }
    }
    return { single: fs.statSync(single).size, zip: fs.statSync(zip).size };
}

async function latestTag (ctx, tagPrefix) {
    const res = await mustGit(ctx, ['tag', '--list', `${tagPrefix}*`, '--sort=-v:refname']);
    return res.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)[0] || null;
}

async function readCommits (ctx, range) {
    const res = await mustGit(ctx, ['log', '--name-only', '--format=%x1e%h%x1f%s%x1f%b%x1f', range]);
    return res.stdout.split('\x1e').slice(1).map((block) => {
        const [hash, subject, body, filesRaw] = block.split('\x1f');
        const files = (filesRaw || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const commit = parseCommit({ hash: (hash || '').trim(), subject: (subject || '').trim(), body: body || '' });
        commit.files = files;
        return commit;
    }).filter((c) => c.hash);
}

async function stageVersion (ctx) {
    const v = ctx.target.version;
    const prevTag = await latestTag(ctx, v.tagPrefix);
    const range = prevTag ? `${prevTag}..HEAD` : 'HEAD';
    const all = await readCommits(ctx, range);
    const commits = all.filter((c) => c.files.some((f) => matchesWatch(f, ctx.target.watch)));
    if (commits.length === 0) {
        return { changed: false, stop: true, reason: `no changes for ${ctx.targetName}` };
    }
    const bump = ctx.flags.bump || bumpFor(commits);
    const version = nextVersion({ prevTag, tagPrefix: v.tagPrefix, bump, hasCommits: true });
    const tag = `${v.tagPrefix}${version}`;
    const bytes = readBytes(ctx);
    const sourceCommit = (await mustGit(ctx, ['rev-parse', '--short', 'HEAD'])).stdout.trim();
    const file = resolveIn(ctx, v.file);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ version, tag, sourceCommit, builtAt: new Date().toISOString(), bytes }, null, 2)}\n`);
    return {
        version, tag, prevTag, bump, changed: true, bytes, sourceCommit,
        commits: commits.map((c) => ({ hash: c.hash, type: c.type, scope: c.scope, summary: c.summary, breaking: c.breaking }))
    };
}

async function stageChangelog (ctx) {
    const version = ctx.results.version;
    if (!version || version.changed !== true) {
        throw new DevflowError('VERSION_MISSING', 'stage `changelog` cần `results.version`', {
            hint: 'Chạy `node devflow/cli.js run <target>` đầy đủ — results không được lưu giữa các lần gọi CLI.'
        });
    }
    const notes = renderSection({
        version: version.version,
        date: new Date().toISOString().slice(0, 10),
        commits: version.commits
    });
    const file = resolveIn(ctx, ctx.target.version.changelog);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : CHANGELOG_TITLE;
    fs.writeFileSync(file, prependChangelog(existing, notes));
    return { entries: version.commits.length, notes };
}

function ghBinary (ctx) {
    const gitCfg = (ctx.cfg && ctx.cfg.git) || {};        // doctor's ctx in tests may omit cfg
    if (gitCfg.ghBin) { return gitCfg.ghBin; }
    const local = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'gh-cli', 'bin', 'gh.exe') : '';
    return local && fs.existsSync(local) ? local : 'gh';
}

async function stageRelease (ctx) {
    const version = ctx.results.version;
    const changelog = ctx.results.changelog;
    if (!version || version.changed !== true || !changelog || !changelog.notes) {
        throw new DevflowError('VERSION_MISSING', 'stage `release` cần `results.version` và `results.changelog.notes`', {
            hint: 'Chạy `node devflow/cli.js run <target>` đầy đủ.'
        });
    }
    const rel = (p) => path.relative(ctx.root, p).split(path.sep).join('/');
    const addPaths = [rel(ctx.paths.webDir), rel(ctx.paths.packOutDir), rel(ctx.cfg.configPath)];
    await mustGit(ctx, ['add', '--', ...addPaths]);

    const staged = await gitRaw(ctx, ['diff', '--cached', '--quiet']);
    if (staged.code === 0) {
        return { skipped: true, stop: true, reason: 'nothing staged' };
    }

    const marker = ctx.cfg.git.skipCiMarker;
    const subject = `release(${ctx.target.slug}): v${version.version} ${marker}`.trim();
    await mustGit(ctx, ['commit', '-m', subject]);
    const tagMessage = `${ctx.target.title} v${version.version}`;
    await mustGit(ctx, ['tag', '-a', version.tag, '-m', tagMessage]);
    const commit = (await mustGit(ctx, ['rev-parse', '--short', 'HEAD'])).stdout.trim();

    const wantPush = Boolean(ctx.flags.push) || ctx.env.DEVFLOW_PUSH === '1';
    if (!wantPush) {
        return { commit, tag: version.tag, pushed: false, skipped: false };
    }

    await mustGit(ctx, ['push', ctx.cfg.git.remote, ctx.cfg.git.branch, '--follow-tags'], 'PUSH_FAILED',
        `lệnh đẩy ref "${ctx.cfg.git.branch}" — phải chạy trên nhánh đó (master), không chạy từ feature branch`);

    const notesFile = path.join(ctx.paths.tmpDir, `notes-${ctx.target.slug}.md`);
    fs.mkdirSync(ctx.paths.tmpDir, { recursive: true });
    fs.writeFileSync(notesFile, `${changelog.notes}\n`);
    const { single, zip } = artifactPaths(ctx);
    const res = await ctx.exec(ghBinary(ctx), [
        'release', 'create', version.tag, single, zip, '--title', tagMessage, '--notes-file', notesFile
    ], { cwd: ctx.root, timeoutMs: (ctx.timeouts && ctx.timeouts.gitMs) || 120000, env: ctx.env });
    if (res.code !== 0) {
        throw new DevflowError('PUSH_FAILED', `gh release create thất bại (exit ${res.code})`, {
            hint: res.tail.slice(-3).join(' | ') || 'Kiểm tra biến GH_TOKEN (CI) hoặc `gh auth status` (local).'
        });
    }
    return { commit, tag: version.tag, pushed: true, skipped: false };
}

async function detectBinary (ctx, cmd) {
    const res = await ctx.exec(cmd, ['--version'], { cwd: ctx.root, timeoutMs: (ctx.timeouts && ctx.timeouts.gitMs) || 120000 });
    return { ok: res.code === 0, detail: (res.stdout.split(/\r?\n/)[0] || res.tail[0] || '').trim() };
}

module.exports = {
    name: 'git-release',
    register (registry) {
        registry.stage({ name: 'version', title: 'Tính version + ghi version.json', run: stageVersion });
        registry.stage({ name: 'changelog', title: 'Ghi CHANGELOG.md', run: stageChangelog });
        registry.stage({ name: 'release', title: 'Commit + tag (+ push + gh release)', run: stageRelease });
        registry.check({ name: 'git', severity: 'fail', hint: 'Cài git rồi chạy `node devflow/cli.js doctor`.', detect: (ctx) => detectBinary(ctx, 'git') });
        registry.check({ name: 'gh', severity: 'fail', hint: 'Cài gh CLI hoặc đặt `git.ghBin` trong devflow.config.json.', detect: (ctx) => detectBinary(ctx, ghBinary(ctx)) });
    }
};
