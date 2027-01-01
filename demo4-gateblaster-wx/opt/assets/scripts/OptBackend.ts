import { assetManager, AssetManager, Texture2D, SpriteFrame, SpriteAtlas, AudioClip, AudioSource, Material, Mesh, Node, Label, Vec4, dragonBones, dynamicAtlasManager } from 'cc';
import { Backend } from './Backend';
import { Ent, KIND } from './Sim';
import { box, ball, merge, toMesh, meshNode, UV } from './Meshes';
import { buildHud, HudParts } from './Hud';
import { BossView } from './Boss';

const PARK_Y = -500; // parked objects stay enabled but are frustum-culled: no attach/detach cost

// Benchmark switches (?off=instancing,pool,bonecache,dynatlas): turn one technique off to see what it is worth.
const OFF: string = typeof location !== 'undefined' && location.search ? decodeURIComponent((/[?&]off=([^&]*)/.exec(location.search) || ['', ''])[1]) : '';
const on = (name: string): boolean => OFF.split(',').indexOf(name) < 0;

const openBundle = (name: string): Promise<AssetManager.Bundle> => new Promise((ok, no) => assetManager.loadBundle(name, (e, b) => (e ? no(e) : ok(b))));
const loadAll = (b: AssetManager.Bundle, onProgress?: (p: number) => void): Promise<void> => new Promise((ok, no) => b.loadDir('', (n, t) => onProgress && onProgress(n / t), (e) => (e ? no(e) : ok())));

/** Single-file HTML (tools/pack.js) embeds assets behind fetch/XHR, but the engine loads pictures with <img src>. */
function readImagesFromSingleFile (): void {
    assetManager.downloader.register('.png', (url: string, _options: any, done: (err: Error | null, data?: any) => void) => {
        fetch(url).then((r) => r.blob()).then((blob) => {
            const img = new Image(), src = URL.createObjectURL(blob);
            // The engine must hear back exactly once; some browsers fire load again when the picture is reused.
            const finish = (err: Error | null): void => { img.onload = img.onerror = null; URL.revokeObjectURL(src); done(err, err ? null : img); };
            img.onload = () => finish(null);
            img.onerror = () => finish(new Error(`cannot decode ${url}`));
            img.src = src;
        }).catch(done);
    });
}

export class OptBackend implements Backend {
    private stage!: AssetManager.Bundle;
    private bossBundle: Promise<AssetManager.Bundle> | null = null;
    private wantBoss = false;
    private world!: Node;
    private hudRoot!: Node;
    private hud!: HudParts;
    private audio!: AudioSource;
    private clips: Record<string, AudioClip> = {};
    private lastPlayed: Record<string, number> = {};
    private clock = 0;
    private player!: Node;
    private floorMat!: Material;
    private mat!: Material; // one shared material for every world object
    private meshes = new Map<number, Mesh>();
    private pools = new Map<number, Node[]>();
    private bossView: BossView | null = null;
    private scroll = 0;
    private tiling = new Vec4(2, 7, 0, 0);
    private shown = { score: -1, tier: -1 };

    constructor () {
        // The UI already ships as an atlas; the runtime one would cost a 2048x2048 RGBA texture (16.8 MB) for nothing.
        if (on('dynatlas')) { dynamicAtlasManager.enabled = false; }
        if ((globalThis as any).__VFS__) { readImagesFromSingleFile(); }
    }

    async load (onProgress: (p: number) => void): Promise<void> {
        this.stage = await openBundle('stage'); // a WeChat subpackage: the 4 MB main package stays free
        await loadAll(this.stage, onProgress);
    }

