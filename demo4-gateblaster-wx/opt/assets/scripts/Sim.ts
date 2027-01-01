// Pure simulation: no 'cc' import, so it runs in Node tests and is byte-identical in both builds.
export const KIND = { BULLET: 0, ENEMY: 1, GATE: 2, PARTICLE: 3 };
export const STEP = 1 / 60;
export const RUN_SECONDS = 24;
export const BOSS_PRELOAD_AT = 3;
export const BOSS_AT = 8;
export const BOSS_LEAVE_AT = 19;
export const BOSS_HP = 90;
export const MAX_TIER = 5;
export const FIELD_HALF = 3.25;
export const PLAYER_Z = 2.55;
const SPAWN_Z = -12;
const BOSS_LINE_Z = -11.4;
const BULLET_SPEED = 20;
const MAX_ENEMIES = 180;
const PARTICLES_PER_KILL = 14;

const TIERS = [
    { interval: 0.14, offsets: [0] },
    { interval: 0.13, offsets: [-0.3, 0.3] },
    { interval: 0.12, offsets: [-0.5, 0, 0.5] },
    { interval: 0.11, offsets: [-0.66, -0.22, 0.22, 0.66] },
    { interval: 0.1, offsets: [-0.78, -0.39, 0, 0.39, 0.78] },
];

export interface Ent {
    kind: number; skin: number; x: number; y: number; z: number;
    vx: number; vy: number; vz: number; spin: number; rot: number; scale: number;
    life: number; live: boolean; handle: any;
}

export interface SimView {
    spawn (e: Ent): void;
    move (e: Ent): void;
    kill (e: Ent): void;
    sound (name: string): void;
    boss (event: 'preload' | 'enter' | 'hit' | 'die' | 'leave'): void;
}

export class Sim {
    time = 0;
    score = 0;
    leaked = 0;
    tier = 1;
    playerX = 0;
    targetX = 0;
    autoPlay = true;
    bossHp = 0;
    over = false;
    ents: Ent[] = [];
    private seed = 1;
    private rng = 1;
    private fireIn = 0;
    private waveIn = 0.3;
    private gateIn = 1.2;
    private enemies = 0;
    private bossPhase = 0;

    constructor (private view: SimView, seed = 20260101) { this.seed = seed; this.rng = seed; }

    reset (): void {
        for (const e of this.ents) { if (e.live) { e.live = false; this.view.kill(e); } }
        if (this.bossPhase === 2) { this.view.boss('leave'); }
        this.ents.length = 0;
        this.time = 0; this.score = 0; this.leaked = 0; this.tier = 1;
        this.playerX = 0; this.targetX = 0; this.autoPlay = true; this.bossHp = 0; this.over = false;
        this.rng = this.seed; this.fireIn = 0; this.waveIn = 0.3; this.gateIn = 1.2;
        this.enemies = 0; this.bossPhase = 0;
    }

    count (kind: number): number {
        let n = 0;
        for (const e of this.ents) { if (e.live && e.kind === kind) { n++; } }
        return n;
    }

    private rnd (): number {
        this.rng = (Math.imul(this.rng, 1103515245) + 12345) & 0x7fffffff;
        return this.rng / 0x7fffffff;
    }

    private add (kind: number, skin: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, scale: number, life: number, spin: number): void {
        const e: Ent = { kind, skin, x, y, z, vx, vy, vz, spin, rot: 0, scale, life, live: true, handle: null };
        this.ents.push(e);
        if (kind === KIND.ENEMY) { this.enemies++; }
        this.view.spawn(e);
    }

    private remove (e: Ent): void {
        e.live = false;
        if (e.kind === KIND.ENEMY) { this.enemies--; }
        this.view.kill(e);
    }

    private burst (x: number, y: number, z: number, n: number): void {
        for (let i = 0; i < n; i++) {
            const a = this.rnd() * Math.PI * 2;
            const s = 1.5 + this.rnd() * 3.5;
            this.add(KIND.PARTICLE, 0, x, y, z, Math.cos(a) * s, 2 + this.rnd() * 4, Math.sin(a) * s, 0.6 + this.rnd() * 0.8, 0.5 + this.rnd() * 0.4, 400 + this.rnd() * 500);
        }
    }

    private steer (): void {
        let best = -Infinity;
        let target: number | null = null;
        for (const e of this.ents) {
            if (!e.live) { continue; }
            const want = this.tier < MAX_TIER ? KIND.GATE : KIND.ENEMY;
            if (e.kind === want && e.z < PLAYER_Z - 0.6 && e.z > best && (want === KIND.ENEMY || e.skin + 2 > this.tier)) { best = e.z; target = e.x; }
        }
        if (target !== null) { this.targetX = target; }
    }

