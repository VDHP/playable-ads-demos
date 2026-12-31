import {
    _decorator,
    Component,
    Node,
    Color,
    Label,
    Layers,
    UITransform,
    Vec3,
    input,
    Input,
    EventTouch,
    EventKeyboard,
    KeyCode,
    view,
    ResolutionPolicy,
    Graphics,
    MeshRenderer,
    Material,
    primitives,
    utils,
    Camera,
    director,
} from 'cc';

const { ccclass } = _decorator;

const DESIGN_W = 720;
const DESIGN_H = 1280;

// 3D field, world units. Camera sits at (0, 13, 8) looking 50° down (see main.scene),
// so the visible floor spans roughly z in [-17, +3.9] and |x| <= 3.9 near the middle.
const FIELD_HALF = 3.25;
const PLAYER_Z = 2.55;
const SPAWN_Z = -10;
const DESPAWN_Z = 4.35;
const BULLET_SPEED = 30;
const PLAYER_SPEED = 7.5;
const MAX_TIER = 5;
const RUN_SECONDS = 24;
const LAYER_3D = Layers.Enum.DEFAULT;
const GATE_SPEED = 1.5;

const TIERS = [
    { interval: 0.17, offsets: [0] },
    { interval: 0.155, offsets: [-0.3, 0.3] },
    { interval: 0.14, offsets: [-0.5, 0, 0.5] },
    { interval: 0.125, offsets: [-0.66, -0.22, 0.22, 0.66] },
    { interval: 0.11, offsets: [-0.78, -0.39, 0, 0.39, 0.78] },
];

const C = {
    floor: new Color(30, 40, 78, 255),
    rail: new Color(58, 80, 140, 255),
    laneLine: new Color(52, 74, 132, 255),
    playerBody: new Color(46, 230, 168, 255),
    playerGun: new Color(255, 214, 110, 255),
    bullet: new Color(130, 236, 255, 255),
    enemyA: new Color(255, 77, 109, 255),
    enemyB: new Color(255, 138, 61, 255),
    gate2: new Color(46, 220, 120, 255),
    gate3: new Color(56, 160, 255, 255),
    gate4: new Color(176, 96, 255, 255),
    gate5: new Color(255, 196, 60, 255),
    white: new Color(255, 255, 255, 255),
    soft: new Color(255, 255, 255, 200),
    dim: new Color(4, 8, 20, 200),
    panel: new Color(20, 34, 74, 255),
    cta: new Color(46, 220, 120, 255),
    ctaText: new Color(4, 26, 14, 255),
    score: new Color(255, 255, 255, 255),
    shadow: new Color(0, 0, 0, 255),
};

function gateColor (tier: number): Color {
    if (tier >= 5) { return C.gate5; }
    if (tier === 4) { return C.gate4; }
    if (tier === 3) { return C.gate3; }
    return C.gate2;
}

function clamp (v: number, lo: number, hi: number): number {
    return v < lo ? lo : v > hi ? hi : v;
}

function makeUI (name: string, parent: Node, x = 0, y = 0): Node {
    const n = new Node(name);
    n.layer = Layers.Enum.UI_2D;
    n.setPosition(x, y, 0);
    n.parent = parent;
    return n;
}

function ensureUITransform (n: Node, w: number, h: number): UITransform {
    let ut = n.getComponent(UITransform);
    if (!ut) { ut = n.addComponent(UITransform); }
    ut.setContentSize(w, h);
    return ut;
}

function makeLabel (parent: Node, text: string, size: number, color: Color, x = 0, y = 0): Label {
    const n = makeUI('Label', parent, x, y);
    const l = n.addComponent(Label);
    l.string = text;
    l.fontSize = size;
    l.lineHeight = Math.round(size * 1.25);
    l.color = color;
    l.horizontalAlign = Label.HorizontalAlign.CENTER;
    l.verticalAlign = Label.VerticalAlign.CENTER;
    return l;
}

function fillRect (g: Graphics, x: number, y: number, w: number, h: number, color: Color): void {
    g.fillColor = color;
    g.rect(x, y, w, h);
    g.fill();
}

interface Bullet { node: Node; x: number; z: number; live: boolean; }
interface Enemy { node: Node; x: number; z: number; speed: number; live: boolean; }
interface Gate { node: Node; holder: Node; label: Label; tier: number; x: number; z: number; live: boolean; }