    build (world: Node, hud: Node): void {
        this.world = world; this.hudRoot = hud;
        const atlas = this.stage.get('world', SpriteAtlas);
        const texture = atlas.getSpriteFrames()[0].texture as Texture2D;
        const uv = (name: string): UV => {
            const f = atlas.getSpriteFrame(name), r = f.rect;
            return [r.x / texture.width, r.y / texture.height, (r.x + r.width) / texture.width, (r.y + r.height) / texture.height];
        };
        this.mat = new Material();
        this.mat.initialize({ effectName: 'builtin-unlit', defines: { USE_VERTEX_COLOR: true, USE_TEXTURE: true, USE_INSTANCING: on('instancing') } });
        this.mat.setProperty('mainTexture', texture);

        // Merge every multi-part prop into one mesh, with UVs baked into the atlas.
        for (let s = 0; s < 4; s++) {
            const u = uv(`enemy${s}`);
            this.meshes.set(KIND.ENEMY * 10 + s, toMesh(merge(box(0.7, 0.5, 0.7, u), ball(0.27, 10, u, 0, 0.38, 0), box(0.4, 0.1, 0.12, uv('spark'), 0, 0.4, 0.22))));
            this.meshes.set(KIND.GATE * 10 + s, toMesh(box(2.4, 1.35, 0.18, uv(`gate${s + 2}`))));
        }
        this.meshes.set(KIND.BULLET * 10, toMesh(box(0.16, 0.16, 0.8, uv('bullet'))));
        this.meshes.set(KIND.PARTICLE * 10, toMesh(box(0.16, 0.16, 0.16, uv('spark'))));

        this.floorMat = new Material();
        this.floorMat.initialize({ effectName: 'builtin-unlit', defines: { USE_VERTEX_COLOR: true, USE_TEXTURE: true } });
        const floorTex = this.stage.get('floor/texture', Texture2D);
        floorTex.setWrapMode(Texture2D.WrapMode.REPEAT, Texture2D.WrapMode.REPEAT);
        this.floorMat.setProperty('mainTexture', floorTex);
        meshNode('Floor', toMesh(box(8.1, 0.4, 28)), this.floorMat, world).setPosition(0, -0.2, -4.5);
        const rails = [];
        for (const s of [-1, 1]) { for (let i = 0; i < 14; i++) { rails.push(box(0.45, 0.9, 1.9, uv('rail'), s * 3.8, 0.25, 4.5 - i * 2)); } }
        meshNode('Rails', toMesh(merge(...rails)), this.mat, world);
        const p = uv('player');
        this.player = meshNode('Player', toMesh(merge(box(1, 0.5, 1, p, 0, 0.36, 0), box(0.24, 0.24, 1.1, p, 0, 0.56, -0.62), ball(0.3, 12, p, 0, 0.6, 0.15))), this.mat, world);

        const ui = this.stage.get('ui', SpriteAtlas);
        this.hud = buildHud(hud, (n) => ui.getSpriteFrame(n) as SpriteFrame, Label.CacheMode.CHAR);
        this.prewarm(KIND.ENEMY * 10, 30); this.prewarm(KIND.ENEMY * 10 + 1, 30); this.prewarm(KIND.ENEMY * 10 + 2, 30); this.prewarm(KIND.ENEMY * 10 + 3, 30);
        this.prewarm(KIND.BULLET * 10, 40); this.prewarm(KIND.PARTICLE * 10, 200);

        for (const n of ['shoot', 'boom', 'gate']) { this.clips[n] = this.stage.get(n, AudioClip); }
        this.audio = world.addComponent(AudioSource);
        this.audio.clip = this.stage.get('bgm', AudioClip); this.audio.loop = true; this.audio.volume = 0.5; this.audio.play();
    }

    private make (key: number): Node {
        const n = meshNode('Ent', this.meshes.get(key), this.mat, this.world);
        n.setPosition(0, PARK_Y, 0);
        return n;
    }
    private pool (key: number): Node[] {
        let p = this.pools.get(key);
        if (!p) { p = []; this.pools.set(key, p); }
        return p;
    }
    private prewarm (key: number, n: number): void { const p = this.pool(key); while (p.length < n) { p.push(this.make(key)); } }

