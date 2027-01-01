// Hand-authored DragonBones 5.5 boss: root > body > wings, horns, eye, jaw.
'use strict';
const BONES = [
    { name: 'root' },
    { name: 'body', parent: 'root' },
    { name: 'wingL', parent: 'body', transform: { x: -110, y: -20 } }, { name: 'wingR', parent: 'body', transform: { x: 110, y: -20 } },
    { name: 'hornL', parent: 'body', transform: { x: -70, y: -100, skX: -20, skY: -20 } }, { name: 'hornR', parent: 'body', transform: { x: 70, y: -100, skX: 20, skY: 20 } },
    { name: 'eye', parent: 'body', transform: { y: -20 } }, { name: 'jaw', parent: 'body', transform: { y: 80 } },
];
const SLOTS = [
    ['wingL', 'wing', { x: -130, scX: -1 }], ['wingR', 'wing', { x: 130 }], ['hornL', 'horn', { y: -45 }], ['hornR', 'horn', { y: -45 }],
    ['jaw', 'jaw', { y: 25 }], ['body', 'body', {}], ['eye', 'eye', {}],
];
const rot = (name, keys) => ({ name, rotateFrame: keys.map(([duration, rotate]) => ({ duration, rotate, tweenEasing: 0 })) });
const move = (name, keys) => ({ name, translateFrame: keys.map(([duration, x, y]) => ({ duration, x, y, tweenEasing: 0 })) });
const ANIM = [
    { name: 'idle', duration: 32, playTimes: 0, bone: [
        rot('wingL', [[16, 12], [16, -22], [0, 12]]), rot('wingR', [[16, -12], [16, 22], [0, -12]]),
        move('body', [[16, 0, 0], [16, 0, -18], [0, 0, 0]]), move('jaw', [[16, 0, 0], [16, 0, 14], [0, 0, 0]]) ] },
    { name: 'hit', duration: 8, playTimes: 1, bone: [move('body', [[2, 0, 0], [2, 14, -10], [4, -10, -6], [0, 0, 0]]), rot('wingL', [[4, 12], [4, 35], [0, 12]]), rot('wingR', [[4, -12], [4, -35], [0, -12]])] },
    { name: 'die', duration: 20, playTimes: 1, bone: [rot('body', [[20, 0], [0, 160]]), move('body', [[20, 0, 0], [0, 60, 260]]), rot('wingL', [[20, 12], [0, 80]]), rot('wingR', [[20, -12], [0, -80]])] },
];
// Skeleton and atlas are authored at the same scale; the display node compensates. (The atlas "scale"
// field is avoided on purpose: the engine applies it to the pivot but not to quad size.)
function scaled (value, s) {
    if (Array.isArray(value)) { return value.map((v) => scaled(v, s)); }
    if (value && typeof value === 'object') { return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, typeof v === 'number' && ['x', 'y', 'width', 'height'].includes(k) ? v * s : scaled(v, s)])); }
    return value;
}
const skeleton = (s) => scaled({
    name: 'boss', version: '5.5', compatibleVersion: '5.5', frameRate: 24,
    armature: [{
        type: 'Armature', frameRate: 24, name: 'boss', aabb: { x: -400, y: -200, width: 800, height: 400 },
        bone: BONES, slot: SLOTS.map(([b]) => ({ name: b, parent: b })),
        skin: [{ slot: SLOTS.map(([b, art, transform]) => ({ name: b, display: [{ name: art, type: 'image', transform }] })) }],
        animation: ANIM, defaultActions: [{ gotoAndPlay: 'idle' }],
    }],
}, s);
const texture = (atlas) => ({
    name: 'boss', imagePath: 'boss_tex.png', width: atlas.w, height: atlas.h,
    SubTexture: Object.entries(atlas.frames).map(([name, r]) => ({ name, x: r.x, y: r.y, width: r.w, height: r.h })),
});
module.exports = { skeleton, texture, BONES, SLOTS, ANIM };
