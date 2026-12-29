# CarbonLedger VN Desktop

**Bản kiểm thử nội bộ, mặc định chỉ dùng trên máy.** [Xem kiểm thử, điều kiện còn thiếu và cách nâng cấp](docs/desktop/kiem-thu-1.5.0.md). Sao lưu trước khi mở phiên bản mới. Sổ mốc 5 không mở được bằng bản 1.4.0.

**Thử trên Mac bằng hồ sơ riêng** · Mở [Thu-noi-bo.command](Thu-noi-bo.command), chọn kỳ 2026 rồi vào **Kiểm kê mở rộng → Kết nối** để nhập [52 dòng giả định](docs/desktop/mau-noi-bo-2026.tsv). [Cách đối chiếu và gắn dịch vụ sau này](docs/desktop/kiem-thu-1.5.0.md).

**Mac Apple Silicon, macOS 15 trở lên.** Mở [bộ cài DMG 1.5.4](desktop/release/CarbonLedger-VN-1.5.4-arm64.dmg), kéo ứng dụng vào Applications. Đã đóng gói cơ sở dữ liệu, trình đọc chứng từ và bộ tính toán. Ứng dụng chạy trên một máy và không cần Docker Desktop hoặc mạng để làm việc. Bản ký cục bộ chưa được Apple công chứng.

- Bản 1.5.2 chia trang danh sách theo cửa sổ và dùng biểu mẫu riêng khi thêm hoặc sửa. Bấm một dòng trong **Sổ phát thải** để mở hộp thoại chi tiết. Chọn **Xem trước & xuất** để xem bản in A4, in hoặc lưu PDF, Word, Excel.
- [Hướng dẫn xem trước, in và xuất dự thảo Mẫu số 06](docs/desktop/in-mau-so-06.md)
- [Cài đặt và khởi tạo](docs/desktop/CAI-DAT.txt) · [Vận hành, chuyển dữ liệu và kiểm thử](docs/desktop/Standalone.md)
- [Phạm vi, 32 bản ghi hệ số và nghiệm thu](docs/desktop/Phases-5-14.md) · [Giao diện desktop](docs/desktop/tong-quan-1.3.1.png)
- [Bộ cài thử Windows x64](desktop/release/CarbonLedger-VN-1.5.0-win-x64.exe) chưa ký Authenticode, cần chạy thử trên máy Windows riêng trước khi sử dụng với dữ liệu thật.
- **Quản trị → Bảo mật tài khoản** để ghép TOTP. **Doanh nghiệp mới** tạo hồ sơ riêng và tài khoản nhập liệu. **Kiểm tra kho dữ liệu** và **Sao lưu mã hóa** cần tài khoản hse đã bật MFA.
- Dùng **Alt+5** để mở Kiểm kê mở rộng, **⌘1–⌘4** để chuyển phân hệ, **⌘5** để xem hệ số, **⌘W** đóng thẻ, **F1** mở trợ giúp. Trên máy phát triển, chạy `./run-desktop.sh` để mở bản đóng gói.

## Môi trường Docker cũ dành cho phát triển

Các mục dưới đây mô tả hệ thống mẫu cũ. Docker có cơ sở dữ liệu riêng, không đồng bộ với ứng dụng độc lập.

## Đăng nhập và xem dữ liệu mẫu

