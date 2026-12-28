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
const ROUND_TIME = 20;
const START_LIVES = 3;

const C = {
    bgTop: new Color(24, 12, 58, 255),
    bgMid: new Color(38, 20, 82, 255),
    bgLow: new Color(56, 28, 108, 255),
    bubble: new Color(46, 226, 154, 255),
    bubbleHi: new Color(190, 255, 228, 255),
    gold: new Color(255, 205, 74, 255),
    goldHi: new Color(255, 245, 200, 255),
    bomb: new Color(232, 58, 88, 255),
    bombHi: new Color(255, 160, 176, 255),
    white: new Color(255, 255, 255, 255),
    soft: new Color(255, 255, 255, 190),
    bar: new Color(120, 230, 255, 255),
    barBack: new Color(255, 255, 255, 40),
    life: new Color(255, 88, 128, 255),
    lifeOff: new Color(255, 255, 255, 45),
    flash: new Color(255, 70, 96, 90),
    dim: new Color(6, 4, 22, 205),
    panel: new Color(34, 20, 74, 255),
    cta: new Color(255, 205, 74, 255),
    ctaText: new Color(38, 20, 6, 255),
    hit: new Color(255, 255, 255, 120),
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

type BubbleKind = 'green' | 'gold' | 'bomb';

interface Bubble {
    node: Node;
    x: number;
    y: number;
    vy: number;
    r: number;
    kind: BubbleKind;
    wobble: number;
}

interface Pop { node: Node; t: number; r: number; }

@ccclass('BubblePop')
export class BubblePop extends Component {
    private board!: Node;
    private uiRoot: UITransform | null = null;
    private scoreLabel!: Label;
    private timeLabel!: Label;
    private comboLabel!: Label;
    private barFill!: Node;
    private lifeNodes: Node[] = [];
    private endCard!: Node;
    private panel!: Node;
    private endScore!: Label;
    private endSub!: Label;
    private ctaNode!: Node;
    private ctaLabel!: Label;
    private flash!: Graphics;
    private ctaRect = { cx: 0, cy: -70, w: 430, h: 116 };
    private retryRect = { cx: 0, cy: -158, w: 420, h: 78 };

    private state: 'ready' | 'play' | 'over' = 'ready';
    private bubbles: Bubble[] = [];
    private pops: Pop[] = [];
    private time = 0;
    private timeLeft = ROUND_TIME;
    private score = 0;
    private best = 0;
    private lives = START_LIVES;
    private combo = 0;
    private comboTimer = 0;
    private spawnIn = 0.6;
    private flashT = 0;
    private overAt = 0;
    private rngState = 20260101;
    private hintLabel!: Label;

    onLoad (): void {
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
        this.uiRoot = this.board.getComponent(UITransform);

        const bg = makeNode('Bg', this.board);
        const bgG = bg.addComponent(Graphics);
        fillRect(bgG, -1000, 120, 2000, 1100, C.bgTop);
        fillRect(bgG, -1000, -220, 2000, 360, C.bgMid);
        fillRect(bgG, -1000, -1200, 2000, 1000, C.bgLow);

        this.scoreLabel = makeLabel(this.board, '0', 78, C.white, 0, 545);

        const barBack = makeNode('BarBack', this.board, 0, 452);
        fillRect(barBack.addComponent(Graphics), -280, -9, 560, 18, C.barBack);
        const barWrap = makeNode('BarWrap', this.board, -280, 452);
        this.barFill = makeNode('BarFill', barWrap, 0, 0);
        fillRect(this.barFill.addComponent(Graphics), 0, -9, 560, 18, C.bar);

        this.timeLabel = makeLabel(this.board, `${ROUND_TIME}s`, 40, C.soft, 0, 400);

        for (let i = 0; i < START_LIVES; i++) {
            const n = makeNode('Life', this.board, -290 + i * 56, 380);
            const g = n.addComponent(Graphics);
            g.fillColor = C.life;
            g.circle(0, 0, 17);
            g.fill();
            this.lifeNodes.push(n);
        }

        this.comboLabel = makeLabel(this.board, '', 62, C.gold, 0, 120);
        this.hintLabel = makeLabel(this.board, 'TAP THE GREEN BUBBLES\nAVOID THE RED ONES', 40, C.soft, 0, -80);
        this.hintLabel.lineHeight = 56;

        this.flash = makeNode('Flash', this.board).addComponent(Graphics);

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

        makeLabel(this.panel, "TIME'S UP", 58, C.white, 0, 170);
        this.endScore = makeLabel(this.panel, 'SCORE 0', 58, C.white, 0, 66);
        this.endSub = makeLabel(this.panel, 'BEST 0', 36, C.gold, 0, 0);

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
        this.timeLeft = ROUND_TIME;
        this.lives = START_LIVES;
        this.score = 0;
        this.combo = 0;
        this.comboTimer = 0;
        this.spawnIn = 0.35;
        this.refreshHud();
    }

    private refreshHud (): void {
        this.scoreLabel.string = `${this.score}`;
        this.timeLabel.string = `${Math.ceil(this.timeLeft)}s`;
        const ratio = Math.max(0, Math.min(1, this.timeLeft / ROUND_TIME));
        this.barFill.setScale(ratio, 1, 1);
        for (let i = 0; i < this.lifeNodes.length; i++) {
            const g = this.lifeNodes[i].getComponent(Graphics)!;
            g.clear();
            g.fillColor = i < this.lives ? C.life : C.lifeOff;
            g.circle(0, 0, 17);
            g.fill();
        }
    }

    private onTouch (ev: EventTouch): void {
        if (this.state === 'ready') {
            this.start();
            return;
        }
        if (!this.uiRoot) { return; }
        const loc = ev.getUILocation();
        const p = this.uiRoot.convertToNodeSpaceAR(new Vec3(loc.x, loc.y, 0));
        if (this.state === 'over') {
            // manual hit-test: node touch listeners don't fire in this engine build
            if (this.inRect(p, this.ctaRect)) {
                this.onCta();
            } else if (this.inRect(p, this.retryRect)) {
                this.onRetry();
            }
            return;
        }
        this.tryPop(p.x, p.y);
    }

    private inRect (p: { x: number; y: number }, r: { cx: number; cy: number; w: number; h: number }): boolean {
        return Math.abs(p.x - r.cx) <= r.w / 2 && Math.abs(p.y - r.cy) <= r.h / 2;
    }

    private tryPop (px: number, py: number): void {
        for (let i = this.bubbles.length - 1; i >= 0; i--) {
            const b = this.bubbles[i];
            const dx = b.x - px;
            const dy = b.y - py;
            if (dx * dx + dy * dy <= (b.r + 14) * (b.r + 14)) {
                this.popBubble(i);
                return;
            }
        }
    }

    private popBubble (index: number): void {
        const b = this.bubbles[index];
        this.bubbles.splice(index, 1);
        this.spawnPop(b.x, b.y, b.r, b.kind);

        if (b.kind === 'bomb') {
            this.lives -= 1;
            this.combo = 0;
            this.flashT = 0.18;
            this.comboLabel.string = '';
            b.node.destroy();
            this.refreshHud();
            if (this.lives <= 0) { this.gameOver('OUT OF LIVES'); }
            return;
        }

        this.combo += 1;
        this.comboTimer = 1.3;
        const base = b.kind === 'gold' ? 50 : 10;
        this.score += base * Math.max(1, Math.min(5, this.combo));
        if (this.combo >= 3) {
            this.comboLabel.string = `x${Math.min(5, this.combo)} COMBO`;
        }
        b.node.destroy();
        this.refreshHud();
    }

    private spawnPop (x: number, y: number, r: number, kind: BubbleKind): void {
        const node = makeNode('Pop', this.board, x, y);
        const g = node.addComponent(Graphics);
        g.strokeColor = kind === 'bomb' ? C.bombHi : (kind === 'gold' ? C.goldHi : C.bubbleHi);
        g.lineWidth = 7;
        g.circle(0, 0, r * 0.85);
        g.stroke();
        this.pops.push({ node, t: 0, r });
    }

    private gameOver (title: string): void {
        this.state = 'over';
        this.overAt = this.time;
        if (this.score > this.best) { this.best = this.score; }
        this.endScore.string = `SCORE ${this.score}`;
        this.endSub.string = `BEST ${this.best}`;
        this.endCard.active = true;
        this.panel.setScale(0.6, 0.6, 1);
        console.log(`[playable] round over (${title}) score=${this.score}`);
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
        for (const b of this.bubbles) { b.node.destroy(); }
        this.bubbles.length = 0;
        for (const p of this.pops) { p.node.destroy(); }
        this.pops.length = 0;
        this.endCard.active = false;
        this.hintLabel.node.active = true;
        this.comboLabel.string = '';
        this.state = 'ready';
        this.score = 0;
        this.timeLeft = ROUND_TIME;
        this.lives = START_LIVES;
        this.combo = 0;
        this.rngState = 20260101;
        this.flashT = 0;
        this.flash.clear();
        this.refreshHud();
    }

    private spawnBubble (): void {
        const roll = this.rnd();
        const kind: BubbleKind = roll < 0.16 ? 'bomb' : (roll < 0.30 ? 'gold' : 'green');
        const r = kind === 'bomb' ? 44 + this.rnd() * 8 : 44 + this.rnd() * 16;
        const halfW = Math.max(240, view.getVisibleSize().width / 2 - 72);
        const x = -halfW + this.rnd() * halfW * 2;
        const node = makeNode('Bubble', this.board, x, -720);
        const g = node.addComponent(Graphics);
        const base = kind === 'bomb' ? C.bomb : (kind === 'gold' ? C.gold : C.bubble);
        const hi = kind === 'bomb' ? C.bombHi : (kind === 'gold' ? C.goldHi : C.bubbleHi);
        g.fillColor = base;
        g.circle(0, 0, r);
        g.fill();
        g.fillColor = hi;
        g.circle(-r * 0.32, r * 0.34, r * 0.24);
        g.fill();
        if (kind === 'bomb') {
            g.strokeColor = C.bombHi;
            g.lineWidth = 5;
            g.moveTo(-r * 0.36, -r * 0.36);
            g.lineTo(r * 0.36, r * 0.36);
            g.moveTo(r * 0.36, -r * 0.36);
            g.lineTo(-r * 0.36, r * 0.36);
            g.stroke();
        }
        this.bubbles.push({
            node,
            x,
            y: -720,
            vy: 190 + this.rnd() * 130,
            r,
            kind,
            wobble: this.rnd() * Math.PI * 2,
        });
    }

    update (dt: number): void {
        const d = Math.min(dt, 0.05);
        this.time += d;

        for (let i = this.pops.length - 1; i >= 0; i--) {
            const p = this.pops[i];
            p.t += d;
            const k = p.t / 0.28;
            if (k >= 1) {
                p.node.destroy();
                this.pops.splice(i, 1);
                continue;
            }
            const s = 0.8 + k * 1.1;
            p.node.setScale(s, s, 1);
        }

        if (this.state === 'ready') {
            const pulse = 1 + Math.sin(this.time * 4) * 0.04;
            this.hintLabel.node.setScale(pulse, pulse, 1);
            return;
        }

        if (this.state === 'over') {
            const t = Math.min(1, (this.time - this.overAt) / 0.28);
            const s = 0.6 + 0.4 * (1 - Math.pow(1 - t, 3));
            this.panel.setScale(s, s, 1);
            const pulse = 1 + Math.sin(this.time * 6) * 0.045;
            this.ctaNode.setScale(pulse, pulse, 1);
            this.driftBubbles(d);
            return;
        }

        this.timeLeft -= d;
        if (this.timeLeft <= 0) {
            this.timeLeft = 0;
            this.refreshHud();
            this.gameOver("TIME'S UP");
            return;
        }

        if (this.comboTimer > 0) {
            this.comboTimer -= d;
            if (this.comboTimer <= 0) {
                this.combo = 0;
                this.comboLabel.string = '';
            }
        }

        if (this.flashT > 0) {
            this.flashT -= d;
            this.flash.clear();
            if (this.flashT > 0) {
                fillRect(this.flash, -560, -860, 1120, 1720, C.flash);
            }
        }

        this.spawnIn -= d;
        if (this.spawnIn <= 0) {
            this.spawnBubble();
            const progress = 1 - this.timeLeft / ROUND_TIME;
            this.spawnIn = 0.62 - progress * 0.26;
        }

        this.driftBubbles(d);
        this.refreshHud();
    }

    private driftBubbles (d: number): void {
        for (let i = this.bubbles.length - 1; i >= 0; i--) {
            const b = this.bubbles[i];
            b.y += b.vy * d;
            b.wobble += d * 2.4;
            const x = b.x + Math.sin(b.wobble) * 26;
            b.node.setPosition(x, b.y, 0);
            if (b.y - b.r > 700) {
                b.node.destroy();
                this.bubbles.splice(i, 1);
            }
        }
    }
}
