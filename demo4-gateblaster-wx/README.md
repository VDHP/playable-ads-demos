# Gate Blaster WX: làm nặng rồi tối ưu theo chuẩn WeChat Mini Game

Cùng một game 3D, cùng seed, cùng hình ảnh, dựng thành hai bản:

- **`heavy` (trước):** những lựa chọn dễ mắc khi làm prototype, chỉ gây hại khi nội dung tăng lên.
- **`opt` (sau):** đã tối ưu gói, tải, vẽ và bộ nhớ.

Chơi bản `opt`: https://vdhp.github.io/playable-ads-demos/demos/gate-blaster-wx/

## Kết quả

| Chỉ số | Trước | Sau | Thay đổi |
|---|---|---|---|
| Tổng gói WeChat | 15,9 MB | 2,6 MB | giảm 84% |
| Gói chính WeChat (mốc 4 MB) | 15,9 MB, vượt | 2,25 MB, đạt | giảm 86% |
| Vào game, mạng 10 Mbps | 18,1 s | 6,1 s | nhanh gấp 3 |
| Số request (web) | 96 | 33 | giảm 66% |
| CPU mỗi frame, trung bình | 47,7 ms | 4,4 ms | giảm 91% |
| FPS trung bình | 20 | 126 | gấp 6 |
| Frame chậm hơn 34 ms | 58% | 0% | |
| Draw call, cao nhất | 632 | 29 | giảm 95% |
| Tam giác, cao nhất | 341.000 | 41.000 | giảm 88% |
| Bộ nhớ texture (web) | 45,7 MB | 6,6 MB | giảm 86% |
| JS heap | 28,1 MB | 14,4 MB | giảm 49% |

**Cách đo.** Dung lượng lấy từ build `wechatgame` thật. Các chỉ số còn lại là trung bình 3 lần chạy
xen kẽ trên Chrome, bản `web-mobile`, CPU làm chậm 6 lần, mạng 10 Mbps, trễ 40 ms, máy chủ không nén gzip.
FPS bị chặn ở 144 do màn hình máy đo. Dữ liệu thô: [`report/`](report/).

**Đây không phải số đo trên điện thoại.** Máy đo dùng GPU RTX 3050, nên phần GPU nhẹ hơn điện thoại nhiều.
Hãy đọc các con số như tỉ lệ trước/sau, không phải FPS mà người chơi sẽ thấy.

## Từng kỹ thuật: vấn đề, cách làm, tác dụng

### 1. Subpackage
- **Vấn đề:** `resources/` luôn nằm trong gói chính, nên mọi asset phải tải trước khi vào game.
- **Cách làm:** tách hai Asset Bundle, `stage` (318 KB) và `boss` (29 KB), đặt kiểu nén `subpackage`
  cho nhóm Mini Game. Cocos tự ghi chúng vào `subpackages` trong `game.json`.
- **Tải đúng lúc:** `stage` tải ở màn loading. `boss` tải ngầm ở giây 3, xuất hiện ở giây 8. Mạng chậm thì
  game vẫn chạy và boss hiện muộn.

### 2. Cắt module engine
- **Vấn đề:** bản `heavy` bật cả physics, Spine, tiled map, terrain, video... dù không dùng.
- **Cách làm:** chỉ giữ 12 module, bật `mangleProperties` và `inlineEnum`.
- **Tác dụng:** phần engine từ 3,7 MB còn 1,8 MB.

### 3. Atlas (TexturePacker) và cỡ ảnh
- **Vấn đề:** 19 PNG rời, 512 px, trong khi vật thể chỉ hiện 30 đến 150 px.
- **Cách làm:** `tools/lib/atlas.js` ghép ảnh, chừa viền 2 px chống lem màu, xuất `.plist` đúng định dạng
  TexturePacker để Cocos nhập thành `SpriteAtlas`. Ảnh giảm còn 256 màu, như pngquant.
- **Tác dụng:** ảnh trong gói từ 8,3 MB còn 0,25 MB. Dùng chung một texture cũng là điều kiện để gộp draw call.
- **Nhớ:** PNG nhẹ không có nghĩa là bộ nhớ nhẹ. Ảnh RGBA luôn chiếm `rộng × cao × 4` byte trên GPU.

### 4. GPU instancing và gộp mesh
- **Vấn đề:** mỗi quái có 3 mesh và một bản sao material riêng, tức 3 draw call mỗi con.
- **Cách làm:** gộp thành một mesh, UV trỏ vào atlas, cả thế giới dùng một material bật `USE_INSTANCING`.
- **Đây là kỹ thuật có tác dụng lớn nhất**, xem bảng dưới.

### 5. Object pool
- **Vấn đề:** hơn 3.700 vật thể được tạo trong 24 giây. Tạo/hủy liên tục gây giật và rác bộ nhớ.
- **Cách làm:** tạo sẵn rồi dùng lại. Vật thể nghỉ được dời ra ngoài camera thay vì tắt `active`,
  tránh chi phí gắn/gỡ khỏi scene.

