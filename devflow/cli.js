#!/usr/bin/env node
// devflow/cli.js — the only entry point (§12).
'use strict';
const path = require('node:path');
const { DevflowError, exitCodeFor } = require('./core/errors');
const { loadConfig } = require('./core/config');
const { createRegistry } = require('./core/registry');
const { loadPlugins } = require('./core/loader');
const { makeLog } = require('./core/log');
const { run } = require('./core/exec');
const { loadDotenv } = require('./core/dotenv');
const { createContext } = require('./core/context');
const { runPipeline } = require('./core/runner');
const { selectChangedTargets } = require('./core/select');

const ALLOWED_FROM = new Set(['build', 'pack', 'publish-web', 'qa', 'version']);
const BUMP_VALUES = new Set(['patch', 'minor', 'major']);

// Flags that take a value.
const VALUE_FLAGS = new Set(['config', 'bump', 'from', 'only', 'pipeline']);
const BOOL_FLAGS = new Set(['push', 'dry-run', 'json', 'verbose', 'write', 'setup', 'help']);
const BUILTIN_COMMANDS = new Set(['run', 'list', 'doctor', 'stage']);

function parseArgv (argv) {
    const parsed = { command: null, config: null, positional: [], flags: {}, raw: [...argv] };
    const tokens = [...argv];
    for (let i = 0; i < tokens.length; i += 1) {
        const token = tokens[i];
        if (token.startsWith('--')) {
            const name = token.slice(2);
            if (VALUE_FLAGS.has(name)) {
                const value = tokens[i + 1];
                if (value === undefined || value.startsWith('--')) {
                    throw new DevflowError('CLI_USAGE', `Flag --${name} cần một giá trị`, { hint: `vd --${name} <value>` });
                }
                i += 1;
                if (name === 'config') { parsed.config = value; continue; }
                if (name === 'bump' && !BUMP_VALUES.has(value)) {
                    throw new DevflowError('CLI_USAGE', `--bump không hợp lệ: ${value}`, { hint: 'Chỉ nhận patch | minor | major.' });
                }
                if (name === 'from' && !ALLOWED_FROM.has(value)) {
                    throw new DevflowError('CLI_USAGE', `--from không hợp lệ: ${value}`, {
                        hint: `Chỉ nhận ${[...ALLOWED_FROM].join(' | ')} (spec §12).`
                    });
                }
                parsed.flags[name] = value;
                continue;
            }
            if (BOOL_FLAGS.has(name)) { parsed.flags[name === 'dry-run' ? 'dryRun' : name] = true; continue; }
            throw new DevflowError('CLI_USAGE', `Flag không hỗ trợ: --${name}`, { hint: 'Xem `node devflow/cli.js --help`.' });
        }
        if (parsed.command === null) { parsed.command = token; } else { parsed.positional.push(token); }
    }
    return parsed;
}

function usage () {
    return [
        'node devflow/cli.js [--config <path>] <command> …',
        '  list                       liệt kê plugins, stages, checks, commands, targets, pipelines',
        '  doctor [target]            chạy mọi check đã đăng ký',
        '  run <target|all|changed> [--pipeline deliver] [--push] [--dry-run] [--bump patch|minor|major]',
        '                            [--from <stage>] [--only <stage>] [--json] [--verbose]',
        '  stage <name> <target>      chạy đúng 1 stage',
        '  <plugin command> [...]     vd: notify --setup'
    ].join('\n');
}

// §12: --verbose streams the full child-process output; every stage gets this exec by default.
function makeVerboseExec (log) {
    return (cmd, args = [], opts = {}) => run(cmd, args, { verbose: (m) => log.verbose(m), ...opts });
}

async function boot (parsed, streams) {
    const configPath = parsed.config || path.join(process.cwd(), 'devflow.config.json');
    const cfg = loadConfig(configPath);
    const registry = createRegistry();
    const log = makeLog({ stream: streams.stderr, verbose: Boolean(parsed.flags.verbose) });
    const exec = makeVerboseExec(log);
    const env = { ...loadDotenv(cfg.root), ...process.env };
    const pluginNames = loadPlugins(cfg, registry, { rootDir: cfg.root, loadConfig });
    return { cfg, registry, log, env, pluginNames, exec };
}

function targetNamesFor (cfg, selector) {
    if (selector === 'all') { return Object.keys(cfg.targets); }
    if (selector === 'changed') { return selectChangedTargets({ cfg }); }
    if (!cfg.targets[selector]) {
        throw new DevflowError('CLI_USAGE', `Target không tồn tại: ${selector}`, {
            hint: `Target hiện có: ${Object.keys(cfg.targets).join(', ')} | all | changed`
        });
    }
    return [selector];
}

async function commandList (parsed, { cfg, registry, pluginNames }, streams) {
    const lines = [
        `plugins: ${pluginNames.join(', ') || '(none)'}`,
        `stages: ${registry.listStages().map((s) => s.name).join(', ') || '(none)'}`,
        `checks: ${registry.listChecks().map((c) => c.name).join(', ') || '(none)'}`,
        `commands: ${registry.listCommands().map((c) => c.name).join(', ') || '(none)'}`,
        `targets: ${Object.keys(cfg.targets).join(', ')}`,
        `pipelines: ${Object.keys(cfg.pipelines).join(', ')}`
    ];
    streams.stdout.write(`${lines.join('\n')}\n`);
    return 0;
}