    private stepBoss (): void {
        if (this.bossPhase === 0 && this.time >= BOSS_PRELOAD_AT) { this.bossPhase = 1; this.view.boss('preload'); }
        if (this.bossPhase === 1 && this.time >= BOSS_AT) { this.bossPhase = 2; this.bossHp = BOSS_HP; this.view.boss('enter'); this.view.sound('boom'); }
        if (this.bossPhase === 2 && this.bossHp <= 0) {
            this.bossPhase = 3; this.score += 500; this.view.boss('die'); this.view.sound('boom');
            this.burst(0, 1, SPAWN_Z + 1, 40);
        }
        if (this.bossPhase === 2 && this.time >= BOSS_LEAVE_AT) { this.bossPhase = 3; this.view.boss('leave'); }
    }

    step (): void {
        if (this.over) { return; }
        const d = STEP;
        this.time += d;
        this.stepBoss();

        if (this.autoPlay) { this.steer(); }
        const lim = FIELD_HALF - 0.55;
        this.targetX = Math.max(-lim, Math.min(lim, this.targetX));
        this.playerX += (this.targetX - this.playerX) * Math.min(1, d * 12);

        const cfg = TIERS[this.tier - 1];
        this.fireIn -= d;
        if (this.fireIn <= 0) {
            this.fireIn += cfg.interval;
            for (const o of cfg.offsets) { this.add(KIND.BULLET, 0, this.playerX + o, 0.56, PLAYER_Z - 1.1, 0, 0, -BULLET_SPEED, 1, 9, 0); }
            this.view.sound('shoot');
        }
        this.waveIn -= d;
        if (this.waveIn <= 0) {
            this.waveIn += Math.max(0.28, 0.5 - this.time * 0.02);
            for (let i = 0; i < 8 && this.enemies < MAX_ENEMIES; i++) {
                const x = -2.7 + i * 0.77 + (this.rnd() - 0.5) * 0.3;
                this.add(KIND.ENEMY, Math.floor(this.rnd() * 4), x, 0.4, SPAWN_Z - this.rnd() * 0.8, 0, 0, 1.7 + this.rnd() * 0.9, 1, 99, 0);
            }
        }
        this.gateIn -= d;
        if (this.gateIn <= 0) {
            this.gateIn += 3.2;
            if (this.tier < MAX_TIER) {
                const t = this.tier + 1;
                const left = this.rnd() > 0.5;
                this.add(KIND.GATE, t - 2, left ? -1.72 : 1.72, 0.72, SPAWN_Z, 0, 0, 3, 1, 99, 0);
            }
        }

        const list = this.ents;
        for (let i = 0; i < list.length; i++) {
            const e = list[i];
            if (!e.live) { continue; }
            if (e.kind === KIND.PARTICLE) { e.vy -= 14 * d; if (e.y < 0.08 && e.vy < 0) { e.vy *= -0.4; } }
            e.x += e.vx * d; e.y += e.vy * d; e.z += e.vz * d; e.rot += e.spin * d;
            e.life -= d;
            if (e.life <= 0) { this.remove(e); continue; }
            if (e.kind === KIND.BULLET && e.z < BOSS_LINE_Z) {
                if (this.bossPhase === 2) { this.bossHp--; this.view.boss('hit'); }
                this.remove(e); continue;
            }
            if (e.kind === KIND.ENEMY && e.z > PLAYER_Z + 1.6) { this.leaked++; this.remove(e); continue; }
            if (e.kind === KIND.GATE && Math.abs(e.z - PLAYER_Z) < 0.4 && Math.abs(e.x - this.playerX) < 1.3) {
                if (e.skin + 2 > this.tier) { this.tier = e.skin + 2; this.score += 50; this.view.sound('gate'); }
                this.remove(e); continue;
            }
            if (e.kind === KIND.GATE && e.z > PLAYER_Z + 1.6) { this.remove(e); continue; }
            this.view.move(e);
        }
        this.collide();

        let w = 0;
        for (let i = 0; i < list.length; i++) { if (list[i].live) { list[w++] = list[i]; } }
        list.length = w;
        if (this.time >= RUN_SECONDS) { this.over = true; }
    }

    private collide (): void {
        const list = this.ents;
        const n = list.length;
        for (let i = 0; i < n; i++) {
            const b = list[i];
            if (!b.live || b.kind !== KIND.BULLET) { continue; }
            for (let j = 0; j < n; j++) {
                const e = list[j];
                if (e.live && e.kind === KIND.ENEMY && Math.abs(b.x - e.x) < 0.45 && Math.abs(b.z - e.z) < 0.5) {
                    this.remove(b); this.remove(e);
                    this.score += 10;
                    this.view.sound('boom');
                    this.burst(e.x, e.y, e.z, PARTICLES_PER_KILL);
                    break;
                }
            }
        }
    }
}
