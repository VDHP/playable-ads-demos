// devflow/plugins/cocos-playable/index.js — Cocos CLI build, pack, publish-web (§7 rows 1–3)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DevflowError } = require('../../core/errors');
const { patchSplash } = require('./lib/splash');

function sceneUuid (ctx) {
    const metaFile = path.resolve(ctx.paths.projectDir, ctx.target.cocos.sceneMeta);
    if (!fs.existsSync(metaFile)) {
        throw new DevflowError('BUILD_FAILED', `Không thấy scene meta: ${metaFile}`, { hint: 'Kiểm tra `cocos.sceneMeta` trong devflow.config.json.' });
    }
    let meta;
    try { meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')); }
    catch (e) { throw new DevflowError('BUILD_FAILED', `Scene meta không phải JSON hợp lệ: ${metaFile}`, { hint: e.message, cause: e }); }
    if (!meta || !meta.uuid) {
        throw new DevflowError('BUILD_FAILED', `Scene meta thiếu "uuid": ${metaFile}`, { hint: 'Mở project bằng Cocos Creator một lần để meta được sinh đầy đủ.' });
    }
    return meta.uuid;
}

function walkFiles (dir, base = dir, out = []) {
    for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name);
        if (fs.statSync(full).isDirectory()) { walkFiles(full, base, out); }
        else { out.push(path.relative(base, full).split(path.sep).join('/')); }
    }
    return out;
}

function copyIntoWeb (src, dest, keepBasenames) {
    const keep = new Set(keepBasenames);
    const srcFiles = walkFiles(src);
    fs.mkdirSync(dest, { recursive: true });
    for (const rel of walkFiles(dest)) {
        if (!srcFiles.includes(rel) && !keep.has(path.basename(rel))) {
            fs.rmSync(path.join(dest, rel), { force: true });
        }
    }
    for (const rel of srcFiles) {
        const from = path.join(src, rel);
        const to = path.join(dest, rel);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(from, to);
    }
}

async function stageBuild (ctx) {
    const engine = ctx.target.cocos.engine;
    if (!fs.existsSync(engine)) {
        throw new DevflowError('TOOL_MISSING', `Không thấy CocosCreator: ${engine}`, {
            hint: 'Sửa `cocos.engine` trong devflow.config.json rồi chạy `node devflow/cli.js doctor`.'
        });
    }
    const uuid = sceneUuid(ctx);
    const extra = ctx.target.cocos.buildOptions ? `;${ctx.target.cocos.buildOptions}` : '';   // vd "mangleProperties=true"
    const started = Date.now();
    const res = await ctx.exec(engine, [
        '--project', ctx.paths.projectDir,
        '--build', `platform=${ctx.target.cocos.platform};debug=false;startScene=${uuid}${extra}`
    ], { cwd: ctx.root, timeoutMs: ctx.timeouts.buildMs, verbose: (m) => ctx.log.verbose(m) });

    if (res.timedOut) {
        throw new DevflowError('BUILD_FAILED', `Cocos build quá ${ctx.timeouts.buildMs} ms`, { hint: 'Tăng `timeouts.buildMs` trong devflow.config.json.' });
    }
    // Cocos Creator 3.8 CLI: exit 36 = build thành công (32 = tham số sai, 34 = lỗi build).
    // https://docs.cocos.com/creator/3.8/manual/en/editor/publish/publish-in-command-line.html
    if (res.code !== 0 && res.code !== 36) {
        throw new DevflowError('BUILD_FAILED', `Cocos build exit ${res.code}`, { hint: res.tail.slice(-5).join(' | ') });
    }
    const indexFile = path.join(ctx.paths.buildDir, 'index.html');
    if (!fs.existsSync(indexFile)) {
        throw new DevflowError('BUILD_FAILED', `Build xong nhưng thiếu ${indexFile}`, { hint: 'Kiểm tra `cocos.platform` / `cocos.buildDir`.' });
    }
    return { buildDir: ctx.paths.buildDir, uuid, ms: Date.now() - started };
}

