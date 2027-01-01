// node tools/build.js <heavy|opt> <web-mobile|wechatgame>
'use strict';
const fs = require('node:fs'); const path = require('node:path'); const { spawnSync } = require('node:child_process');
const [variant, platform] = process.argv.slice(2);
const dir = path.resolve(__dirname, '..', variant);
const scene = JSON.parse(fs.readFileSync(path.join(dir, 'assets/scene/main.scene.meta'), 'utf8')).uuid;
const opts = { platform, debug: false, startScene: scene, useSplashScreen: false };
if (variant === 'opt') { Object.assign(opts, { mangleProperties: true, inlineEnum: true }); }
if (platform === 'wechatgame') { opts.packages = { wechatgame: { appid: 'touristappid', orientation: 'portrait', separateEngine: false, wasmSubpackage: false } }; }
const cfg = path.join(dir, `build-${platform}.json`);
fs.writeFileSync(cfg, JSON.stringify(opts, null, 2));
const t = Date.now();
const cc = process.env.COCOS_CREATOR || 'C:/ProgramData/cocos/editors/Creator/3.8.8/CocosCreator.exe';
const r = spawnSync(cc, ['--project', dir, '--build', `configPath=${cfg}`], { encoding: 'utf8', maxBuffer: 1 << 28, timeout: 540000 });
fs.writeFileSync(path.join(dir, `build-${platform}.log`), `${r.stdout}\n${r.stderr}`);
console.log(`[build] ${variant} ${platform} exit ${r.status} in ${((Date.now() - t) / 1000).toFixed(0)} s`);
if (r.status !== 36 && r.status !== 0) { process.exit(1); } // 36 = BUILD_SUCCESS in Cocos 3.8
