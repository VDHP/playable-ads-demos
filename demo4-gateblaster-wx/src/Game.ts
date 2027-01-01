import { _decorator, Component, Node, Label, UITransform, Vec3, input, Input, EventTouch, view, ResolutionPolicy, director } from 'cc';
import { Sim, STEP, KIND, BOSS_HP } from './Sim';
import { uiNode, label, COLORS } from './Hud';
import { createBackend } from './Variant';
import { Backend } from './Backend';

const { ccclass } = _decorator;
const MAX_CATCH_UP = 4; // steps per frame: a slow frame slows the game instead of snowballing

@ccclass('Game')
export class Game extends Component {
    private backend!: Backend;
    private sim!: Sim;
    private canvas!: Node;
    private acc = 0;
    private ready = false;
    private ended = false;
    private probe: any = {};

    onLoad (): void {
        const f = view.getFrameSize();
        view.setDesignResolutionSize(720, 1280, f.width / f.height <= 720 / 1280 ? ResolutionPolicy.FIXED_WIDTH : ResolutionPolicy.FIXED_HEIGHT);
        this.canvas = director.getScene().getChildByName('Canvas');
        const board = uiNode('Board', this.canvas);
        board.addComponent(UITransform).setContentSize(720, 1280);
        const loading = label(board, 'LOADING 0%', 40, COLORS.soft, 0, 0, Label.CacheMode.NONE);
        this.probe = (globalThis as any).__GB = { state: 'loading', restart: () => this.restart() };

        this.backend = createBackend();
        this.sim = new Sim(this.backend);
        this.backend.load((p) => { loading.string = `LOADING ${Math.round(p * 100)}%`; }).then(() => {
            loading.node.destroy();
            this.backend.build(this.node, board);
            this.ready = true;
            this.probe.state = 'play';
        }).catch((e) => { this.probe.state = 'error'; console.error('[gb] load failed', e); loading.string = 'LOAD FAILED'; });
        input.on(Input.EventType.TOUCH_START, this.onTouch, this);
        input.on(Input.EventType.TOUCH_MOVE, this.onTouch, this);
    }

    onDestroy (): void {
        input.off(Input.EventType.TOUCH_START, this.onTouch, this);
        input.off(Input.EventType.TOUCH_MOVE, this.onTouch, this);
    }

    private onTouch (ev: EventTouch): void {
        if (!this.ready) { return; }
        const l = ev.getUILocation();
        const p = this.canvas.getComponent(UITransform).convertToNodeSpaceAR(new Vec3(l.x, l.y, 0));
        if (!this.ended) { this.sim.autoPlay = false; this.sim.targetX = (p.x / 360) * 3.25; return; }
        if (ev.type !== Input.EventType.TOUCH_START || Math.abs(p.x) > 215) { return; }
        if (Math.abs(p.y + 30) < 58) { this.cta(); } else if (Math.abs(p.y + 145) < 40) { this.restart(); }
    }

    private cta (): void {
        const w = globalThis as any;
        console.log('[playable] CTA clicked');
        try { if (w.mraid && w.mraid.open) { w.mraid.open('https://vdhp.github.io/playable-ads-demos/'); } } catch (e) { /* not in an ad container */ }
    }

    private restart (): void {
        this.sim.reset();
        this.acc = 0; this.ended = false;
        this.backend.endCard(false, 0);
        this.probe.state = 'play';
    }

    update (dt: number): void {
        if (!this.ready) { return; }
        const s = this.sim;
        this.acc = Math.min(this.acc + dt, STEP * MAX_CATCH_UP);
        while (this.acc >= STEP) { s.step(); this.acc -= STEP; }
        this.backend.frame(dt, s.playerX, s.score, s.tier, s.bossHp / BOSS_HP);
        this.probe.time = s.time; this.probe.score = s.score; this.probe.live = s.ents.length; this.probe.enemies = s.count(KIND.ENEMY);
        if (s.over && !this.ended) { this.ended = true; this.backend.endCard(true, s.score); this.probe.state = 'over'; }
    }
}