@ccclass('GateBlaster')
export class GateBlaster extends Component {
    private canvas!: Node;
    private cam3d!: Camera;
    private player!: Node;

    private scoreLabel!: Label;
    private tierLabel!: Label;
    private hintLabel!: Label;
    private gateLabelLayer!: Node;
    private endCard!: Node;
    private panel!: Node;
    private endScore!: Label;
    private ctaNode!: Node;
    private ctaLabel!: Label;
    private ctaRect = { cx: 0, cy: -60, w: 430, h: 116 };
    private retryRect = { cx: 0, cy: -158, w: 420, h: 78 };

    private meshes = new Map<string, any>();
    private unlit: Material | null = null;

    private state: 'play' | 'over' = 'play';
    private time = 0;
    private score = 0;
    private tier = 1;
    private playerX = 0;
    private targetX = 0;
    private keyDir = 0;
    private autoPlay = true;
    private fireIn = 0;
    private enemyIn = 0.8;
    private gateIn = 2.2;
    private rngState = 20260101;

    private bullets: Bullet[] = [];
    private enemies: Enemy[] = [];
    private gates: Gate[] = [];
    private bulletPool: Node[] = [];
    private enemyPool: Node[] = [];
    private gatePool: Node[] = [];
    private gateLabels: { holder: Node; label: Label }[] = [];

    onLoad (): void {
        const frame = view.getFrameSize();
        const tall = frame.width / frame.height <= DESIGN_W / DESIGN_H;
        view.setDesignResolutionSize(
            DESIGN_W, DESIGN_H,
            tall ? ResolutionPolicy.FIXED_WIDTH : ResolutionPolicy.FIXED_HEIGHT,
        );

        const scene = director.getScene();
        this.canvas = scene.getChildByName('Canvas');
        this.cam3d = scene.getChildByName('Main Camera').getComponent(Camera);

        this.buildWorld();
        this.buildHud();

        input.on(Input.EventType.TOUCH_START, this.onTouchStart, this);
        input.on(Input.EventType.TOUCH_MOVE, this.onTouchMove, this);
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.on(Input.EventType.KEY_UP, this.onKeyUp, this);
    }

    onDestroy (): void {
        input.off(Input.EventType.TOUCH_START, this.onTouchStart, this);
        input.off(Input.EventType.TOUCH_MOVE, this.onTouchMove, this);
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.off(Input.EventType.KEY_UP, this.onKeyUp, this);
    }

    private rnd (): number {
        this.rngState = (this.rngState * 1103515245 + 12345) & 0x7fffffff;
        return this.rngState / 0x7fffffff;
    }

    // ---------- 3D helpers ----------

    private meshFor (w: number, h: number, l: number, color: Color): any {
        const key = `${w}|${h}|${l}|${color.r},${color.g},${color.b}`;
        let m = this.meshes.get(key);
        if (!m) {
            const geo: any = primitives.box({ width: w, height: h, length: l });
            const normals: number[] = geo.normals || [];
            const verts = Math.floor((geo.positions ? geo.positions.length : 0) / 3);
            const colors: number[] = [];
            for (let i = 0; i < verts; i++) {
                const ny = normals[i * 3 + 1] || 0;
                const nz = normals[i * 3 + 2] || 0;
                let f = 0.72;
                if (ny > 0.5) { f = 1.0; }
                else if (ny < -0.5) { f = 0.42; }
                else if (nz > 0.5) { f = 0.86; }
                else if (nz < -0.5) { f = 0.62; }
                colors.push((color.r / 255) * f, (color.g / 255) * f, (color.b / 255) * f, 1);
            }
            geo.colors = colors;
            m = utils.MeshUtils.createMesh(geo);
            this.meshes.set(key, m);
        }
        return m;
    }

    // builtin-standard is stripped from this build (no material asset references it), so
    // shading comes from per-face vertex colors on a single builtin-unlit material.
    private unlitMat (): Material {
        if (!this.unlit) {
            const m = new Material();
            m.initialize({ effectName: 'builtin-unlit', defines: { USE_VERTEX_COLOR: true } });
            this.unlit = m;
        }
        return this.unlit;
    }