    spawn (e: Ent): void {
        const key = e.kind * 10 + e.skin;
        const n = this.pool(key).pop() || this.make(key);
        n.setScale(e.scale, e.scale, e.scale);
        e.handle = n;
        this.move(e);
    }
    move (e: Ent): void {
        const n = e.handle as Node;
        n.setPosition(e.x, e.y, e.z);
        if (e.spin) { n.setRotationFromEuler(e.rot, e.rot * 0.7, 0); }
    }
    kill (e: Ent): void {
        const n = e.handle as Node;
        if (!on('pool')) { n.destroy(); e.handle = null; return; }
        n.setPosition(0, PARK_Y, 0);
        this.pool(e.kind * 10 + e.skin).push(n);
        e.handle = null;
    }
    sound (name: string): void {
        if (this.clock - (this.lastPlayed[name] || -1) < 0.06) { return; } // voices are scarce on phones
        this.lastPlayed[name] = this.clock;
        this.audio.playOneShot(this.clips[name], 0.35);
    }

    boss (ev: string): void {
        if (ev === 'preload') { this.fetchBoss(); }
        else if (ev === 'enter') {
            this.wantBoss = true;
            this.hud.hpRoot.active = true;
            this.fetchBoss().then((b) => { if (this.wantBoss && !this.bossView) { this.showBoss(b); } }).catch((e) => console.warn('[gb] boss bundle unavailable, run continues', e));
        } else if (ev === 'hit') { this.bossView && this.bossView.hit(); }
        else if (ev === 'die') { this.wantBoss = false; this.hud.hpRoot.active = false; this.bossView ? this.bossView.die() : this.dropBoss(); }
        else if (ev === 'leave') { this.wantBoss = false; this.hud.hpRoot.active = false; this.dropBoss(); }
    }
    private fetchBoss (): Promise<AssetManager.Bundle> {
        if (!this.bossBundle) {
            this.bossBundle = openBundle('boss').then((b) => loadAll(b).then(() => b));
            this.bossBundle.catch(() => { this.bossBundle = null; });
        }
        return this.bossBundle;
    }
    private showBoss (b: AssetManager.Bundle): void {
        this.bossView = new BossView(this.hudRoot, b.get('boss_ske', dragonBones.DragonBonesAsset), b.get('boss_tex', dragonBones.DragonBonesAtlasAsset), 2, on('bonecache') ? dragonBones.ArmatureDisplay.AnimationCacheMode.SHARED_CACHE : dragonBones.ArmatureDisplay.AnimationCacheMode.REALTIME, 12);
    }
    private dropBoss (): void {
        if (this.bossView) { this.bossView.node.destroy(); this.bossView = null; }
        const pending = this.bossBundle;
        this.bossBundle = null;
        // Wait one frame so the destroyed components let go of the assets first.
        if (pending) { pending.then((b) => setTimeout(() => { if (!this.bossBundle) { b.releaseAll(); assetManager.removeBundle(b); } }, 50)).catch(() => {}); }
    }

    frame (dt: number, playerX: number, score: number, tier: number, hp: number): void {
        this.clock += dt;
        this.player.setPosition(playerX, 0, 2.55);
        this.scroll = (this.scroll + dt * 0.35) % 1;
        this.tiling.w = -this.scroll;
        this.floorMat.setProperty('tilingOffset', this.tiling);
        if (score !== this.shown.score) { this.shown.score = score; this.hud.score.string = `${score}`; }
        if (tier !== this.shown.tier) { this.shown.tier = tier; this.hud.tier.string = `LV ${tier}`; }
        if (this.hud.hpRoot.active) { this.hud.hpBar.setScale(Math.max(0, hp), 1, 1); }
        if (this.bossView && !this.bossView.update(dt)) { this.dropBoss(); }
    }
    endCard (show: boolean, score: number): void { this.hud.endScore.string = `${score}`; this.hud.end.active = show; }
}