Có thể truy cập cùng dữ liệu từ [trình duyệt](http://127.0.0.1:5176). Đăng nhập bằng tài khoản `hse` với giá trị `HSE_PASS` trong tệp `.env`. Chọn **Dệt may An Phú → Nhà máy Bình Dương · 2026 → Khóa kỳ & xuất báo cáo** để xem lần chạy mẫu đã khóa trên máy này. Xưởng Đồng Nai dùng cho các tình huống sửa, trùng và chờ duyệt.

## Chạy bằng Docker Compose

Từ thư mục dự án, dùng Docker Desktop và Python 3.

```sh
python3 init.py
docker compose up -d --build
docker compose ps
```

`init.py` tạo bí mật ngẫu nhiên khi cài mới. Giữ tệp .env cùng bản sao lưu dữ liệu. Khi muốn tạm dừng, dùng `docker compose stop`, khi mở lại dùng `docker compose start`. Dữ liệu PostgreSQL, Redis và MinIO nằm trong volume Docker. Trình khởi tạo SQL chạy khi tạo volume PostgreSQL lần đầu. Cổng web 5176 và API 5186 chỉ mở trên loopback.

| Tài khoản | Biến trong .env | Thao tác |
|---|---|---|
| editor | EDITOR_PASS | Tiếp nhận và xác minh cho An Phú |
| consultant | CONSULTANT_PASS | Chuyển khách hàng trong hai tổ chức |
| hse | HSE_PASS | Duyệt thay đổi của người khác, tạo và khóa kỳ, cấp quyền thẩm định |
| auditor | AUDITOR_PASS | Mở liên kết theo lần khóa được HSE cấp, trong phiên riêng |

## Vận hành

1. Chọn cơ sở. Kéo tệp vào **Xác minh chứng từ** hoặc nhấn **Tải chứng từ**. Tìm theo tên tệp, số hóa đơn, mã số thuế hay nguồn và lọc theo trạng thái, cảnh báo. Hàng chờ hiển thị chứng từ của cơ sở qua các kỳ. Nhập XML, PDF, PNG, JPEG hoặc XLSX tối đa 10 MiB/tệp. Với Excel, dòng đầu là tiêu đề. Các cột A–G lần lượt là mã giao dịch, MST bên bán, ký hiệu, ngày, số lượng, đơn vị và mô tả. Mỗi dòng Excel đại diện một giao dịch có mã riêng.
2. Chọn vùng số lượng trên PDF, dòng XML hoặc ô Excel được đánh dấu để đối chiếu. Phím J/K chuyển tài liệu, F phóng đến vùng, Ctrl/⌘+Enter gửi xác nhận. Kiểm tra kỹ ngày đầu và ngày cuối loại trừ. Tạo cả hai kỳ nếu hóa đơn vắt năm. Biến động lượng trên 10% so với đề xuất gốc hoặc thay bộ hệ số cần một người duyệt khác. Chọn chất lượng theo nguồn dữ liệu. Số liệu ước tính cần lý do và người duyệt khác. Người nhập nên dùng editor để HSE duyệt. Nút **Lịch sử** hiển thị các lần sửa và quyết định theo từng phần của kỳ. Tệp lỗi chặn khóa cho tới khi xử lý xong hoặc HSE ghi lý do loại khỏi kỳ đang chọn. Loại tệp lỗi vẫn giữ bản gốc và nhật ký.
3. Xem **Sổ phát thải**, lọc theo tháng có phát sinh, phạm vi, nguồn, chất lượng và trạng thái. Nhấn Enter trên dòng để xem lượng gốc, lượng trong kỳ, hệ số theo ngày, công thức và chứng từ. Các tổng trên cùng luôn là tổng cả kỳ. Nhấn Escape để đóng chi tiết. Mở **Khóa kỳ & xuất báo cáo**. Hồ sơ thử yêu cầu hoạt động GRID và DO từng tháng. Dùng ⌘+Enter để kiểm tra lại. Nếu cần bảng trao đổi CBAM, chọn **Phân bổ sản phẩm**, nhập mã, CN, tuyến, sản lượng, tỷ lệ và tiền chất cho từng sản phẩm. Tổng tỷ lệ phát thải trực tiếp phải bằng 100%. Áp dụng rồi kiểm tra trước khi khóa. Bảng phân bổ chưa khóa chỉ tồn tại trong thẻ đang mở. Bản đã khóa cố định số liệu.
4. Tạo từng tệp từ kỳ đã khóa. Dùng nút tính lại để so checksum. Chọn mã chỉ tiêu như **S1.DO.CH4** để xem các dòng đóng góp trong sổ. Chọn một dòng để xem phép tính được tô sáng. HSE có thể mở **Nhật ký khách hàng**, lọc loại thao tác và kiểm tra tính toàn vẹn của chuỗi nhật ký.
5. Để thẩm định, HSE chọn hạn từ 1 đến 168 giờ, mặc định 24 giờ và chỉ xem số liệu. Chỉ bật **Cho tải chứng từ gốc** khi có quyền chia sẻ. Sao chép liên kết, đăng nhập tài khoản auditor trên máy này và dán vào **Liên kết thẩm định**. Khi HSE thu hồi, máy chủ chặn yêu cầu tiếp theo. Màn hình đang mở kiểm tra lại quyền sau tối đa 30 giây. Bản đã tải xuống vẫn ở máy người nhận.

## Kiểm thử

[Xem kết quả kiểm thử bốn giai đoạn và ảnh giao diện](docs/desktop/kiem-thu.md).

Kiểm thử bản Mac theo [hướng dẫn bản độc lập](docs/desktop/Standalone.md).

### Bộ kiểm thử tích hợp

Cần .NET SDK 10, Node.js 24, Python 3, Docker Compose, Chrome và hai cổng trống 15176, 15186. Từ thư mục gốc chạy

```sh
npm ci --prefix esg-console
sh tests/run.sh
```

Bộ kiểm thử tạo dự án Docker tạm, tự dọn các volume thử sau khi chạy. Kiểm tra cách ly, 20 upload đồng thời, trích xuất, phê duyệt, tính toán, hai lệnh khóa, mất stream Redis, quyền thẩm định, tệp xuất, giao diện Chrome, tải 10.000 dòng và khôi phục PostgreSQL. Bộ tạo mẫu sinh 36 cặp PDF/XML và 2 bảng Excel ở `fixtures/generated`. Báo cáo QA nằm ở `fixtures/generated/qa`. Tệp mẫu của phiên làm việc chính ở `fixtures/generated/reports`.

Trên bản cài trống, sau khi tạo fixtures, có thể nạp riêng ví dụ 2026 vào Bình Dương bằng `node tests/phase3.mjs` rồi `node tests/phase4.mjs`. Các lệnh này ghi và khóa dữ liệu thử của cơ sở đó. Dùng `python3 tests/verify_pack.py` để kiểm tra gói mẫu với khóa cục bộ.

## Phạm vi môi trường mẫu và giới hạn

Bản thử nghiệm dùng .NET 10, EF Core với truy vấn PostgreSQL tham số hóa và RLS, Redis Streams, kho MinIO có version và giữ bản bảy ngày, Python FastAPI/Tesseract, React/TypeScript. API nhận tệp qua proxy và cấp cookie phiên cục bộ. Việc thay container API có thể yêu cầu đăng nhập lại.

- Các doanh nghiệp gắn nhãn “Dữ liệu thử” chỉ dùng hệ số mô phỏng. Hồ sơ doanh nghiệp tách riêng theo hướng dẫn RC. Dự thảo Mẫu 06 chừa phần thông tin pháp lý, nguồn và thuyết minh cần người phụ trách bổ sung. Cần thẩm tra nghiệp vụ độc lập trước khi sử dụng số liệu thực.
- Luồng chính tính điện lưới theo vị trí và DO với tham số mẫu, có thêm vận tải tấn-km và lượng rò rỉ R32/R410A/R134a đã xác định. Market-based mới có hàm tính và bài thử. Bảng CBAM thử nghiệm phân bổ phát thải trực tiếp cho nhiều sản phẩm, cộng tiền chất khai báo theo sản phẩm. Trình đọc hỗ trợ cấu trúc hóa đơn thử, chữ ký XML chưa được xác thực.
- Hạ tầng ngoài phạm vi bản thử gồm OIDC/MFA, quét mã độc, quản trị hệ số thật, lưu chữ ký bên ngoài hệ thống, sao lưu liên vùng và chuyển đổi dự phòng. ZIP dùng HMAC với khóa cục bộ. Bài khôi phục kiểm tra PostgreSQL và tham chiếu phiên bản MinIO. Gói ZIP giới hạn khoảng 64 MB dữ liệu nén.
- Xem [thiết kế tổng thể](PHASE-0-TDD.md) và [DDL cơ sở](phase-0-schema.sql) cho các yêu cầu mở rộng.
