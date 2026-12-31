# devflow

Framework CI nội bộ cho repo này: một CLI Node duy nhất (`devflow/cli.js`) + các plugin, chạy
hoàn toàn cục bộ trên máy Windows (Cocos Creator build → pack single-file → publish lên
`demos/` → QA headless bằng Chrome thật → version/changelog → git commit+tag → Telegram).

---

## ⚠️ CẢNH BÁO BẢO MẬT — ĐỌC TRƯỚC KHI SỬA WORKFLOW

**GitHub self-hosted runner thực thi code trực tiếp trên CHÍNH MÁY WINDOWS NÀY.**

- **TUYỆT ĐỐI KHÔNG** thêm trigger `pull_request` hoặc `pull_request_target` vào workflow khi
  repo còn public. Một PR từ fork sẽ chạy **code lạ của người khác** trên máy này — runner
  **không được sandbox**, code đó chạy với đúng quyền của user đang đăng nhập Windows.
- Runner là **repo-level** (chỉ phục vụ repo này), mang label `windows,cocos` — workflow phải
  khai báo `runs-on: [self-hosted, windows, cocos]`.
- Runner **không mở inbound port** nào: nó chỉ **gọi ra** `github.com` để nhận job. Không cần
  NAT/port-forward, không expose máy ra Internet.
- Khi thêm người vào repo hoặc đổi repo sang public: rà lại toàn bộ `.github/workflows/` trước.

---

## Cách dùng (một lệnh)

```bash
# chạy đủ pipeline deliver cho 1 target
node devflow/cli.js run jump-dash

# chạy deliver cho tất cả target
node devflow/cli.js run all

# chỉ chạy target có file thay đổi (so với lần chạy trước), rồi push
node devflow/cli.js run changed --push

# kiểm tra môi trường (engine, pack tool, git, gh, chrome, telegram)
node devflow/cli.js doctor

# cấu hình Telegram bot (chat_id, ghi vào .env với --write)
node devflow/cli.js notify --setup

# liệt kê plugin / stage / check / command / target / pipeline đang nạp
node devflow/cli.js list

# chạy đúng 1 stage
node devflow/cli.js stage qa jump-dash

# chạy pipeline verify (chỉ QA) cho 1 target
node devflow/cli.js run jump-dash --pipeline verify
```

Flag hữu ích: `--dry-run`, `--bump patch|minor|major`, `--from <stage>`, `--only <stage>`,
`--json`, `--verbose`, `--config <path>`. Xem `node devflow/cli.js --help`.

---

## Pipeline `deliver` — 8 stage

| # | Stage | Làm gì | Artifact / kết quả ở đâu |
|---|-------|--------|---------------------------|
| 1 | `build` | Gọi Cocos Creator CLI build project (`cocos.projectDir`) ra web-mobile, rồi patch splash. | `demo*/build/web-mobile` (`cocos.buildDir`) |
| 2 | `pack` | Chạy `tools/pack.js` để gộp build thành 1 file HTML + zip. | `demo*/dist/<slug>-single.html` + `demo*/dist/<slug>.zip` (`packOutDir`) |
| 3 | `publish-web` | Copy build đã patch vào thư mục web publish (giữ lại `version.json`, `CHANGELOG.md`). | `demos/<slug>/` |
| 4 | `qa` | QA headless bằng Chrome thật: probe bản HTTP + bản single-file (số frame, console, size). | Ảnh chụp: `.devflow/qa/<slug>-http.png`, `.devflow/qa/<slug>-file.png`; report `.devflow/runs/<YYYYMMDD-HHMMSS>.json` |
| 5 | `version` | Tính version kế tiếp từ tag gần nhất + commit, ghi file version. | `demos/<slug>/version.json` |
| 6 | `changelog` | Sinh mục CHANGELOG từ conventional commits kể từ tag trước. | `demos/<slug>/CHANGELOG.md` |
| 7 | `release` | `git commit` + `git tag -a <slug>-vX.Y.Z`; có `--push` thì push kèm tag và tạo GitHub Release (`gh`). | Commit + tag `<slug>-vX.Y.Z` |
| 8 | `notify` | Gửi tin Telegram (version, size, tóm tắt QA, link demo) + hook `onError` gửi tin đỏ khi có stage fail. | Tin nhắn trong chat đã cấu hình |

Pipeline thứ hai: `verify` = `["qa"]`.

---

## Dùng lại framework ở project khác

1. Copy thư mục `devflow/` sang project mới.
2. Viết `devflow.config.json` mới, chỉ bật plugin bạn cần:
   ```json
   { "plugins": ["qa-browser", "git-release", "telegram"] }
   ```
   - Project **không phải Cocos**: bỏ `cocos-playable`, tự viết `devflow/plugins/<loại>/index.js`
     đăng ký một stage tên `build` (pipeline `deliver` cần stage này ở vị trí đầu).
   - Plugin có thể khai báo bằng **đường dẫn tương đối**, dạng:
     ```json
     { "plugins": ["./devflow/plugins/<x>/index.js"] }
     ```
3. Giữ `targets`, `pipelines`, `git`, `timeouts`, `telegram` theo nhu cầu; `dirs.state` mặc định
   là `.devflow` (nhớ thêm vào `.gitignore`).
4. Chạy `node devflow/cli.js list` rồi `node devflow/cli.js doctor` để xác nhận plugin/check đã nạp.

Plugin đi kèm: `cocos-playable` (build/pack/publish-web + check engine, pack-tool),
`qa-browser` (stage `qa` + check `chrome`), `git-release` (version/changelog/release + check
`git`, `gh`), `telegram` (stage `notify` + hook `onError` + command `notify` + check `telegram-env`).

---

## Troubleshooting

- **Chạy `doctor` trước tiên.** Nó in từng check kèm `ok` / `warn` / `fail` và hint. Chỉ `fail` mới
  làm lệnh trả exit code 1; `warn` (vd `telegram-env`) không chặn pipeline.
- **Sửa artifact xong muốn chạy tiếp:** dùng `--from <stage>`, ví dụ `node devflow/cli.js run jump-dash --from qa`.
  `--from` chỉ nhận `build | pack | publish-web | qa | version` (các stage sau đó chạy tiếp bình thường).
- **Report JSON:** thêm `--json` để in report ra **stdout** (log vẫn ra **stderr**, nên pipe được).
  Report luôn được ghi ra file `.devflow/runs/<YYYYMMDD-HHMMSS>.json` dù có `--json` hay không.
- **Thiếu creds Telegram:** stage `notify` bị **skip kèm cảnh báo** (pipeline vẫn xanh). Chạy
  `node devflow/cli.js notify --setup` để lấy token/chat_id; thêm vào `.env` (hoặc GitHub Secrets).
- **Không commit nhầm state:** `.devflow/` và `.env` đã nằm trong `.gitignore`.

---

## Test

```bash
node --test "devflow/test/*.test.js"

# E2E với Chrome thật (chậm, cần đã build artifact)
DEVFLOW_E2E=1 node --test "devflow/test/qa.e2e.test.js"
```

Lưu ý: trên Node 24 / Windows, dạng `node --test devflow/test` (thư mục) **không** chạy — phải
dùng glob có nháy như trên.
