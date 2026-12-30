// devflow/core/dotenv.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function parseDotenv (text) {
    const out = {};
    for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) { continue; }
        const eq = line.indexOf('=');
        if (eq < 1) { continue; }
        const key = line.slice(0, eq).trim();
        let value = line.slice(eq + 1).trim();
        const quoted = (value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"));
        if (quoted && value.length >= 2) { value = value.slice(1, -1); }
        out[key] = value;
    }
    return out;
}

function loadDotenv (root) {
    const file = path.join(root, '.env');
    if (!fs.existsSync(file)) { return {}; }
    return parseDotenv(fs.readFileSync(file, 'utf8'));
}

module.exports = { parseDotenv, loadDotenv };
