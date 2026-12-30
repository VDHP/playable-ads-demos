// devflow/core/loader.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DevflowError } = require('./errors');

// §5.2: path-form entries load directly; bare names resolve to devflow/plugins/<name>/index.js
function resolvePluginPath (entry, root) {
    const isPathLike = entry.startsWith('./') || entry.startsWith('../') || path.isAbsolute(entry);
    return isPathLike ? path.resolve(root, entry) : path.join(root, 'devflow', 'plugins', entry, 'index.js');
}

function loadPlugins (cfg, registry, api) {
    const loaded = [];
    for (const entry of cfg.plugins) {
        const file = resolvePluginPath(entry, cfg.root);
        if (!fs.existsSync(file)) {
            throw new DevflowError('PLUGIN_LOAD_FAILED', `Không tìm thấy plugin "${entry}" tại ${file}`, {
                hint: 'Entry dạng tên phải có file devflow/plugins/<name>/index.js; entry dạng đường dẫn phải bắt đầu bằng ./ hoặc ../.'
            });
        }
        let mod;
        try {
            mod = require(file);
        } catch (e) {
            throw new DevflowError('PLUGIN_LOAD_FAILED', `require plugin thất bại: ${file}`, { hint: e.message, cause: e });
        }
        if (!mod || typeof mod.name !== 'string' || typeof mod.register !== 'function') {
            throw new DevflowError('PLUGIN_LOAD_FAILED', `Plugin ${file} không export { name, register }`);
        }
        // §5.2 rule 4: bare-name entry must match the declared plugin name; path entries load regardless
        const isPathLike = entry.startsWith('./') || entry.startsWith('../') || path.isAbsolute(entry);
        if (!isPathLike && mod.name !== entry) {
            throw new DevflowError('PLUGIN_LOAD_FAILED', `Plugin "${entry}" khai báo name="${mod.name}" (phải trùng entry)`);
        }
        if (loaded.includes(mod.name)) {
            throw new DevflowError('PLUGIN_LOAD_FAILED', `Plugin trùng tên "${mod.name}" trong config.plugins`);
        }
        mod.register(registry, api);
        loaded.push(mod.name);
    }
    return loaded;
}

module.exports = { loadPlugins, resolvePluginPath };
