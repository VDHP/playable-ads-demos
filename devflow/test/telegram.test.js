// devflow/test/telegram.test.js — global fetch is stubbed, no network
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const plugin = require('../plugins/telegram');
const { createRegistry } = require('../core/registry');

const CFG = { telegram: { envToken: 'TELEGRAM_BOT_TOKEN', envChat: 'TELEGRAM_CHAT_ID' } };

function ctxWith (env, results = {}) {
    return {
        root: process.cwd(),
        targetName: 'jump-dash',
        target: {
            title: 'Jump Dash', notify: { label: 'Jump Dash', url: 'https://vdhp.github.io/playable-ads-demos/demos/jump-dash/' }
        },
        cfg: CFG,
        env,
        results,
        log: { info () {}, step () {}, warn () {}, error () {}, verbose () {} },
        paths: { tmpDir: path.join(process.cwd(), '.devflow', 'tmp') }
    };
}

function registryWithTelegram () {
    const registry = createRegistry();
    plugin.register(registry);
    return registry;
}

function stubFetch (impl) {
    const calls = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
        calls.push({ url, body: init && init.body ? JSON.parse(init.body) : null });
        return impl(url, init, calls.length);
    };
    return { calls, restore: () => { globalThis.fetch = original; } };
}

test('notify: missing credentials -> skipped, no fetch call, pipeline stays green', async () => {
    const stub = stubFetch(() => { throw new Error('must not be called'); });
    try {
        const res = await registryWithTelegram().getStage('notify').run(ctxWith({}));
        assert.deepEqual(res, { sent: false, skipped: true });
        assert.equal(stub.calls.length, 0);
    } finally { stub.restore(); }
});

test('notify: success sends version, sizes, qa summary and link to the configured chat', async () => {
    const stub = stubFetch(() => ({ ok: true, json: async () => ({ ok: true, result: { message_id: 1 } }) }));
    try {
        const ctx = ctxWith(
            { TELEGRAM_BOT_TOKEN: 'T', TELEGRAM_CHAT_ID: '-100123' },
            {
                version: { version: '1.0.1', tag: 'jump-dash-v1.0.1', bytes: { single: 1884574, zip: 472070 } },
                qa: { http: { frames: 61, loadMs: 1200 }, file: { frames: 33, loadMs: 900 } },
                release: { commit: 'abc1234', pushed: true }
            }
        );
        const res = await registryWithTelegram().getStage('notify').run(ctx);
        assert.deepEqual(res, { sent: true });
        assert.equal(stub.calls.length, 1);
        assert.match(stub.calls[0].url, /api\.telegram\.org\/botT\/sendMessage$/);
        const text = stub.calls[0].body.text;
        assert.equal(stub.calls[0].body.chat_id, '-100123');
        assert.match(text, /v1\.0\.1/);
        assert.match(text, /KB single/);
        assert.match(text, /http 61f/);
        assert.match(text, /https:\/\/vdhp\.github\.io\/playable-ads-demos\/demos\/jump-dash\//);
    } finally { stub.restore(); }
});

test('notify: HTTP/API failure raises NOTIFY_FAILED with fatal:false (exit code stays 0)', async () => {
    const stub = stubFetch(() => ({ ok: false, json: async () => ({ ok: false, description: 'Unauthorized' }) }));
    try {
        await assert.rejects(
            () => registryWithTelegram().getStage('notify').run(ctxWith({ TELEGRAM_BOT_TOKEN: 'T', TELEGRAM_CHAT_ID: '1' })),
            (e) => e.code === 'NOTIFY_FAILED' && e.fatal === false
        );
    } finally { stub.restore(); }
});

test('onError hook: sends a red message with code + hint, and swallows its own failures', async () => {
    const stub = stubFetch(() => ({ ok: true, json: async () => ({ ok: true, result: {} }) }));
    try {
        const hooks = registryWithTelegram().listHooks();
        assert.equal(hooks.length, 1);
        const err = Object.assign(new Error('QA thất bại'), { code: 'QA_FAILED', hint: 'xem screenshot' });
        await hooks[0](err, ctxWith({ TELEGRAM_BOT_TOKEN: 'T', TELEGRAM_CHAT_ID: '1' }), { stage: 'qa' });
        assert.equal(stub.calls.length, 1);
        assert.match(stub.calls[0].body.text, /qa/);
        assert.match(stub.calls[0].body.text, /QA_FAILED/);
        assert.match(stub.calls[0].body.text, /xem screenshot/);
    } finally { stub.restore(); }

    const failing = stubFetch(() => { throw new Error('network down'); });
    try {
        const hooks = registryWithTelegram().listHooks();
        const err = Object.assign(new Error('x'), { code: 'QA_FAILED' });
        await hooks[0](err, ctxWith({ TELEGRAM_BOT_TOKEN: 'T', TELEGRAM_CHAT_ID: '1' }), { stage: 'qa' });
    } finally { failing.restore(); }        // no throw = pass
});

test('telegram-env check is severity warn, so CI doctor stays green without secrets', async () => {
    const registry = registryWithTelegram();
    const check = registry.listChecks().find((c) => c.name === 'telegram-env');
    assert.equal(check.severity, 'warn');
    const bad = await check.detect(ctxWith({}));
    assert.equal(bad.ok, false);
    const good = await check.detect(ctxWith({ TELEGRAM_BOT_TOKEN: 'T', TELEGRAM_CHAT_ID: '1' }));
    assert.equal(good.ok, true);
});
