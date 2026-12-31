// Scratch generator: scaffolds a Cocos Creator 3.8.8 **3D** project with a hand-written
// scene (perspective 3D camera + directional light + a `Game` node carrying one user
// script) and a Canvas for UI. Writes files only, never builds. Mirrors gen_project.js
// (2D variant) so both demo styles stay reproducible without the GUI.
//
// Usage: node tools/gen_project3d.js <projectDir> <ScriptName> <scriptUuid> <sceneUuid> <projectUuid> <projectName>
const fs = require('fs');
const path = require('path');

const BASE64_KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function compressUuid (uuid) {
    const hex = uuid.replace(/-/g, '');
    if (hex.length !== 32) throw new Error('bad uuid ' + uuid);
    let out = hex.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const v = parseInt(hex.slice(i, i + 3), 16);
        out += BASE64_KEYS[v >> 6] + BASE64_KEYS[v & 63];
    }
    return out;
}

// Same option set as the 2D generator, but `3d` + `primitive` are on (used for
// primitives.box()/sphere()/capsule() built in code) while audio/animation/physics stay off.
const ENGINE_JSON = {
    __version__: '1.0.11',
    modules: {
        configs: {
            defaultConfig: {
                name: 'Default Config',
                cache: {
                    base: { _value: true },
                    'gfx-webgl': { _value: true },
                    'gfx-webgl2': { _value: true },
                    animation: { _value: false },
                    'skeletal-animation': { _value: false },
                    '3d': { _value: true },
                    '2d': { _value: true },
                    'rich-text': { _value: false },
                    mask: { _value: false },
                    graphics: { _value: true },
                    'affine-transform': { _value: true },
                    xr: { _value: false },
                    ui: { _value: true },
                    particle: { _value: false },
                    physics: { _value: false, _option: 'physics-ammo' },
                    'physics-ammo': { _value: false },
                    'physics-cannon': { _value: false },
                    'physics-physx': { _value: false },
                    'physics-builtin': { _value: false },
                    'physics-2d': { _value: false, _option: 'physics-2d-box2d' },
                    'physics-2d-box2d': { _value: false },
                    'physics-2d-builtin': { _value: false },
                    'intersection-2d': { _value: false },
                    primitive: { _value: true },
                    profiler: { _value: false },
                    'occlusion-query': { _value: false },
                    'geometry-renderer': { _value: false },
                    'debug-renderer': { _value: false },
                    'particle-2d': { _value: false },
                    audio: { _value: false },
                    video: { _value: false },
                    webview: { _value: false },
                    tween: { _value: false },
                    websocket: { _value: false },
                    'websocket-server': { _value: false },
                    terrain: { _value: false },
                    'light-probe': { _value: false },
                    'tiled-map': { _value: false },
                    spine: { _value: false, _option: 'spine-3.8' },
                    'dragon-bones': { _value: false },
                    marionette: { _value: false },
                    'render-pipeline': { _option: 'custom-pipeline' },
                },
                includeModules: [
                    '2d',
                    '3d',
                    'affine-transform',
                    'base',
                    'gfx-webgl',
                    'gfx-webgl2',
                    'graphics',
                    'primitive',
                    'ui',
                    'custom-pipeline',
                ],
                noDeprecatedFeatures: { value: false, version: '' },
                flags: {},
            },
        },
        globalConfigKey: 'defaultConfig',
    },
};

function vec3 (x, y, z) { return { __type__: 'cc.Vec3', x, y, z }; }
function vec2 (x, y) { return { __type__: 'cc.Vec2', x, y }; }
function quat (x = 0, y = 0, z = 0, w = 1) { return { __type__: 'cc.Quat', x, y, z, w }; }
function color (r, g, b, a) { return { __type__: 'cc.Color', r, g, b, a }; }

// Quaternion for a rotation of `deg` around X only (the scene only tilts cameras/lights on X).
function quatX (deg) {
    const half = (deg * Math.PI) / 360;
    return quat(Math.sin(half), 0, 0, Math.cos(half));
}

