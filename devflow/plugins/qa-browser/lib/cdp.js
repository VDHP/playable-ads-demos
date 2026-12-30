// devflow/plugins/qa-browser/lib/cdp.js — page-target CDP over Node 24 global WebSocket (§9.2 steps 4–6)
'use strict';

async function fetchJson (url) {
    const res = await fetch(url);
    if (!res.ok) { throw new Error(`GET ${url} -> ${res.status}`); }
    return res.json();
}

function connect (wsUrl) {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(wsUrl);
        let nextId = 1;
        const pending = new Map();
        const listeners = new Map();
        let opened = false;

        ws.addEventListener('message', (ev) => {
            let msg;
            try { msg = JSON.parse(ev.data); } catch { return; }
            if (msg.id && pending.has(msg.id)) {
                const { resolve: done, reject: fail } = pending.get(msg.id);
                pending.delete(msg.id);
                if (msg.error) { fail(new Error(msg.error.message || 'CDP error')); } else { done(msg.result); }
                return;
            }
            if (msg.method && listeners.has(msg.method)) {
                for (const fn of listeners.get(msg.method)) { fn(msg.params || {}); }
            }
        });
        ws.addEventListener('error', () => { if (!opened) { reject(new Error(`WebSocket tới ${wsUrl} lỗi`)); } });
        ws.addEventListener('close', () => {
            if (!opened) { reject(new Error(`WebSocket tới ${wsUrl} đóng trước khi mở`)); }
            for (const entry of pending.values()) { entry.reject(new Error('CDP socket đã đóng')); }
            pending.clear();
        });
        ws.addEventListener('open', () => {
            opened = true;
            resolve({
                send (method, params = {}) {
                    const id = nextId++;
                    return new Promise((done, fail) => {
                        pending.set(id, { resolve: done, reject: fail });
                        try { ws.send(JSON.stringify({ id, method, params })); }
                        catch (e) { pending.delete(id); fail(e); }
                    });
                },
                on (method, fn) {
                    if (!listeners.has(method)) { listeners.set(method, []); }
                    listeners.get(method).push(fn);
                },
                close () { try { ws.close(); } catch { /* already closed */ } }
            });
        });
    });
}

// §9.2 step 5: ALWAYS the page target from /json/list, never the browser-level /json/version socket.
async function waitForPageTarget (port, { timeoutMs = 15000 } = {}) {
    const deadline = Date.now() + timeoutMs;
    let lastError = null;
    while (Date.now() < deadline) {
        try {
            const list = await fetchJson(`http://127.0.0.1:${port}/json/list`);
            const page = list.find((entry) => entry.type === 'page' && entry.webSocketDebuggerUrl);
            if (page) { return page; }
        } catch (e) { lastError = e; }
        await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`Không tìm thấy page target qua /json/list: ${lastError ? lastError.message : 'timeout'}`);
}

module.exports = { connect, waitForPageTarget, fetchJson };