async function commandDoctor (parsed, { cfg, registry, log, env, exec }, streams) {
    const names = parsed.positional.length > 0 ? targetNamesFor(cfg, parsed.positional[0]) : Object.keys(cfg.targets);
    const checks = registry.listChecks();
    if (checks.length === 0) { log.info('chưa có check nào'); return 0; }
    let worst = 0;
    for (const name of names) {
        const ctx = createContext({ cfg, targetName: name, flags: {}, log: log.child(name), exec, env });
        for (const check of checks) {
            let result;
            try { result = await check.detect(ctx); }
            catch (e) { result = { ok: false, detail: e.message }; }
            if (result === 'skip') { continue; }
            const ok = Boolean(result && result.ok);
            const detail = (result && result.detail) || '';
            const status = ok ? 'ok' : check.severity;
            const tail = status === 'fail' && check.hint ? ` — hint: ${check.hint}` : '';
            log.info(`${name}: ${check.name} — ${status} — ${detail}${tail}`);
            if (!ok && check.severity === 'fail') { worst = 1; }
        }
    }
    return worst;
}

async function commandRun (parsed, { cfg, registry, log, env, exec }, streams) {
    const selector = parsed.positional[0];
    if (!selector) { throw new DevflowError('CLI_USAGE', '`run` cần target (hoặc all | changed)', { hint: usage() }); }
    const pipelineName = parsed.flags.pipeline || 'deliver';
    const targetNames = targetNamesFor(cfg, selector);
    if (targetNames.length === 0) { log.info('no changed targets'); return 0; }
    const result = await runPipeline({
        cfg, registry, targetNames, pipelineName,
        flags: { ...parsed.flags, pipeline: pipelineName },
        log, exec, env
    });
    if (parsed.flags.json) {
        const { reportPath, exitCode, ...report } = result;       // §11.2: stdout carries the report shape only
        streams.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    }
    return result.exitCode;
}

async function commandStage (parsed, { cfg, registry, log, env, exec }, streams) {
    const [stageName, targetName] = parsed.positional;
    if (!stageName || !targetName) {
        throw new DevflowError('CLI_USAGE', '`stage` cần <name> <target>', { hint: 'vd: node devflow/cli.js stage qa jump-dash' });
    }
    if (!registry.hasStage(stageName)) {
        throw new DevflowError('CLI_USAGE', `Stage không tồn tại: ${stageName}`, { hint: `Stage: ${registry.listStages().map((s) => s.name).join(', ')}` });
    }
    if (!cfg.targets[targetName]) {
        throw new DevflowError('CLI_USAGE', `Target không tồn tại: ${targetName}`, { hint: `Target: ${Object.keys(cfg.targets).join(', ')}` });
    }
    // §11.2: `stage` goes through the runner as well, so it produces the same report shape and fires onError.
    const originalPipelines = cfg.pipelines;
    cfg.pipelines = { ...originalPipelines, __stage__: [stageName] };
    try {
        const result = await runPipeline({
            cfg, registry, targetNames: [targetName], pipelineName: '__stage__',
            flags: { ...parsed.flags, only: stageName, pipeline: '(stage)' },
            log, exec, env
        });
        if (parsed.flags.json) {
            const { reportPath, exitCode, ...report } = result;
            streams.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
        }
        return result.exitCode;
    } finally {
        cfg.pipelines = originalPipelines;
    }
}

async function main (argv, streams = { stdout: process.stdout, stderr: process.stderr }) {
    const parsed = parseArgv(argv);
    if (!parsed.command || parsed.flags.help || parsed.command === 'help') {
        streams.stdout.write(`${usage()}\n`);
        return 0;
    }
    const booted = await boot(parsed, streams);
    if (parsed.command === 'list') { return commandList(parsed, booted, streams); }
    if (parsed.command === 'doctor') { return commandDoctor(parsed, booted, streams); }
    if (parsed.command === 'run') { return commandRun(parsed, booted, streams); }
    if (parsed.command === 'stage') { return commandStage(parsed, booted, streams); }
    const pluginCommand = booted.registry.getCommand(parsed.command);
    if (pluginCommand) {
        return (await pluginCommand.run(parsed.positional, { ...booted, streams, flags: parsed.flags })) || 0;
    }
    throw new DevflowError('CLI_USAGE', `Command không tồn tại: ${parsed.command}`, { hint: usage() });
}

if (require.main === module) {
    main(process.argv.slice(2))
        .then((code) => { if (typeof code === 'number' && code !== 0) { process.exitCode = code; } })
        .catch((err) => {
            const isDevflow = err instanceof DevflowError;
            process.stderr.write(`error: ${isDevflow ? err.code + ': ' : ''}${err.message}\n`);
            if (isDevflow && err.hint) { process.stderr.write(`hint: ${err.hint}\n`); }
            if (!isDevflow && err.stack) { process.stderr.write(`${err.stack}\n`); }
            process.exitCode = exitCodeFor(err);
        });
}

module.exports = { main, parseArgv, usage, BUILTIN_COMMANDS, makeVerboseExec };
