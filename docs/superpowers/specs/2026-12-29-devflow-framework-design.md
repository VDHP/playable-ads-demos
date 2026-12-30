# devflow — Mini CI engine (plugin registry) cho repo này và tái dùng

- **Ngày:** 2026-12-29
- **Trạng thái:** đã được người dùng duyệt cả 4 phần thiết kế (2026-12-29)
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
| D8 | Pipeline mặc định `deliver`: 8 stage, dừng ngay khi lỗi | fail sớm, không để lại tag/commit rác |

## 3. Khái niệm (chỉ 5)

| Khái niệm | Nghĩa |
|---|---|
| **target** | một đơn vị được build/publish: `jump-dash`, `bubble-pop` |
| **plugin** | module đăng ký stage/hook/check/command vào registry: `cocos-playable`, `qa-browser`, `git-release`, `telegram` |
| **stage** | một bước nguyên tử: object `{ name, title, run(ctx) }`; đơn vị được bật/tắt/tái dùng |
| **pipeline** | danh sách stage có thứ tự, khai báo trong config |
| **ctx** | `{ target, cfg, env, log, exec, paths, results }` truyền qua mọi stage |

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
   │  └─ errors.js                   DevflowError { code, message, hint, cause }
   ├─ plugins/
   │  ├─ cocos-playable/index.js     stages: build, pack, publish-web; checks: cocos-engine, node, pack-tool
   │  ├─ qa-browser/index.js         stage: qa; check: chrome
   │  ├─ git-release/index.js        stages: version, changelog, release; checks: git, gh
   │  └─ telegram/index.js           stage: notify; hook: onError/onFinish; command: notify --setup; check: telegram-env
   └─ test/
      ├─ registry.test.js  runner.test.js  version.test.js  changelog.test.js
      ├─ config.test.js    exec.test.js    release.test.js  qa.e2e.test.js
      └─ fixtures/
```

Thư mục trạng thái (gitignored): `.devflow/`

```
.devflow/
├─ runs/<timestamp>.json     report mỗi lần chạy
├─ qa/<slug>-<probe>.png     screenshot QA (probe: http | file)
├─ tmp/                      repo git tạm cho test tích hợp
└─ chrome-profile/           user-data-dir của Chrome headless (dùng lại cho nhanh)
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
- Stage lỗi = `throw new DevflowError(code, message, { hint, cause })`. Throw `Error` thường bị bọc thành `STAGE_FAILED`.
- Stage **không** tự gọi `process.exit`, không tự push (việc push chỉ ở `release`, có điều kiện).

### 5.2 Plugin

```js
module.exports = {
  name: 'cocos-playable',
  register (registry, api) { … }   // api = { loadConfig, rootDir } (chỉ đọc)
}
```

Registry có đúng **4 hàm**:

| Hàm | Đăng ký | Dùng ở |
|---|---|---|
| `registry.stage({name, title, run})` | 1 bước pipeline | cả 4 plugin |
| `registry.hook(event, fn)` — `beforeStage`, `afterStage`, `onError`, `onFinish` | 1 callback | `telegram` (báo xong/lỗi), logger nếu cần |
| `registry.check({name, hint, detect(ctx)})` | 1 mục của `devflow doctor` | cocos-engine, chrome, node, git, gh, telegram-env |
| `registry.command({name, run})` | subcommand riêng (vd `notify --setup`) | `telegram` |

**Quy tắc cứng (fail khi load, trước mọi side effect):**

1. Plugin trùng `name` → `PLUGIN_LOAD_FAILED`.
2. Stage trùng `name` → `DUPLICATE_STAGE`.
3. Plugin không export `{ name, register }` → `PLUGIN_LOAD_FAILED`.
4. Plugin `name` không nằm trong `config.plugins` → không được nạp.
5. Pipeline nhắc stage không tồn tại → `CFG_INVALID` (kiểm cả khi `--dry-run`).
6. Target thiếu field bắt buộc (mục 6.3) → `CFG_INVALID`.

### 5.3 ctx

```js
ctx = {
  root,                    // absolute path repo root
  targetName,              // 'jump-dash'
  target,                  // object target trong config
  cfg,                     // config đầy đủ
  env,                     // process.env + .env (local) / GitHub Secrets (CI)
  log,                     // log.info/warn/error/step
  exec,                    // async exec(cmd, args, {timeoutMs, cwd, allowFail}) → {code, stdout, tail, ms}
  paths,                   // { projectDir, buildDir, packOutDir, webDir, state, qaDir, runsDir } (đã resolve tuyệt đối)
  results,                 // {} — data của các stage trước
  flags                    // { push, dryRun, bump, from, only }
}
```

