# devflow — Review log & durable notes (Chunks 1–3)

Mục đích: ghi lại các phát hiện review, cách sửa, follow-up còn tồn và bài học môi trường
để chúng không mất khi context hội thoại bị nén.

## Trạng thái repo sau Chunk 3

- Nhánh `master`, HEAD `1139848`, cây làm việc sạch, **chưa push** (`origin/master` cũ hơn).
- Test: `node --test "devflow/test/*.test.js"` → **70 pass / 0 fail**.
- Đã merge: Chunk 1 (P1 — Lõi), Chunk 2 (P2 — `git-release`), Chunk 3 (P3 — `cocos-playable`).
- Còn lại: **Chunk 4 (P4 — `qa-browser`)**, **Chunk 5 (P5 — telegram + CI)**.
- `devflow.config.json` hiện tại (P3 slice): `plugins: ["cocos-playable","git-release"]`,
  `deliver: [build, pack, publish-web, version, changelog, release]`, 2 target có `cocos` block.

## Quy trình chuẩn đang dùng cho mỗi chunk (subagent-driven-development)

1. `git worktree add .worktrees/devflow -b feat/devflow-pN` (từ `master`; `.worktrees/` đã gitignored).
2. Mỗi task của chunk: dispatch subagent implementer (`tool:task`, **KHÔNG gán `write_paths`**)
   kèm toàn bộ text task chép từ plan; subagent làm TDD (test đỏ → code → xanh) → commit.
3. Controller tự chạy `node --test "devflow/test/*.test.js"` (không pipe, để có receipt) → dispatch
   subagent read-only (`tool:read_only_task`) review hai tầng: spec compliance rồi code quality →
   `complete_step` cho task đó (evidence `verification` phải chạy trong cùng lượt).
4. Hết chunk: một review tổng chunk (read-only, prompt gọn) → nếu có điểm **Important**: dispatch
   subagent vá + thêm test → verify → `git merge --ff-only feat/devflow-pN` về `master` → chạy test
   trên master → `git worktree remove --force .worktrees/devflow` + `git branch -d feat/devflow-pN`.

## Bài học môi trường (đã kiểm chứng, đừng quên)

- `node --test devflow/test/` **FAIL** trên Node 24/Windows (`MODULE_NOT_FOUND`) → luôn dùng
  `node --test "devflow/test/*.test.js"` hoặc tên file cụ thể (`node --test devflow/test/x.test.js`).
- Subagent `tool:task` mà có `write_paths` thì **mất quyền chạy bash** → không test/commit được.
  Luôn dispatch **không** `write_paths`, scope bằng prompt.
- Subagent read-only **không chạy được `node`** → review dựa trên đọc code; controller phải tự chạy test.
- Bash call có `verifies` phải là **một lệnh đơn** (không pipe, không `;`), và không được trộn
  mutation (`git add/commit`, `worktree add`) với verify trong cùng chuỗi.
- `complete_step` cần receipt `verification` **của chính lượt đó** (chạy bash verify ở cùng lượt).
- Trong worktree, `git status` có thể có `?? .devflow/` (local run state — **không commit**);
  `git worktree remove` cần `--force` khi còn untracked.
- Test git dùng temp repo dưới `os.tmpdir()` và in warning `LF will be replaced by CRLF` (bình thường).

## Chunk 1 — P1 Lõi (đã merge; commit `8b9265d` … `7a80d8f`)

10 task: `errors`, `log`, `dotenv`, `exec` (+fixtures printer/sleeper), `config`, `registry`,
`loader`+`context` (+fixtures stub-plugin/devflow.fixture.json), `runner`, `select`, `cli`.

Review tổng Chunk 1 tìm 3 điểm **Important**, đã vá trong `c0c9a4b`:
1. `runner.js` không in `reason` của stage trả `stop:true` (§5.1/§11.2) → thêm
   `ctx.log.info('stop: ' + (data.reason || …))` + test `stop:true logs the reason (§5.1)`.
2. `--verbose` không tới output tiến trình con → `cli.js` thêm `makeVerboseExec(log)`; `boot()` trả
   thêm `exec`; `commandDoctor/Run/Stage` dùng `exec` thay `run`; export `makeVerboseExec` + test.
