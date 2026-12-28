import {
    _decorator,
    Component,
    Node,
    Graphics,
    Color,
    Label,
    Layers,
    UITransform,
    Vec3,
    input,
    Input,
    EventTouch,
    view,
    ResolutionPolicy,
} from 'cc';

const { ccclass } = _decorator;

const DESIGN_W = 720;
const DESIGN_H = 1280;
const GROUND_Y = -430; // top of ground
const PLAYER_X = -190;
const PLAYER_SIZE = 62;
const GRAVITY = -3600;
const JUMP_V = 1330;
const BASE_SPEED = 470;
const SPEED_MAX = 900;

const C = {
    skyTop: new Color(9, 16, 40, 255),
    skyMid: new Color(17, 32, 74, 255),
    skyLow: new Color(28, 52, 110, 255),
    star: new Color(255, 255, 255, 110),
    groundTop: new Color(55, 214, 122, 255),
    groundBody: new Color(19, 92, 62, 255),
    shadow: new Color(0, 0, 0, 70),
    player: new Color(46, 230, 168, 255),
    playerEye: new Color(6, 22, 30, 255),
    spike: new Color(255, 77, 109, 255),
    block: new Color(255, 138, 61, 255),
    coin: new Color(255, 209, 102, 255),
    coinIn: new Color(255, 246, 194, 255),
    white: new Color(255, 255, 255, 255),
    soft: new Color(255, 255, 255, 200),
    dim: new Color(4, 8, 20, 200),
    panel: new Color(20, 34, 74, 255),
    cta: new Color(46, 220, 120, 255),
    ctaText: new Color(4, 26, 14, 255),
};