`ctx.exec` là điểm được **inject** để test (unit test truyền `exec` giả, không cần Cocos/Chrome/git).

## 6. `devflow.config.json`

### 6.1 Nội dung đầy đủ cho repo này

```json
{
  "plugins": ["cocos-playable", "qa-browser", "git-release", "telegram"],
  "dirs": { "tools": "tools", "demos": "demos", "state": ".devflow" },
  "pipelines": {
    "deliver": ["build", "pack", "publish-web", "qa", "version", "changelog", "release", "notify"],
    "verify": ["qa"]
  },
  "git": { "branch": "master", "remote": "origin", "skipCiMarker": "[skip ci]" },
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
| `targets.<name>.cocos.projectDir/engine/sceneMeta` | có (nếu bật `cocos-playable`) | `platform` = `web-mobile` |
| `targets.<name>.artifacts.packOutDir/webDir` | có | — |
| `targets.<name>.version.tagPrefix/file/changelog` | có (nếu bật `git-release`) | — |
| `targets.<name>.qa` | không | `maxBytes` 2097152, `minFrames` 60, `singleFileMinFrames` 30, `timeoutMs` 60000, `singleFile` true, `ignoreConsole` [] |
| `targets.<name>.watch` | có | — |
| `dirs`, `git`, `telegram` | không | `tools`=tools, `demos`=demos, `state`=.devflow; `branch`=master, `remote`=origin, `skipCiMarker`="[skip ci]"; envToken/envChat như trên |

## 7. Pipeline & 8 stage

`deliver`: `build → pack → publish-web → qa → version → changelog → release → notify`

| # | stage | plugin | đọc | ghi / trả về `ctx.results` | fail khi |
|---|---|---|---|---|---|
| 1 | `build` | cocos-playable | `projectDir`, uuid từ `sceneMeta` | chạy Cocos CLI → `build/web-mobile`; `{ webDir, uuid, ms }` | exit ≠ 0 (timeout 10′), thiếu `build/web-mobile/index.html` |
| 2 | `pack` | cocos-playable | `build/web-mobile` | `node tools/pack.js <buildDir> <packOutDir> <slug>`; `{ singleFile, zip, bytes:{single,zip} }` | exit ≠ 0 (timeout 3′), thiếu 1 trong 2 file |
| 3 | `publish-web` | cocos-playable | `build/web-mobile` (đã patch splash) | copy → `demos/<slug>/` (xoá file thừa trong đích trước khi copy, giữ `CHANGELOG.md`/`version.json`); `{ webDir, files }` | copy lỗi, thiếu `index.html` |
| 4 | `qa` | qa-browser | `demos/<slug>/`, `dist/<slug>-single.html` | `.devflow/qa/<slug>-{http,file}.png`; `{ sizeOk, http:{loadMs,frames,consoleErrors}, file:{…} }` | `single > maxBytes`, có console error/exception, `frames < minFrames`, quá `timeoutMs` |
| 5 | `version` | git-release | tag `<slug>-v*` gần nhất, `git log <prevTag>..HEAD` lọc `watch` | `demos/<slug>/version.json`; `{ version, tag, prevTag, bump, changed }` | git lỗi; `changed:false` ⇒ pipeline dừng sạch (exit 0, không notify) |
| 6 | `changelog` | git-release | `ctx.results.version` + danh sách commit | prepend mục vào `demos/<slug>/CHANGELOG.md`; `{ entries }` | — |
| 7 | `release` | git-release | 4–6 | `git add` đúng đường dẫn target → commit → tag annotated; `{ commit, tag, pushed }` | git lỗi, không có thay đổi; push lỗi ⇒ `PUSH_FAILED` (commit/tag vẫn ở local) |
| 8 | `notify` | telegram | toàn bộ `ctx.results` | gửi tin nhắn Telegram; `{ sent, skipped? }` | chỉ **warn**, không đổi exit code |

Chi tiết từng stage có tính quyết định:

- **`publish-web`** phải giữ `CHANGELOG.md` và `version.json` trong `demos/<slug>/` (chúng không có trong `build/web-mobile`).
- **`qa` chạy TRƯỚC `version`/`release`** ⇒ QA fail thì không có version/tag/commit nào được tạo.
- **`version` khi `changed:false`**: runner dừng pipeline, exit 0, in "no changes for <target>".
- **`release` chỉ `git add`** các đường dẫn của target: `demos/<slug>/`, `artifacts.packOutDir`, `devflow.config.json` — **không** `git add -A`.
- **`notify`** gửi: target, version, sizes (single/zip), QA tóm tắt (frames, loadMs), commit, tag, link live; khi fail thì gửi báo đỏ gồm stage lỗi + code + message.

### 7.1 Luồng dữ liệu

```
devflow.config.json
        │
        ├─► loader → require plugins → registry(stage/hook/check/command)
        │
        └─► runner: pipeline "deliver" cho target "jump-dash"
                 │
   ┌─────────────┴──────────────────────────────────────────────────────────┐
   │ ctx = { target, cfg, env, log, exec, paths, results, flags }          │
   └─────────────┬──────────────────────────────────────────────────────────┘
                 │
   build ──► build/web-mobile ──► pack ──► dist/{single.html, .zip}
     │                              │
     └──► publish-web ──► demos/jump-dash/ ──► qa ──► fail ⇒ dừng (không bump version)
                                                     │ pass
                                                     ▼
                          version → changelog → release → notify
                                  │            │          │
                        version.json   CHANGELOG.md   commit+tag (+ push, gh release)