// 3D scene: Scene -> Canvas (UI camera, depth-only clear) + Main Camera (perspective,
// DEFAULT layer only) + Sun (directional light) + Game node carrying the user script.
// Mirrors the field set Cocos 3.8.8 writes for its own hello-3d-world template.
function buildScene (sceneName, sceneId, scriptClassId) {
    const arr = [];

    // 0 SceneAsset
    arr.push({ __type__: 'cc.SceneAsset', _name: sceneName, _objFlags: 0, _native: '', scene: { __id__: 1 } });
    // 1 Scene
    arr.push({
        __type__: 'cc.Scene',
        _name: sceneName,
        _objFlags: 0,
        _parent: null,
        _children: [{ __id__: 2 }, { __id__: 15 }, { __id__: 17 }, { __id__: 19 }],
        _active: true,
        _components: [],
        _prefab: null,
        autoReleaseAssets: false,
        _globals: { __id__: 8 },
        _id: sceneId,
    });
    // 2 Canvas node (HUD only)
    arr.push({
        __type__: 'cc.Node',
        _name: 'Canvas',
        _objFlags: 0,
        _parent: { __id__: 1 },
        _children: [{ __id__: 3 }],
        _active: true,
        _components: [{ __id__: 5 }, { __id__: 6 }, { __id__: 7 }],
        _prefab: null,
        _lpos: vec3(360, 640, 0),
        _lrot: quat(),
        _lscale: vec3(1, 1, 1),
        _layer: 33554432,
        _euler: vec3(0, 0, 0),
        _id: 'beI88Z2HpFELqR4T5EMHpg',
    });
    // 3 UI camera node
    arr.push({
        __type__: 'cc.Node',
        _name: 'UICamera',
        _objFlags: 0,
        _parent: { __id__: 2 },
        _children: [],
        _active: true,
        _components: [{ __id__: 4 }],
        _prefab: null,
        _lpos: vec3(0, 0, 0),
        _lrot: quat(),
        _lscale: vec3(1, 1, 1),
        _layer: 1073741824,
        _euler: vec3(0, 0, 0),
        _id: 'ebFwiq8gBFaYpqYbdoDODe',
    });
    // 4 UI camera component: ortho, UI_2D layer only, clears depth only so the 3D
    // camera's color buffer survives, and renders after it (priority 1 > 0).
    arr.push({
        __type__: 'cc.Camera',
        _name: '',
        _objFlags: 0,
        node: { __id__: 3 },
        _enabled: true,
        __prefab: null,
        _projection: 0,
        _priority: 1,
        _fov: 45,
        _fovAxis: 0,
        _orthoHeight: 10,
        _near: 0,
        _far: 2000,
        _color: color(0, 0, 0, 255),
        _depth: 1,
        _stencil: 0,
        _clearFlags: 2,
        _rect: { __type__: 'cc.Rect', x: 0, y: 0, width: 1, height: 1 },
        _aperture: 19,
        _shutter: 7,
        _iso: 0,
        _screenScale: 1,
        _visibility: 33554432,
        _targetTexture: null,
        _id: '63WIch3o5BEYRlXzTT0oWc',
    });
    // 5 UITransform (Canvas)
    arr.push({
        __type__: 'cc.UITransform',
        _name: '',
        _objFlags: 0,
        node: { __id__: 2 },
        _enabled: true,
        __prefab: null,
        _contentSize: { __type__: 'cc.Size', width: 720, height: 1280 },
        _anchorPoint: vec2(0.5, 0.5),
        _id: 'd6rUX5yfhMlKoWX2bSbawx',
    });
    // 6 Canvas component
    arr.push({
        __type__: 'cc.Canvas',
        _name: '',
        _objFlags: 0,
        node: { __id__: 2 },
        _enabled: true,
        __prefab: null,
        _cameraComponent: { __id__: 4 },
        _alignCanvasWithScreen: true,
        _id: '12O/ljcVlEqLmVm3U2gEOQ',
    });
    // 7 Widget (full stretch)
    arr.push({
        __type__: 'cc.Widget',
        _name: '',
        _objFlags: 0,
        node: { __id__: 2 },
        _enabled: true,
        __prefab: null,
        _alignFlags: 45,
        _target: null,
        _left: 0,
        _right: 0,
        _top: 0,
        _bottom: 0,
        _horizontalCenter: 0,
        _verticalCenter: 0,
        _isAbsLeft: true,
        _isAbsRight: true,
        _isAbsTop: true,
        _isAbsBottom: true,
        _isAbsHorizontalCenter: true,
        _isAbsVerticalCenter: true,
        _originalWidth: 0,
        _originalHeight: 0,
        _alignMode: 2,
        _lockFlags: 0,
        _id: 'c5V1EV8IpMtrIvY1OE9t2u',
    });
    // 8 SceneGlobals
    arr.push({
        __type__: 'cc.SceneGlobals',
        ambient: { __id__: 9 },
        shadows: { __id__: 10 },
        _skybox: { __id__: 11 },
        fog: { __id__: 12 },
        octree: { __id__: 13 },
        skin: { __id__: 14 },
    });
    // 9 AmbientInfo
    arr.push({
        __type__: 'cc.AmbientInfo',
        _skyColorHDR: { __type__: 'cc.Vec4', x: 0.2, y: 0.5, z: 0.8, w: 0.520833125 },
        _skyColor: { __type__: 'cc.Vec4', x: 0.2, y: 0.5, z: 0.8, w: 0.520833125 },
        _skyIllumHDR: 20000,
        _skyIllum: 20000,
        _groundAlbedoHDR: { __type__: 'cc.Vec4', x: 0.2, y: 0.2, z: 0.2, w: 0 },
        _groundAlbedo: { __type__: 'cc.Vec4', x: 0.2, y: 0.2, z: 0.2, w: 0 },
        _skyColorLDR: { __type__: 'cc.Vec4', x: 0.2, y: 0.5, z: 0.8, w: 1 },
        _skyIllumLDR: 20000,
        _groundAlbedoLDR: { __type__: 'cc.Vec4', x: 0.2, y: 0.2, z: 0.2, w: 1 },
    });
    // 10 ShadowsInfo (shadows off — cheap and no shadow-camera plumbing)
    arr.push({
        __type__: 'cc.ShadowsInfo',
        _enabled: false,
        _type: 0,
        _normal: vec3(0, 1, 0),
        _distance: 0,
        _shadowColor: color(76, 76, 76, 255),
        _maxReceived: 4,
        _size: vec2(512, 512),
    });
    // 11 SkyboxInfo
    arr.push({ __type__: 'cc.SkyboxInfo', _envLightingType: 0, _envmapHDR: null, _envmap: null, _envmapLDR: null, _diffuseMapHDR: null, _diffuseMapLDR: null, _enabled: false, _useHDR: true });
    // 12 FogInfo
    arr.push({
        __type__: 'cc.FogInfo',
        _type: 0,
        _fogColor: color(200, 200, 200, 255),
        _enabled: false,
        _fogDensity: 0.3,
        _fogStart: 0.5,
        _fogEnd: 300,
        _fogAtten: 5,
        _fogTop: 1.5,
        _fogRange: 1.2,
        _accurate: false,
    });
    // 13 OctreeInfo
    arr.push({ __type__: 'cc.OctreeInfo', _enabled: false, _minPos: vec3(-1024, -1024, -1024), _maxPos: vec3(1024, 1024, 1024), _depth: 8 });
    // 14 SkinInfo
    arr.push({ __type__: 'cc.SkinInfo', _enabled: false, _scale: 5 });

    // 15 Game node (3D world root, DEFAULT layer) + 16 user script component
    arr.push({
        __type__: 'cc.Node',
        _name: 'Game',
        _objFlags: 0,
        _parent: { __id__: 1 },
        _children: [],
        _active: true,
        _components: [{ __id__: 16 }],
        _prefab: null,
        _lpos: vec3(0, 0, 0),
        _lrot: quat(),
        _lscale: vec3(1, 1, 1),
        _layer: 1073741824,
        _euler: vec3(0, 0, 0),
        _id: 'a1GameNode00000000001',
    });
    arr.push({
        __type__: scriptClassId,
        _name: '',
        _objFlags: 0,
        node: { __id__: 15 },
        _enabled: true,
        __prefab: null,
        _id: 'a1GameComp00000000001',
    });

    // 17 Main Camera node (3D, tilted 50° down from (0, 13, 8)) + 18 camera component
    arr.push({
        __type__: 'cc.Node',
        _name: 'Main Camera',
        _objFlags: 0,
        _parent: { __id__: 1 },
        _children: [],
        _active: true,
        _components: [{ __id__: 18 }],
        _prefab: null,
        _lpos: vec3(0, 13, 8),
        _lrot: quatX(-50),
        _lscale: vec3(1, 1, 1),
        _layer: 1073741824,
        _euler: vec3(-50, 0, 0),
        _id: 'a1MainCamera00000001',
    });
    arr.push({
        __type__: 'cc.Camera',
        _name: '',
        _objFlags: 0,
        node: { __id__: 17 },
        _enabled: true,
        __prefab: null,
        _projection: 1,
        _priority: 0,
        _fov: 45,
        _fovAxis: 0,
        _orthoHeight: 10,
        _near: 1,
        _far: 1000,
        _color: color(9, 14, 34, 255),
        _depth: 1,
        _stencil: 0,
        _clearFlags: 7,
        _rect: { __type__: 'cc.Rect', x: 0, y: 0, width: 1, height: 1 },
        _aperture: 19,
        _shutter: 7,
        _iso: 0,
        _screenScale: 1,
        _visibility: 1073741824,
        _targetTexture: null,
        _id: 'a1MainCameraComp0001',
    });

    // 19 Sun node + 20 directional light + 21 its static settings
    arr.push({
        __type__: 'cc.Node',
        _name: 'Sun',
        _objFlags: 0,
        _parent: { __id__: 1 },
        _children: [],
        _active: true,
        _components: [{ __id__: 20 }],
        _prefab: null,
        _lpos: vec3(0, 10, 0),
        _lrot: quatX(-60),
        _lscale: vec3(1, 1, 1),
        _layer: 1073741824,
        _euler: vec3(-60, 0, 0),
        _id: 'a1SunNode00000000001',
    });
    arr.push({
        __type__: 'cc.DirectionalLight',
        _name: '',
        _objFlags: 0,
        node: { __id__: 19 },
        _enabled: true,
        __prefab: null,
        _color: color(255, 250, 235, 255),
        _useColorTemperature: false,
        _colorTemperature: 6550,
        _staticSettings: { __id__: 21 },
        _illuminance: 125000,
        _id: 'a1SunLight00000000001',
    });
    arr.push({ __type__: 'cc.StaticLightSettings', _baked: false, _editorOnly: false, _bakeable: false, _castShadow: false });

    return arr;
}