    private box (name: string, w: number, h: number, l: number, color: Color, parent: Node): Node {
        const n = new Node(name);
        n.layer = LAYER_3D;
        n.parent = parent;
        const mr = n.addComponent(MeshRenderer);
        mr.mesh = this.meshFor(w, h, l, color);
        mr.setSharedMaterial(this.unlitMat(), 0);
        return n;
    }

    private buildWorld (): void {
        const floor = this.box('Floor', FIELD_HALF * 2 + 1.6, 0.4, 26, C.floor, this.node);
        floor.setPosition(0, -0.2, -3.5);

        for (const side of [-1, 1]) {
            const rail = this.box('Rail', 0.45, 0.9, 26, C.rail, this.node);
            rail.setPosition(side * (FIELD_HALF + 0.55), 0.25, -3.5);
        }

        const centerLine = this.box('CenterLine', 0.1, 0.02, 22, C.laneLine, this.node);
        centerLine.setPosition(0, 0.02, -3.2);

        // Player: body + gun barrel pointing down -Z (up the screen)
        this.player = new Node('Player');
        this.player.layer = LAYER_3D;
        this.player.parent = this.node;
        const body = this.box('Body', 1.0, 0.5, 1.0, C.playerBody, this.player);
        body.setPosition(0, 0.36, 0);
        const gun = this.box('Gun', 0.24, 0.24, 1.1, C.playerGun, this.player);
        gun.setPosition(0, 0.56, -0.62);
        this.player.setPosition(0, 0, PLAYER_Z);
    }

    private buildHud (): void {
        const board = makeUI('Board', this.canvas);
        ensureUITransform(board, DESIGN_W, DESIGN_H);

        this.scoreLabel = makeLabel(board, 'SCORE 0', 46, C.score, 0, 545);
        this.tierLabel = makeLabel(board, 'GUN LV 1', 42, C.playerGun, 0, -575);
        this.hintLabel = makeLabel(board, 'DRAG TO MOVE', 34, C.soft, 0, -480);
        this.gateLabelLayer = makeUI('GateLabels', board);

        this.endCard = makeUI('EndCard', board);
        const dim = makeUI('Dim', this.endCard);
        fillRect(dim.addComponent(Graphics), -1000, -1200, 2000, 2400, C.dim);

        this.panel = makeUI('Panel', this.endCard, 0, 60);
        const pvg = this.panel.addComponent(Graphics);
        pvg.fillColor = C.panel;
        pvg.roundRect(-270, -270, 540, 540, 44);
        pvg.fill();

        makeLabel(this.panel, 'GAME OVER', 62, C.white, 0, 168);
        this.endScore = makeLabel(this.panel, 'SCORE 0', 56, C.white, 0, 62);

        this.ctaNode = makeUI('CTA', this.panel, 0, -60);
        const cg = this.ctaNode.addComponent(Graphics);
        cg.fillColor = C.cta;
        cg.roundRect(-215, -58, 430, 116, 58);
        cg.fill();
        ensureUITransform(this.ctaNode, 430, 116);
        this.ctaLabel = makeLabel(this.ctaNode, 'PLAY NOW', 50, C.ctaText, 0, 2);

        const retry = makeUI('Retry', this.panel, 0, -158);
        ensureUITransform(retry, 420, 60);
        makeLabel(retry, 'tap here to play again', 30, C.soft, 0, 0);

        this.endCard.active = false;
    }

    // ---------- pools ----------

    private acquire (pool: Node[], make: () => Node): Node {
        for (const n of pool) {
            if (!n.active) { n.active = true; return n; }
        }
        const n = make();
        n.active = true;
        pool.push(n);
        return n;
    }

    private spawnBullet (x: number): void {
        const node = this.acquire(this.bulletPool, () => {
            const n = this.box('Bullet', 0.16, 0.16, 0.8, C.bullet, this.node);
            n.active = false;
            return n;
        });
        node.setPosition(x, 0.56, PLAYER_Z - 1.1);
        this.bullets.push({ node, x, z: PLAYER_Z - 1.1, live: true });
    }

