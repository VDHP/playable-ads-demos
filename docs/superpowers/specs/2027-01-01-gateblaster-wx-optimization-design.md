# Gate Blaster WX: bản nặng và bản tối ưu (đã duyệt 2027-01-01)

**Mục đích:** có một ví dụ thật, đo được, về tối ưu cho WeChat Mini Game: subpackage,
dung lượng gói, hiệu năng, bộ nhớ, DragonBones, atlas, build tool.

**Phạm vi:** project mới `demo4-gateblaster-wx`, Cocos Creator 3.8.8. Không sửa demo1-3.

**Cách làm đã chọn:** một project, cùng gameplay, hai bản build (`heavy`, `opt`).
Đã loại: sửa thẳng demo3 (đang phát hành); làm cả 3 game (lặp bài học).

| | heavy | opt |
|---|---|---|
| Gói | dồn vào gói chính | gói chính nhỏ + subpackage màn chơi, boss |
| Ảnh | PNG rời, quá cỡ | atlas, đúng cỡ, nén |
| Boss DragonBones | nạp từ đầu | nạp khi cần, giải phóng khi xong |
| Quái, đạn, hiệu ứng | tạo/hủy, mỗi vật một draw call | pool, GPU instancing |
| Code | dư module engine | cắt module, minify, báo cáo dung lượng |

**Nội dung thêm:** nhiều quái hơn, hiệu ứng nổ, nền có texture, âm thanh, boss 2D.
Asset do script sinh ra.

**Đo:** cùng kịch bản và seed, lặp nhiều lần. Dung lượng lấy từ build `wechatgame`;
thời gian vào game, draw call, FPS, frame chậm nhất, bộ nhớ lấy từ Chrome có giới hạn CPU.

**Ràng buộc trung thực:** không có WeChat DevTools hay máy thật, nên không được trình bày
số Chrome như số trên điện thoại. Kỹ thuật không có lợi vẫn phải ghi lại.

**Kết quả giao:** hai bản chạy được và tài liệu tiếng Việt: vấn đề, cách làm, số đo,
cách trả lời phỏng vấn.
