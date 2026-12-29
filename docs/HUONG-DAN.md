# Jin Reader: hướng dẫn cài đặt và kỹ thuật

Đọc truyện chữ từ file epub, chạy trên trình duyệt và cài được như app. Truyện, tiến độ và ghi chú lưu trên máy; muốn dùng nhiều thiết bị thì bật đồng bộ qua máy chủ của riêng bạn.

## Chạy trên máy

Cần Node.js 22.19 trở lên.

```bash
npm install
npm run dev           # mở http://localhost:5173, không có offline và đồng bộ
npm run build         # tạo bản hoàn chỉnh trong dist/
npm run preview       # chạy thử bản trong dist/, có offline và cài như app
npm run preview:sync  # như trên, kèm máy chủ đồng bộ chạy trên máy (http://localhost:8787)
```

Để `preview:sync` nhận mật khẩu, tạo file `.dev.vars` với nội dung `SYNC_SECRET=mật-khẩu-ít-nhất-16-ký-tự`.

## Đưa lên mạng

Cài như app và đọc offline trên điện thoại cần địa chỉ HTTPS. Có hai cách:

### Có đồng bộ (nên dùng)

Cần một tài khoản Cloudflare, gói miễn phí là đủ cho một người dùng.

```bash
npx wrangler login                    # đăng nhập Cloudflare trong trình duyệt
npm run deploy                        # tự tạo cơ sở dữ liệu và kho file ở lần đầu
npx wrangler secret put SYNC_SECRET   # đặt mật khẩu đồng bộ, ít nhất 16 ký tự
```

Sau đó, trên mỗi thiết bị: mở địa chỉ mà lệnh deploy in ra, bấm **Sao lưu và đồng bộ** ở tủ sách, nhập mật khẩu trên. Ai có mật khẩu này đều đọc và xóa được tủ sách, nên hãy đặt mật khẩu dài và không dùng lại ở nơi khác.

Lần deploy đầu tiên, wrangler ghi mã của cơ sở dữ liệu vào `wrangler.jsonc`. Hãy giữ lại thay đổi đó.

### Không đồng bộ

Kéo thư mục `dist/` vào Netlify hoặc Cloudflare Pages. Tủ sách ở mỗi thiết bị tách riêng, chuyển qua lại bằng file sao lưu.

Tủ sách gắn với địa chỉ trang, nên hãy sao lưu trước khi đổi địa chỉ.

## Giọng đọc

App chỉ dùng giọng Việt. Giọng đa ngôn ngữ của Edge (Andrew, Ava...) bị loại vì có câu đọc ra tiếng không phải tiếng Việt.

