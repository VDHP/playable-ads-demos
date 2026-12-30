// devflow/core/registry.js
'use strict';
const { DevflowError } = require('./errors');

const BUILTIN_VERBS = new Set(['run', 'list', 'doctor', 'stage']);

function createRegistry () {
    const stages = new Map();
    const checks = new Map();
    const commands = new Map();
    const onErrorHooks = [];

    const requireName = (kind, def) => {
        if (!def || typeof def.name !== 'string' || def.name.length === 0) {
            throw new DevflowError('PLUGIN_LOAD_FAILED', `${kind} thiếu \`name\` (chuỗi khác rỗng)`);
        }
    };

    return {
        // ---- registration (§5.2) ----
        stage (def) {
            requireName('stage', def);
            if (typeof def.run !== 'function') {
                throw new DevflowError('PLUGIN_LOAD_FAILED', `stage "${def.name}" thiếu hàm run(ctx)`);
            }
            if (stages.has(def.name)) {
                throw new DevflowError('DUPLICATE_STAGE', `Stage "${def.name}" được đăng ký 2 lần`, {
                    hint: 'Kiểm tra danh sách `plugins` trong devflow.config.json.'
                });
            }
            stages.set(def.name, { name: def.name, title: def.title || def.name, run: def.run });
        },
        hook (event, fn) {
            if (event !== 'onError') {
                throw new DevflowError('CFG_INVALID', `Hook event không hỗ trợ: ${event}`, { hint: 'Chỉ có event `onError` (spec §5.2).' });
            }
            if (typeof fn !== 'function') {
                throw new DevflowError('PLUGIN_LOAD_FAILED', 'Hook onError phải là function');
            }
            onErrorHooks.push(fn);
        },
        check (def) {
            requireName('check', def);
            if (typeof def.detect !== 'function') {
                throw new DevflowError('PLUGIN_LOAD_FAILED', `check "${def.name}" thiếu hàm detect(ctx)`);
            }
            if (checks.has(def.name)) {
                throw new DevflowError('DUPLICATE_CHECK', `Check "${def.name}" được đăng ký 2 lần`);
            }
            checks.set(def.name, {
                name: def.name,
                severity: def.severity === 'warn' ? 'warn' : 'fail',
                hint: def.hint || '',
                detect: def.detect
            });
        },
        command (def) {
            requireName('command', def);
            if (typeof def.run !== 'function') {
                throw new DevflowError('PLUGIN_LOAD_FAILED', `command "${def.name}" thiếu hàm run(argv)`);
            }
            if (BUILTIN_VERBS.has(def.name) || commands.has(def.name)) {
                throw new DevflowError('DUPLICATE_COMMAND', `Command "${def.name}" trùng tên`, {
                    hint: `Không được trùng verb built-in (${[...BUILTIN_VERBS].join(', ')}) hay command của plugin khác.`
                });
            }
            commands.set(def.name, { name: def.name, run: def.run });
        },

        // ---- read API ----
        getStage (name) { return stages.get(name); },
        hasStage (name) { return stages.has(name); },
        getCommand (name) { return commands.get(name); },
        listStages () { return [...stages.values()]; },
        listChecks () { return [...checks.values()]; },
        listCommands () { return [...commands.values()]; },
        listHooks () { return [...onErrorHooks]; },
        validatePipeline (pipelineName, stageNames) {
            const missing = stageNames.filter((n) => !stages.has(n));
            if (missing.length > 0) {
                throw new DevflowError('CFG_INVALID', `Pipeline "${pipelineName}" nhắc stage không tồn tại: ${missing.join(', ')}`, {
                    hint: `Stage đã đăng ký: ${[...stages.keys()].join(', ') || '(không có)'} — kiểm tra \`plugins\` trong config.`
                });
            }
        }
    };
}

module.exports = { createRegistry, BUILTIN_VERBS };
