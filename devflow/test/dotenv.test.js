// devflow/test/dotenv.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseDotenv, loadDotenv } = require('../core/dotenv');

test('parseDotenv: ignores blanks/comments, strips quotes, keeps "=" in values', () => {
    const out = parseDotenv([
        '# comment',
        '',
        'TELEGRAM_BOT_TOKEN=abc123',
        'TELEGRAM_CHAT_ID = "-1001234"',
        "URL='https://x.test/a=b'",
        'GARBAGE'
    ].join('\n'));
    assert.deepEqual(out, {
        TELEGRAM_BOT_TOKEN: 'abc123',
        TELEGRAM_CHAT_ID: '-1001234',
        URL: 'https://x.test/a=b'
    });
});

test('loadDotenv: returns {} when .env is absent, parses it when present', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-dotenv-'));
    assert.deepEqual(loadDotenv(dir), {});
    fs.writeFileSync(path.join(dir, '.env'), 'A=1\n');
    assert.deepEqual(loadDotenv(dir), { A: '1' });
});
