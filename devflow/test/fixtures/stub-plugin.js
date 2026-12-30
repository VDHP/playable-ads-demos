// devflow/test/fixtures/stub-plugin.js — minimal plugin used by core tests and by P1 acceptance (§17)
'use strict';

module.exports = {
    name: 'stub',
    register (registry) {
        registry.stage({ name: 'echo', title: 'Echo', async run (ctx) { return { target: ctx.targetName }; } });
        registry.check({ name: 'stub-check', severity: 'warn', hint: 'luôn ok', detect: () => ({ ok: true, detail: 'stub' }) });
    }
};