3. Plan/spec ghi `node --test devflow/test/` (fail trên Windows) → `7a80d8f` thay bằng glob
   `node --test "devflow/test/*.test.js"` (và `node --test "devflow/test/<file>.test.js"` cho file đơn).

Follow-up không blocking còn tồn từ Chunk 1:
- `BUILTIN_COMMANDS` (cli.js) trùng ý với `BUILTIN_VERBS` (registry.js) và không dùng để dispatch;
  `exitCodeFor` re-export ở runner.js không dùng; `if (stop || failed) { continue; }` cuối vòng lặp
  runner là no-op.
- `--json` chỉ áp dụng cho `run`/`stage` (không cho `list`/`doctor`); positional thừa bị bỏ qua im lặng;
  `-h` không phải flag; block phát `--json` lặp ở `commandRun`/`commandStage`.
- `doctor` ctx có `flags: {}` rỗng; `registry.listStages()` trả object sống trong mảng mới;
  `BUILTIN_VERBS` là `Set` mutable được export; tên chỉ chặn `length===0` (không trim);
  `validatePipeline` giả định `stageNames` là mảng.
- `select.js`: `core.quotepath` mặc định của git có thể quote đường dẫn non-ASCII;
  `diff.renames` chỉ báo đích của rename; `selectChangedTargets` giả định `root` = git toplevel;
  `selectTargetsFromPaths` chỉ được test gián tiếp; temp repo `os.tmpdir()` không dọn.
- `config.js`: semver/tag guard và `sectionFor` tra prototype (xem Chunk 2); `isInside` dùng tiền tố
  `'..'` có thể nhận nhầm thư mục tên `..x`; vòng validate `timeouts` lặp top-level/per-target;
  spread lỏng cho `dirs/git/telegram/qa/notify`; `rootFor` gọi `git` sync không inject được.

## Chunk 2 — P2 `git-release` (đã merge; commit `a9df0b0` … `d19054b`)

4 task: `plugins/git-release/lib/commits.js` (parse conventional commit, bump semver, render changelog)
+ `test/version.test.js`; `test/changelog.test.js`; `plugins/git-release/index.js` (stages
`version`/`changelog`/`release`, checks `git`/`gh`) + `test/release.test.js`; `devflow.config.json` P2 slice.

Review tổng Chunk 2 tìm 3 điểm **Important**, đã vá trong `d19054b`:
1. Merge/`--allow-empty` commit (không có file list) bị tính là chạm **mọi** target →
   bỏ `c.files.length === 0 ||` trong filter `stageVersion`; test
   `empty commits do not count as changes (no phantom bump after a merge/--allow-empty)`.
2. `detectBinary` hardcode timeout 20000ms (spec §6.2/§11.2 cấm) → dùng
   `(ctx.timeouts && ctx.timeouts.gitMs) || 120000`; test `doctor checks use ctx.timeouts.gitMs…`.
3. `--push` đẩy ref `master` — chạy từ feature branch sẽ fail → `mustGit` nhận thêm `hintExtra`;
   lỗi push hint rõ “lệnh đẩy ref master — phải chạy trên nhánh đó…”; test `failed push raises PUSH_FAILED…`.

Follow-up không blocking còn tồn từ Chunk 2:
- Chưa test: `--bump` end-to-end, `VERSION_MISSING`, `release` “nothing staged” → `skipped/stop`,
  `DEVFLOW_PUSH=1`, `latestTag` với ≥2 tag, `readBytes` → `PACK_FAILED`, chưa có test load
  `devflow.config.json` thật, `doctor` nhánh fail.
- `commits.js`: semver guard `Number.parseInt` chấp nhận `1a`/pre-release; `sectionFor` tra
  `SECTION_BY_TYPE` qua prototype; nhánh `feat` trùng dòng sau; `SECTION_ORDER`/`SECTION_BY_TYPE`
  có thể lệch (mất commit khỏi changelog); subject không prefix lạ (`WIP:`) bị cắt prefix khi `type` null.