    private spawnEnemy (): void {
        const x = (this.rnd() * 2 - 1) * (FIELD_HALF - 0.7);
        const node = this.acquire(this.enemyPool, () => {
            const n = this.box('Enemy', 0.82, 0.82, 0.82, C.enemyA, this.node);
            const eye = this.box('Eye', 0.3, 0.16, 0.1, C.shadow, n);
            eye.setPosition(0, 0.12, 0.44);
            n.active = false;
            return n;
        });
        node.getComponent(MeshRenderer).mesh = this.meshFor(0.82, 0.82, 0.82, this.rnd() > 0.5 ? C.enemyA : C.enemyB);
        node.setPosition(x, 0.44, SPAWN_Z);
        const speed = 1.5 + this.rnd() * 0.7 + Math.min(0.9, this.time * 0.03);
        this.enemies.push({ node, x, z: SPAWN_Z, speed, live: true });
    }

    private acquireGateLabel (): { holder: Node; label: Label } {
        for (const g of this.gateLabels) {
            if (!g.holder.active) { g.holder.active = true; return g; }
        }
        const holder = makeUI('GateLabel', this.gateLabelLayer, 0, 0);
        const label = makeLabel(holder, 'LV 2', 44, C.white, 0, 0);
        const entry = { holder, label };
        this.gateLabels.push(entry);
        return entry;
    }

    private spawnGate (x: number, tier: number): void {
        const node = this.acquire(this.gatePool, () => {
            const n = this.box('Gate', 2.4, 1.35, 0.18, C.gate2, this.node);
            n.active = false;
            return n;
        });
        node.getComponent(MeshRenderer).mesh = this.meshFor(2.4, 1.35, 0.18, gateColor(tier));
        node.setPosition(x, 0.72, SPAWN_Z);

        const ui = this.acquireGateLabel();
        ui.label.string = `LV ${tier}`;
        this.gates.push({ node, holder: ui.holder, label: ui.label, tier, x, z: SPAWN_Z, live: true });
    }

    private spawnGatePair (): void {
        if (this.tier >= MAX_TIER) { return; }
        // Two options on this wave, both better than the current tier.
        const a = Math.min(MAX_TIER, this.tier + 1 + Math.floor(this.rnd() * 2));
        const b = Math.min(MAX_TIER, this.tier + 1 + Math.floor(this.rnd() * 2));
        const ordered = this.rnd() > 0.5 ? [a, b] : [b, a];
        this.spawnGate(-1.72, ordered[0]);
        this.spawnGate(1.72, ordered[1]);
    }

    // ---------- input ----------

    private onTouchStart (ev: EventTouch): void {
        if (this.state === 'over') {
            const p = this.touchToBoard(ev);
            if (this.inRect(p, this.ctaRect)) { this.onCta(); }
            else if (this.inRect(p, this.retryRect)) { this.onRetry(); }
            return;
        }
        this.steerTo(ev);
    }

    private onTouchMove (ev: EventTouch): void {
        if (this.state === 'play') { this.steerTo(ev); }
    }

    private steerTo (ev: EventTouch): void {
        this.autoPlay = false;
        const loc = ev.getUILocation();
        const ut = this.canvas.getComponent(UITransform);
        if (!ut) { return; }
        const p = ut.convertToNodeSpaceAR(new Vec3(loc.x, loc.y, 0));
        this.targetX = clamp((p.x / (DESIGN_W / 2)) * FIELD_HALF, -FIELD_HALF + 0.55, FIELD_HALF - 0.55);
    }

    private touchToBoard (ev: EventTouch): { x: number; y: number } {
        const loc = ev.getUILocation();
        const ut = this.canvas.getComponent(UITransform);
        if (!ut) { return { x: 0, y: 0 }; }
        const p = ut.convertToNodeSpaceAR(new Vec3(loc.x, loc.y, 0));
        return { x: p.x, y: p.y };
    }

    private inRect (p: { x: number; y: number }, r: { cx: number; cy: number; w: number; h: number }): boolean {
        return Math.abs(p.x - r.cx) <= r.w / 2 && Math.abs(p.y - r.cy) <= r.h / 2;
    }

    private onKeyDown (ev: EventKeyboard): void {
        if (ev.keyCode === KeyCode.ARROW_LEFT || ev.keyCode === KeyCode.KEY_A) { this.keyDir = -1; this.autoPlay = false; }
        if (ev.keyCode === KeyCode.ARROW_RIGHT || ev.keyCode === KeyCode.KEY_D) { this.keyDir = 1; this.autoPlay = false; }
    }

