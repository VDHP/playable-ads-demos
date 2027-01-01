# Playable Ads — Cocos Creator 3.8.8

3 demo playable ads tự dựng bằng **Cocos Creator 3.8.8 CLI** (không cần mở GUI),
đã build, đóng gói theo chuẩn ad network và test thật trên Chrome.

## Link chơi (GitHub Pages)

- Landing + QR: https://vdhp.github.io/playable-ads-demos/
- Jump Dash: https://vdhp.github.io/playable-ads-demos/demos/jump-dash/
- Bubble Pop: https://vdhp.github.io/playable-ads-demos/demos/bubble-pop/
- Gate Blaster (3D): https://vdhp.github.io/playable-ads-demos/demos/gate-blaster/
- Gate Blaster WX (3D, tối ưu theo chuẩn WeChat Mini Game): https://vdhp.github.io/playable-ads-demos/demos/gate-blaster-wx/ — [cách làm và số đo trước/sau](demo4-gateblaster-wx/README.md)
- Source: https://github.com/VDHP/playable-ads-demos

## Deliverables (thứ để gửi đi)

| Demo | Single-file HTML | ZIP (index.html ở gốc) |
|---|---|---|
| Jump Dash (tap để nhảy) | `demo1-jumpdash/dist/jump-dash-single.html` — 1.8 MB | `demo1-jumpdash/dist/jump-dash.zip` — 0.45 MB |
| Bubble Pop (bấm bong bóng) | `demo2-bubblepop/dist/bubble-pop-single.html` — 1.8 MB | `demo2-bubblepop/dist/bubble-pop.zip` — 0.45 MB |
| Gate Blaster (3D bắn súng dọc + cổng nâng cấp) | `demo3-gateblaster/dist/gate-blaster-single.html` — 2.2 MB | `demo3-gateblaster/dist/gate-blaster.zip` — 0.52 MB |

Hai demo 2D đều **< 2 MB**; Gate Blaster 2.2 MB vì engine 3D nặng hơn (ngưỡng `qa.maxBytes`
của target này được nâng lên 3 MB trong `devflow.config.json`).
Single-file HTML mở trực tiếp bằng `file://` cũng chạy, không cần server.
ZIP giải nén ra là chạy (index.html + assets + cocos-js).

## Nội dung 2 demo

**1. Jump Dash** — one-tap endless runner
- Tap để nhảy (double jump), gai/khối chạy tới, vàng ăn +điểm, tốc độ tăng dần.
- Va chạm → endcard: GAME OVER / SCORE / BEST / **PLAY NOW** / tap để chơi lại.

**2. Bubble Pop** — tap accuracy, 20 giây
- Bong bóng xanh +10, vàng +50, bom đỏ mất 1 mạng (3 mạng), combo x5, thanh thời gian.
- Hết giờ hoặc hết mạng → endcard: TIME'S UP / SCORE / BEST / **PLAY NOW**.

Cả hai: portrait 720×1280 (tự chuyển sang FIXED_HEIGHT khi cửa sổ nằm ngang),
không dùng asset ảnh/audio nào (vẽ toàn bộ bằng `cc.Graphics`) nên bundle rất nhẹ,
splash "Created with Cocos" đã tắt, có hook CTA cho ad network
(`window.FbPlayableAd.onCTAClick()`, `window.mraid.open(url)`).

## Cấu trúc

```
D:/Game/COCOS/
├─ demo1-jumpdash/          project Cocos (assets/, settings/, build/, dist/)
├─ demo2-bubblepop/         project Cocos (assets/, settings/, build/, dist/)
├─ tools/
│  ├─ gen_project.js        scaffold project Cocos 2D (scene + meta + engine.json) bằng script
│  └─ pack.js               patch splash + single-file HTML + zip
└─ README.md
```

Mỗi project là project Cocos bình thường — mở bằng Cocos Creator/Dashboard được,
và cũng có thể build lại bằng CLI.

## Build lại (khi sửa code/scene)

```bash
CC="C:/ProgramData/cocos/editors/Creator/3.8.8/CocosCreator.exe"

"$CC" --project D:/Game/COCOS/demo1-jumpdash \
  --build "platform=web-mobile;debug=false;startScene=5bb5e5b6-7683-41f5-9e8a-e4095d325c53"

"$CC" --project D:/Game/COCOS/demo2-bubblepop \
  --build "platform=web-mobile;debug=false;startScene=9f4c1d20-8b6e-4f39-b0a1-2c7d5e6f8a90"

# đóng gói (patch splash → single-file → zip)
node tools/pack.js D:/Game/COCOS/demo1-jumpdash/build/web-mobile D:/Game/COCOS/demo1-jumpdash/dist jump-dash
node tools/pack.js D:/Game/COCOS/demo2-bubblepop/build/web-mobile D:/Game/COCOS/demo2-bubblepop/dist bubble-pop
```

Build lần đầu ~3 phút (biên dịch engine), các lần sau ~25–30 giây.
Build headless **không cần đăng nhập** Cocos account.

## Tạo demo mới

```bash
node tools/gen_project.js D:/Game/COCOS/demo3-xyz TenFileScript <script-uuid> <scene-uuid> <project-uuid> <ten-project>
```
Rồi viết `assets/scripts/TenFileScript.ts` (`@ccclass('TenFileScript')`) + build như trên.
UUID sinh bằng: `node -e "const c=require('crypto');for(let i=0;i<3;i++)console.log(c.randomUUID())"`

## Đưa link cho người khác chơi (việc còn lại)

Chưa publish vì bạn muốn để sau. Hai cái đã sẵn sàng để publish ngay:
- `*-single.html` → upload 1 file là xong.
- `*.zip` → upload/gửi cho ad network hoặc host tĩnh bất kỳ.

Chọn chỗ host: here.now (nhanh, không cần account), GitHub Pages / Cloudflare Pages / Netlify
(vĩnh viễn, cần account), hoặc tunnel tạm từ máy này.

## Ghi chú kỹ thuật đã kiểm chứng (Cocos Creator 3.8.8)

1. Template `empty`/`empty-2d` **không có scene** → build CLI fail `startScene (undefined)`.
   Scene 2D mặc định nằm ở
   `resources/resources/3d/engine/editor/assets/default_file_content/scene/scene-2d.scene`.
2. Script component trong scene tham chiếu tới script bằng **compressed uuid**
   (5 hex đầu + base64 của các bộ 3 hex còn lại, 23 ký tự) — `tools/gen_project.js` sinh ra.
3. `settings/v2/packages/engine.json` của template empty-2d bật khá nhiều module
   (spine, dragon-bones, tiled-map, physics, audio…). Đã tắt bớt → engine bundle còn ~1.5 MB.
4. Node touch listener (`node.on(Node.EventType.TOUCH_START)`) **không bắn** trong build web này
   (UITransform.hitTest trả true nhưng dispatcher không dispatch) → CTA/retry được hit-test
   thủ công trong `input.on(Input.EventType.TOUCH_START/MOUSE)` handler.
   Mouse click trên desktop **được engine mô phỏng thành touch** nên một handler lo cả hai.
5. Single-file HTML: shim bắt buộc vì engine/SystemJS không load từ VFS —
   patch `fetch`, `System.fetch`, `System.shouldFetch` (bundle đặt `shouldFetch=()=>false`
   tức là luôn chèn `<script src>`), `XMLHttpRequest`, và chặn `Node.prototype.appendChild`
   cho thẻ `<script src>`; đồng thời tự dispatch `load` vì Chrome không bắn `load` cho inline script.
6. Splash: `src/settings.json` → `splashScreen.totalTime = 0` (được `pack.js` patch).
