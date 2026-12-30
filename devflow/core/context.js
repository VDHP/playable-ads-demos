// devflow/core/context.js
'use strict';
const path = require('node:path');
const { resolveTimeouts } = require('./config');

// §5.3 — the ONLY place ctx.paths is built. Stages must use these, never ".devflow/..." literals.
function buildPaths (cfg, target) {
    const abs = (p) => path.resolve(cfg.root, p);
    const state = abs(cfg.dirs.state);
    const cocos = target.cocos || null;
    return {
        projectDir: cocos ? abs(cocos.projectDir) : undefined,
        buildDir: cocos ? abs(cocos.buildDir || path.join(cocos.projectDir, 'build', cocos.platform || 'web-mobile')) : undefined,
        packOutDir: abs(target.artifacts.packOutDir),
        webDir: abs(target.artifacts.webDir),
        state,
        qaDir: path.join(state, 'qa'),
        runsDir: path.join(state, 'runs'),
        tmpDir: path.join(state, 'tmp'),
        chromeProfileDir: path.join(state, 'chrome-profile')
    };
}

function createContext ({ cfg, targetName, flags, log, exec, env }) {
    const target = cfg.targets[targetName];
    const paths = buildPaths(cfg, target);
    return {
        root: cfg.root,
        targetName,
        target,
        cfg,
        env,
        log,
        exec,
        paths,
        results: {},
        flags,
        timeouts: resolveTimeouts(cfg, target)
    };
}

module.exports = { buildPaths, createContext };
