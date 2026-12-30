# devflow — Mini CI engine (plugin registry) cho repo này và tái dùng

- **Ngày:** 2026-12-29
- **Trạng thái:** đã được người dùng duyệt cả 4 phần thiết kế (2026-12-29); đã qua 6 vòng review spec bằng subagent (bản này là bản sau vòng #6)
- **Repo áp dụng đầu tiên:** `D:/Game/COCOS` (`VDHP/playable-ads-demos`)
- **Ngôn ngữ/runtime:** Node.js 24, **zero dependency** (chỉ built-in: `node:test`, `node:http`, `node:child_process`, `fetch`, `WebSocket`)

## 1. Bối cảnh & mục tiêu

Pipeline hiện tại của repo làm bằng tay, 5 bước rời nhau (xem `README.md` mục "Build lại"):

1. `CocosCreator.exe --project <dir> --build "platform=web-mobile;...;startScene=<uuid>"`
2. `node tools/pack.js <build/web-mobile> <dist> <basename>` (patch splash → single-file HTML → zip)
3. copy `build/web-mobile` → `demos/<slug>/` (bản Pages serve)
4. test bằng tay trên Chrome
5. `git commit` + `git push` → GitHub Pages rebuild ~40–60 s

Mục tiêu: gói 5 bước đó thành **một framework DevOps chạy được** (một lệnh), có CI tự chạy khi push, tự tăng version/changelog/release, QA tự động bằng browser, và báo Telegram — **đồng thời** phần lõi phải tái dùng được cho project khác (project sau chỉ thêm config, và nếu khác loại project thì thêm plugin).

Ràng buộc thật đã kiểm chứng:

| Sự kiện | Trạng thái |
|---|---|
| `C:/ProgramData/cocos/editors/Creator/3.8.8/CocosCreator.exe` | có (chỉ trên máy Windows này) |
| GitHub Actions runner cloud (`windows-latest`) | **không dùng được**: máy sạch, muốn có Cocos 3.8.8 phải tải qua Cocos Dashboard (cần account, vài GB), cài lại mỗi job |
| `C:/Program Files/Google/Chrome/Application/chrome.exe` | có |
| Node | v24.13.0 |
| `gh` CLI | v2.108.0 tại `%LOCALAPPDATA%/gh-cli/bin/gh.exe`, đã đăng nhập `VDHP` |
| Repo | `VDHP/playable-ads-demos`, **PUBLIC**, nhánh mặc định `master`, chưa có tag nào |
| `demo1-jumpdash/build/web-mobile` vs `demos/jump-dash` | giống hệt (`diff -rq` rỗng) → bước 3 chỉ là copy |
| Scene uuid | `demo1-jumpdash/assets/scene/main.scene.meta` = `5bb5e5b6-7683-41f5-9e8a-e4095d325c53`; `demo2-bubblepop/...` = `9f4c1d20-8b6e-4f39-b0a1-2c7d5e6f8a90` |
| Artifact hiện tại | `jump-dash-single.html` 1 884 574 B, `jump-dash.zip` 472 070 B (tương tự cho bubble-pop) |

## 2. Quyết định đã chốt

| # | Quyết định | Lý do |
|---|---|---|
| D1 | Framework đặt trong `devflow/` của repo này, zero-dep | nhanh, không publish; tách repo sau chỉ là copy thư mục |
| D2 | Kiến trúc: **mini CI engine có plugin registry** (không phải script rời, không phải lõi+adapter) | người dùng chọn; registry là cái làm nó "tái dùng" thật sự |
| D3 | CI = **GitHub self-hosted runner** trên chính máy Windows này | Cocos đã cài sẵn → build 25–30 s; runner chỉ gọi ra ngoài, không mở port |
| D4 | Git: pipeline **tự commit**, chỉ **push khi có `--push`** (CI set `DEVFLOW_PUSH=1`) | tránh commit rác/vòng lặp CI; người duyệt bằng mắt trước khi push |
| D5 | Notify = **Telegram bot** (chưa có token → kèm `notify --setup`) | người dùng chọn |
| D6 | Version **riêng từng demo**, tag `<slug>-vX.Y.Z`, changelog riêng | mỗi ad gửi đi một network khác nhau, cần biết bản nào đã gửi |
| D7 | Bump version **tự suy từ conventional commit**, mặc định `patch`, override bằng `--bump` | không bắt buộc đổi thói quen viết commit |
| D8 | Pipeline mặc định `deliver`: 8 stage, dừng ngay khi lỗi `fatal:true` (lỗi `fatal:false` như notify thì chỉ warn) | fail sớm, không để lại tag/commit rác |

## 3. Khái niệm (chỉ 5)

| Khái niệm | Nghĩa |
|---|---|
| **target** | một đơn vị được build/publish: `jump-dash`, `bubble-pop` |
| **plugin** | module đăng ký stage/hook/check/command vào registry: `cocos-playable`, `qa-browser`, `git-release`, `telegram` |
| **stage** | một bước nguyên tử: object `{ name, title, run(ctx) }`; đơn vị được bật/tắt/tái dùng |
| **pipeline** | danh sách stage có thứ tự, khai báo trong config |
| **ctx** | object truyền qua mọi stage; **định nghĩa chuẩn duy nhất ở §5.3**: `{ root, targetName, target, cfg, env, log, exec, paths, results, flags, timeouts }` |

## 4. Cấu trúc thư mục

```
D:/Game/COCOS/
├─ devflow.config.json               config của repo này
├─ .github/workflows/devflow.yml     CI (self-hosted runner)
├─ docs/superpowers/specs/           spec (file này)
└─ devflow/
   ├─ README.md                      cách dùng + cảnh báo bảo mật runner
   ├─ cli.js                         entry: node devflow/cli.js <command>
   ├─ core/
   │  ├─ registry.js                 stage/hook/check/command + kiểm tra trùng tên
   │  ├─ loader.js                   nạp plugin theo config, validate shape
   │  ├─ runner.js                   chạy pipeline, gọi hook, dừng khi lỗi, ghi report
   │  ├─ context.js                  tạo ctx cho từng target/stage
   │  ├─ config.js                   đọc + validate devflow.config.json
   │  ├─ exec.js                     spawn tiến trình con (timeout, kill tree, 30 dòng cuối)
   │  ├─ dotenv.js                   đọc .env (gitignored) cho token local
   │  ├─ log.js                      log có prefix stage, màu, mức
   │  └─ errors.js                   DevflowError { code, message, hint, cause, fatal }
   ├─ plugins/
   │  ├─ cocos-playable/index.js     stages: build, pack, publish-web; checks: cocos-engine, pack-tool
   │  ├─ cocos-playable/lib/splash.js  patchSplash(buildDir) idempotent — dùng chung cho pack + publish-web
   │  ├─ qa-browser/index.js         stage: qa; check: chrome
   │  ├─ git-release/index.js        stages: version, changelog, release; checks: git, gh
   │  └─ telegram/index.js           stage: notify; hook: onError; command: notify --setup; check: telegram-env
   └─ test/
      ├─ registry.test.js  runner.test.js  version.test.js  changelog.test.js
      ├─ config.test.js    core.test.js    exec.test.js     changed.test.js
      ├─ publish-web.test.js  release.test.js  telegram.test.js  qa.e2e.test.js
      └─ fixtures/
         ├─ devflow.fixture.json  stub-plugin.js     (cho P1/§17: 1 stage `echo`, pipeline `noop`)
         └─ sleeper.js  printer.js                   (cho exec.test.js)
```

Thư mục trạng thái (gitignored): `.devflow/`

```
.devflow/
├─ runs/<YYYYMMDD-HHMMSS>.json  report mỗi lần chạy (không dùng ":" — Windows không cho phép)
├─ qa/<slug>-<probe>.png     screenshot QA (probe: http | file)
├─ tmp/                      repo git tạm cho test tích hợp + notes-<slug>.md (release notes cho gh release)
└─ chrome-profile/           user-data-dir của Chrome headless (dùng lại cho nhanh — KHÔNG upload làm artifact)
```

`.gitignore` thêm: `.devflow/` và `.env`.

## 5. Hợp đồng plugin / stage / registry

### 5.1 Stage

```js
// object thuần, không class
{
  name: 'build',              // duy nhất trong registry
  title: 'Build Cocos project',// hiện trong log/--dry-run
  async run (ctx) { … return { /* data tuỳ stage */ } }
}
```

- `run(ctx)` trả về object data (hoặc `undefined`); runner lưu vào `ctx.results[stageName]`.
- **Tín hiệu dừng có chủ ý (không phải lỗi)**: stage trả `{ stop: true, reason: '…' }` ⇒ runner dừng pipeline, **không** gọi hook `onError`, exit 0, in `reason`. Runner **chỉ** đọc field `stop`; mọi field khác trong data là của plugin (`version.changed` chỉ là data — `version` tự trả `stop: true` khi `changed:false`; `release` trả `stop: true` khi không có gì staged).
- Stage lỗi = `throw new DevflowError(code, message, { hint, cause, fatal })`. Mặc định `fatal: true` ⇒ dừng pipeline, gọi `onError`, exit 1. `fatal: false` ⇒ runner log warn, report ghi `{ ok:false, fatal:false }`, **không** gọi `onError`, **không** dừng pipeline, không đổi exit code (dùng cho `NOTIFY_FAILED`). Throw `Error` thường bị runner bọc thành `STAGE_FAILED` (`fatal: true`).
- Stage **không** tự gọi `process.exit`, không tự push (việc push chỉ ở `release`, có điều kiện).

### 5.2 Plugin

```js
module.exports = {
  name: 'cocos-playable',
  register (registry, api) { … }   // api = { loadConfig, rootDir } (chỉ đọc)
}
```

**Cách `plugins[]` trong config resolve ra file** (theo thứ tự):

1. Bắt đầu bằng `./`, `../` hoặc là đường dẫn tuyệt đối → `require(path.resolve(root, entry))` — dùng cho stub plugin trong test/fixture.
2. Ngược lại → `<root>/devflow/plugins/<name>/index.js`.

Không tìm thấy file → `PLUGIN_LOAD_FAILED`.

Registry có đúng **4 hàm**:

| Hàm | Đăng ký | Dùng ở |
|---|---|---|
| `registry.stage({name, title, run})` | 1 bước pipeline | cả 4 plugin |
| `registry.hook(event, fn)` — **chỉ một event duy nhất**: `onError` | 1 callback (nhiều callback xếp hàng theo thứ tự đăng ký) | `telegram` (báo đỏ khi stage fail) |
| `registry.check({name, severity, hint, detect(ctx)})` | 1 mục của `devflow doctor` | xem bảng dưới |
| `registry.command({name, run})` | subcommand riêng (vd `notify --setup`) | `telegram` |

**Quy tắc cứng (fail khi load, trước mọi side effect):**

1. Plugin trùng `name` → `PLUGIN_LOAD_FAILED`.
2. Stage trùng `name` → `DUPLICATE_STAGE`; check trùng `name` → `DUPLICATE_CHECK`; command trùng `name` → `DUPLICATE_COMMAND`. `command` cũng **không được** trùng verb built-in của CLI (`run`, `list`, `doctor`, `stage`) → `DUPLICATE_COMMAND`. Nhiều callback `onError` thì hợp lệ (xếp hàng theo thứ tự đăng ký).
3. Plugin không export `{ name, register }` → `PLUGIN_LOAD_FAILED`.
4. Chỉ nạp plugin có mặt trong `config.plugins`: entry dạng **tên** ⇒ `name` của plugin phải **trùng** entry, nếu không → `PLUGIN_LOAD_FAILED`; entry dạng **đường dẫn** (`./`, `../`, tuyệt đối) ⇒ nạp theo đường dẫn vô điều kiện, `name` chỉ dùng để báo lỗi/khử trùng.
5. Pipeline nhắc stage không tồn tại → `CFG_INVALID` (kiểm cả khi `--dry-run`).
6. Target thiếu field bắt buộc (bảng §6.2) → `CFG_INVALID`.

**Bộ check chuẩn** (`doctor` liệt kê đúng bộ này; `severity` quyết định exit code):

| check | plugin | severity | detect |
|---|---|---|---|
| `cocos-engine` | cocos-playable | `fail` | `cocos.engine` tồn tại trên đĩa và chạy được `--version` |
| `pack-tool` | cocos-playable | `fail` | `<dirs.tools>/pack.js` tồn tại |
| `chrome` | qa-browser | `fail` | `env.CHROME_PATH` hoặc 1 trong 2 đường dẫn Chrome chuẩn |
| `git` | git-release | `fail` | `git --version` chạy được |
| `gh` | git-release | `fail` | `gh --version` (PATH hoặc `%LOCALAPPDATA%/gh-cli/bin/gh.exe`) |
| `telegram-env` | telegram | `warn` | có `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` |

**Ngữ nghĩa `doctor`**: `doctor` (không tham số) dựng **một `ctx` đầy đủ cho từng target** trong config (giống hệt ctx của `run`, §5.3) rồi gọi `detect(ctx)` của mọi check cho từng target; mỗi dòng output là `<target>: <check> — ok|warn|fail — detail` (khi fail in thêm ` — hint: <hint>`). `doctor <target>` chỉ chạy target đó. `detect(ctx)` trả `{ ok, detail? }` hoặc `'skip'` (check không áp dụng cho target này; với cấu hình hiện tại **không** check nào trả `'skip'` — API để dành cho project khác, vd project không có bước `pack`). `doctor` exit 1 nếu có ít nhất một cặp (`target`, check) với `severity: fail` thất bại; `warn` chỉ in cảnh báo ⇒ CI chạy `doctor` **không cần** Telegram secrets (§10.1), và hai target dùng engine/pack dir khác nhau vẫn được kiểm đúng theo từng target.

### 5.3 ctx (định nghĩa chuẩn duy nhất)

```js
ctx = {
  root,                    // absolute path: `git rev-parse --show-toplevel` nếu trong repo git, nếu không thì `dirname(<config đã resolve>)`
  targetName,              // 'jump-dash'
  target,                  // object target trong config
  cfg,                     // config đầy đủ
  env,                     // process.env + .env (local) / GitHub Secrets (CI)
  log,                     // log.info/warn/error/step
  exec,                    // async exec(cmd, args, {timeoutMs, cwd, allowFail}) → {code, stdout, tail, ms}
  paths,                   // { projectDir, buildDir, packOutDir, webDir, state, qaDir, runsDir, tmpDir, chromeProfileDir } (tuyệt đối)
                           //   state/qaDir/runsDir/tmpDir/chromeProfileDir = <dirs.state>/, /qa, /runs, /tmp, /chrome-profile
                           //   stage ghi file qua paths.* (không viết literal ".devflow/...")
                           //   buildDir = cocos.buildDir ?? <projectDir>/build/<cocos.platform>  (§6.2)
                           //   webDir   = artifacts.webDir (bắt buộc trong config — §6.2; bản Pages serve; KHÁC buildDir)
  results,                 // {} — data của các stage trước
  flags,                   // { pipeline, push, dryRun, bump, from, only, json, verbose }
  timeouts                 // ĐÃ RESOLVE: top-level `timeouts` merge nông với `targets.<name>.timeouts` (§6.2)
}
```

Stage đọc timeout từ `ctx.timeouts` — **không** đọc lại `ctx.cfg.timeouts`. Các đường dẫn dạng `.devflow/qa/…`, `.devflow/tmp/…`, `.devflow/runs/…` xuất hiện trong spec là **giá trị mặc định** khi `dirs.state = ".devflow"`; code phải dùng `ctx.paths.*`.

`ctx.exec` là điểm được **inject** để test (unit test truyền `exec` giả, không cần Cocos/Chrome/git).

## 6. `devflow.config.json`

### 6.1 Nội dung đầy đủ cho repo này

```json
{
  "plugins": ["cocos-playable", "qa-browser", "git-release", "telegram"],
  "dirs": { "tools": "tools", "state": ".devflow" },
  "pipelines": {
    "deliver": ["build", "pack", "publish-web", "qa", "version", "changelog", "release", "notify"],
    "verify": ["qa"]
  },
  "git": { "branch": "master", "remote": "origin", "skipCiMarker": "[skip ci]" },
  "timeouts": { "buildMs": 600000, "packMs": 180000, "qaProbeMs": 120000, "gitMs": 120000 },
  "telegram": { "envToken": "TELEGRAM_BOT_TOKEN", "envChat": "TELEGRAM_CHAT_ID" },
  "targets": {
    "jump-dash": {
      "title": "Jump Dash",
      "slug": "jump-dash",
      "cocos": {
        "projectDir": "demo1-jumpdash",
        "engine": "C:/ProgramData/cocos/editors/Creator/3.8.8/CocosCreator.exe",
        "sceneMeta": "assets/scene/main.scene.meta",
        "platform": "web-mobile"
      },
      "artifacts": { "packOutDir": "demo1-jumpdash/dist", "webDir": "demos/jump-dash" },
      "version": {
        "tagPrefix": "jump-dash-v",
        "file": "demos/jump-dash/version.json",
        "changelog": "demos/jump-dash/CHANGELOG.md"
      },
      "qa": { "maxBytes": 2097152, "minFrames": 60, "singleFileMinFrames": 30, "timeoutMs": 60000, "singleFile": true, "ignoreConsole": [] },
      "notify": { "label": "Jump Dash", "url": "https://vdhp.github.io/playable-ads-demos/demos/jump-dash/" },
      "watch": ["demo1-jumpdash", "demos/jump-dash", "tools/pack.js"]
    },
    "bubble-pop": {
      "title": "Bubble Pop",
      "slug": "bubble-pop",
      "cocos": {
        "projectDir": "demo2-bubblepop",
        "engine": "C:/ProgramData/cocos/editors/Creator/3.8.8/CocosCreator.exe",
        "sceneMeta": "assets/scene/main.scene.meta",
        "platform": "web-mobile"
      },
      "artifacts": { "packOutDir": "demo2-bubblepop/dist", "webDir": "demos/bubble-pop" },
      "version": {
        "tagPrefix": "bubble-pop-v",
        "file": "demos/bubble-pop/version.json",
        "changelog": "demos/bubble-pop/CHANGELOG.md"
      },
      "qa": { "maxBytes": 2097152, "minFrames": 60, "singleFileMinFrames": 30, "timeoutMs": 60000, "singleFile": true, "ignoreConsole": [] },
      "notify": { "label": "Bubble Pop", "url": "https://vdhp.github.io/playable-ads-demos/demos/bubble-pop/" },
      "watch": ["demo2-bubblepop", "demos/bubble-pop", "tools/pack.js"]
    }
  }
}
```

Scene uuid **không** khai báo trong config: `cocos-playable` đọc `uuid` từ `cocos.sceneMeta` mỗi lần build (đổi scene là tự đúng).

### 6.2 Field bắt buộc / mặc định

| Field | Bắt buộc | Mặc định |
|---|---|---|
| `plugins[]` | có | — |
| `pipelines` | có ít nhất 1 | — |
| `targets.<name>.slug` | có | — (dùng làm `<basename>` cho `pack.js` ⇒ tên file zip/single). `tagPrefix` là field riêng, **không** suy từ `slug` |
| `targets.<name>.title` | không | = `slug` |
| `targets.<name>.cocos.projectDir` / `engine` / `sceneMeta` | có (nếu bật `cocos-playable`) | `platform` = `web-mobile`; `buildDir` = `<projectDir>/build/<platform>`, override được bằng `cocos.buildDir` (`ctx.paths.buildDir` lấy từ đây — §5.3) |
| `targets.<name>.artifacts.packOutDir` / `webDir` | có (cả 2) | — (`ctx.paths.packOutDir` / `ctx.paths.webDir` resolve từ đây; **không** suy từ `slug`) |
| `targets.<name>.version.tagPrefix` / `file` / `changelog` | có (nếu bật `git-release`) | —. `file` và `changelog` **bắt buộc nằm trong `artifacts.webDir`** (validate → `CFG_INVALID`): `publish-web` giữ 2 basename đó khi copy, `release` `git add` qua `webDir` |
| `targets.<name>.qa.maxBytes` | không | 2097152 |
| `targets.<name>.qa.minFrames` / `singleFileMinFrames` | không | 60 / 30 |
| `targets.<name>.qa.timeoutMs` | không | 60000 — **deadline poll frames** (giây bay của probe do `timeouts.qaProbeMs` chặn) |
| `targets.<name>.qa.singleFile` | không | true |
| `targets.<name>.qa.ignoreConsole` | không | [] |
| `targets.<name>.notify.label` | không | = `title` |
| `targets.<name>.notify.url` | không | — (không có thì tin nhắn thiếu link) |
| `targets.<name>.watch` | có | — |
| `dirs` | không | `tools` = tools, `state` = .devflow. **Không** có `demos`: bản Pages serve là `artifacts.webDir` (bắt buộc, không suy từ `slug`) |
| `git` | không | `branch` = master, `remote` = origin, `skipCiMarker` = "[skip ci]" (stage `release` ghép field này vào commit message — đọc từ config, không hardcode) |
| `timeouts` (top-level) và `targets.<name>.timeouts` | không | `buildMs` 600000, `packMs` 180000, `qaProbeMs` 120000, `gitMs` 120000. **Merge nông (shallow) theo field**: `targets.<n>.timeouts.buildMs` thắng top-level, các field còn lại lấy top-level; kết quả expose ở `ctx.timeouts` (§5.3) |
| `telegram.envToken` / `envChat` | không | `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` (tên biến env; plugin `telegram` đọc 2 field này, không hardcode) |

Mọi timeout **chỉ** định nghĩa ở `timeouts` (và `qa.timeoutMs` cho deadline poll) — không hardcode trong code stage (§11.2).

## 7. Pipeline & 8 stage

`deliver`: `build → pack → publish-web → qa → version → changelog → release → notify`

| # | stage | plugin | đọc | ghi / trả về `ctx.results` | fail khi |
|---|---|---|---|---|---|
| 1 | `build` | cocos-playable | `projectDir`, uuid từ `sceneMeta` | chạy Cocos CLI → `ctx.paths.buildDir`; `{ buildDir, uuid, ms }` | exit ≠ 0 hoặc quá `timeouts.buildMs`, thiếu `<buildDir>/index.html` |
| 2 | `pack` | cocos-playable | `ctx.paths.buildDir` | `patchSplash(buildDir)` rồi `node <dirs.tools>/pack.js <buildDir> <packOutDir> <slug>`; `{ singleFile, zip, bytes:{single,zip} }` | exit ≠ 0 hoặc quá `timeouts.packMs`, thiếu 1 trong 2 file |
| 3 | `publish-web` | cocos-playable | `ctx.paths.buildDir` | `patchSplash(buildDir)` (idempotent) rồi copy → `ctx.paths.webDir`, **giữ** 2 file có basename trùng `version.file`/`version.changelog`, xoá file thừa khác; `{ webDir, files }` | copy lỗi, thiếu `index.html` (`PUBLISH_FAILED`) |
| 4 | `qa` | qa-browser | `ctx.paths.webDir`, `<packOutDir>/<slug>-single.html` | `paths.qaDir/<slug>-{http,file}.png`; `{ sizeOk, http:{loadMs,frames,consoleErrors}, file:{loadMs,frames,consoleErrors}, screenshots:[paths] }` (khớp §9.3) | `single > maxBytes`, có console error/exception, `frames < minFrames`, quá `qa.timeoutMs` poll hoặc `timeouts.qaProbeMs` |
| 5 | `version` | git-release | tag `<tagPrefix>*` gần nhất, `git log <prevTag>..HEAD` lọc `watch`, kích thước file `single`/`zip` trên đĩa (cho `bytes`) | ghi **`target.version.file`**; `{ version, tag, prevTag, bump, changed, stop? }` — `stop:true` kèm `reason` khi `changed:false` | git lỗi hoặc quá `timeouts.gitMs` |
| 6 | `changelog` | git-release | `ctx.results.version` + danh sách commit | prepend mục vào **`target.version.changelog`**; `{ entries, notes }` — `notes` = đúng đoạn markdown vừa sinh (để `release` truyền `--notes-file`) | `VERSION_MISSING` nếu thiếu `results.version` (chỉ xảy ra khi stage bị gọi trực tiếp, vì CLI đã chặn `--from changelog`) |
| 7 | `release` | git-release | 4–6 + đường dẫn `singleFile`/`zip` từ `pack` | `git add` → commit → tag annotated → (chỉ khi push) push + `gh release create`; `{ commit, tag, pushed, skipped, stop? }` — `stop:true` kèm `reason: 'nothing staged'` khi không có gì staged | git lỗi, push lỗi (`PUSH_FAILED`), `VERSION_MISSING` (thiếu `results.version`/`results.changelog.notes` khi stage bị gọi trực tiếp qua `registry`/`stage`) |
| 8 | `notify` | telegram | toàn bộ `ctx.results` | gửi tin nhắn Telegram; `{ sent, skipped? }` | chỉ **warn**, không đổi exit code |

Chi tiết có tính quyết định:

- **`publish-web` tự gọi `patchSplash(buildDir)`** (helper `plugins/cocos-playable/lib/splash.js`, idempotent: nếu `splashScreen.totalTime` đã = 0 thì không ghi lại) ⇒ `--only publish-web` / `--from publish-web` vẫn cho ra bản không splash, không phụ thuộc `pack` đã chạy trước. Nếu target **không** khai báo `version.file`/`version.changelog` (project không bật `git-release`) thì `publish-web` chỉ copy + xoá file thừa, không giữ file nào.
- **`qa` chạy TRƯỚC `version`/`release`** ⇒ QA fail thì không có version/tag/commit nào được tạo.
- **`version` khi `changed:false`**: stage trả `{ changed:false, stop:true, reason:'no changes for <target>' }` ⇒ runner dừng pipeline, exit 0 (rule `stop` §5.1); **không** chạy `release`, **không** gửi Telegram (không phải lỗi nên `onError` không bắn).
- **`release` chỉ `git add`** đúng các đường dẫn của target: `artifacts.webDir` (chứa `version.file` + `version.changelog`, vì 2 file đó bắt buộc nằm trong `artifacts.webDir` — §6.2), `artifacts.packOutDir`, và **config đã resolve** (`--config` nếu có, mặc định `devflow.config.json`) — **không** `git add -A`. Việc add file config là **có chủ ý**: thay đổi config đi cùng release đó (nếu đang sửa dở config, commit nó trước khi chạy `run`).
- **Release notes**: `ctx.results.changelog.notes` (đúng mục markdown vừa sinh ở stage `changelog`) được ghi ra `<paths.tmpDir>/notes-<slug>.md` rồi truyền vào `gh release create --notes-file`. **Không** có nhánh đọc lại từ đĩa: `release` chỉ chạy sau `changelog` trong cùng một lần chạy; thiếu `results.changelog.notes` ⇒ `VERSION_MISSING` (§11.1).
- **Telegram không gửi trùng**: plugin `telegram` chỉ đăng ký hook `onError` (tin đỏ khi stage fail, gồm stage lỗi + code + message); **không** đăng ký `onFinish`. Tin xanh chỉ do stage `notify` gửi ⇒ mỗi lần chạy tối đa 1 tin.
- **`notify`** gửi: target, version, sizes (single/zip), QA tóm tắt (frames, loadMs), commit, tag, link live (`notify.url`).
- **Timeout của mọi tiến trình con** lấy từ `timeouts.*` (§6.2), không hardcode.

### 7.1 Luồng dữ liệu

```
devflow.config.json
        │
        ├─► loader → require plugins → registry(stage/hook/check/command)
        │
        └─► runner: pipeline "deliver" cho target "jump-dash"
                 │
   ┌─────────────┴──────────────────────────────────────────────────────────┐
   │ ctx = { root, targetName, target, cfg, env, log, exec, paths,         │
   │         results, flags, timeouts } (§5.3 — định nghĩa duy nhất)       │
   └─────────────┬──────────────────────────────────────────────────────────┘
                 │
   build ──► <buildDir> ──► pack ──► dist/{single.html, .zip}
     │                              │
     └──► publish-web ──► <webDir> ──► qa ──► fail ⇒ dừng (không bump version)
                                                     │ pass
                                                     ▼
                          version → changelog → release → notify
                                  │            │          │
                        version.json   CHANGELOG.md   commit+tag (+ push, gh release)
```

### 7.2 Nhiều target (`run all` / `run changed`)

- `run all`: chạy **tuần tự** theo thứ tự khai báo trong `targets`. Target đầu tiên fail ⇒ **dừng ngay**, các target sau không chạy; exit 1; report ghi rõ target nào đã chạy (`targets`) và target nào chưa tới (`notReached`) — xem schema §11.2.
- Khớp `watch`: so theo **segment** đường dẫn (prefix) trên đường dẫn tương đối từ `root`, dấu `/`: entry `demo1-jumpdash` khớp mọi file trong thư mục đó; `tools/pack.js` khớp đúng file đó.
- `run changed`: tập target = (`git diff --name-only HEAD~1 HEAD`) ∩ `target.watch`. Nếu diff chạm `devflow/` hoặc **config đã resolve** (`--config` nếu có, mặc định `devflow.config.json`) ⇒ **mọi** target. `HEAD~1` không resolve được (clone nông, repo 1 commit) ⇒ **mọi** target. Diff rỗng (hoặc không trúng target nào) ⇒ in `no changed targets`, exit 0, không chạy gì.

## 8. Version & changelog (`git-release`)

### 8.1 Nguồn version

`git tag --list "<tagPrefix>*" --sort=-v:refname` → lấy tag đầu tiên. Chưa có tag → bản release đầu là `1.0.0` (bỏ qua bump). Đã có tag `jump-dash-v1.0.1` → prev = `1.0.1`, áp bump.

### 8.2 Quy tắc bump

Xét commit trong `prevTag..HEAD` **đã lọc theo `target.watch`** (`git log --name-only`):

| Dấu hiệu trong message | Bump |
|---|---|
| `BREAKING CHANGE:` trong body hoặc `type!:` (`feat!:`, `fix!:`) | major |
| `feat:` / `feat(scope):` | minor |
| `fix:`, `perf:`, `refactor:`, `docs:`, `chore:`, hoặc văn xuôi | patch |

`--bump patch|minor|major` luôn override. Không có commit nào chạm `watch` ⇒ `changed: false`.

### 8.3 `target.version.file` (trong repo này: `demos/<slug>/version.json`)

```json
{
  "version": "1.0.1",
  "tag": "jump-dash-v1.0.1",
  "sourceCommit": "987b029",
  "builtAt": "2026-12-29T17:40:00.000Z",
  "bytes": { "single": 1884574, "zip": 472070 }
}
```

`sourceCommit` = `git rev-parse --short HEAD` **tại thời điểm stage `version` chạy** — tức commit nguồn đang được release. Không ghi commit của bản release, vì commit đó chỉ được tạo ở stage `release` (sau stage này) ⇒ không tự mâu thuẫn.

### 8.4 `target.version.changelog` (trong repo này: `demos/<slug>/CHANGELOG.md`; prepend, mục mới nhất trên cùng)

```md
## [1.0.1] — 2026-12-29
### Added
- QR codes for live demo links (`17323be`)
### Fixed
- Keep full 720x1280 stage visible on tablet (`93ac54c`)
### Changes
- Regenerate QR codes with 4-module quiet zone (`987b029`)
```

Ánh xạ: `feat`→Added, `fix`→Fixed, `perf`→Performance, `refactor`→Refactor, `docs`→Docs, còn lại→Changes. Mỗi dòng: message (bỏ prefix `type(scope):`) + short hash. Mục rỗng không in.

### 8.5 `release`

```
git add <webDir> <packOutDir> <resolved config path>
git commit -m "release(<slug>): v<version> <git.skipCiMarker>"
git tag -a <tagPrefix><version> -m "<Title> v<version>"
# chỉ khi --push hoặc env DEVFLOW_PUSH=1 (cả 2 lệnh dưới đây):
git push <remote> <branch> --follow-tags
gh release create <tag> <single-file> <zip> --title "<Title> v<version>" --notes-file <paths.tmpDir>/notes-<slug>.md
```

`gh release create` nằm **trong cùng điều kiện** với `git push` (không có `--push` ⇒ không tạo GitHub release). `gh` lấy từ `PATH`; nếu không có thì `%LOCALAPPDATA%/gh-cli/bin/gh.exe`. File `<paths.tmpDir>/notes-<slug>.md` do `release` ghi ra từ `ctx.results.changelog.notes` (§7).

## 9. QA headless (`qa-browser`)

### 9.1 Hai probe

| Probe | Mở gì | Vì sao |
|---|---|---|
| `http` | `ctx.paths.webDir` qua static server `127.0.0.1:<port>` (chính là bản Pages serve) | kiểm thứ người chơi nhận được từ link |
| `file` | `<packOutDir>/<slug>-single.html` qua `file://` | kiểm thứ gửi cho ad network (mở trực tiếp, 0 request) |

### 9.2 Trình tự một probe

1. **Kiểm size trước khi mở browser**: `size(single) ≤ qa.maxBytes` (mặc định 2 097 152 B). Fail ngay (`QA_FAILED`), không tốn thời gian mở Chrome.
2. Start static server (probe `http`): bind `127.0.0.1` port `0` (OS cấp), chỉ serve trong `ctx.paths.webDir` (xem §9.4).
3. Mở Chrome:
   ```
   chrome.exe --headless=new --remote-debugging-port=0
              --user-data-dir=<ctx.paths.chromeProfileDir>
              --no-first-run --disable-extensions --enable-unsafe-swiftshader
              about:blank
   ```
   (`--enable-unsafe-swiftshader` để WebGL chạy được khi headless.)
4. Lấy `remote-debugging-port` từ dòng stderr `DevTools listening on ws://127.0.0.1:<port>/…`.
5. `GET http://127.0.0.1:<port>/json/list` → chọn entry có `type === "page"` → lấy `webSocketDebuggerUrl` của **page target**.
   ⚠️ Không dùng `webSocketDebuggerUrl` của `/json/version`: đó là socket **browser-level**, `Page.enable` / `Runtime.enable` sẽ fail ở đó.
6. `new WebSocket(pageWs)` (built-in Node 24) → `Page.enable`, `Runtime.enable`, `Log.enable`.
7. Gom lỗi: `Runtime.exceptionThrown`, `Runtime.consoleAPICalled` (type `error`), `Log.entryAdded` (level `error`) → `consoleErrors[]`; bỏ qua entry khớp `qa.ignoreConsole` (regex).
8. `Page.navigate(url)`; poll `Runtime.evaluate` mỗi 250 ms tới khi `window.cc?.director?.getTotalFrames() >= minFrames`, deadline `qa.timeoutMs` (60 000 ms) → quá deadline = fail. Cả probe bị chặn cứng bởi `timeouts.qaProbeMs` (120 000 ms, kill Chrome).
9. Assert: `consoleErrors.length === 0`; canvas tồn tại và `width*height > 0`; `frames >= minFrames` (`http`: `qa.minFrames`; `file`: `qa.singleFileMinFrames`).
10. `Page.captureScreenshot` → `<ctx.paths.qaDir>/<slug>-<probe>.png` (đường dẫn tuyệt đối; log in bản rút gọn tương đối từ `root`).
11. `finally`: đóng WebSocket, kill Chrome, đóng static server — kể cả khi fail.

### 9.3 Dữ liệu trả về

```js
{ sizeOk: true,
  http: { loadMs, frames, consoleErrors: [] },
  file: { loadMs, frames, consoleErrors: [] },
  screenshots: ['<paths.qaDir>/jump-dash-http.png', '<paths.qaDir>/jump-dash-file.png'] }
```

`qa.singleFile: false` ⇒ bỏ probe `file` (và check `chrome` vẫn ở severity `fail` nhưng `doctor` sẽ báo thiếu Chrome — chấp nhận, vì QA http vẫn cần Chrome).

### 9.4 Static server của QA

- `http.createServer` bind `127.0.0.1` port `0`; chỉ serve file nằm trong `ctx.paths.webDir` (chặn `..` bằng `path.resolve` + kiểm prefix).
- MIME map: `.html` → `text/html; charset=utf-8`; `.js`/`.mjs` → `text/javascript; charset=utf-8`; `.json` → `application/json`; `.css` → `text/css; charset=utf-8`; `.png` → `image/png`; `.jpg`/`.jpeg` → `image/jpeg`; `.svg` → `image/svg+xml`; `.webp` → `image/webp`; `.wasm` → `application/wasm`; `.bin` và còn lại → `application/octet-stream`. (Query string bị cắt trước khi map đuôi.)
- Không ghi log request (trừ khi `--verbose`); header `Cache-Control: no-store`.

## 10. CI + bảo mật

### 10.1 `.github/workflows/devflow.yml`

```yaml
name: devflow
on:
  push:      { branches: [master] }     # KHÔNG có pull_request / pull_request_target
  workflow_dispatch: {}

permissions: { contents: write }        # để push commit release + tạo gh release
concurrency: { group: devflow-master, cancel-in-progress: false }

jobs:
  deliver:
    runs-on: [self-hosted, windows, cocos]
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0      # cần tag + git log cho version/changelog
          clean: false        # giữ library/ + build/ (gitignored) → build ~25-30s thay vì ~3 phút
      - name: git identity
        run: git config user.name "devflow"; git config user.email "devflow@users.noreply.github.com"
      - run: node devflow/cli.js doctor
      - run: node devflow/cli.js run changed --push
        env:
          DEVFLOW_PUSH: "1"
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}   # BẮT BUỘC: secrets.GITHUB_TOKEN không tự có trong env của step run:
          TELEGRAM_BOT_TOKEN: ${{ secrets.TELEGRAM_BOT_TOKEN }}
          TELEGRAM_CHAT_ID: ${{ secrets.TELEGRAM_CHAT_ID }}
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: devflow-report
          path: |
            .devflow/runs/
            .devflow/qa/
```

- Bước `doctor` **không** nhận secrets Telegram ⇒ vẫn xanh vì check `telegram-env` có severity `warn` (§5.2).
- `GH_TOKEN` phải truyền **tay**: `secrets.GITHUB_TOKEN` không tự xuất hiện trong `env` của step `run:`; thiếu nó thì `gh release create` chạy không xác thực và fail đúng ở stage duy nhất có push. `git push` thì dùng credential `actions/checkout` để lại (`persist-credentials` mặc định `true`).
- `upload-artifact` chỉ lấy `.devflow/runs/` + `.devflow/qa/`, **không** lấy `.devflow/chrome-profile/` (hàng trăm MB rác).
- `git identity` cần thiết vì runner có thể chưa cấu hình `user.name`/`user.email` ⇒ commit release sẽ fail.
- Workflow giả định `dirs.state` mặc định (`.devflow`); nếu đổi `dirs.state` thì sửa luôn `path:` của `upload-artifact`.

### 10.2 Cài runner (một lần)

1. Lấy registration token: `gh api -X POST /repos/VDHP/playable-ads-demos/actions/runners/registration-token --jq .token`
2. Tải `actions-runner-win-x64-*.zip` từ release của `actions/runner`, giải nén vào `%LOCALAPPDATA%\actions-runner` (ngoài repo).
3. `config.cmd --url https://github.com/VDHP/playable-ads-demos --token <token> --name vdhp-pc --labels windows,cocos --work _work`
4. `svc.cmd install` rồi `svc.cmd start` (chạy nền như Windows service).
5. Kiểm: `gh api /repos/VDHP/playable-ads-demos/actions/runners --jq '.runners[] | {name,status,labels}'`
6. Cấu hình git identity cho tài khoản chạy service (`git config --global user.name/user.email`) — hoặc bỏ qua vì workflow đã set (§10.1).

### 10.3 Bảo mật (repo PUBLIC — phần phải kỷ luật)

1. Workflow **chỉ** trigger `push` nhánh `master` + `workflow_dispatch`. **Tuyệt đối không thêm `pull_request` / `pull_request_target`**: fork PR sẽ chạy code lạ trên máy bạn (self-hosted runner không sandbox).
2. `permissions: contents: write` ở mức tối thiểu; không dùng `write-all`.
3. Runner đặt **repo-level** (không organization runner), gắn label `windows,cocos` để job ngoài không khớp.
4. Runner chỉ gọi ra `github.com` — không mở port inbound, không webhook/tunnel.
5. Secrets: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` trong GitHub Secrets; local dùng `.env` (gitignored). Thiếu secret → notify bị skip (warn), pipeline vẫn xanh.
6. Cảnh báo về rule (1) phải ghi thành mục lớn trong `devflow/README.md`.

### 10.4 Chống vòng lặp CI

- Commit của `release` có `<git.skipCiMarker>` (mặc định `[skip ci]`) → GitHub Actions tự bỏ qua workflow cho push đó.
- `concurrency` group `devflow-master`, `cancel-in-progress: false` → hai push liên tiếp xếp hàng, không giẫm lên workdir của nhau.

## 11. Xử lý lỗi

### 11.1 `DevflowError`

```js
class DevflowError extends Error {
  constructor (code, message, { hint, cause, fatal = true } = {}) { super(message); … }
}
```

| code | khi nào | hint in ra | exit |
|---|---|---|---|
| `CFG_INVALID` | config thiếu field/sai kiểu/pipeline trỏ stage lạ/vi phạm rule (vd `version.file` ngoài `artifacts.webDir`), hoặc file config không tồn tại / JSON không parse được | tên field + giá trị mong đợi (hoặc đường dẫn config đã tìm) | 2 |
| `CLI_USAGE` | tham số CLI sai: target không tồn tại, `--bump` sai giá trị, `--from` không có trong pipeline, hoặc `--from` là `changelog`/`release`/`notify` (chỉ nhận `build|pack|publish-web|qa|version` — §12) | usage của lệnh + danh sách `--from` hợp lệ | 2 |
| `PLUGIN_LOAD_FAILED` | `require` plugin lỗi, shape sai, trùng tên plugin | tên plugin + đường dẫn file | 2 |
| `DUPLICATE_STAGE` / `DUPLICATE_CHECK` / `DUPLICATE_COMMAND` | 2 plugin đăng ký cùng tên stage/check/command | tên + 2 plugin | 2 |
| `TOOL_MISSING` | không thấy Cocos / Chrome / `gh` | đường dẫn đã tìm + field cần sửa | 1 |
| `BUILD_FAILED` / `PACK_FAILED` / `PUBLISH_FAILED` | tiến trình con exit ≠ 0, copy lỗi, thiếu file đầu ra | 30 dòng cuối output con / đường dẫn nguồn-đích | 1 |
| `QA_FAILED` | size/console/frames/timeout | danh sách lỗi cụ thể + đường dẫn screenshot | 1 |
| `GIT_FAILED` / `PUSH_FAILED` | git/gh lỗi | lệnh đã chạy + lệnh tương đương làm tay | 1 |
| `VERSION_MISSING` | stage `changelog`/`release` chạy mà thiếu `results.version` hoặc `results.changelog.notes` — chỉ xảy ra khi stage được gọi trực tiếp qua `registry`/`stage`, vì CLI đã chặn `--from` bằng `CLI_USAGE` | gợi ý `node devflow/cli.js run <target>` đầy đủ (`results` **không** được lưu giữa các lần gọi CLI, nên không có cách chạy bù riêng `version` rồi `release`) | 1 |
| `STAGE_FAILED` | stage throw `Error` thường (không phải `DevflowError`) | message + stack rút gọn | 1 |
| `NOTIFY_FAILED` | Telegram lỗi | chỉ warn; `fatal: false` (§5.1) nên **không** gọi `onError`, không dừng pipeline | 0 |

### 11.2 Hành vi runner

- Fail fast: stage lỗi `fatal: true` → dừng pipeline (và với `run all`: dừng luôn các target sau, §7.2), chạy hook `onError`, in report, ghi `paths.runsDir/<YYYYMMDD-HHMMSS>.json`. Lỗi `fatal: false` → chỉ warn, **không** gọi `onError`, **không** dừng, không đổi exit code.
- Stage trả `stop: true` (không phải lỗi) → dừng pipeline, exit 0, không gọi `onError`, in `reason`.
- Report (`paths.runsDir/<YYYYMMDD-HHMMSS>.json`, và **stdout** khi `--json`; log và mọi output khác đi **stderr**): `{ startedAt, finishedAt, ok, targets: [{ target, pipeline, ok, stages: [{ name, ms, ok, fatal?, stop?, data?, error?: { code, message, hint } }] }], notReached: ["<target chưa tới do target trước fail>"] }`. `run <target>`/`stage` dùng đúng shape này với `targets` có 1 phần tử và `notReached: []`; `pipeline` = tên pipeline đang chạy, riêng `stage <name>`/`--only` thì `pipeline` = `"(stage)"`; `ok` top-level = mọi phần tử `targets` đều `ok` **và** `notReached` rỗng. `run changed` không chọn được target nào ⇒ **không** ghi report, chỉ in `no changed targets`, exit 0. `screenshots[]` trong `data` là đường dẫn **tuyệt đối**.
- Exit code: `0` thành công (hoặc `changed:false` / `skipped`), `1` stage lỗi, `2` lỗi config/load plugin/CLI (bảng §11.1).
- Timeout: **mọi** giá trị lấy từ `timeouts` trong config (§6.2) — mặc định `build` 10′ (`buildMs`), `pack` 3′ (`packMs`), mỗi probe QA 120 s (`qaProbeMs`), mỗi lệnh git/gh 2′ (`gitMs`); deadline poll frames là `qa.timeoutMs` (60 s). Hết giờ → kill cả cây tiến trình (`taskkill /T /F` trên Windows).
- Log tiến trình con: stream ra terminal, chỉ giữ **30 dòng cuối** để đưa vào hint/report.
- Không rollback những gì đã xong: `push` lỗi ⇒ commit + tag vẫn ở local, hint in lệnh push tay.
- QA fail: giữ nguyên artifact + screenshot; sửa xong chạy `run <target> --from qa`.
- Không có cơ chế "tiếp tục stage sau lỗi `fatal:true`": chỉ `fatal:false` (vd `NOTIFY_FAILED`) mới đi tiếp, và `stop:true` dừng sạch với exit 0.

## 12. CLI

```
node devflow/cli.js [--config <path>] <command> …   # --config: mặc định devflow.config.json ở gốc repo
node devflow/cli.js list                       # plugins, stages, checks, commands, targets, pipelines
node devflow/cli.js doctor [target]            # chạy mọi check của các plugin đã nạp (exit 1 nếu có check fail)
node devflow/cli.js run <target|all|changed> [--pipeline deliver] [--push] [--dry-run]
                                              [--bump patch|minor|major] [--from <stage>] [--only <stage>] [--json] [--verbose]
node devflow/cli.js stage <name> <target>      # chạy đúng 1 stage
node devflow/cli.js notify --setup [--write]   # trợ giúp lấy Telegram token + chat_id
```

- `--config`, `--verbose`, `--json`: **global flag**, nhận cả **trước và sau** tên command (`cli.js --config x.json list` ≡ `cli.js list --config x.json`).
- `changed`: xem §7.2 (`HEAD~1` không resolve được — clone nông, repo 1 commit — ⇒ chạy **mọi** target; `fetch-depth: 0` ở §10.1 làm `HEAD~1` luôn có trên CI).
- `--pipeline verify`: ví dụ `node devflow/cli.js run jump-dash --pipeline verify` → chỉ chạy `qa`.
- `--dry-run`: validate config/plugin/pipeline + in thứ tự stage và đường dẫn sẽ ghi; **không** chạy tiến trình con, không ghi file.
- `--from <stage>`: **chỉ nhận** `build | pack | publish-web | qa | version`; giá trị khác (kể cả `changelog`, `release`, `notify`) ⇒ `CLI_USAGE` (exit 2) kèm hint `--from version`. Lý do: `changelog`/`release`/`notify` cần data của `version`/`changelog`, và **không** có nhánh đọc lại data đó từ đĩa. Các stage nhận `--from` phải tự đủ: `pack`/`publish-web` đọc build trên đĩa (và tự gọi `patchSplash`); `qa` đọc artifact trên đĩa; `version` tính lại `bytes` từ đĩa.
- `--only <stage>`: chỉ chạy 1 stage (tương đương `stage <name> <target>`).
- `--json`: in report cuối cùng dạng JSON ra stdout (cho CI/script khác đọc).
- `--verbose`: log request của static server QA (§9.4) + toàn bộ output tiến trình con (mặc định chỉ giữ 30 dòng cuối).
- `notify --setup [--write]`:
  1. In hướng dẫn tạo bot qua @BotFather và cách lấy token.
  2. Thiếu `TELEGRAM_BOT_TOKEN` → dừng, in đúng 2 dòng cần thêm vào `.env` (hoặc GitHub Secrets).
  3. Có token → gọi `getMe` (in `@username` của bot) rồi poll `getUpdates` mỗi 2 s, tối đa 60 s, chờ bạn nhắn 1 tin cho bot.
  4. In `TELEGRAM_CHAT_ID` tìm được (+ gợi ý dùng group nếu `chat.id` âm).
  5. `--write` ⇒ append 2 dòng vào `.env` (bỏ qua nếu đã có); không `--write` ⇒ chỉ in ra.

## 13. Kiểm thử (`node --test "devflow/test/*.test.js"`)

| Loại | File | Nội dung | Phụ thuộc |
|---|---|---|---|
| Unit | `registry.test.js` | đăng ký 4 loại; trùng stage/check/command/plugin → throw đúng code; hook trùng event **không** lỗi; plugin sai shape → throw; pipeline trỏ stage lạ → throw | không |
| Unit | `runner.test.js` | đúng thứ tự; lỗi `fatal:true` thì dừng (cả `run all` nhiều target) + gọi `onError`; lỗi `fatal:false` thì chỉ warn, tiếp tục, exit 0; stage trả `stop:true` thì dừng, exit 0, **không** gọi `onError`; `--dry-run` không gọi `run`; `--from`/`--only`; `ctx.results` truyền sang stage sau; exit code 1 vs 2 | `exec` giả |
| Unit | `version.test.js` | bảng test `nextVersion(prevTag, commits, bump)`: chưa tag → `1.0.0`; `fix:` → patch; `feat:` → minor; `BREAKING CHANGE`/`feat!` → major; `--bump` override; không commit nào chạm `watch` → `changed:false` | không |
| Unit | `changelog.test.js` | gom prefix → mục; render markdown đúng format; lọc theo `watch`; mục rỗng bị bỏ | không |
| Unit | `config.test.js` | message lỗi từng field (thiếu target, **thiếu field** `cocos.engine`, `maxBytes` sai kiểu, `timeouts` sai kiểu, `version.file`/`version.changelog` nằm ngoài `artifacts.webDir` → `CFG_INVALID`). Việc engine/tool **có tồn tại trên đĩa** chỉ do check `doctor` và `TOOL_MISSING` lúc chạy kiểm — config chỉ validate kiểu/giá trị | không |
| Unit | `core.test.js` | `loader`: thiếu plugin/sai shape → `PLUGIN_LOAD_FAILED`; `context`: derive `buildDir` = `<projectDir>/build/<platform>`, override `cocos.buildDir`, merge nông `timeouts` → `ctx.timeouts`; `loader`: resolve `plugins[]` (entry tên → `<root>/devflow/plugins/<name>/index.js`; `./`, `../`, tuyệt đối → require trực tiếp; thiếu file → `PLUGIN_LOAD_FAILED`; entry tên mà `name` của plugin không trùng → `PLUGIN_LOAD_FAILED`); `root` derive (`git rev-parse --show-toplevel`, fallback `dirname(config)`); `cli`: parse flags (`--config` đặt trước hoặc sau command đều được), `--from release` → `CLI_USAGE`, `--bump` sai → `CLI_USAGE`, config không tồn tại → `CFG_INVALID`, exit code `doctor` theo severity | không |
| Unit | `exec.test.js` | bắt exit code/stdout; timeout thì kill tiến trình con; giữ 30 dòng cuối | `fixtures/sleeper.js`, `fixtures/printer.js` |
| Unit | `publish-web.test.js` | copy `<buildDir>` → `ctx.paths.webDir` giữ `CHANGELOG.md` + `version.json`; xoá file thừa trong đích; `patchSplash` idempotent (gọi 2 lần cho cùng kết quả, `totalTime` = 0) | fs tạm |
| Tích hợp | `release.test.js` | git repo tạm trong `<paths.tmpDir>/`, **chưa có tag**, 1 commit chạm `watch`: (a) lần 1 → `version` = `1.0.0` (§8.1), commit `release(x): v1.0.0 [skip ci]` (giá trị mặc định của `git.skipCiMarker`), tag annotated `x-v1.0.0`, CHANGELOG đúng, `version.json` có `sourceCommit` = commit nguồn, **không** có push/`gh release` nào; (b) thêm commit `fix: …` trong `watch` → lần 2 cho `x-v1.0.1`; (c) không có commit mới → `version` trả `{ changed:false, stop:true }`, không tag mới, exit 0; (d) `--push` với `exec` giả → có `git push` + `gh release create … --notes-file <paths.tmpDir>/notes-<slug>.md`, file notes chứa mục `## [1.0.1]`. Repo tạm có `devflow.config.json` riêng (thoả rule `version.file`/`version.changelog` nằm trong `artifacts.webDir`) vì `release` `git add` cả config | `git` |
| Unit + git repo tạm | `changed.test.js` | chọn target theo diff: diff ∩ `watch`; diff chạm `devflow/` hoặc `devflow.config.json` ⇒ mọi target; diff rỗng ⇒ không target, exit 0; `HEAD~1` không resolve ⇒ mọi target | git repo tạm |
| Unit | `telegram.test.js` | render tin xanh từ `ctx.results` (version, sizes, link) và tin đỏ từ lỗi `onError`; thiếu `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_ID` ⇒ `{ skipped:true }` + warn, không throw; HTTP lỗi ⇒ `NOTIFY_FAILED` `fatal:false` ⇒ exit 0 | `fetch` giả |
| E2E | `qa.e2e.test.js` | (a) QA thật trên `ctx.paths.webDir` của `jump-dash` ⇒ pass; (b) fixture HTML cố tình `throw` (đặt trong `webDir` tạm) ⇒ `QA_FAILED` | Chrome; bật bằng `DEVFLOW_E2E=1` |

Cách chứng minh khi làm xong:

1. `node --test "devflow/test/*.test.js"` xanh (E2E chạy riêng với `DEVFLOW_E2E=1`).
2. `node devflow/cli.js doctor` → mọi check `fail` xanh, `telegram-env` có thể warn.
3. `node devflow/cli.js run jump-dash --dry-run` → in đúng 8 stage.
4. `node devflow/cli.js run jump-dash` (không `--push`) → sinh artifact, `demos/jump-dash/version.json`, `CHANGELOG.md`, `git log -1` là commit release, `git tag` có `jump-dash-v1.0.x`, **không** có gì bị push (kiểm `git status -sb` vẫn `ahead`).
5. `node devflow/cli.js run bubble-pop` → tương tự, tag `bubble-pop-v1.0.x` độc lập.
6. Làm hỏng `demos/jump-dash/index.html` (chèn `throw new Error('boom')`) → `run jump-dash --from qa` ⇒ exit 1, `QA_FAILED`, không tạo version/tag mới.
7. `node devflow/cli.js notify --setup` → in hướng dẫn tạo bot + thêm 2 dòng `.env`.

## 14. Cố tình KHÔNG làm (lần 1)

- Không `npm install`, không dependency ngoài built-in Node 24.
- Không xoá `tools/pack.js` (plugin gọi nó; nhập hẳn vào framework để sau).
- Không Docker, không Linux/macOS, không web UI/dashboard.
- Không chạy song song stage/target, không cache theo hash, không retry tự động.
- Không tự suy target bị ảnh hưởng theo nội dung code (chỉ `git diff --name-only` ∩ `watch`).
- Không sửa code game, không đổi cấu trúc `demo1-jumpdash/` `demo2-bubblepop/`, không publish npm.
- Không Slack/email, không multi-repo.
- Không tạo QR code mới trong pipeline (bước này ngoài phạm vi).

## 15. Tái dùng cho project khác

1. Copy thư mục `devflow/` sang repo mới (giữ nguyên `core/` + `plugins/` dùng được).
2. Viết `devflow.config.json` mới: `plugins` chỉ bật cái cần (`qa-browser`, `git-release`, `telegram`), `targets` khai báo project mới.
3. Nếu project không phải Cocos: bỏ `cocos-playable`, thêm `devflow/plugins/<loại>/index.js` đăng ký stage tên `build` (cùng tên stage ⇒ dùng lại nguyên pipeline `deliver`). Target **không** có `cocos` ⇒ `ctx.paths.projectDir`/`buildDir` = `undefined`; plugin mới tự đọc field config riêng của nó.
4. Sửa `dirs`, `git`, `watch`, `timeouts` cho đúng repo mới.

## 16. Rủi ro & câu hỏi mở

1. **WebGL trong Chrome headless** có thể chạy chậm hoặc ít frame tuỳ máy ⇒ `minFrames` để trong config (http 60, file 30) + `ignoreConsole`; fallback nếu nhiễu: chỉ assert console error và chờ cố định. Kiểm chứng ngay bằng `qa.e2e.test.js` (bước đầu tiên của phần QA khi implement).
2. **Lần build đầu trên runner** (khi `library/` trống) ~3 phút ⇒ `timeouts.buildMs` mặc định 600 000 ms và `timeout-minutes: 30` của job là đủ; nếu vẫn quá thì tăng `buildMs` trong config.
3. **`gh release create` trên CI** cần token **truyền tay**: `GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}` trong `env` của step `run` (§10.1) — `secrets.GITHUB_TOKEN` không tự có trong `env`. Chưa xác minh `gh` có trong `PATH` **dưới tài khoản service** của runner — `doctor` check `gh` sẽ trả lời; không có thì `git-release` fallback `%LOCALAPPDATA%/gh-cli/bin/gh.exe` (nếu service chạy dưới tài khoản khác thì phải cài `gh` vào đường dẫn chung).
4. **Repo public + self-hosted runner** an toàn **chỉ vì** không có trigger `pull_request`; thêm trigger đó về sau = phải review lại toàn bộ mục 10.3.
5. **`publish-web` giữ file riêng trong `ctx.paths.webDir`** (`version.changelog`, `version.file`) — có test riêng `publish-web.test.js` (§13) + kiểm bằng mắt ở bước 4 của danh sách chứng minh.
6. **`--from <stage>`**: chỉ nhận `build|pack|publish-web|qa|version` (§12); `--from changelog|release|notify` bị chặn bằng `CLI_USAGE` (exit 2). Các stage nhận `--from` phải tự đủ khi stage trước bị bỏ; **không** có nhánh đọc lại dữ liệu của stage trước từ đĩa.
7. **Telegram**: `notify --setup` cần người dùng nhắn 1 tin cho bot để `getUpdates` trả về `chat_id` — nêu rõ trong hướng dẫn của lệnh (§12).
8. **`qa.timeoutMs` vs `timeouts.qaProbeMs`** là hai thứ khác nhau (deadline poll frames vs hạn cứng của cả probe, kill Chrome) — nếu máy chậm khiến poll hết 60 s thì tăng `qa.timeoutMs`, không phải `qaProbeMs`.
9. **`packOutDir` được commit mỗi lần release** (`demo*/dist/` không có trong `.gitignore`): ~2,4 MB/demo/lần đi vào repo public. Chấp nhận ở lần 1 (demo nhỏ, cùng payload đã upload lên GitHub release); muốn tránh thì thêm `demo*/dist/` vào `.gitignore` và bỏ khỏi danh sách `git add` của `release` — đổi phạm vi, làm sau.

## 17. Thứ tự thực hiện gợi ý (cho bước writing-plans)

Phạm vi lớn, nên chia 5 đợt — mỗi đợt kết thúc bằng thứ chạy được và test xanh:

| Đợt | Làm gì | Xong khi |
|---|---|---|
| **P1 — Lõi** | `core/*` (config, errors, registry, loader, context, exec, log, runner) + `cli.js` (`list`, `doctor`, `run --dry-run`) + fixture `devflow/test/fixtures/devflow.fixture.json` + `devflow/test/fixtures/stub-plugin.js` (`plugins: ["./devflow/test/fixtures/stub-plugin.js"]`, 1 stage `echo`, 1 pipeline `noop`, 1 target giả) | 6 file test của P1 (`registry`, `runner`, `config`, `core`, `exec`, `changed`) xanh; `node devflow/cli.js --config devflow/test/fixtures/devflow.fixture.json list` in ra đúng 1 plugin/1 stage/1 pipeline; `doctor` in `fake: stub-check — ok — stub` (fixture đăng ký `stub-check`; nhánh "chưa có check nào" là đường phòng thủ). (`devflow.config.json` thật của repo chỉ hợp lệ khi đủ stage được thêm dần ở P2–P5: stage thiếu ⇒ `CFG_INVALID` (§5.2 rule 5), file plugin thiếu ⇒ `PLUGIN_LOAD_FAILED`) |
| **P2 — git-release** | `version`, `changelog`, `release` + test | `version.test.js`, `changelog.test.js`, `release.test.js` xanh (chưa cần Cocos/Chrome) |
| **P3 — cocos-playable** | `lib/splash.js`, `build`, `pack`, `publish-web` + test | `publish-web.test.js` xanh; chạy thật `stage pack jump-dash` + `stage publish-web jump-dash` ra artifact đúng |
| **P4 — qa-browser** | static server (§9.4) + CDP client (§9.2) + `qa.e2e.test.js` **trước**, để chốt `minFrames` thực tế, rồi mới bật `qa` trong pipeline | `DEVFLOW_E2E=1 node --test "devflow/test/qa.e2e.test.js"` xanh cả 2 ca (pass + fail) |
| **P5 — telegram + CI** | `notify`, `notify --setup`, `.github/workflows/devflow.yml`, cài runner, chạy thật `run jump-dash --push` lần đầu | Telegram nhận tin xanh; GitHub release `jump-dash-v1.0.0` xuất hiện; Pages link chạy |

`changed.test.js` + `telegram.test.js` làm cùng đợt tương ứng (P1 cho `changed`, P5 cho `telegram`).
