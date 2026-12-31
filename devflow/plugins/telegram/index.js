// devflow/plugins/telegram/index.js — stage notify, onError hook, command notify, check telegram-env (§7, §12)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DevflowError } = require('../../core/errors');

function creds (ctx) {
    const cfg = (ctx.cfg && ctx.cfg.telegram) || { envToken: 'TELEGRAM_BOT_TOKEN', envChat: 'TELEGRAM_CHAT_ID' };
    const env = ctx.env || {};
    return { token: env[cfg.envToken] || '', chat: env[cfg.envChat] || '', names: cfg };
}

async function callTelegram (token, method, payload) {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload || {})
    });
    const json = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));
    if (!json.ok) { throw new Error(json.description || `HTTP ${res.status}`); }
    return json.result;
}

function renderSuccess (ctx) {
    const version = ctx.results.version || {};
    const qa = ctx.results.qa || {};
    const release = ctx.results.release || {};
    const bytes = version.bytes
        ? `${Math.round(version.bytes.single / 1024)} KB single / ${Math.round(version.bytes.zip / 1024)} KB zip`
        : 'n/a';
    const qaLine = qa.http
        ? `qa: http ${qa.http.frames}f/${qa.http.loadMs}ms${qa.file ? `, file ${qa.file.frames}f` : ''}`
        : 'qa: (bỏ qua)';
    const lines = [
        `✅ ${(ctx.target.notify && ctx.target.notify.label) || ctx.targetName} — v${version.version || '?'} (${release.tag || version.tag || 'no tag'})`,
        `bytes: ${bytes}`,
        qaLine,
        `commit: ${release.commit || '-'}${release.pushed ? ' (pushed)' : ' (local only)'}`
    ];
    if (ctx.target.notify && ctx.target.notify.url) { lines.push(ctx.target.notify.url); }
    return lines.join('\n');
}

function renderError (err, ctx, info) {
    const lines = [
        `❌ ${ctx.target.title || ctx.targetName} — stage ${(info && info.stage) || '?'} thất bại`,
        `${err.code || 'STAGE_FAILED'}: ${err.message}`
    ];
    if (err.hint) { lines.push(`hint: ${err.hint}`); }
    return lines.join('\n');
}

async function stageNotify (ctx) {
    const { token, chat } = creds(ctx);
    if (!token || !chat) {
        ctx.log.warn('notify skipped: thiếu TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID — chạy `node devflow/cli.js notify --setup`');
        return { sent: false, skipped: true };
    }
    try {
        await callTelegram(token, 'sendMessage', { chat_id: chat, text: renderSuccess(ctx), disable_web_page_preview: true });
        return { sent: true };
    } catch (e) {
        throw new DevflowError('NOTIFY_FAILED', `Telegram sendMessage lỗi: ${e.message}`, {
            hint: 'Kiểm tra token/chat_id. Lỗi notify không làm pipeline đỏ (fatal:false).',
            fatal: false
        });
    }
}

function onErrorHookFactory () {
    return async function onError (err, ctx, info) {
        const { token, chat } = creds(ctx);
        if (!token || !chat) { return; }
        try {
            await callTelegram(token, 'sendMessage', { chat_id: chat, text: renderError(err, ctx, info), disable_web_page_preview: true });
        } catch (e) {
            ctx.log.warn(`không gửi được tin đỏ: ${e.message}`);
        }
    };
}

async function commandNotify (argv, api) {
    const { cfg, env, streams } = api;
    const cfgTg = cfg.telegram || { envToken: 'TELEGRAM_BOT_TOKEN', envChat: 'TELEGRAM_CHAT_ID' };
    streams.stdout.write('Tạo bot: nhắn @BotFather trong Telegram → /newbot → copy token.\n');
    const token = env[cfgTg.envToken] || '';
    if (!token) {
        streams.stdout.write(`Thiếu ${cfgTg.envToken}. Thêm 2 dòng này vào .env (hoặc GitHub Secrets):\n`);
        streams.stdout.write(`  ${cfgTg.envToken}=<token>\n  ${cfgTg.envChat}=<chat_id>\n`);
        return 1;
    }
    const me = await fetch(`https://api.telegram.org/bot${token}/getMe`).then((r) => r.json()).catch((e) => ({ ok: false, description: e.message }));
    if (!me.ok) {
        streams.stdout.write(`getMe thất bại: ${me.description || 'unknown'}\n`);
        return 1;
    }
    streams.stdout.write(`Bot: @${me.result.username}\nHãy nhắn 1 tin bất kỳ cho bot (chờ tối đa 60 s)…\n`);
    const deadline = Date.now() + 60000;
    let chatId = null;
    while (Date.now() < deadline && chatId === null) {
        const upd = await fetch(`https://api.telegram.org/bot${token}/getUpdates`).then((r) => r.json()).catch(() => ({ ok: false }));
        if (upd.ok && Array.isArray(upd.result)) {
            for (const item of upd.result) {
                const chat = item.message && item.message.chat;
                if (chat && chat.id !== undefined) { chatId = String(chat.id); break; }
            }
        }
        if (chatId === null) { await new Promise((r) => setTimeout(r, 2000)); }
    }
    if (chatId === null) {
        streams.stdout.write('Hết 60 s mà chưa nhận tin nào — chạy lại lệnh này sau khi nhắn cho bot.\n');
        return 1;
    }
    streams.stdout.write(`\n${cfgTg.envChat}=${chatId}\n`);
    streams.stdout.write(Number(chatId) < 0 ? '(chat_id âm = group — đúng rồi.)\n' : '(chat_id dương = chat riêng.)\n');
    if (api.flags && api.flags.write) {
        const file = path.join(cfg.root, '.env');
        const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
        const additions = [];
        if (!new RegExp(`^${cfgTg.envToken}=`, 'm').test(existing)) { additions.push(`${cfgTg.envToken}=${token}`); }
        if (!new RegExp(`^${cfgTg.envChat}=`, 'm').test(existing)) { additions.push(`${cfgTg.envChat}=${chatId}`); }
        if (additions.length > 0) {
            fs.appendFileSync(file, `${existing && !existing.endsWith('\n') ? '\n' : ''}${additions.join('\n')}\n`);
        }
        streams.stdout.write(`Đã ghi vào ${file}\n`);
    }
    return 0;
}

function checkTelegramEnv (ctx) {
    const { token, chat } = creds(ctx);
    return { ok: Boolean(token && chat), detail: token && chat ? 'có token + chat_id' : 'thiếu token hoặc chat_id' };
}

module.exports = {
    name: 'telegram',
    register (registry) {
        registry.stage({ name: 'notify', title: 'Gửi Telegram', run: stageNotify });
        registry.hook('onError', onErrorHookFactory());
        registry.command({ name: 'notify', run: commandNotify });
        registry.check({ name: 'telegram-env', severity: 'warn', hint: 'Chạy `node devflow/cli.js notify --setup`.', detect: checkTelegramEnv });
    }
};