```

## 8. Version & changelog (`git-release`)

### 8.1 Nguồn version

`git tag --list "<tagPrefix>*" --sort=-v:refname` → lấy tag đầu tiên. Chưa có tag → bản release đầu là `1.0.0` (không áp bump). Đã có tag `jump-dash-v1.0.1` → prev = `1.0.1`, áp bump.

### 8.2 Quy tắc bump

Xét commit trong `prevTag..HEAD` **đã lọc theo `target.watch`** (`git log --name-only`):

| Dấu hiệu trong message | Bump |
|---|---|
| `BREAKING CHANGE:` trong body hoặc `type!:` (`feat!:`, `fix!:`) | major |
| `feat:` / `feat(scope):` | minor |
| `fix:`, `perf:`, `refactor:`, `docs:`, `chore:`, hoặc văn xuôi | patch |

`--bump patch|minor|major` luôn override. Không có commit nào chạm `watch` → `changed: false`.

### 8.3 `demos/<slug>/version.json`

```json
{
  "version": "1.0.1",
  "tag": "jump-dash-v1.0.1",
  "commit": "987b029",
  "builtAt": "2026-12-29T17:40:00.000Z",
  "bytes": { "single": 1884574, "zip": 472070 }
}
```

### 8.4 `demos/<slug>/CHANGELOG.md` (prepend, mục mới nhất trên cùng)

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
git add demos/<slug> <packOutDir>
git commit -m "release(<slug>): v<version> [skip ci]"
git tag -a <tagPrefix><version> -m "<Title> v<version>"
# chỉ khi --push hoặc env DEVFLOW_PUSH=1:
git push <remote> <branch> --follow-tags
gh release create <tag> <single-file> <zip> --title "<Title> v<version>" --notes-file <mục mới sinh của changelog>
```

`gh` lấy từ `PATH`; nếu không có thì dùng `%LOCALAPPDATA%/gh-cli/bin/gh.exe` (check `gh` trong `doctor`).

## 9. QA headless (`qa-browser`)

### 9.1 Hai probe

| Probe | Mở gì | Vì sao |
|---|---|---|
| `http` | `demos/<slug>/` qua static server `127.0.0.1:<port>` (chính là bản Pages serve) | kiểm thứ người chơi nhận được từ link |
| `file` | `artifact single-file` qua `file://` | kiểm thứ gửi cho ad network (mở trực tiếp, 0 request) |

### 9.2 Trình tự một probe

1. **Kiểm size trước khi mở browser**: `size(single) ≤ qa.maxBytes` (mặc định 2 097 152 B). Fail ngay (`QA_FAILED`), không tốn thời gian mở Chrome.
2. Mở Chrome:
   ```
   chrome.exe --headless=new --remote-debugging-port=0
              --user-data-dir=<root>/.devflow/chrome-profile
              --no-first-run --disable-extensions --enable-unsafe-swiftshader
              about:blank
   ```
   (`--enable-unsafe-swiftshader` để WebGL chạy được khi headless.)