function makeNode (name: string, parent: Node, x = 0, y = 0): Node {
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
    const n = makeNode('Label', parent, x, y);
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

interface Obstacle { node: Node; w: number; h: number; }

@ccclass('JumpDash')
export class JumpDash extends Component {
    private board!: Node;
    private player!: Node;
    private shadow!: Node;
    private scoreLabel!: Label;
    private hintLabel!: Label;
    private endCard!: Node;
    private panel!: Node;
    private endScore!: Label;
    private endBest!: Label;
    private ctaLabel!: Label;
    private ctaNode!: Node;
    private ctaRect = { cx: 0, cy: -70, w: 430, h: 116 };
    private retryRect = { cx: 0, cy: -158, w: 420, h: 78 };

    private state: 'ready' | 'play' | 'over' = 'ready';
    private py = 0;
    private vy = 0;
    private jumpsLeft = 2;
    private speed = BASE_SPEED;
    private time = 0;
    private score = 0;
    private best = 0;
    private dist = 0;
    private overAt = 0;
    private spawnIn = 1.0;
    private coinIn = 1.6;
    private obstacles: Obstacle[] = [];
    private coins: Node[] = [];
    private rngState = 1337;

    onLoad (): void {
        // FIXED_WIDTH only fits when the screen is at least as tall as the 720x1280 stage
        const frame = view.getFrameSize();
        const tall = frame.width / frame.height <= DESIGN_W / DESIGN_H;
        view.setDesignResolutionSize(
            DESIGN_W, DESIGN_H,
            tall ? ResolutionPolicy.FIXED_WIDTH : ResolutionPolicy.FIXED_HEIGHT,
        );
        this.buildWorld();
        input.on(Input.EventType.TOUCH_START, this.onTouch, this);
    }

    onDestroy (): void {
        input.off(Input.EventType.TOUCH_START, this.onTouch, this);
    }

    private rnd (): number {
        this.rngState = (this.rngState * 1103515245 + 12345) & 0x7fffffff;
        return this.rngState / 0x7fffffff;
    }

    private buildWorld (): void {
        this.board = makeNode('Board', this.node);
        ensureUITransform(this.board, DESIGN_W, DESIGN_H);

        const sky = makeNode('Sky', this.board);
        const sg = sky.addComponent(Graphics);
        fillRect(sg, -1000, 180, 2000, 1000, C.skyTop);
        fillRect(sg, -1000, -160, 2000, 340, C.skyMid);
        fillRect(sg, -1000, -1200, 2000, 1040, C.skyLow);

        const stars = makeNode('Stars', this.board);
        const stg = stars.addComponent(Graphics);
        stg.fillColor = C.star;
        for (let i = 0; i < 70; i++) {
            const x = -900 + this.rnd() * 1800;
            const y = 40 + this.rnd() * 720;
            stg.circle(x, y, 1.5 + this.rnd() * 2.5);
        }
        stg.fill();

        const groundBody = makeNode('GroundBody', this.board, 0, GROUND_Y);
        fillRect(groundBody.addComponent(Graphics), -1000, -800, 2000, 800, C.groundBody);
        const groundTop = makeNode('GroundTop', this.board, 0, GROUND_Y);
        fillRect(groundTop.addComponent(Graphics), -1000, -4, 2000, 16, C.groundTop);

        this.shadow = makeNode('Shadow', this.board, PLAYER_X, GROUND_Y - 6);
        const shg = this.shadow.addComponent(Graphics);
        shg.fillColor = C.shadow;
        shg.ellipse(0, 0, 34, 9);
        shg.fill();

        this.player = makeNode('Player', this.board, PLAYER_X, GROUND_Y + PLAYER_SIZE / 2);
        const pg = this.player.addComponent(Graphics);
        pg.fillColor = C.player;
        pg.roundRect(-PLAYER_SIZE / 2, -PLAYER_SIZE / 2, PLAYER_SIZE, PLAYER_SIZE, 16);
        pg.fill();
        pg.fillColor = C.playerEye;
        pg.circle(9, 8, 5.5);
        pg.circle(23, 8, 5.5);
        pg.fill();

        this.scoreLabel = makeLabel(this.board, '0', 76, C.white, 0, 540);
        this.hintLabel = makeLabel(this.board, 'TAP TO JUMP', 46, C.soft, 0, -230);

        this.buildEndCard();
    }

    private buildEndCard (): void {
        this.endCard = makeNode('EndCard', this.board);
        const dim = makeNode('Dim', this.endCard);
        fillRect(dim.addComponent(Graphics), -1000, -1200, 2000, 2400, C.dim);

        this.panel = makeNode('Panel', this.endCard, 0, 60);
        const pvg = this.panel.addComponent(Graphics);
        pvg.fillColor = C.panel;
        pvg.roundRect(-270, -270, 540, 540, 44);
        pvg.fill();

        makeLabel(this.panel, 'GAME OVER', 62, C.white, 0, 168);
        this.endScore = makeLabel(this.panel, 'SCORE 0', 56, C.white, 0, 62);
        this.endBest = makeLabel(this.panel, 'BEST 0', 36, C.coin, 0, -2);

        this.ctaNode = makeNode('CTA', this.panel, 0, -130);
        const cg = this.ctaNode.addComponent(Graphics);
        cg.fillColor = C.cta;
        cg.roundRect(-215, -58, 430, 116, 58);
        cg.fill();
        ensureUITransform(this.ctaNode, 430, 116);
        this.ctaLabel = makeLabel(this.ctaNode, 'PLAY NOW', 50, C.ctaText, 0, 2);

        const retry = makeNode('Retry', this.panel, 0, -218);
        ensureUITransform(retry, 420, 60);
        makeLabel(retry, 'tap here to play again', 30, C.soft, 0, 0);

        this.endCard.active = false;
    }

    private start (): void {
        this.state = 'play';
        this.hintLabel.node.active = false;
        this.jumpsLeft = 2;
        this.jump();
    }

    private jump (): void {
        if (this.jumpsLeft <= 0) { return; }
        this.vy = this.jumpsLeft === 2 ? JUMP_V : JUMP_V * 0.8;
        this.jumpsLeft -= 1;
    }

    private onTouch (ev: EventTouch): void {
        if (this.state === 'ready') {
            this.start();
        } else if (this.state === 'play') {
            this.jump();
        } else if (this.state === 'over') {
            // manual hit-test: node touch listeners don't fire in this engine build
            const p = this.touchToBoard(ev);
            if (this.inRect(p, this.ctaRect)) {
                this.onCta();
            } else if (this.inRect(p, this.retryRect)) {
                this.onRetry();
            }
        }
    }

    private touchToBoard (ev: EventTouch): { x: number; y: number } {
        const loc = ev.getUILocation();
        const ut = this.board.getComponent(UITransform);
        if (!ut) { return { x: 0, y: 0 }; }
        const p = ut.convertToNodeSpaceAR(new Vec3(loc.x, loc.y, 0));
        return { x: p.x, y: p.y };
    }

    private inRect (p: { x: number; y: number }, r: { cx: number; cy: number; w: number; h: number }): boolean {
        return Math.abs(p.x - r.cx) <= r.w / 2 && Math.abs(p.y - r.cy) <= r.h / 2;
    }

    private onCta (): void {
        const w = window as any;
        try { if (w.FbPlayableAd && w.FbPlayableAd.onCTAClick) { w.FbPlayableAd.onCTAClick(); } } catch (e) { }
        try { if (w.mraid && w.mraid.open) { w.mraid.open('https://example.com'); } } catch (e) { }
        console.log('[playable] CTA clicked');
        this.ctaLabel.string = 'OPENING STORE...';
        this.scheduleOnce(() => { if (this.ctaLabel) { this.ctaLabel.string = 'PLAY NOW'; } }, 1.4);
    }

    private onRetry (): void {
        this.clearRun();
        this.state = 'ready';
        this.endCard.active = false;
        this.hintLabel.node.active = true;
        this.score = 0;
        this.dist = 0;
        this.speed = BASE_SPEED;
        this.py = 0;
        this.vy = 0;
        this.jumpsLeft = 2;
        this.spawnIn = 1.0;
        this.coinIn = 1.6;
        this.rngState = 1337;
        this.scoreLabel.string = '0';
        this.player.setPosition(PLAYER_X, GROUND_Y + PLAYER_SIZE / 2, 0);
        this.player.angle = 0;
    }

    private clearRun (): void {
        for (const o of this.obstacles) { o.node.destroy(); }
        this.obstacles.length = 0;
        for (const c of this.coins) { c.destroy(); }
        this.coins.length = 0;
    }

    private gameOver (): void {
        this.state = 'over';
        this.overAt = this.time;
        if (this.score > this.best) { this.best = this.score; }
        this.endScore.string = `SCORE ${this.score}`;
        this.endBest.string = `BEST ${this.best}`;
        this.endCard.active = true;
        this.panel.setScale(0.6, 0.6, 1);
    }

    private spawnObstacle (): void {
        const isSpike = this.rnd() < 0.62;
        const h = isSpike ? 74 + this.rnd() * 26 : 58 + this.rnd() * 30;
        const w = isSpike ? 56 + this.rnd() * 14 : 54 + this.rnd() * 18;
        const node = makeNode('Obstacle', this.board, 430, GROUND_Y);
        const g = node.addComponent(Graphics);
        if (isSpike) {
            g.fillColor = C.spike;
            g.moveTo(-w / 2, 0);
            g.lineTo(w / 2, 0);
            g.lineTo(0, h);
            g.close();
            g.fill();
        } else {
            g.fillColor = C.block;
            g.roundRect(-w / 2, 0, w, h, 12);
            g.fill();
        }
        this.obstacles.push({ node, w, h });
    }

    private spawnCoin (): void {
        const y = GROUND_Y + 110 + this.rnd() * 150;
        const node = makeNode('Coin', this.board, 430, y);
        const g = node.addComponent(Graphics);
        g.fillColor = C.coin;
        g.circle(0, 0, 21);
        g.fill();
        g.fillColor = C.coinIn;
        g.circle(0, 0, 10);
        g.fill();
        this.coins.push(node);
    }

    update (dt: number): void {
        const d = Math.min(dt, 0.05);
        this.time += d;

        if (this.state === 'ready') {
            const bob = Math.sin(this.time * 3) * 8;
            this.player.setPosition(PLAYER_X, GROUND_Y + PLAYER_SIZE / 2 + bob, 0);
            this.hintLabel.node.setScale(1 + Math.sin(this.time * 5) * 0.05, 1 + Math.sin(this.time * 5) * 0.05, 1);
            return;
        }

        if (this.state === 'over') {
            const t = Math.min(1, (this.time - this.overAt) / 0.28);
            const s = 0.6 + 0.4 * (1 - Math.pow(1 - t, 3));
            this.panel.setScale(s, s, 1);
            const pulse = 1 + Math.sin(this.time * 6) * 0.04;
            this.ctaNode.setScale(pulse, pulse, 1);
            return;
        }

        this.speed = Math.min(SPEED_MAX, BASE_SPEED + this.score * 5);
        this.dist += this.speed * d;
        const newScore = Math.floor(this.dist / 40);
        if (newScore !== this.score) {
            this.score = newScore;
            this.scoreLabel.string = `${this.score}`;
        }

        this.py += this.vy * d;
        this.vy += GRAVITY * d;
        if (this.py <= 0) {
            this.py = 0;
            this.vy = 0;
            this.jumpsLeft = 2;
        }
        this.player.setPosition(PLAYER_X, GROUND_Y + PLAYER_SIZE / 2 + this.py, 0);
        this.player.angle = Math.max(-20, Math.min(20, this.vy / 55));
        const sh = Math.max(0.25, 1 - this.py / 400);
        this.shadow.setScale(sh, sh, 1);

        this.spawnIn -= d;
        if (this.spawnIn <= 0) {
            this.spawnObstacle();
            this.spawnIn = (330 + this.rnd() * 210) / this.speed;
        }
        this.coinIn -= d;
        if (this.coinIn <= 0) {
            this.spawnCoin();
            this.coinIn = (0.9 + this.rnd() * 1.4);
        }

        const halfP = 22;
        const pBottom = GROUND_Y + this.py;
        const pTop = pBottom + PLAYER_SIZE;
        for (let i = this.obstacles.length - 1; i >= 0; i--) {
            const o = this.obstacles[i];
            const nx = o.node.position.x - this.speed * d;
            o.node.setPosition(nx, GROUND_Y, 0);
            if (nx < -470) {
                o.node.destroy();
                this.obstacles.splice(i, 1);
                continue;
            }
            const overlapX = Math.abs(nx - PLAYER_X) < (o.w / 2 + halfP);
            const overlapY = pBottom < GROUND_Y + o.h - 6 && pTop > GROUND_Y + 2;
            if (overlapX && overlapY) {
                this.gameOver();
                return;
            }
        }

        for (let i = this.coins.length - 1; i >= 0; i--) {
            const c = this.coins[i];
            const nx = c.position.x - this.speed * d;
            c.setPosition(nx, c.position.y, 0);
            if (nx < -470) {
                c.destroy();
                this.coins.splice(i, 1);
                continue;
            }
            const dx = nx - PLAYER_X;
            const dy = c.position.y - (pBottom + PLAYER_SIZE / 2);
            if (dx * dx + dy * dy < 44 * 44) {
                c.destroy();
                this.coins.splice(i, 1);
                this.dist += 320;
            }
        }
    }
}
