import { Node, Label, Sprite, SpriteFrame, UITransform, Layers, Color } from 'cc';

export const COLORS = { white: new Color(255, 255, 255, 255), gold: new Color(255, 214, 110, 255), soft: new Color(200, 220, 255, 255), dark: new Color(4, 26, 14, 255) };

export function uiNode (name: string, parent: Node, x = 0, y = 0): Node {
    const n = new Node(name);
    n.layer = Layers.Enum.UI_2D;
    n.parent = parent;
    n.setPosition(x, y, 0);
    return n;
}
export function label (parent: Node, text: string, size: number, color: Color, x: number, y: number, cache: number): Label {
    const l = uiNode('Label', parent, x, y).addComponent(Label);
    l.string = text; l.fontSize = size; l.lineHeight = Math.round(size * 1.25); l.color = color; l.cacheMode = cache;
    return l;
}
export function sprite (parent: Node, frame: SpriteFrame, w: number, h: number, x: number, y: number): Node {
    const n = uiNode('Sprite', parent, x, y);
    const s = n.addComponent(Sprite);
    s.sizeMode = Sprite.SizeMode.CUSTOM;
    s.trim = false; // loose PNGs get auto-trimmed on import, atlas frames do not
    s.spriteFrame = frame;
    n.getComponent(UITransform).setContentSize(w, h);
    return n;
}

export interface HudParts { score: Label; tier: Label; hpRoot: Node; hpBar: Node; end: Node; endScore: Label; }
/** Same layout in both builds; only the source of the frames and the label cache mode differ. */
export function buildHud (root: Node, frame: (name: string) => SpriteFrame, cache: number): HudParts {
    sprite(root, frame('panel'), 330, 92, 0, 575);
    sprite(root, frame('coin'), 60, 60, -120, 575);
    const score = label(root, '0', 44, COLORS.white, 20, 575, cache);
    sprite(root, frame('panel'), 250, 84, 0, -585);
    sprite(root, frame('gun'), 62, 62, -78, -585);
    const tier = label(root, 'LV 1', 38, COLORS.gold, 28, -585, cache);
    const hpRoot = uiNode('BossHp', root, 0, 500);
    sprite(hpRoot, frame('panel'), 520, 34, 0, 0);
    const hpBar = sprite(hpRoot, frame('hpbar'), 500, 20, -250, 0);
    hpBar.getComponent(UITransform).setAnchorPoint(0, 0.5);
    hpRoot.active = false;
    const end = uiNode('EndCard', root, 0, 40);
    sprite(end, frame('panel'), 560, 520, 0, 0);
    label(end, 'RUN COMPLETE', 54, COLORS.white, 0, 170, cache);
    sprite(end, frame('coin'), 84, 84, -130, 60);
    const endScore = label(end, '0', 60, COLORS.gold, 40, 60, cache);
    sprite(end, frame('button'), 430, 116, 0, -70);
    label(end, 'PLAY NOW', 48, COLORS.dark, 0, -68, cache);
    label(end, 'tap here to play again', 30, COLORS.soft, 0, -185, cache);
    end.active = false;
    return { score, tier, hpRoot, hpBar, end, endScore };
}