    private onKeyUp (ev: EventKeyboard): void {
        if (
            ev.keyCode === KeyCode.ARROW_LEFT || ev.keyCode === KeyCode.KEY_A ||
            ev.keyCode === KeyCode.ARROW_RIGHT || ev.keyCode === KeyCode.KEY_D
        ) {
            this.keyDir = 0;
        }
    }

    private onCta (): void {
        const w = window as any;
        try { if (w.FbPlayableAd && w.FbPlayableAd.onCTAClick) { w.FbPlayableAd.onCTAClick(); } } catch (e) { }
        try { if (w.mraid && w.mraid.open) { w.mraid.open('https://vdhp.github.io/playable-ads-demos/demos/gate-blaster/'); } } catch (e) { }
        console.log('[playable] CTA clicked');
        this.ctaLabel.string = 'OPENING STORE...';
        this.scheduleOnce(() => { if (this.ctaLabel) { this.ctaLabel.string = 'PLAY NOW'; } }, 1.4);
    }

    private onRetry (): void {
        for (const b of this.bullets) { b.live = false; b.node.active = false; }
        for (const e of this.enemies) { e.live = false; e.node.active = false; }
        for (const g of this.gates) { g.live = false; g.node.active = false; g.holder.active = false; }
        this.bullets.length = 0;
        this.enemies.length = 0;
        this.gates.length = 0;
        this.endCard.active = false;
        this.state = 'play';
        this.time = 0;
        this.score = 0;
        this.tier = 1;
        this.playerX = 0;
        this.targetX = 0;
        this.fireIn = 0;
        this.enemyIn = 0.8;
        this.gateIn = 2.2;
        this.hintLabel.node.active = true;
        this.autoPlay = true;
        this.scoreLabel.string = 'SCORE 0';
        this.tierLabel.string = 'GUN LV 1';
    }

    private gameOver (): void {
        if (this.state === 'over') { return; }
        this.state = 'over';
        this.endScore.string = `SCORE ${this.score}`;
        this.endCard.active = true;
        this.panel.setScale(0.6, 0.6, 1);
    }

    // Attract mode: until the player touches the screen the ship aims itself — upgrade
    // gates first (while an upgrade is still possible), otherwise the closest enemy.
    private autoSteer (): void {
        let target: number | null = null;
        let bestZ = -Infinity;
        if (this.tier < MAX_TIER) {
            for (const g of this.gates) {
                if (!g.live || g.tier <= this.tier) { continue; }
                if (g.z > bestZ) { bestZ = g.z; target = g.x; }
            }
        }
        if (target === null) {
            for (const e of this.enemies) {
                if (!e.live) { continue; }
                if (e.z > bestZ) { bestZ = e.z; target = e.x; }
            }
        }
        if (target !== null) { this.targetX = target; }
    }

    // ---------- gate labels follow their 3D panel ----------

    private projectToUI (world: Vec3, out: Vec3): boolean {
        const cam: any = this.cam3d as any;
        if (cam && cam.convertToUINode) {
            cam.convertToUINode(world, this.canvas, out);
            return true;
        }
        if (cam && cam.worldToScreen) {
            cam.worldToScreen(world, out);
            const vs = view.getVisibleSize();
            out.x = (out.x / vs.width - 0.5) * DESIGN_W;
            out.y = (out.y / vs.height - 0.5) * DESIGN_H;
            return true;
        }
        return false;
    }

    private syncGateLabels (): void {
        const wp = new Vec3();
        const out = new Vec3();
        for (const g of this.gates) {
            if (!g.live) { continue; }
            wp.set(g.x, 1.85, g.z);
            if (!this.projectToUI(wp, out)) { continue; }
            g.holder.setPosition(clamp(out.x, -300, 300), clamp(out.y, -520, 560), 0);
        }
    }

    // ---------- main loop ----------

