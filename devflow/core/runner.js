// devflow/core/runner.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DevflowError, exitCodeFor } = require('./errors');
const { createContext } = require('./context');

function stamp (d) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function stageListFor (cfg, pipelineName, flags) {
    const all = cfg.pipelines[pipelineName];
    if (!all) {
        throw new DevflowError('CLI_USAGE', `Không có pipeline "${pipelineName}" trong config`, {
            hint: `Pipeline hiện có: ${Object.keys(cfg.pipelines).join(', ')}`
        });
    }
    if (flags.only) { return all.includes(flags.only) ? [flags.only] : []; }
    if (flags.from) {
        const idx = all.indexOf(flags.from);
        if (idx < 0) {
            throw new DevflowError('CLI_USAGE', `--from "${flags.from}" không có trong pipeline "${pipelineName}"`, {
                hint: `Pipeline "${pipelineName}": ${all.join(' → ')}`
            });
        }
        return all.slice(idx);
    }
    return all.slice();
}

async function runPipeline ({ cfg, registry, targetNames, pipelineName, flags, log, exec, env }) {
    const stages = stageListFor(cfg, pipelineName, flags);
    if (stages.length === 0) {
        throw new DevflowError('CLI_USAGE', `--only "${flags.only}" không có trong pipeline "${pipelineName}"`, {
            hint: `Pipeline "${pipelineName}": ${cfg.pipelines[pipelineName].join(' → ')}`
        });
    }
    registry.validatePipeline(pipelineName, stages);

    const report = {
        startedAt: new Date().toISOString(),
        finishedAt: null,
        ok: true,
        targets: [],
        notReached: []
    };
    const hooks = registry.listHooks();
    let failed = false;

    for (let i = 0; i < targetNames.length; i += 1) {
        const targetName = targetNames[i];
        if (failed) { report.notReached.push(targetName); continue; }

        const ctx = createContext({ cfg, targetName, flags, log: log.child(targetName), exec, env });
        const entry = { target: targetName, pipeline: flags.only ? '(stage)' : pipelineName, ok: true, stages: [] };
        report.targets.push(entry);
        if (flags.dryRun) {
            ctx.log.info(`dry-run ${targetName}: webDir=${ctx.paths.webDir} packOutDir=${ctx.paths.packOutDir} state=${ctx.paths.state}`);
        }

        let stop = false;
        for (const stageName of stages) {
            const stage = registry.getStage(stageName);
            const record = { name: stageName, ms: 0, ok: true };
            entry.stages.push(record);

            if (flags.dryRun) {
                ctx.log.step(`${stageName} — ${stage.title}`);
                record.data = { dryRun: true };
                continue;
            }
            ctx.log.step(`${stage.title}`);
            const started = Date.now();
            try {
                const data = await stage.run(ctx);
                record.ms = Date.now() - started;
                if (data !== undefined) {
                    record.data = data;
                    ctx.results[stageName] = data;
                    if (data && typeof data.stop === 'string') { /* tolerate bad shape */ }
                    if (data && data.stop === true) {
                        record.stop = true;
                        stop = true;
                        break;
                    }
                }
            } catch (e) {
                record.ms = Date.now() - started;
                record.ok = false;
                const err = e instanceof DevflowError
                    ? e
                    : new DevflowError('STAGE_FAILED', `Stage "${stageName}" ném lỗi: ${e.message}`, { hint: (e.stack || '').split('\n').slice(0, 3).join(' | ') });
                record.fatal = err.fatal !== false;
                record.error = { code: err.code, message: err.message, hint: err.hint };
                if (!err.fatal) {
                    ctx.log.warn(`${err.code}: ${err.message}`);
                    continue;
                }
                entry.ok = false;
                report.ok = false;
                ctx.log.error(`${err.code}: ${err.message}`);
                if (err.hint) { ctx.log.error(`hint: ${err.hint}`); }
                for (const hook of hooks) {
                    try { await hook(err, ctx, { stage: stageName, pipeline: pipelineName }); }
                    catch (he) { ctx.log.warn(`onError hook lỗi: ${he.message}`); }
                }
                failed = true;
                break;
            }
        }
        if (stop || failed) { continue; }
    }

    report.finishedAt = new Date().toISOString();

    let reportPath = null;
    if (!flags.dryRun) {
        const runsDir = path.join(path.resolve(cfg.root, cfg.dirs.state), 'runs');
        fs.mkdirSync(runsDir, { recursive: true });
        const base = path.join(runsDir, stamp(new Date()));
        reportPath = `${base}.json`;
        for (let n = 2; fs.existsSync(reportPath); n += 1) { reportPath = `${base}-${n}.json`; }
        fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
    }
    return { ...report, reportPath, exitCode: report.ok ? 0 : 1 };
}

module.exports = { runPipeline, stageListFor, exitCodeFor };