- **Giọng của trình duyệt:** Edge trên Windows có sẵn Hoài My và Nam Minh. Hai giọng này cần mạng và gửi câu đang đọc tới Microsoft.
- **Giọng AI (tùy chọn):** **Cài đặt đọc → Nghe → Tải giọng AI**. Tải một lần 400 MB từ Hugging Face, sau đó có thêm 5 giọng nam và 5 giọng nữ chạy ngay trên máy, không cần mạng và không gửi truyện đi đâu. Người kể vẫn là giọng của trình duyệt, trừ khi bạn chọn giọng khác.
- Giọng AI cần máy có ít nhất 4 nhân CPU, 4 GB RAM, và trang phải có hai header `Cross-Origin-Opener-Policy`, `Cross-Origin-Embedder-Policy`. Bản deploy lên Cloudflare hoặc Netlify đã có sẵn. GitHub Pages không đặt được header nên không dùng được giọng AI.
- Giọng AI là [KorvaTTS](https://huggingface.co/dogenthq/KorvaTTS), giấy phép Apache-2.0.

## Nhận diện nhân vật bằng AI (tùy chọn)

Khi nghe đọc, app tự đoán người nói bằng quy tắc chạy trên máy. Muốn chính xác hơn thì bật Gemini bằng khóa API miễn phí của bạn: **Cài đặt đọc → Nghe → Bật nhận diện bằng AI**.

- Lần đầu nghe một truyện, app gửi tối đa 50 tên hay nói nhất kèm vài đoạn trích để AI lập bảng nhân vật: gộp các tên của cùng một người, xác định nam nữ và nhân vật chính.
- Sau đó app gửi chương đang nghe và vài chương kế tiếp, gom nhiều chương vào một lần gọi vì gói miễn phí tính theo số lần. Truyện đã từng nghe thì việc này bắt đầu ngay khi mở. AI chỉ phải trả lời những câu mà bộ quy tắc chưa chắc.
- **Quét trước cả truyện:** bấm **Quét AI** dưới bìa truyện ở tủ sách, hoặc bật **Tự quét khi thêm truyện mới** (mặc định tắt) trong hộp thoại AI. Việc này gửi cả truyện cho Google. App quét nền, hết lượt thì hôm sau làm tiếp khi bạn mở app, và chừa lại vài lượt cho chương đang nghe. Truyện trên 100 chương chỉ được quét 20 chương tính từ chỗ đang đọc.
- Mỗi chương chỉ phân tích một lần. Kết quả đi theo sao lưu và đồng bộ, và vẫn được giữ khi xóa truyện, nên thêm lại đúng file đó là dùng được ngay. Muốn làm lại thì bấm **Quét lại**.
- Nội dung chương được gửi tới Google. Ở gói miễn phí, Google có thể dùng nội dung đó để cải thiện sản phẩm và cho người duyệt đọc.
- App dùng model Gemini Flash mới nhất để nhận diện chính xác hơn. Model này ít lượt miễn phí mỗi ngày, nên hết lượt thì app chuyển sang Flash-Lite. Khóa có bật thanh toán sẽ bị tính tiền theo giá của Flash, cao hơn Flash-Lite.
- Khóa chỉ nằm trong trình duyệt. Đừng viết khóa vào code.
- Hết lượt, mất mạng hoặc bị từ chối thì app quay về bộ quy tắc.

## Kiểm tra

```bash
npm run check      # kiểu dữ liệu
npm test           # phần xử lý epub, tìm kiếm, thống kê
npm run test:e2e   # toàn bộ luồng trên Chrome có sẵn trong máy, gồm cả đồng bộ
```

## Cấu trúc

- `src/lib/epub/`: giải nén, tách chương, làm sạch HTML (`parse.ts`) và dọn định dạng lúc hiển thị (`clean.ts`)
- `src/lib/reader/`: cuộn dọc (`flow.ts`), lật trang (`pages.ts`), vị trí đọc theo ký tự (`position.ts`, `range.ts`), tô sáng (`marks.ts`), tìm kiếm, đồng hồ đọc
- `src/lib/reader/speaker.ts` và các file liên quan: nghe đọc. `dialogue.ts` tách lời thoại, đoán người nói và giọng điệu; `people.ts` nhận tên người; `voice-plan.ts` chọn giọng và cao độ. Sửa cách nhận diện thì tăng `VERSION` trong `src/lib/cast.ts` để truyện cũ được quét lại
- `src/lib/reader/pronounce.ts` viết lại tên Nhật bằng âm tiết tiếng Việt trước khi đưa cho giọng đọc. Thứ tự ưu tiên: người dùng tự gõ, quy tắc tiếng Nhật, rồi tới AI
- `src/lib/ai-voice/`: giọng AI. `model.ts` ghi phiên bản, dung lượng và mã băm của từng file; `engine.worker.ts` tải và chạy model; `player.svelte.ts` tạo tiếng trước cho các câu sắp đọc rồi phát. `src/lib/reader/spell-out.ts` viết số thành chữ, vì model không đọc được chữ số. `src/lib/speech.ts` là chỗ chung để đọc một câu bằng bất kỳ giọng nào
- Thu gọn như cuốn sách (phím `C`): khung `.desk` và `.book` trong `Reader.svelte`, kiểu dáng trong `app.css`; `compact.ts` cho biết cửa sổ có đủ rộng không, `book-size.ts` lo việc kéo mép đổi cỡ
- `src/lib/disguise.svelte.ts`, `CoverScreen.svelte`: chế độ ngụy trang (phím `G`, che nhanh bằng phím `` ` ``)
- `src/lib/reader/roster.ts` là bảng nhân vật của cả truyện. Mỗi người nhận một chỗ trong dàn giọng (`takeSeats` trong `voice-plan.ts`, lưu ở `meta` với khóa `seats:<mã truyện>`) và giữ suốt truyện
- `src/lib/ai.svelte.ts` gọi Gemini; `src/lib/reader/script.ts` soạn đề bài và kiểm tra câu trả lời. Đổi đề bài thì tăng `VERSION` trong `ai.svelte.ts`; kết quả cũ vẫn được dùng, trừ khi tăng cả `MIN_VERSION` trong `script-pack.ts`
- `src/lib/reader/batches.ts` gom chương thành lô; `src/lib/scan.svelte.ts` quét nền và chia lượt trong ngày
- `src/lib/components/`: giao diện
- `src/lib/db.ts`, `records.ts`: lưu trữ. Mọi thay đổi về tiến độ, dấu trang, ghi chú, thống kê phải đi qua `records.ts` thì mới được đồng bộ
- `src/lib/sync.svelte.ts`, `worker/`: đồng bộ phía app và phía máy chủ. Bản ghi mới nhất thắng
- `src/lib/backup.ts`: sao lưu và khôi phục

Đổi cách tách chương trong `parse.ts` chỉ có tác dụng với truyện thêm sau đó; `clean.ts` có tác dụng ngay.