    update (dt: number): void {
        const d = Math.min(dt, 0.05);
        if (this.state !== 'play') {
            // keep the panel pop-in snappy while the end card is up
            if (this.panel.scale.x < 1) {
                const s = Math.min(1, this.panel.scale.x + d * 4);
                this.panel.setScale(s, s, 1);
            }
            return;
        }
        this.time += d;
        if (this.hintLabel.node.active && this.time > 2.6) { this.hintLabel.node.active = false; }

        // --- player ---
        if (this.keyDir !== 0) {
            this.targetX = clamp(this.targetX + this.keyDir * PLAYER_SPEED * d, -FIELD_HALF + 0.55, FIELD_HALF - 0.55);
        }
        if (this.autoPlay) { this.autoSteer(); }
        this.playerX += (this.targetX - this.playerX) * Math.min(1, d * 14);
        this.player.setPosition(this.playerX, 0, PLAYER_Z);

        // --- fire ---
        const tierCfg = TIERS[this.tier - 1];
        this.fireIn -= d;
        while (this.fireIn <= 0) {
            for (const off of tierCfg.offsets) { this.spawnBullet(this.playerX + off); }
            this.fireIn += tierCfg.interval;
        }

        // --- bullets ---
        for (const b of this.bullets) {
            if (!b.live) { continue; }
            b.z -= BULLET_SPEED * d;
            if (b.z < SPAWN_Z - 1.5) {
                b.live = false;
                b.node.active = false;
                continue;
            }
            b.node.setPosition(b.x, 0.56, b.z);
        }

        // --- enemies ---
        this.enemyIn -= d;
        if (this.enemyIn <= 0) {
            this.spawnEnemy();
            this.enemyIn = Math.max(0.42, 0.95 - this.time * 0.02);
        }
        for (const e of this.enemies) {
            if (!e.live) { continue; }
            e.z += e.speed * d;
            e.node.setPosition(e.x, 0.44, e.z);
            if (e.z > PLAYER_Z - 0.55) { this.gameOver(); return; }
        }

        // --- gates ---
        this.gateIn -= d;
        if (this.gateIn <= 0) {
            this.spawnGatePair();
            this.gateIn = 5.4;
        }
        for (const g of this.gates) {
            if (!g.live) { continue; }
            g.z += GATE_SPEED * d;
            g.node.setPosition(g.x, 0.72, g.z);
            if (g.z > DESPAWN_Z) {
                g.live = false;
                g.node.active = false;
                g.holder.active = false;
            }
        }

        // --- collisions: bullets vs enemies / gates ---
        for (const b of this.bullets) {
            if (!b.live) { continue; }
            for (const e of this.enemies) {
                if (!e.live) { continue; }
                if (Math.abs(b.x - e.x) < 0.55 && Math.abs(b.z - e.z) < 0.6) {
                    e.live = false;
                    e.node.active = false;
                    b.live = false;
                    b.node.active = false;
                    this.score += 10;
                    this.scoreLabel.string = `SCORE ${this.score}`;
                    break;
                }
            }
            if (!b.live) { continue; }
            for (const g of this.gates) {
                if (!g.live) { continue; }
                if (Math.abs(b.x - g.x) < 1.25 && Math.abs(b.z - g.z) < 0.55) {
                    g.live = false;
                    g.node.active = false;
                    g.holder.active = false;
                    b.live = false;
                    b.node.active = false;
                    if (g.tier > this.tier) {
                        this.tier = g.tier;
                        this.tierLabel.string = `GUN LV ${this.tier}`;
                        this.tierLabel.node.setScale(1.35, 1.35, 1);
                    }
                    this.score += g.tier * 5;
                    this.scoreLabel.string = `SCORE ${this.score}`;
                    break;
                }
            }
        }

        // compact dead entries so the loops above stay cheap
        if (this.bullets.length > 90) { this.bullets = this.bullets.filter((b) => b.live); }
        if (this.enemies.length > 48) { this.enemies = this.enemies.filter((e) => e.live); }
        if (this.gates.length > 16) { this.gates = this.gates.filter((g) => g.live); }

        this.syncGateLabels();
        const ts = this.tierLabel.node.scale.x;
        if (ts > 1) { this.tierLabel.node.setScale(Math.max(1, ts - d * 2), Math.max(1, ts - d * 2), 1); }

        // playable ads end: cap the run so it never turns into an endless demo
        if (this.time > RUN_SECONDS) { this.gameOver(); }
    }
}
