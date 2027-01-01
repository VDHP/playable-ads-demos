'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Sim, KIND, RUN_SECONDS } = require('../src/Sim.ts');

function run (seed, steps = Infinity) {
    const log = { spawn: 0, kill: 0, boss: [], peak: 0 };
    const live = new Set();
    const sim = new Sim({
        spawn (e) { log.spawn++; live.add(e); },
        move (e) { assert.ok(live.has(e), 'move on dead entity'); },
        kill (e) { assert.ok(live.delete(e), 'double kill'); log.kill++; },
        sound () {},
        boss (ev) { if (ev !== 'hit') { log.boss.push(ev); } },
    }, seed);
    for (let i = 0; i < steps && !sim.over; i++) { sim.step(); log.peak = Math.max(log.peak, live.size); }
    return { sim, log, live };
}

test('same seed gives the same run', () => {
    const a = run(7), b = run(7);
    assert.deepStrictEqual([a.sim.score, a.log], [b.sim.score, b.log]);
});
test('run ends, load is heavy, boss enters and ends once', () => {
    const { sim, log } = run(20260101);
    console.log({ score: sim.score, tier: sim.tier, leaked: sim.leaked, ...log });
    assert.ok(Math.abs(sim.time - RUN_SECONDS) < 0.1);
    assert.ok(log.peak > 250);
    assert.strictEqual(log.boss.length, 3);
    assert.deepStrictEqual(log.boss.slice(0, 2), ['preload', 'enter']);
});
test('reset kills every live entity, also mid-boss', () => {
    const { sim, log, live } = run(3, 600);
    assert.ok(sim.count(KIND.ENEMY) > 0);
    sim.reset();
    assert.strictEqual(live.size, 0);
    assert.strictEqual(log.spawn, log.kill);
    assert.strictEqual(log.boss.at(-1), 'leave');
});
