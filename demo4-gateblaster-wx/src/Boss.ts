import { Node, dragonBones, Vec3 } from 'cc';
import { uiNode } from './Hud';

/** One boss plus a swarm of small copies, so the cost of the animation mode is visible. */
export class BossView {
    node: Node;
    private main: dragonBones.ArmatureDisplay;
    private bats: Node[] = [];
    private t = 0;
    private dying = 0;

    constructor (parent: Node, ske: dragonBones.DragonBonesAsset, atlas: dragonBones.DragonBonesAtlasAsset, private unit: number, cache: number, bats: number) {
        this.node = uiNode('Boss', parent, 0, 330);
        this.node.setSiblingIndex(0);
        const make = (name: string, scale: number): dragonBones.ArmatureDisplay => {
            const n = uiNode(name, this.node);
            n.setScale(scale * unit, scale * unit, 1);
            const d = n.addComponent(dragonBones.ArmatureDisplay);
            d.setAnimationCacheMode(cache);
            d.dragonAsset = ske; d.dragonAtlasAsset = atlas; d.armatureName = 'boss';
            d.playAnimation('idle', 0);
            return d;
        };
        for (let i = 0; i < bats; i++) { this.bats.push(make('Bat', 0.17).node); }
        this.main = make('Main', 0.62);
        this.update(0);
    }
    hit (): void {
        if (this.dying > 0) { return; }
        const k = 0.66 * this.unit;
        this.main.node.setScale(k, k, 1);
    }
    die (): void { this.dying = 0.8; this.main.playAnimation('die', 1); }
    /** false once the death animation is over. */
    update (dt: number): boolean {
        this.t += dt;
        const s = this.main.node.scale.x, k = 0.62 * this.unit;
        if (s > k) { const n = Math.max(k, s - dt * 0.4 * this.unit); this.main.node.setScale(n, n, 1); }
        for (let i = 0; i < this.bats.length; i++) {
            const a = this.t * 0.9 + (i / this.bats.length) * Math.PI * 2;
            this.bats[i].setPosition(Math.cos(a) * 290, Math.sin(a) * 120 - 10, 0);
        }
        if (this.dying > 0) { this.dying -= dt; return this.dying > 0; }
        return true;
    }
}
