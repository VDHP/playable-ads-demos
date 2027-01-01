// node tools/bench.js [--runs 3] [--cpu 4] [--until 22] [--variants heavy,opt] [--shots] [--restart] [--mbps 10] [--out file]
// Same page, same seed, same throttling for both builds; runs are interleaved to cancel thermal drift.
'use strict';
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const { spawn } = require('node:child_process');
const { connect, waitForPageTarget } = require('../../devflow/plugins/qa-browser/lib/cdp'); const { startServer } = require('../../devflow/plugins/qa-browser/lib/server');
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const has = (n) => process.argv.includes(`--${n}`);
const ROOT = path.resolve(__dirname, '..'), UNTIL = Number(arg('until', 22)), CPU = Number(arg('cpu', 4)), MBPS = Number(arg('mbps', 10));
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs before any page script: counts GL work, GPU texture bytes and main-thread time per frame.
function hook () {
    const S = window.__S = { done: false, draws: 0, tris: 0, tex: new Map(), texBytes: 0, texPeak: 0, frames: [], errors: [], firstPlay: 0 };
    for (const P of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
        if (!P) { continue; }
        const p = P.prototype, wrap = (n, f) => { const o = p[n]; if (o) { p[n] = function (...a) { f.call(this, a); return o.apply(this, a); }; } };
        wrap('drawArrays', (a) => { S.draws++; S.tris += a[2] / 3; }); wrap('drawElements', (a) => { S.draws++; S.tris += a[1] / 3; });
        wrap('drawArraysInstanced', (a) => { S.draws++; S.tris += a[2] * a[3] / 3; }); wrap('drawElementsInstanced', (a) => { S.draws++; S.tris += a[1] * a[4] / 3; });
        const bind = p.bindTexture, slots = new WeakMap();
        p.bindTexture = function (t, x) { slots.set(this, x); return bind.call(this, t, x); };
        const set = (gl, level, b) => { const t = slots.get(gl); if (!t) { return; } const m = S.tex.get(t) || {}; S.texBytes += b - (m[level] || 0); m[level] = b; S.tex.set(t, m); S.texPeak = Math.max(S.texPeak, S.texBytes); };
        wrap('texImage2D', function (a) { const w = a.length >= 8 ? a[3] : a[5] && a[5].width, h = a.length >= 8 ? a[4] : a[5] && a[5].height; set(this, a[1], (w || 0) * (h || 0) * 4); });
        wrap('texStorage2D', function (a) { let b = 0, w = a[3], h = a[4]; for (let i = 0; i < a[1]; i++) { b += w * h * 4; w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); } set(this, 's', b); });
        wrap('deleteTexture', (a) => { const m = S.tex.get(a[0]); if (m) { for (const k in m) { S.texBytes -= m[k]; } S.tex.delete(a[0]); } });
    }
    window.addEventListener('error', (e) => S.errors.push(String(e.message)));
    const raf = window.requestAnimationFrame.bind(window); let last = 0;
    window.requestAnimationFrame = (cb) => raf((t) => {
        const d0 = S.draws, t0 = S.tris, s = performance.now(); cb(t); const e = performance.now(), g = window.__GB;
        if (g && !S.done && g.state === 'play') { if (!S.firstPlay) { S.firstPlay = e; } S.frames.push([g.time || 0, last ? t - last : 0, e - s, S.draws - d0, S.tris - t0, g.live || 0]); }
        last = t;
    });
}
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))] || 0; };
const avg = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);

