// devflow/core/exec.js
'use strict';
const { spawn, execFileSync } = require('node:child_process');
const { DevflowError } = require('./errors');

const TAIL_LINES = 30;

function killTree (child) {
    if (!child || child.exitCode !== null || !child.pid) { return; }
    if (process.platform === 'win32') {
        try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); return; }
        catch { /* fall through */ }
    }
    try { process.kill(child.pid, 'SIGKILL'); } catch { /* already gone */ }
}

// §5.3: exec(cmd, args, { timeoutMs, cwd, allowFail }) -> { code, stdout, tail, ms, timedOut }
function run (cmd, args = [], { timeoutMs = 0, cwd = process.cwd(), env = process.env, verbose = null } = {}) {
    return Promise.resolve().then(() => new Promise((resolve, reject) => {
        const started = Date.now();
        let child;
        try {
            child = spawn(cmd, args, { cwd, env, windowsHide: true });
        } catch (e) {
            reject(new DevflowError('TOOL_MISSING', `Không chạy được "${cmd}": ${e.message}`, {
                hint: 'Kiểm tra đường dẫn trong devflow.config.json rồi chạy `node devflow/cli.js doctor`.',
                cause: e
            }));
            return;
        }
        let stdout = '';
        let stderr = '';
        let timedOut = false;
        const echo = (chunk) => { if (verbose) { verbose(String(chunk).trimEnd()); } };
        child.stdout.on('data', (c) => { stdout += c; echo(c); });
        child.stdout.on('error', () => {});
        child.stderr.on('data', (c) => { stderr += c; echo(c); });
        child.stderr.on('error', () => {});
        const timer = timeoutMs > 0
            ? setTimeout(() => { timedOut = true; killTree(child); }, timeoutMs)
            : null;
        child.on('error', (e) => {
            if (timer) { clearTimeout(timer); }
            reject(new DevflowError('TOOL_MISSING', `Không chạy được "${cmd}": ${e.message}`, {
                hint: 'Cài tool hoặc sửa đường dẫn trong devflow.config.json; `node devflow/cli.js doctor` liệt kê check.',
                cause: e
            }));
        });
        child.on('close', (code, signal) => {
            if (timer) { clearTimeout(timer); }
            const tail = `${stdout}${stderr}`.split(/\r?\n/).filter((l) => l.length > 0).slice(-TAIL_LINES);
            resolve({
                code: code === null ? 1 : code,
                stdout,
                stderr,
                tail,
                ms: Date.now() - started,
                timedOut,
                signal
            });
        });
    }));
}

module.exports = { run, TAIL_LINES, killTree };
