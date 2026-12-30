// devflow/plugins/cocos-playable/lib/splash.js — idempotent splash removal (§7)
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function patchSplash (buildDir) {
    const file = path.join(buildDir, 'src', 'settings.json');
    if (!fs.existsSync(file)) { return { patched: false, reason: 'no src/settings.json' }; }
    let json;
    try { json = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (e) { return { patched: false, reason: `unparsable settings.json: ${e.message}` }; }
    if (!json.splashScreen) { return { patched: false, reason: 'no splashScreen block' }; }
    if (json.splashScreen.totalTime === 0) { return { patched: false, reason: 'already 0' }; }
    json.splashScreen.totalTime = 0;
    fs.writeFileSync(file, JSON.stringify(json));
    return { patched: true };
}

module.exports = { patchSplash };