### 6. DragonBones
- **Cách làm:** boss và 12 con nhỏ dùng chung một bộ xương, chế độ `SHARED_CACHE`. Boss chết thì hủy node,
  gọi `releaseAll()` rồi gỡ bundle.
- **Đánh đổi:** cache không hợp với animation cần trộn hoặc điều khiển xương lúc chạy.
- **Spine** có chế độ cache và cách quản lý tương tự. Ở đây không dùng vì Spine Editor cần license.

### 7. Âm thanh
- WAV stereo 44,1 kHz đổi thành MP3 mono 22 kHz: 3,0 MB còn 0,1 MB. Cùng một tiếng không phát lại trong 60 ms.

### Tắt từng kỹ thuật để biết cái nào đáng giá

Trung bình 2 lần chạy, cùng điều kiện như trên. Tự thử bằng cách thêm `?off=instancing` vào link chơi.

| Bản `opt` | CPU mỗi frame | FPS | Draw call, trung bình | p99 frame |
|---|---|---|---|---|
| Đầy đủ | 4,3 ms | 127 | 10 | 20,8 ms |
| Tắt instancing | 16,0 ms | 54 | 349 | 34,8 ms |
| Tắt pool | 6,5 ms | 101 | 11 | 41,3 ms |
| Tắt cache DragonBones | 4,7 ms | 123 | 10 | 20,9 ms |

- **Instancing** quyết định FPS trung bình.
- **Pool** quyết định độ mượt: thiếu nó, frame chậm (p99) dài gấp đôi.
- **Cache DragonBones** lợi ít, khoảng 0,4 ms, vì bộ xương chỉ có 8 xương. Xương phức tạp hơn sẽ lợi nhiều hơn.

## Những điều chỉ lộ ra khi đo

- **Dynamic atlas tốn 16,8 MB mà không có ích.** Trên web, Cocos tự tạo texture 2048×2048 để gom sprite, trong khi
  UI đã nằm sẵn trong atlas. Tắt nó giảm bộ nhớ texture từ 23,4 còn 6,6 MB. **Trên WeChat thì không được lợi
  khoản này**, vì build WeChat bật sẵn `CLEANUP_IMAGE_CACHE` và dynamic atlas đã tắt.
- **ASTC là đánh đổi.** Nén 4 ảnh bằng ASTC 6×6 giảm bộ nhớ GPU từ 2,36 còn 0,27 MB, nhưng file tải là 266 KB so với
  225 KB của PNG, và cần ảnh dự phòng cho máy không hỗ trợ. Game này quá ít ảnh nên chưa dùng; game nhiều ảnh thì nên dùng.
- **Phần lớn gói còn lại là engine** (1,8 trên 2,6 MB). Muốn nhỏ hơn nữa thì bật WeChat Engine Plugin.

## Giới hạn đã biết

- Chưa chạy trong WeChat DevTools hay trên WeChat thật. Bản WeChat mới chỉ được build và kiểm tra cấu trúc, dung lượng.
- Chơi lại 8 lần: texture không tăng. JS heap tăng khoảng 0,1 MB mỗi lượt có boss, chưa tìm ra nguyên nhân.
- Hai bản có bước mô phỏng giống nhau, nhưng bản `heavy` chạy chậm hơn thời gian thực khi CPU yếu.

## Trả lời phỏng vấn

**"Bạn tối ưu dung lượng mini game thế nào?"**
Đo trước: engine, ảnh, âm thanh, mỗi phần bao nhiêu. Cắt module engine, đưa ảnh về đúng cỡ rồi ghép atlas, nén âm
thanh, sau cùng mới chia subpackage. Ở dự án này gói từ 15,9 còn 2,6 MB, gói chính 2,25 MB.

**"Game giật thì bạn làm gì?"**
Tách hai trường hợp. FPS thấp đều thì xem draw call và CPU mỗi frame; ở đây instancing đưa CPU từ 16 về 4 ms.
Giật từng nhịp thì xem p99 và việc tạo/hủy vật thể; pool giảm p99 một nửa.

**"Quản lý bộ nhớ ra sao?"**
Tính texture theo `rộng × cao × 4`, không theo cỡ file. Nạp theo giai đoạn, dùng xong thì hủy node trước, giải phóng bundle
sau. Kiểm tra bằng cách chơi lại nhiều lần và xem bộ nhớ có tăng không.

**"Đã chạy trên WeChat thật chưa?"**
Chưa. Đã build target WeChat và kiểm tra gói, còn hiệu năng đo trên Chrome giả lập CPU yếu.

## Chạy lại

```bash
cd demo4-gateblaster-wx && npm install
npm test
node tools/make.js heavy && node tools/build.js heavy web-mobile && node tools/build.js heavy wechatgame
node tools/make.js opt   && node tools/build.js opt web-mobile   && node tools/build.js opt wechatgame
node tools/size.js                          # dung lượng gói
node tools/bench.js --runs 3 --cpu 6 --until 14   # trước/sau
```

`make.js` xóa và sinh lại `assets/`; khi chỉ sửa code trong `src/` thì dùng `make.js <bản> --scripts`.
Thư mục `heavy/` không được commit vì sinh lại được hoàn toàn.