3. Đọc `webSocketDebuggerUrl` từ `http://127.0.0.1:<port>/json/version` (lấy port từ dòng stderr `DevTools listening on ws://…`).
4. `new WebSocket(ws)` (built-in Node 24) → bật `Page`, `Runtime`, `Log`.
5. Gom lỗi: `Runtime.exceptionThrown`, `Runtime.consoleAPICalled` (type `error`), `Log.entryAdded` (level `error`) → `consoleErrors[]`; bỏ qua entry khớp `qa.ignoreConsole` (regex).
6. `Page.navigate(url)`; poll `Runtime.evaluate` mỗi 250 ms tới khi `window.cc?.director?.getTotalFrames() >= minFrames`, deadline `qa.timeoutMs` (60 000 ms) → quá deadline = fail.
7. Assert: `consoleErrors.length === 0`; canvas tồn tại và `width*height > 0`; `frames >= minFrames` (`http`: `qa.minFrames`; `file`: `qa.singleFileMinFrames`).
8. `Page.captureScreenshot` → `.devflow/qa/<slug>-<probe>.png`.
9. `finally`: đóng WebSocket, kill Chrome, đóng static server — kể cả khi fail.

### 9.3 Dữ liệu trả về

```js
{ sizeOk: true,
  http: { loadMs, frames, consoleErrors: [] },
  file: { loadMs, frames, consoleErrors: [] },
  screenshots: ['.devflow/qa/jump-dash-http.png', '.devflow/qa/jump-dash-file.png'] }
```

`qa.singleFile: false` → bỏ probe `file`.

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
      - run: node devflow/cli.js doctor
      - run: node devflow/cli.js run changed --push
        env:
          DEVFLOW_PUSH: "1"
          TELEGRAM_BOT_TOKEN: ${{ secrets.TELEGRAM_BOT_TOKEN }}
          TELEGRAM_CHAT_ID: ${{ secrets.TELEGRAM_CHAT_ID }}
      - uses: actions/upload-artifact@v4
        if: always()
        with: { name: devflow-report, path: .devflow/ }
```

### 10.2 Cài runner (một lần)

1. Lấy registration token: `gh api -X POST /repos/VDHP/playable-ads-demos/actions/runners/registration-token --jq .token`
2. Tải `actions-runner-win-x64-*.zip` từ release của `actions/runner`, giải nén vào `%LOCALAPPDATA%\actions-runner` (ngoài repo).
3. `config.cmd --url https://github.com/VDHP/playable-ads-demos --token <token> --name vdhp-pc --labels windows,cocos --work _work`
4. `svc.cmd install` rồi `svc.cmd start` (chạy nền như Windows service).
5. Kiểm: `gh api /repos/VDHP/playable-ads-demos/actions/runners --jq '.runners[] | {name,status,labels}'`

### 10.3 Bảo mật (repo PUBLIC — phần phải kỷ luật)