function write (file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n');
}

function main () {
    const [projectDir, scriptName, scriptUuid, sceneUuid, projectUuid, projectName] = process.argv.slice(2);
    if (!scriptUuid || !sceneUuid) throw new Error('usage: gen_project3d.js <dir> <ScriptName> <scriptUuid> <sceneUuid> <projectUuid> <projectName>');

    const scriptClassId = compressUuid(scriptUuid);
    write(path.join(projectDir, 'package.json'), { name: projectName, uuid: projectUuid, version: '3.0.0' });
    write(path.join(projectDir, 'tsconfig.json'), `{
  /* Base configuration. Do not edit this field. */
  "extends": "./temp/tsconfig.cocos.json",

  /* Add your custom configuration here. */
  "compilerOptions": {
    "strict": false
  }
}
`);
    write(path.join(projectDir, '.creator', 'default-meta.json'), { image: { type: 'sprite-frame' } });
    write(path.join(projectDir, 'settings', 'v2', 'packages', 'engine.json'), ENGINE_JSON);
    write(path.join(projectDir, 'profiles', 'v2', 'packages', 'scene.json'), { 'gizmos-infos': { is2D: false } });
    write(path.join(projectDir, 'assets.meta'), {
        ver: '1.1.0', importer: 'directory', imported: true, uuid: sceneUuid.replace(/./g, (c, i) => (i === 0 ? 'a' : c)),
        files: [], subMetas: {}, userData: { compressionType: {}, isRemoteBundle: {} },
    });
    write(path.join(projectDir, 'assets', 'scene.meta'), {
        ver: '1.1.0', importer: 'directory', imported: true, uuid: 'aa11bb22-cc33-dd44-ee55-ff6677889900',
        files: [], subMetas: {}, userData: { compressionType: {}, isRemoteBundle: {} },
    });
    write(path.join(projectDir, 'assets', 'scene', 'main.scene'), buildScene(projectName, sceneUuid, scriptClassId));
    write(path.join(projectDir, 'assets', 'scene', 'main.scene.meta'), {
        ver: '1.1.27', importer: 'scene', imported: true, uuid: sceneUuid, files: ['.json'], subMetas: {}, userData: {},
    });
    write(path.join(projectDir, 'assets', 'scripts.meta'), {
        ver: '1.1.0', importer: 'directory', imported: true, uuid: 'bb22cc33-dd44-ee55-ff66-778899001122',
        files: [], subMetas: {}, userData: { compressionType: {}, isRemoteBundle: {} },
    });
    write(path.join(projectDir, 'assets', 'scripts', scriptName + '.ts.meta'), {
        ver: '4.0.23', importer: 'typescript', imported: true, uuid: scriptUuid, files: [], subMetas: {}, userData: {},
    });

    console.log('script uuid       :', scriptUuid);
    console.log('script class id   :', scriptClassId, '(' + scriptClassId.length + ' chars)');
    console.log('scene uuid        :', sceneUuid);
    console.log('scaffolded        :', projectDir);
}

main();
