// devflow/core/errors.js
'use strict';

// §11.1 exit-code table: config / plugin-load / CLI errors exit 2, stage errors exit 1.
const CONFIG_CODES = new Set([
    'CFG_INVALID', 'CLI_USAGE', 'PLUGIN_LOAD_FAILED',
    'DUPLICATE_STAGE', 'DUPLICATE_CHECK', 'DUPLICATE_COMMAND'
]);

class DevflowError extends Error {
    constructor (code, message, { hint, cause, fatal = true } = {}) {
        super(message, cause ? { cause } : undefined);
        this.name = 'DevflowError';
        this.code = code;
        this.hint = hint;
        this.fatal = fatal;
    }
}

function exitCodeFor (err) {
    if (!(err instanceof DevflowError)) { return 1; }
    return CONFIG_CODES.has(err.code) ? 2 : 1;
}

module.exports = { DevflowError, exitCodeFor };