async function run (spec, n) { // spec: variant or variant-technique (technique switched off)
    const [variant, off] = spec.split('-');
    const server = await startServer(path.join(ROOT, variant, 'build/web-mobile'));
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-bench-')), port = 9300 + Math.floor(Math.random() * 600);
    const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=450,800', '--no-first-run', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info', '--disable-background-timer-throttling', 'about:blank'], { stdio: 'ignore' });
    const errors = [];
    try {
        const c = await connect((await waitForPageTarget(port)).webSocketDebuggerUrl);
        const ev = async (e) => { const r = await c.send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) { throw new Error(r.exceptionDetails.text); } return r.result.value; };
        c.on('Runtime.exceptionThrown', (p) => errors.push((p.exceptionDetails.exception || {}).description || p.exceptionDetails.text));
        c.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error' || p.type === 'warning') { errors.push(`${p.type}: ${p.args.map((a) => a.value || a.description).join(' ')}`.slice(0, 400)); } });
        let bytes = 0, requests = 0, playBytes = 0, playing = false;
        c.on('Network.loadingFinished', (p) => { bytes += p.encodedDataLength; requests++; if (!playing) { playBytes = bytes; } });
        for (const d of ['Page', 'Runtime', 'Network', 'Performance']) { await c.send(`${d}.enable`); }
        await c.send('Emulation.setDeviceMetricsOverride', { width: 450, height: 800, deviceScaleFactor: 1, mobile: true });
        await c.send('Emulation.setCPUThrottlingRate', { rate: CPU });
        await c.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: MBPS * 125000, uploadThroughput: 250000 });
        await c.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${hook})()` });
        await c.send('Page.navigate', { url: server.url + (off ? `?off=${off}` : '') });
        const shot = async (name) => { if (has('shots')) { const r = await c.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(ROOT, 'report', `${variant}-${name}.png`), Buffer.from(r.data, 'base64')); } };
        const until = async (e, ms, what) => { const t = Date.now(); while (!(await ev(e))) { if (Date.now() - t > ms) { throw new Error(`${variant}: timeout waiting for ${what}; ${errors.slice(0, 3).join(' | ')}`); } await sleep(150); } };
        await until('window.__GB && __GB.state==="error" || window.__S && __S.firstPlay', 90000, 'play'); playing = true;
        const mem = async () => { await c.send('HeapProfiler.collectGarbage'); return (await c.send('Performance.getMetrics')).metrics.find((m) => m.name === 'JSHeapUsedSize').value; };
        if (has('shots')) { await until('__GB.time>6', 90000, '6s'); await shot('play'); await until('__GB.time>10', 90000, '10s'); await shot('boss'); }
        await until(`__GB.time>=${UNTIL}||__GB.state==="over"`, 150000, `${UNTIL}s`);
        const tex = await ev('({now:__S.texBytes,peak:__S.texPeak,n:__S.tex.size})'), heap = await mem();
        const gpu = await ev('(()=>{const g=document.createElement("canvas").getContext("webgl");const e=g.getExtension("WEBGL_debug_renderer_info");return e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):"?"})()');
        const fr = (await ev('__S.frames')).filter((f) => f[1] > 0 && f[0] > 1);
        const big = await ev('[...__S.tex.values()].map(m=>Object.values(m).reduce((a,b)=>a+b,0)/1e6).sort((a,b)=>b-a).slice(0,6)');
        const out = { variant: spec, n, bigTex: big, loadMs: Math.round(await ev('__S.firstPlay')), loadMB: playBytes / 1e6, totalMB: bytes / 1e6, requests,
            fps: 1000 / avg(fr.map((f) => f[1])), p95ms: q(fr.map((f) => f[1]), 0.95), p99ms: q(fr.map((f) => f[1]), 0.99), maxMs: q(fr.map((f) => f[1]), 1), slow: fr.filter((f) => f[1] > 34).length / fr.length,
            cpuAvg: avg(fr.map((f) => f[2])), cpuP95: q(fr.map((f) => f[2]), 0.95), drawsAvg: avg(fr.map((f) => f[3])), drawsMax: q(fr.map((f) => f[3]), 1), trisMax: q(fr.map((f) => f[4]), 1), live: q(fr.map((f) => f[5]), 1),
            heapMB: heap / 1e6, texPeakMB: tex.peak / 1e6, texEndMB: tex.now / 1e6, score: await ev('__GB.score'), gpu };
        if (has('restart')) {
            out.leak = []; await ev('__S.done=true;__S.frames.length=0');
            for (let i = 0; i < Number(arg('replays', 3)); i++) { await ev('__GB.restart()'); await until('__GB.time<5', 5000, 'restart'); await until(`__GB.time>=${arg('replayto', 12)}`, 60000, 'replay'); await ev('__GB.restart()'); await sleep(400); out.leak.push({ heapMB: +((await mem()) / 1e6).toFixed(2), texMB: +(await ev('__S.texBytes') / 1e6).toFixed(2) }); }
            await until('__GB.state==="over"', 90000, 'end card'); await sleep(300); await shot('end');
        }
        out.errors = [...new Set([...errors, ...(await ev('__S.errors'))])];
        c.close();
        return out;
    } finally { chrome.kill(); await server.close(); await sleep(300); try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome may still hold the profile */ } }
}
(async () => {
    const rows = [], variants = arg('variants', 'heavy,opt').split(',');
    for (let n = 1; n <= Number(arg('runs', 3)); n++) { for (const v of n % 2 ? variants : [...variants].reverse()) { const r = await run(v, n); rows.push(r); console.log(JSON.stringify(r, (k, x) => (typeof x === 'number' ? +x.toFixed(2) : x))); } }
    fs.writeFileSync(path.join(ROOT, 'report', arg('out', 'bench.json')), JSON.stringify({ cpu: CPU, mbps: MBPS, until: UNTIL, rows }, null, 2));
})().catch((e) => { console.error(e.message); process.exit(1); });
