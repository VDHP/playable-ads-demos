import { resources, Texture2D, SpriteFrame, AudioClip, AudioSource, Material, Mesh, Node, MeshRenderer, Label, Color, Vec4, dragonBones } from 'cc';
import { Backend } from './Backend';
import { Ent, KIND } from './Sim';
import { box, ball, toMesh, meshNode } from './Meshes';
import { buildHud, HudParts } from './Hud';
import { BossView } from './Boss';

/**
 * The "before" build. Nothing here is broken; each choice is one that is easy to make in a small
 * prototype and only hurts once content grows: load everything up front, one picture per object,
 * create/destroy per spawn, per-object material instances, labels rewritten every frame.
 */
export class HeavyBackend implements Backend {
    private world!: Node;
    private hudRoot!: Node;
    private hud!: HudParts;
    private audio!: AudioSource;
    private player!: Node;
    private floorMat!: Material;
    private mats = new Map<string, Material>();
    private meshes = new Map<string, Mesh>();
    private bossView: BossView | null = null;
    private scroll = 0;

    load (onProgress: (p: number) => void): Promise<void> {
        return new Promise((done, fail) => resources.loadDir('', (n, total) => onProgress(n / total), (err) => (err ? fail(err) : done())));
    }

    private mat (texture: string): Material {
        let m = this.mats.get(texture);
        if (!m) {
            m = new Material();
            m.initialize({ effectName: 'builtin-unlit', defines: { USE_VERTEX_COLOR: true, USE_TEXTURE: true } });
            m.setProperty('mainTexture', resources.get(`world/${texture}/texture`, Texture2D));
            this.mats.set(texture, m);
        }
        return m;
    }
    private mesh (key: string, make: () => any): Mesh {
        let m = this.meshes.get(key);
        if (!m) { m = toMesh(make()); this.meshes.set(key, m); }
        return m;
    }

    build (world: Node, hud: Node): void {
        this.world = world; this.hudRoot = hud;
        resources.get('world/floor/texture', Texture2D).setWrapMode(Texture2D.WrapMode.REPEAT, Texture2D.WrapMode.REPEAT);
        this.floorMat = this.mat('floor');
        meshNode('Floor', this.mesh('floor', () => box(8.1, 0.4, 28)), this.floorMat, world).setPosition(0, -0.2, -4.5);
        for (const s of [-1, 1]) {
            for (let i = 0; i < 14; i++) { meshNode('Rail', this.mesh('rail', () => box(0.45, 0.9, 1.9)), this.mat('rail'), world).setPosition(s * 3.8, 0.25, 4.5 - i * 2); }
        }
        this.player = new Node('Player'); this.player.parent = world;
        meshNode('Body', this.mesh('pbody', () => box(1, 0.5, 1)), this.mat('player'), this.player).setPosition(0, 0.36, 0);
        meshNode('Gun', this.mesh('pgun', () => box(0.24, 0.24, 1.1)), this.mat('player'), this.player).setPosition(0, 0.56, -0.62);
        meshNode('Dome', this.mesh('pdome', () => ball(0.3, 32)), this.mat('player'), this.player).setPosition(0, 0.6, 0.15);
        this.hud = buildHud(hud, (n) => resources.get(`ui/${n}/spriteFrame`, SpriteFrame), Label.CacheMode.NONE);
        this.audio = world.addComponent(AudioSource);
        this.audio.clip = resources.get('audio/bgm', AudioClip); this.audio.loop = true; this.audio.volume = 0.5; this.audio.play();
    }

    spawn (e: Ent): void {
        const n = new Node('Ent');
        n.parent = this.world;
        if (e.kind === KIND.ENEMY) {
            const m = this.mat(`enemy${e.skin}`);
            meshNode('Body', this.mesh('ebody', () => box(0.7, 0.5, 0.7)), m, n);
            meshNode('Head', this.mesh('ehead', () => ball(0.27, 32)), m, n).setPosition(0, 0.38, 0);
            meshNode('Visor', this.mesh('evisor', () => box(0.4, 0.1, 0.12)), this.mat('spark'), n).setPosition(0, 0.4, 0.22);
        } else if (e.kind === KIND.BULLET) {
            meshNode('Bullet', this.mesh('bullet', () => box(0.16, 0.16, 0.8)), this.mat('bullet'), n);
        } else if (e.kind === KIND.GATE) {
            meshNode('Gate', this.mesh('gate', () => box(2.4, 1.35, 0.18)), this.mat(`gate${e.skin + 2}`), n);
        } else {
            meshNode('Bit', this.mesh('bit', () => box(0.16, 0.16, 0.16)), this.mat('spark'), n);
        }
        for (const mr of n.getComponentsInChildren(MeshRenderer)) { mr.getMaterialInstance(0).setProperty('mainColor', new Color(255, 255, 255, 255)); }
        n.setScale(e.scale, e.scale, e.scale);
        e.handle = n;
        this.move(e);
    }
    move (e: Ent): void {
        const n = e.handle as Node;
        n.setPosition(e.x, e.y, e.z);
        if (e.spin) { n.setRotationFromEuler(e.rot, e.rot * 0.7, 0); }
    }
    kill (e: Ent): void { (e.handle as Node).destroy(); e.handle = null; }
    sound (name: string): void { this.audio.playOneShot(resources.get(`audio/${name}`, AudioClip), 0.35); }

    boss (ev: string): void {
        if (ev === 'enter') {
            this.showBoss();
            this.hud.hpRoot.active = true;
        } else if (ev === 'hit') { this.bossView && this.bossView.hit(); }
        else if (ev === 'die') { this.bossView && this.bossView.die(); this.hud.hpRoot.active = false; }
        else if (ev === 'leave') { this.bossView && (this.bossView.node.active = false); this.bossView = null; this.hud.hpRoot.active = false; }
    }
    private showBoss (): void {
        this.bossView = new BossView(this.hudRoot, resources.get('boss/boss_ske', dragonBones.DragonBonesAsset), resources.get('boss/boss_tex', dragonBones.DragonBonesAtlasAsset), 0.5, dragonBones.ArmatureDisplay.AnimationCacheMode.REALTIME, 12);
    }

    frame (dt: number, playerX: number, score: number, tier: number, hp: number): void {
        this.player.setPosition(playerX, 0, 2.55);
        this.scroll = (this.scroll + dt * 0.35) % 1;
        this.floorMat.setProperty('tilingOffset', new Vec4(2, 7, 0, -this.scroll));
        this.hud.score.string = `${score} `; this.hud.score.string = `${score}`;
        this.hud.tier.string = `LV ${tier} `; this.hud.tier.string = `LV ${tier}`;
        this.hud.hpBar.setScale(Math.max(0, hp), 1, 1);
        if (this.bossView && !this.bossView.update(dt)) { this.bossView.node.active = false; this.bossView = null; }
    }
    endCard (show: boolean, score: number): void { this.hud.endScore.string = `${score}`; this.hud.end.active = show; }
}