1. Workflow **chỉ** trigger `push` nhánh `master` + `workflow_dispatch`. **Tuyệt đối không thêm `pull_request` / `pull_request_target`**: fork PR sẽ chạy code lạ trên máy bạn (self-hosted runner không sandbox).
2. `permissions: contents: write` ở mức tối thiểu; không dùng `write-all`.
3. Runner đặt **repo-level** (không organization runner), gắn label `windows,cocos` để job ngoài không khớp.
4. Runner chỉ gọi ra `github.com` — không mở port inbound, không webhook/tunnel.
5. Secrets: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` trong GitHub Secrets; local dùng `.env` (gitignored). Thiếu secret → notify bị skip, pipeline vẫn xanh.
6. Cảnh báo về rule (1) phải ghi thành mục lớn trong `devflow/README.md`.

### 10.4 Chống vòng lặp CI

- Commit của `release` có `[skip ci]` → GitHub Actions tự bỏ qua workflow cho push đó.
- `concurrency` group `devflow-master`, `cancel-in-progress: false` → hai push liên tiếp xếp hàng, không giẫm lên workdir của nhau.

## 11. Xử lý lỗi

### 11.1 `DevflowError`

```js
class DevflowError extends Error {
  constructor (code, message, { hint, cause } = {}) { super(message); … }
}
```

| code | khi nào | hint in ra |
|---|---|---|
| `CFG_INVALID` | config thiếu field/sai kiểu/pipeline trỏ stage lạ | tên field + giá trị mong đợi |
| `PLUGIN_LOAD_FAILED` | `require` plugin lỗi, shape sai, trùng tên plugin | tên plugin + đường dẫn file |
| `DUPLICATE_STAGE` | 2 plugin đăng ký cùng stage | tên stage + 2 plugin |
| `TOOL_MISSING` | không thấy Cocos / Chrome / `gh` | đường dẫn đã tìm + field cần sửa |
| `BUILD_FAILED` / `PACK_FAILED` | tiến trình con exit ≠ 0 | 30 dòng cuối output con |
| `QA_FAILED` | size/console/frames/timeout | danh sách lỗi cụ thể + đường dẫn screenshot |
| `GIT_FAILED` / `PUSH_FAILED` | git/gh lỗi | lệnh đã chạy + lệnh tương đương làm tay |
| `NOTIFY_FAILED` | Telegram lỗi | chỉ warn |

### 11.2 Hành vi runner

- Fail fast: stage lỗi → dừng, chạy hook `onError`, in report, ghi `.devflow/runs/<timestamp>.json`.
- Exit code: `0` thành công (hoặc `changed:false`), `1` stage lỗi, `2` lỗi config/invocation (`CFG_INVALID`, tham số CLI sai).
- Timeout mỗi stage: `build` 10′, `pack` 3′, `qa` 120 s/probe (poll deadline `qa.timeoutMs` 60 s), `git` 2′. Hết giờ → kill cả cây tiến trình (`taskkill /T /F` trên Windows).
- Log tiến trình con: stream ra terminal, chỉ giữ **30 dòng cuối** để đưa vào hint/report.
- Không rollback những gì đã xong: `push` lỗi ⇒ commit + tag vẫn ở local, hint in lệnh push tay.
- QA fail: giữ nguyên artifact + screenshot; sửa xong chạy `run <target> --from qa`.
- Không có cơ chế "tiếp tục stage sau khi lỗi".

## 12. CLI

```
node devflow/cli.js list                       # plugins, stages, targets, pipelines
node devflow/cli.js doctor [target]            # chạy mọi check của các plugin đã nạp
node devflow/cli.js run <target|all|changed> [--pipeline deliver] [--push] [--dry-run]
                                              [--bump patch|minor|major] [--from <stage>] [--only <stage>]
