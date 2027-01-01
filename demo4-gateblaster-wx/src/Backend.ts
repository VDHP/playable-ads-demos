import { Node } from 'cc';
import { SimView } from './Sim';

// Everything the two builds do differently lives behind this interface.
export interface Backend extends SimView {
    /** Resolves when the first playable frame can be shown. */
    load (onProgress: (p: number) => void): Promise<void>;
    build (world: Node, hud: Node): void;
    frame (dt: number, playerX: number, score: number, tier: number, bossHp01: number): void;
    endCard (show: boolean, score: number): void;
}
