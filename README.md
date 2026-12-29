# Jin Reader

**Ứng dụng web đọc và nghe truyện chữ tiếng Việt từ file epub.** Chạy ngay trên trình duyệt, cài được vào điện thoại và máy tính như một app, đọc được cả khi mất mạng.

### 🔗 Dùng thử: [jin-reader.penta24122002.workers.dev](https://jin-reader.penta24122002.workers.dev)

Không cần đăng ký tài khoản. Mở trang, chọn một file `.epub` bất kỳ là đọc được.

![Tủ sách của Jin Reader, có truyện đang đọc dở và tiến độ từng cuốn](docs/images/library.png)

## Project này giải quyết việc gì?

Người đọc truyện chữ thường có những bộ dài hàng nghìn chương, file epub định dạng lộn xộn, và muốn nghe thay vì đọc khi bận tay. Jin Reader gom các nhu cầu đó vào một chỗ:

- **Đọc thoải mái:** cuộn dọc hoặc lật trang như sách, chỉnh được font, cỡ chữ, giãn dòng và màu nền. Đổi cài đặt không làm mất chỗ đang đọc.
- **Nghe truyện nhiều giọng:** app tách lời thoại, đoán ai đang nói và đổi giọng theo từng nhân vật.
- **Dùng AI khi cần:** có thể bật Gemini để nhận diện nhân vật chính xác hơn, hoặc tải giọng đọc AI chạy ngay trên máy người dùng.
- **Ghi chú và thống kê:** dấu trang, tô sáng, tìm kiếm trong truyện, thời gian và tốc độ đọc.
- **Riêng tư:** truyện lưu trên máy người dùng. Đồng bộ nhiều thiết bị và phân tích bằng AI chỉ hoạt động khi người dùng tự bật.

## Hình ảnh

| Nghe đọc, đổi giọng theo nhân vật | Tùy chỉnh giao diện đọc |
| --- | --- |
| ![Câu đang đọc được tô màu, thanh điều khiển hiện tên nhân vật đang nói](docs/images/listen.png) | ![Bảng chọn màu nền và độ đậm của chữ](docs/images/settings.png) |
| **Lật trang như cuốn sách mở** | **Thống kê thói quen đọc** |
| ![Hai trang truyện cạnh nhau như sách giấy](docs/images/book.png) | ![Biểu đồ số phút đọc mỗi ngày trong 30 ngày](docs/images/stats.png) |

<p align="center">
  <img src="docs/images/mobile.png" width="280" alt="Trang đọc trên điện thoại với nền tối"><br>
  <em>Trên điện thoại, nền tối</em>
</p>

Truyện và số liệu trong ảnh là dữ liệu mẫu.

## Công nghệ sử dụng

| Phần | Công nghệ |
| --- | --- |
| Giao diện | Svelte 5, TypeScript, Tailwind CSS 4, Vite |
| Lưu trữ và offline | IndexedDB (Dexie), PWA với service worker |
| Máy chủ đồng bộ | Cloudflare Workers, D1 (cơ sở dữ liệu SQL), KV (lưu file) |
| AI | Gemini API; giọng đọc chạy trong trình duyệt bằng ONNX Runtime Web |
| Kiểm thử | Vitest, Playwright |

## Điểm kỹ thuật đáng chú ý

- **Truyện rất dài vẫn đọc được:** app chỉ dựng những chương quanh chỗ đang đọc. Có bài test tự động với truyện 3.000 chương.
- **AI không phải điểm phụ thuộc:** bộ quy tắc chạy trên máy đoán người nói trước, AI chỉ xử lý câu chưa chắc. Hết lượt miễn phí hoặc mất mạng thì app tự quay về bộ quy tắc.
- **Đồng bộ nhiều thiết bị:** máy chủ tự viết, đồng bộ tiến độ, ghi chú, thống kê và file truyện. Khi hai thiết bị sửa cùng một mục, bản mới nhất được giữ.
- **Bảo mật:** nội dung epub được làm sạch trước khi hiển thị, trang có Content Security Policy chặn mã lạ, và API đồng bộ yêu cầu mật khẩu.
- **Kiểm thử tự động:** hơn 180 unit test và 60 kịch bản chạy trên trình duyệt thật, gồm cả đọc offline và đồng bộ.

## Chạy trên máy

Cần Node.js 22.19 trở lên.

```bash
npm install
npm run dev    # mở http://localhost:5173
```

Cách deploy, bật đồng bộ, cài giọng AI và cấu trúc mã nguồn có trong [hướng dẫn cài đặt và kỹ thuật](docs/HUONG-DAN.md).