async function stagePack (ctx) {
    patchSplash(ctx.paths.buildDir);
    const packJs = path.resolve(ctx.root, ctx.cfg.dirs.tools, 'pack.js');
    if (!fs.existsSync(packJs)) {
        throw new DevflowError('TOOL_MISSING', `Không thấy ${packJs}`, { hint: 'Kiểm tra `dirs.tools` trong devflow.config.json.' });
    }
    const res = await ctx.exec(process.execPath, [packJs, ctx.paths.buildDir, ctx.paths.packOutDir, ctx.target.slug], {
        cwd: ctx.root, timeoutMs: ctx.timeouts.packMs, verbose: (m) => ctx.log.verbose(m)
    });
    if (res.timedOut || res.code !== 0) {
        throw new DevflowError('PACK_FAILED', res.timedOut ? `pack.js quá ${ctx.timeouts.packMs} ms` : `pack.js exit ${res.code}`, { hint: res.tail.slice(-5).join(' | ') });
    }
    const singleFile = path.join(ctx.paths.packOutDir, `${ctx.target.slug}-single.html`);
    const zip = path.join(ctx.paths.packOutDir, `${ctx.target.slug}.zip`);
    for (const file of [singleFile, zip]) {
        if (!fs.existsSync(file)) {
            throw new DevflowError('PACK_FAILED', `pack.js không sinh ra ${file}`, { hint: 'Xem log của pack.js; tên file phải là <slug>-single.html và <slug>.zip.' });
        }
    }
    return { singleFile, zip, bytes: { single: fs.statSync(singleFile).size, zip: fs.statSync(zip).size } };
}

async function stagePublishWeb (ctx) {
    patchSplash(ctx.paths.buildDir);                    // idempotent → `--from publish-web` works (§7)
    if (!fs.existsSync(ctx.paths.buildDir)) {
        throw new DevflowError('PUBLISH_FAILED', `Không thấy build dir: ${ctx.paths.buildDir}`, {
            hint: 'Chạy `node devflow/cli.js stage build <target>` (hoặc `run <target>` đầy đủ) trước.'
        });
    }
    const keep = ctx.target.version
        ? [path.basename(ctx.target.version.file), path.basename(ctx.target.version.changelog)]
        : [];
    try {
        copyIntoWeb(ctx.paths.buildDir, ctx.paths.webDir, keep);
    } catch (e) {
        throw new DevflowError('PUBLISH_FAILED', `Copy build → webDir thất bại: ${e.message}`, { hint: e.code ? `fs error: ${e.code}` : undefined, cause: e });
    }
    if (!fs.existsSync(path.join(ctx.paths.webDir, 'index.html'))) {
        throw new DevflowError('PUBLISH_FAILED', `Sau khi copy vẫn thiếu ${path.join(ctx.paths.webDir, 'index.html')}`, { hint: 'Build dir có index.html không?' });
    }
    return { webDir: ctx.paths.webDir, files: walkFiles(ctx.paths.webDir).length };
}

async function checkCocosEngine (ctx) {
    const engine = ctx.target.cocos.engine;
    if (!fs.existsSync(engine)) {
        return { ok: false, detail: `không thấy ${engine}` };
    }
    // CocosCreator.exe --version can be slow on first launch: treat "exists and did not exit non-zero" as ok.
    const res = await ctx.exec(engine, ['--version'], { cwd: ctx.root, timeoutMs: 20000 });
    if (res.code === 0 || res.timedOut) { return { ok: true, detail: engine }; }
    return { ok: false, detail: `--version exit ${res.code}: ${res.tail.slice(-1)[0] || ''}` };
}

function checkPackTool (ctx) {
    const packJs = path.resolve(ctx.root, ctx.cfg.dirs.tools, 'pack.js');
    return { ok: fs.existsSync(packJs), detail: packJs };
}

module.exports = {
    name: 'cocos-playable',
    register (registry) {
        registry.stage({ name: 'build', title: 'Cocos build (CLI)', run: stageBuild });
        registry.stage({ name: 'pack', title: 'pack.js → single-file + zip', run: stagePack });
        registry.stage({ name: 'publish-web', title: 'Copy build → demos/<slug>/', run: stagePublishWeb });
        registry.check({ name: 'cocos-engine', severity: 'fail', hint: 'Sửa `cocos.engine` trong devflow.config.json.', detect: checkCocosEngine });
        registry.check({ name: 'pack-tool', severity: 'fail', hint: 'Kiểm tra `dirs.tools` (phải chứa pack.js).', detect: checkPackTool });
    }
};