- `git-release/index.js`: `ctx.env` không guard nếu caller tự dựng ctx thiếu `env`; `ghBinary` đọc
  `process.env.LOCALAPPDATA` thay vì `ctx.env`; `git add` có thể kéo theo file đã stage sẵn;
  `latestTag` dùng git glob (prefix chứa `*`/`?` sẽ sai); tag 4 thành phần bị cắt.
- Ghi chú cho Chunk 3–5: `pack` phải giữ tên `<slug>-single.html`/`<slug>.zip`; `publish-web` phải
  giữ basename `version.json`/`CHANGELOG.md`; `notify` đọc `ctx.results.changelog.notes` (file notes
  chỉ ghi khi push).

## Chunk 3 — P3 `cocos-playable` (đã merge; commit `4e1ae49` … `1139848`)

3 task: `plugins/cocos-playable/lib/splash.js` + `test/splash.test.js`;
`plugins/cocos-playable/index.js` (stages `build`/`pack`/`publish-web`, checks `cocos-engine`/`pack-tool`)
+ `test/publish-web.test.js`; `devflow.config.json` P3 slice.

Review tổng Chunk 3 tìm 2 điểm **Important**, đã vá trong `1139848`:
1. `stagePublishWeb` không guard `buildDir` → ENOENT thô thành `STAGE_FAILED` → thêm pre-check
   `fs.existsSync(buildDir)` → `PUBLISH_FAILED`; bọc `copyIntoWeb` try/catch → `PUBLISH_FAILED`;
   test `publish-web: missing buildDir raises PUBLISH_FAILED`.
2. `sceneUuid` ném `CFG_INVALID` (exit 2) cho lỗi input build → đổi sang `BUILD_FAILED`; bọc
   `JSON.parse` → `BUILD_FAILED`; guard `!meta || !meta.uuid`; test
   `build: missing or malformed scene meta raises BUILD_FAILED, not CFG_INVALID`.

Follow-up không blocking còn tồn từ Chunk 3:
- `index.js`: stale sweep không xoá thư mục rỗng; keep-list theo basename mọi cấp (file build tên
  `version.json` sẽ đè release file); `checkCocosEngine` coi `timedOut` là ok + hardcode 20s
  (schema `timeouts` chưa có field cho probe engine); `walkFiles` dùng `statSync` (theo symlink);
  `copyIntoWeb` dùng `includes()` O(n·m); `data.files` đếm cả file được giữ.
- Chưa test: stage `pack` (chỉ smoke tay), `build` với Cocos thật, 2 check `cocos-engine`/`pack-tool`,
  `copyIntoWeb` ở cấp thư mục con.
- `buildDir` default suy ở hai nơi (`core/config.js:103` và `core/context.js:13`) — trùng lặp, rủi ro lệch.
- **Chưa vào `.gitignore`**: `.devflow/`, `.env` (đến P5 Task 23). `git status` sau khi chạy stage sẽ có `?? .devflow/`.

## Ghi chú cho Chunk 4 (P4 — `qa-browser`) và Chunk 5 (P5 — telegram + CI)

- Chunk 4 (tasks 18–21 trong plan): `plugins/qa-browser/lib/server.js` (static server loopback, MIME map
  §9.4), `plugins/qa-browser/lib/cdp.js` (CDP page-target socket qua `/json/list`, KHÔNG dùng
  `/json/version`), `plugins/qa-browser/index.js` (stage `qa` 2 probe: http qua `ctx.paths.webDir` +
  `file://` single-file, assert size ≤ `qa.maxBytes`, 0 console error, canvas > 0, `frames >= minFrames`
  (http 60 / file 30), screenshot vào `ctx.paths.qaDir`; check `chrome`), `test/qa.e2e.test.js`
  (server tests luôn chạy; 3 test Chrome chỉ chạy khi `DEVFLOW_E2E=1`), config slice thêm
  `qa-browser` + stage `qa` vào `deliver` + pipeline `verify: ["qa"]`.
- `qa.browser` dùng `killTree` đã export từ `core/exec.js` (Chunk 1 mở đường sẵn).
- Chunk 5: `.gitignore` thêm `.devflow/` + `.env`; `devflow/README.md` (cảnh báo bảo mật runner);
  `.github/workflows/devflow.yml` (chỉ `push` master + `workflow_dispatch`, `clean: false`,
  `GH_TOKEN` truyền tay, upload-artifact `.devflow/runs/` + `.devflow/qa/`); cài self-hosted runner
  (labels `windows,cocos`), secrets Telegram; lưu ý `cocos.engine` là path Windows tuyệt đối nên
  runner Linux sẽ `TOOL_MISSING` nếu chạy `build`.

