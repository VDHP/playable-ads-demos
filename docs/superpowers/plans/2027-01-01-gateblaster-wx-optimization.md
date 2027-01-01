# Gate Blaster WX Implementation Plan

> Thực thi trực tiếp trong phiên (người dùng đã duyệt thiết kế và bước triển khai).

**Goal:** Một bản nặng và một bản tối ưu của Gate Blaster, cùng gameplay, có số đo trước/sau.

**Architecture:** `src/` giữ mô phỏng thuần (`Sim`) và khung game dùng chung; mỗi bản có một
backend hiển thị riêng (`HeavyBackend`, `OptBackend`). `tools/make.js` sinh asset và hai project
Cocos `heavy/`, `opt/`. `tools/bench.js` chạy cùng kịch bản trên Chrome qua CDP.

**Tech Stack:** Cocos Creator 3.8.8 CLI, TypeScript, Node 24, DragonBones 5.5 JSON, lamejs, astcenc.

**Spec:** `docs/superpowers/specs/2027-01-01-gateblaster-wx-optimization-design.md`

## Global Constraints

- Không sửa demo1-3. Không commit/push khi chưa được yêu cầu.
- Cùng seed, cùng bước mô phỏng 1/60 giây; khác biệt chỉ ở asset, cách nạp, cách vẽ, module engine.
- Số Chrome không được trình bày như số trên điện thoại.

## Review Focus

- Mạng chậm, boss chưa nạp kịp: game chạy tiếp, boss hiện muộn, không lỗi.
- Chơi lại nhiều lần: entity và texture không tăng dần (rò rỉ).
- Frame chậm: mô phỏng giới hạn số bước bù, không "xoắn ốc chết".
- Cửa sổ ngang: HUD không bị cắt.
- Chưa chạm màn hình: autoplay âm thanh bị chặn nhưng không lỗi.

## Tasks

- [x] **1. Mô phỏng chung.** `src/Sim.ts`: `class Sim { constructor(view: SimView, seed); step(); reset() }`.
  Test `tools/sim.test.js`: cùng seed cho cùng kết quả; mọi `spawn` có đúng một `kill` sau `reset()`; boss xuất hiện và kết thúc.
- [x] **2. Asset.** `tools/lib/{png,art,atlas,audio,dragon}.js`. Test `tools/assets.test.js`: PNG giải mã đúng kích thước; atlas không chồng nhau; plist khớp PNG; mọi slot/bone DragonBones đều tồn tại.
- [x] **3. Hai project + build.** `tools/make.js <heavy|opt>`, `tools/build.js <heavy|opt> <web-mobile|wechatgame>`. Kiểm: CLI exit 36, `game.json` của opt có subpackage.
- [x] **4. Đo.** `tools/bench.js`, `tools/size.js` ghi JSON vào `report/`. Kiểm: không có console error, ảnh chụp hai bản giống nhau về nội dung, chơi lại không rò rỉ.
- [x] **5. Tài liệu.** `demo4-gateblaster-wx/README.md`: vấn đề, cách làm, số đo, giới hạn, câu trả lời phỏng vấn.
