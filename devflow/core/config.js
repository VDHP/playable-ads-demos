// devflow/core/config.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { DevflowError } = require('./errors');

const DEFAULT_TIMEOUTS = { buildMs: 600000, packMs: 180000, qaProbeMs: 120000, gitMs: 120000 };

const cfgError = (message, hint) => new DevflowError('CFG_INVALID', message, { hint });
const isStringArray = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
const nonEmptyString = (v) => typeof v === 'string' && v.length > 0;

// §5.3: root = git toplevel, else dirname(resolved config)
function rootFor (absConfig) {
    try {
        const out = execFileSync('git', ['rev-parse', '--show-toplevel'], {
            cwd: path.dirname(absConfig), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']
        }).trim();
        if (out) { return path.resolve(out); }
    } catch { /* not a git repo — fall through */ }
    return path.dirname(absConfig);
}

function isInside (parentDir, candidate) {
    const rel = path.relative(parentDir, candidate);
    return rel.length > 0 && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function loadConfig (configPath) {
    const abs = path.resolve(configPath);
    if (!fs.existsSync(abs)) {
        throw cfgError(`Không tìm thấy config: ${abs}`, 'Chạy từ gốc repo, hoặc truyền --config <path>.');
    }
    let cfg;
    try {
        cfg = JSON.parse(fs.readFileSync(abs, 'utf8'));
    } catch (e) {
        throw new DevflowError('CFG_INVALID', `Config không phải JSON hợp lệ: ${abs}`, { hint: e.message, cause: e });
    }
    if (cfg === null || typeof cfg !== 'object' || Array.isArray(cfg)) {
        throw cfgError('Config phải là object JSON', '');
    }

    cfg.configPath = abs;
    cfg.root = rootFor(abs);

    cfg.plugins = cfg.plugins === undefined ? [] : cfg.plugins;
    if (!isStringArray(cfg.plugins)) { throw cfgError('`plugins` phải là mảng chuỗi', 'vd ["cocos-playable", "qa-browser"].'); }

    cfg.dirs = { tools: 'tools', state: '.devflow', ...(cfg.dirs || {}) };
    if (!nonEmptyString(cfg.dirs.tools) || !nonEmptyString(cfg.dirs.state)) {
        throw cfgError('`dirs.tools` và `dirs.state` phải là chuỗi khác rỗng', '');
    }

    cfg.git = { branch: 'master', remote: 'origin', skipCiMarker: '[skip ci]', ...(cfg.git || {}) };

    cfg.timeouts = { ...DEFAULT_TIMEOUTS, ...(cfg.timeouts || {}) };
    for (const [key, value] of Object.entries(cfg.timeouts)) {
        if (!Number.isInteger(value) || value <= 0) {
            throw cfgError(`\`timeouts.${key}\` phải là số nguyên dương (ms)`, `vd ${DEFAULT_TIMEOUTS[key] || 60000}.`);
        }
    }

    cfg.telegram = { envToken: 'TELEGRAM_BOT_TOKEN', envChat: 'TELEGRAM_CHAT_ID', ...(cfg.telegram || {}) };

    if (!cfg.pipelines || typeof cfg.pipelines !== 'object' || Array.isArray(cfg.pipelines) || Object.keys(cfg.pipelines).length === 0) {
        throw cfgError('`pipelines` phải có ít nhất 1 pipeline', 'vd "deliver": ["build", "pack"].');
    }
    for (const [name, stages] of Object.entries(cfg.pipelines)) {
        if (!isStringArray(stages) || stages.length === 0) {
            throw cfgError(`\`pipelines.${name}\` phải là mảng stage không rỗng`, '');
        }
    }

    if (!cfg.targets || typeof cfg.targets !== 'object' || Array.isArray(cfg.targets) || Object.keys(cfg.targets).length === 0) {
        throw cfgError('`targets` phải có ít nhất 1 target', 'vd "jump-dash": { "slug": "jump-dash", ... }');
    }

    const wantCocos = cfg.plugins.includes('cocos-playable');
    const wantGit = cfg.plugins.includes('git-release');

    for (const [name, target] of Object.entries(cfg.targets)) {
        const where = `targets.${name}`;
        if (!target || typeof target !== 'object') { throw cfgError(`\`${where}\` phải là object`, ''); }
        if (!nonEmptyString(target.slug)) { throw cfgError(`\`${where}.slug\` là bắt buộc`, 'vd "jump-dash".'); }
        if (target.title === undefined) { target.title = target.slug; }
        if (!isStringArray(target.watch) || target.watch.length === 0) {
            throw cfgError(`\`${where}.watch\` phải là mảng chuỗi không rỗng`, 'vd ["demo1-jumpdash", "demos/jump-dash"].');
        }
        const art = target.artifacts;
        if (!art || !nonEmptyString(art.packOutDir) || !nonEmptyString(art.webDir)) {
            throw cfgError(`\`${where}.artifacts.packOutDir\` và \`${where}.artifacts.webDir\` là bắt buộc`, '');
        }
        if (wantCocos) {
            const cocos = target.cocos || {};
            for (const field of ['projectDir', 'engine', 'sceneMeta']) {
                if (!nonEmptyString(cocos[field])) {
                    throw cfgError(`\`${where}.cocos.${field}\` là bắt buộc khi bật plugin cocos-playable`, '');
                }
            }
            cocos.platform = cocos.platform || 'web-mobile';
            cocos.buildDir = cocos.buildDir || path.join(cocos.projectDir, 'build', cocos.platform);
            target.cocos = cocos;
        }
        if (wantGit) {
            const v = target.version || {};
            for (const field of ['tagPrefix', 'file', 'changelog']) {
                if (!nonEmptyString(v[field])) {
                    throw cfgError(`\`${where}.version.${field}\` là bắt buộc khi bật plugin git-release`, '');
                }
            }
            const webDir = path.resolve(cfg.root, art.webDir);
            for (const field of ['file', 'changelog']) {
                if (!isInside(webDir, path.resolve(cfg.root, v[field]))) {
                    throw cfgError(
                        `\`${where}.version.${field}\` phải nằm trong \`artifacts.webDir\` (${art.webDir})`,
                        'publish-web giữ 2 file này khi copy và release `git add` qua webDir — xem spec §6.2.'
                    );
                }
            }
            target.version = v;
        }
        target.qa = {
            maxBytes: 2097152, minFrames: 60, singleFileMinFrames: 30,
            timeoutMs: 60000, singleFile: true, ignoreConsole: [], ...(target.qa || {})
        };
        if (!Number.isInteger(target.qa.maxBytes) || target.qa.maxBytes <= 0) {
            throw cfgError(`\`${where}.qa.maxBytes\` phải là số nguyên dương`, 'vd 2097152 (2 MiB).');
        }
        if (!Array.isArray(target.qa.ignoreConsole)) {
            throw cfgError(`\`${where}.qa.ignoreConsole\` phải là mảng chuỗi regex`, '');
        }
        target.notify = { label: target.title, ...(target.notify || {}) };
        if (target.timeouts !== undefined) {
            for (const [key, value] of Object.entries(target.timeouts)) {
                if (!Number.isInteger(value) || value <= 0) {
                    throw cfgError(`\`${where}.timeouts.${key}\` phải là số nguyên dương (ms)`, '');
                }
            }
        }
    }

    return cfg;
}

// §6.2: shallow merge, per-field, target wins
function resolveTimeouts (cfg, target) {
    return { ...cfg.timeouts, ...((target && target.timeouts) || {}) };
}

module.exports = { loadConfig, resolveTimeouts, DEFAULT_TIMEOUTS };