node devflow/cli.js stage <name> <target>      # chạy đúng 1 stage
node devflow/cli.js notify --setup             # hướng dẫn tạo Telegram bot + tự tìm chat_id
```

- `changed`: `git diff --name-only HEAD~1 HEAD` giao với `target.watch`; nếu file đổi nằm trong `devflow/` hoặc `devflow.config.json` thì chạy **mọi** target. Không xác định được target nào (diff rỗng) → không làm gì, exit 0.
- `--dry-run`: validate config/plugin/pipeline + in thứ tự stage và đường dẫn sẽ ghi; **không** chạy tiến trình con, không ghi file.
- `--from <stage>`: bỏ qua các stage trước trong pipeline (dùng lại `ctx.results` nếu có, nếu không thì stage đó phải tự đủ).
- `--only <stage>`: chỉ chạy 1 stage (tương đương `stage <name> <target>`).
- `--json`: in report cuối cùng dạng JSON ra stdout (cho CI/script khác đọc).

## 13. Kiểm thử (`node --test devflow/test/`)

| Loại | File | Nội dung | Phụ thuộc |
|---|---|---|---|
| Unit | `registry.test.js` | đăng ký 4 loại; trùng stage/plugin → throw; plugin sai shape → throw; pipeline trỏ stage lạ → throw | không |
| Unit | `runner.test.js` | đúng thứ tự; fail thì dừng; hook `afterStage` nhận data; `--dry-run` không gọi `run`; `--from`/`--only`; `ctx.results` truyền sang stage sau; exit code 1 vs 2 | `exec` giả |
| Unit | `version.test.js` | bảng test `nextVersion(prevTag, commits, bump)`: chưa tag → `1.0.0`; `fix:` → patch; `feat:` → minor; `BREAKING CHANGE`/`feat!` → major; `--bump` override; không commit nào chạm `watch` → `changed:false` | không |
| Unit | `changelog.test.js` | gom prefix → mục; render markdown đúng format; lọc theo `watch`; mục rỗng bị bỏ | không |
| Unit | `config.test.js` | message lỗi từng field (thiếu target, engine không tồn tại, `maxBytes` sai kiểu) | không |
| Unit | `exec.test.js` | bắt exit code/stdout; timeout thì kill tiến trình con; giữ 30 dòng cuối | `fixtures/sleeper.js`, `fixtures/printer.js` |
| Tích hợp | `release.test.js` | git repo tạm trong `.devflow/tmp/`: version→changelog→release (không push) ⇒ commit `release(x): v1.0.1 [skip ci]`, tag annotated `x-v1.0.1`, CHANGELOG đúng; chạy lần 2 ⇒ `v1.0.2` | `git` |
| E2E | `qa.e2e.test.js` | (a) QA thật trên `demos/jump-dash/` ⇒ pass; (b) fixture HTML cố tình `throw` ⇒ `QA_FAILED` | Chrome; bật bằng `DEVFLOW_E2E=1` |

Cách chứng minh khi làm xong:

1. `node --test devflow/test/` xanh (E2E chạy riêng với `DEVFLOW_E2E=1`).
2. `node devflow/cli.js doctor` → mọi check xanh.
3. `node devflow/cli.js run jump-dash --dry-run` → in đúng 8 stage.
4. `node devflow/cli.js run jump-dash` (không `--push`) → sinh artifact, `demos/jump-dash/version.json`, `CHANGELOG.md`, `git log -1` là commit release, `git tag` có `jump-dash-v1.0.x`, **không** có gì bị push.
5. `node devflow/cli.js run bubble-pop` → tương tự, tag `bubble-pop-v1.0.x` độc lập.
6. Làm hỏng `demos/jump-dash/index.html` (chèn `throw new Error('boom')`) → `run jump-dash --from qa` ⇒ exit 1, `QA_FAILED`, không tạo version/tag mới.
7. `node devflow/cli.js notify --setup` → hướng dẫn lấy token/chat_id.

## 14. Cố tình KHÔNG làm (lần 1)

- Không `npm install`, không dependency ngoài built-in Node 24.
- Không xoá `tools/pack.js` (plugin gọi nó; nhập hẳn vào framework để sau).
- Không Docker, không Linux/macOS, không web UI/dashboard.
- Không chạy song song stage, không cache theo hash, không retry tự động.
- Không tự suy target bị ảnh hưởng theo nội dung code (chỉ `git diff --name-only` ∩ `watch`).
- Không sửa code game, không đổi cấu trúc `demo1-jumpdash/` `demo2-bubblepop/`, không publish npm.
- Không Slack/email, không multi-repo.
- Không tạo QR code mới trong pipeline (bước này ngoài phạm vi).

## 15. Tái dùng cho project khác

1. Copy thư mục `devflow/` sang repo mới (giữ nguyên `core/` + `plugins/` dùng được).
2. Viết `devflow.config.json` mới: `plugins` chỉ bật cái cần (`qa-browser`, `git-release`, `telegram`), `targets` khai báo project mới.
3. Nếu project không phải Cocos: bỏ `cocos-playable`, thêm `devflow/plugins/<loại>/index.js` đăng ký stage tên `build` (cùng tên stage ⇒ dùng lại nguyên pipeline `deliver`).
4. Sửa `dirs`, `git`, `watch` cho đúng repo mới.

## 16. Rủi ro & câu hỏi mở

1. **WebGL trong Chrome headless** có thể chạy chậm hoặc ít frame tuỳ máy ⇒ `minFrames` để trong config (http 60, file 30) + `ignoreConsole`; fallback nếu nhiễu: chỉ assert console error và chờ cố định. Kiểm chứng ngay bằng `qa.e2e.test.js` (bước đầu tiên của phần QA khi implement).
2. **Lần build đầu trên runner** (khi `library/` trống) ~3 phút ⇒ `timeout-minutes: 30` là đủ; nếu vẫn quá thì tăng `build` timeout trong config stage.
3. **`gh release create` trên CI** cần token: dùng `secrets.GITHUB_TOKEN` (workflow đã có `contents: write`); local `gh` đã đăng nhập.
4. **Repo public + self-hosted runner** an toàn **chỉ vì** không có trigger `pull_request`; thêm trigger đó về sau = phải review lại toàn bộ mục 10.3.
5. **`publish-web` giữ file riêng trong `demos/<slug>/`** (`CHANGELOG.md`, `version.json`) — cần test riêng để chắc không bị xoá nhầm khi copy đè.
6. **`--from <stage>`** với `qa` đọc `artifacts` từ đĩa chứ không cần `ctx.results`; nếu `--from version` thì `bytes` lấy lại từ đĩa (size file) thay vì `ctx.results.pack`.
7. **Telegram**: `notify --setup` cần người dùng nhắn 1 tin cho bot để `getUpdates` trả về `chat_id` — nêu rõ trong hướng dẫn của lệnh.
