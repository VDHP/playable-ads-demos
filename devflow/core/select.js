'use strict';
const path = require('node:path');

function normalize (p) { return p.split(path.sep).join('/').replace(/^\.\//, ''); }

// §7.2: segment-prefix match on repo-relative paths
function matchesWatch (relPath, watchEntries) {
    const p = normalize(relPath);
    return watchEntries.some((entry) => {
        const w = normalize(entry).replace(/\/+$/, '');
        return p === w || p.startsWith(`${w}/`);
    });
}

function selectTargetsFromPaths (cfg, paths) {
    const configRel = cfg.configPath ? normalize(path.relative(cfg.root, cfg.configPath)) : null;
    const touchesCore = paths.some((p) => matchesWatch(p, ['devflow']) || (configRel !== null && normalize(p) === configRel));
    if (touchesCore) { return Object.keys(cfg.targets); }
    return Object.keys(cfg.targets).filter((name) => paths.some((p) => matchesWatch(p, cfg.targets[name].watch)));
}

// Sync helper kept for tests: pass precomputed paths when available.
function selectChangedTargets ({ cfg, paths = null, root = cfg.root }) {
    if (paths) { return selectTargetsFromPaths(cfg, paths); }
    const { execFileSync } = require('node:child_process');
    let raw = '';
    try {
        raw = execFileSync('git', ['diff', '--name-only', 'HEAD~1', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
        return Object.keys(cfg.targets);               // no HEAD~1 -> all targets
    }
    const list = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (list.length === 0) { return []; }
    return selectTargetsFromPaths(cfg, list);
}

module.exports = { selectChangedTargets, selectTargetsFromPaths, matchesWatch };
