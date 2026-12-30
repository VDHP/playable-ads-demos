// devflow/plugins/qa-browser/index.js — stage qa (2 probes) + check chrome (§9)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { DevflowError } = require('../../core/errors');
const { killTree } = require('../../core/exec');
const { startServer } = require('./lib/server');
const { connect, waitForPageTarget } = require('./lib/cdp');

const FRAME_EXPR = '(() => { const d = window.cc && window.cc.director; return (d && d.getTotalFrames) ? d.getTotalFrames() : 0; })()';
const CANVAS_EXPR = '(() => { const c = document.querySelector("canvas"); return c ? c.width * c.height : 0; })()';

function chromeCandidates (ctx) {
    const list = [];
    if (ctx.env && ctx.env.CHROME_PATH) { list.push(ctx.env.CHROME_PATH); }
    list.push('C:/Program Files/Google/Chrome/Application/chrome.exe');
    list.push('C:/Program Files (x86)/Google/Chrome/Application/chrome.exe');
    return list;
}

function chromePath (ctx) { return chromeCandidates(ctx).find((p) => fs.existsSync(p)) || null; }

function launchChrome (ctx) {
    const exe = chromePath(ctx);
    if (!exe) {
        throw new DevflowError('TOOL_MISSING', 'Không tìm thấy Chrome', { hint: 'Đặt CHROME_PATH trong .env hoặc cài Chrome ở đường dẫn chuẩn.' });
    }
    fs.mkdirSync(ctx.paths.chromeProfileDir, { recursive: true });
    const child = spawn(exe, [
        '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${ctx.paths.chromeProfileDir}`,
        '--no-first-run', '--disable-extensions', '--enable-unsafe-swiftshader', 'about:blank'
    ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

    const port = new Promise((resolve, reject) => {
        let buf = '';
        const timer = setTimeout(() => reject(new DevflowError('QA_FAILED', 'Chrome không mở DevTools trong 15 s')), 15000);
        child.stderr.on('data', (chunk) => {
            buf += chunk;
            const m = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(buf);
            if (m) { clearTimeout(timer); resolve(Number(m[1])); }
        });
        child.on('exit', (code) => { clearTimeout(timer); reject(new DevflowError('QA_FAILED', `Chrome thoát sớm (exit ${code})`)); });
    });
    return { child, port, kill: () => killTree(child) };
}

async function evaluate (cdp, expression) {
    const res = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
    return res && res.result ? res.result.value : undefined;
}

async function probe (ctx, { url, minFrames, screenshotPath, ignoreRegexes }) {
    const chrome = launchChrome(ctx);
    const hardCap = setTimeout(() => chrome.kill(), ctx.timeouts.qaProbeMs);
    try {
        const port = await chrome.port;
        const page = await waitForPageTarget(port);
        const cdp = await connect(page.webSocketDebuggerUrl);
        try {
            const consoleErrors = [];
            cdp.on('Runtime.exceptionThrown', (p) => {
                consoleErrors.push(`exception: ${(p.exceptionDetails && (p.exceptionDetails.text || (p.exceptionDetails.exception || {}).description)) || 'unknown'}`);
            });
            cdp.on('Runtime.consoleAPICalled', (p) => {
                if (p.type !== 'error') { return; }
                const text = (p.args || []).map((a) => (a.value !== undefined ? String(a.value) : a.description || '')).join(' ');
                consoleErrors.push(`console.error: ${text}`);
            });
            cdp.on('Log.entryAdded', (p) => {
                if (!p.entry || p.entry.level !== 'error') { return; }
                const url = p.entry.url || '';
                if (/\/favicon\.ico(\?.*)?$/.test(url)) { return; }   // Chrome tự xin favicon — không phải lỗi của app
                consoleErrors.push(`log: ${p.entry.text}${url ? ` <${url}>` : ''}`);
            });
            await cdp.send('Page.enable');
            await cdp.send('Runtime.enable');
            await cdp.send('Log.enable');

            const started = Date.now();
            await cdp.send('Page.navigate', { url });

            let frames = 0;
            const deadline = started + ctx.target.qa.timeoutMs;
            while (Date.now() < deadline) {
                frames = Number(await evaluate(cdp, FRAME_EXPR)) || 0;
                if (frames >= minFrames) { break; }
                await new Promise((r) => setTimeout(r, 250));
            }
            const loadMs = Date.now() - started;
            const canvasPixels = Number(await evaluate(cdp, CANVAS_EXPR)) || 0;

            const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
            fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
            fs.writeFileSync(screenshotPath, Buffer.from(shot.data, 'base64'));

            const filtered = consoleErrors.filter((line) => !ignoreRegexes.some((re) => re.test(line)));
            return { loadMs, frames, consoleErrors: filtered, canvasOk: canvasPixels > 0, screenshotPath };
        } finally {
            cdp.close();
        }
    } finally {
        clearTimeout(hardCap);
        chrome.kill();
    }
}

async function stageQa (ctx) {
    const qa = ctx.target.qa;
    const single = path.join(ctx.paths.packOutDir, `${ctx.target.slug}-single.html`);
    if (!fs.existsSync(single)) {
        throw new DevflowError('QA_FAILED', `Thiếu artifact single-file: ${single}`, { hint: 'Chạy `pack` trước (hoặc `--from pack`).' });
    }
    const size = fs.statSync(single).size;
    if (size > qa.maxBytes) {
        throw new DevflowError('QA_FAILED', `single-file ${size} B > maxBytes ${qa.maxBytes} B`, {
            hint: 'Giảm size (tắt module engine, bớt asset) hoặc nâng `qa.maxBytes` nếu network cho phép.'
        });
    }

    const ignoreRegexes = (qa.ignoreConsole || []).map((s) => new RegExp(s));
    const result = { sizeOk: true, http: null, file: null, screenshots: [] };

    const server = await startServer(ctx.paths.webDir, {
        onRequest: ctx.flags && ctx.flags.verbose ? (req) => ctx.log.verbose(`${req.method} ${req.url}`) : null
    });
    try {
        result.http = await probe(ctx, {
            url: server.url,
            minFrames: qa.minFrames,
            screenshotPath: path.join(ctx.paths.qaDir, `${ctx.target.slug}-http.png`),
            ignoreRegexes
        });
    } finally {
        await server.close();
    }

    if (qa.singleFile) {
        result.file = await probe(ctx, {
            url: pathToFileURL(single).href,
            minFrames: qa.singleFileMinFrames,
            screenshotPath: path.join(ctx.paths.qaDir, `${ctx.target.slug}-file.png`),
            ignoreRegexes
        });
    }
    result.screenshots = [result.http.screenshotPath, result.file && result.file.screenshotPath].filter(Boolean);

    const problems = [];
    const check = (name, probeResult, need) => {
        if (!probeResult) { return; }
        if (probeResult.consoleErrors.length > 0) {
            problems.push(`${name}: ${probeResult.consoleErrors.length} console error — ${probeResult.consoleErrors.slice(0, 3).join(' | ')}`);
        }
        if (!probeResult.canvasOk) { problems.push(`${name}: canvas rỗng/không có`); }
        if (probeResult.frames < need) { problems.push(`${name}: ${probeResult.frames} frame < ${need}`); }
    };
    check('http', result.http, qa.minFrames);
    check('file', result.file, qa.singleFileMinFrames);

    if (problems.length > 0) {
        throw new DevflowError('QA_FAILED', `QA thất bại — ${problems.join('; ')}`, {
            hint: `Xem screenshot: ${result.screenshots.join(', ')}`
        });
    }
    return result;
}

function checkChrome (ctx) {
    const found = chromePath(ctx);
    return { ok: Boolean(found), detail: found || 'không tìm thấy chrome.exe' };
}

module.exports = {
    name: 'qa-browser',
    register (registry) {
        registry.stage({ name: 'qa', title: 'QA headless (http + single-file)', run: stageQa });
        registry.check({ name: 'chrome', severity: 'fail', hint: 'Cài Chrome hoặc đặt CHROME_PATH trong .env.', detect: checkChrome });
    }
};