## Chunk 4 — P4 `qa-browser` (ĐÃ MERGE vào master; commit `98ba42d` … `1553ea0`)

4 task: `plugins/qa-browser/lib/server.js` (static server loopback, MIME map §9.4), `lib/cdp.js`
(CDP page-target socket qua `/json/list`), `plugins/qa-browser/index.js` (stage `qa` 2 probe: http qua
`ctx.paths.webDir` + `file://` single-file; assert `qa.maxBytes`, console errors, canvas > 0, frames ≥
`qa.minFrames`/`qa.singleFileMinFrames`; screenshot vào `ctx.paths.qaDir`; check `chrome`) +
`test/qa.e2e.test.js` (2 test server luôn chạy + 3 test Chrome chỉ khi `DEVFLOW_E2E=1`) +
`test/fixtures/broken.html`; config P4 slice (`qa-browser`, `deliver` có `qa` giữa publish-web/version,
thêm pipeline `verify: ["qa"]`); `.gitignore` thêm `.devflow/`.

Đã vá trong lúc làm (review từng task):
- `server.js`: bọc `decodeURIComponent` (URL `%` lỗi → 400 thay vì chết process) + bọc `onRequest`.
- `cdp.js`: bọc `JSON.parse`; listener `close` reject mọi `pending` (trước đó `send()` treo mãi); bọc `ws.send`.
- `index.js` (deviation được duyệt): `Log.entryAdded` bỏ entry có url `/favicon.ico` (Chrome tự xin → QA
  server 404 → E2E fail dù frame 74/36, canvas ok) và ghi kèm ` <url>` vào message.
- Trước khi merge: huỷ commit release smoke (`eb7d131`) + tag `jump-dash-v1.0.0` (đó là deliverable P5);
  thêm `.devflow/` vào `.gitignore`.
Test: `node --test "devflow/test/*.test.js"` → 75 test: 72 pass / 3 skip / 0 fail; `DEVFLOW_E2E=1` → 5/5.

Follow-up Chunk 4 còn tồn (không blocking): `qa.ignoreConsole` regex áp lên chuỗi đã ghép `<url>`;
regex hỏng → `STAGE_FAILED` thay vì `CFG_INVALID`; hard cap `qaProbeMs` → lỗi socket không mã;
timer 15s hardcode (`index.js`, `cdp.js`); `launchChrome` thiếu listener `error`; test gaps
(`ignoreConsole`, `singleFile:false` thành công, unit `cdp`, `checkChrome` false).

## Chunk 5 — P5 telegram + CI (XONG code trên branch `feat/devflow-p5`, chưa push)

- Task 22 XONG: `plugins/telegram/index.js` + `test/telegram.test.js` (5 test, fetch stub) — commit `80b3722`. `notify --setup` (commandNotify) chưa có test.
- Task 23 XONG: config cuối (`plugins` = cocos-playable, qa-browser, git-release, telegram; `deliver` 8 stage thêm `notify` cuối), `.gitignore` thêm `.env`, `devflow/README.md` (121 dòng, cảnh báo bảo mật runner ở đầu) — commit `9fc679e`.
- Task 24 XONG: `.github/workflows/devflow.yml` (chỉ `push` master + `workflow_dispatch`, `clean: false`, `GH_TOKEN` truyền tay, upload-artifact `.devflow/runs/` + `.devflow/qa/`) — commit `ce910e7`.
- Task 25 CÒN LẠI (thao tác tay, không phải code): cài self-hosted runner (labels `windows,cocos`), `gh secret set TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID`, rồi `node devflow/cli.js notify --setup --write` + `run jump-dash --push` trên `master` để ra release `jump-dash-v1.0.0` đầu tiên.
- Trạng thái trước Chunk 5: master `1553ea0`, 75 test (72 pass / 3 skip); sau Chunk 5: 80 test (77 pass / 3 skip).
