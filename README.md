English | [Tiếng Việt](#tiếng-việt)

[Install and first run (Vietnamese)](docs/desktop/CAI-DAT.txt) · [Form 06 guide (Vietnamese)](docs/desktop/in-mau-so-06.md) · [Git safety](docs/GIT-SAFETY.md)

# CarbonLedger VN

> **From invoice to greenhouse gas report, with every number traceable.** An offline desktop app for factories, companies and consultants in Vietnam.

[![License: Proprietary](https://img.shields.io/badge/License-Proprietary-lightgrey.svg)](LICENSE)
![Version 1.5.5](https://img.shields.io/badge/Version-1.5.5-blue)
![.NET 10](https://img.shields.io/badge/.NET-10-512bd4)
![Electron](https://img.shields.io/badge/Desktop-Electron-47848f)
![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16-336791)
![Works offline](https://img.shields.io/badge/Works-offline-green)
![Status: internal testing](https://img.shields.io/badge/Status-internal%20testing-orange)

> **Internal test version.** Use sample data. The emission factors, methods and draft forms need review by a qualified person before any real report.

## Demo

![Silent preview: a missing electricity invoice is found, read, approved and traced back to its source](docs/demo/preview.gif)

[Download the full video](docs/demo/CarbonLedger-VN-demo-web.mp4?raw=true) (1 min 2 s, 10 MB, Vietnamese narration and captions, [subtitles](docs/demo/CarbonLedger-VN-demo.vi.srt)) or the [vertical version](docs/demo/CarbonLedger-VN-demo-vertical.mp4?raw=true) (9 MB). It follows one missing electricity invoice from upload to a locked year and a draft Form 06. The company, invoices and activity data are made up.

---

## Overview

CarbonLedger VN reads fuel and electricity invoices, has a second person approve the figures, then calculates emissions and locks the year. From any total in a report you can walk back to the exact cell or area of the invoice it came from.

```
Invoice (XML, Excel, PDF or photo)
  → The app suggests date, quantity and unit, and marks where it found them
  → One person checks the entry, another approves it
  → Emissions are calculated with a dated, sourced factor
  → The period is locked, with a checksum
  → Draft Form 06, Excel tables and an evidence pack are exported
```

Everything runs on one computer. No cloud account, Docker or internet connection is needed for daily work. The interface is in Vietnamese.

---

## Features

- **Traceable both ways**: from invoice to report total, and from a total back to the source
- **Separation of duties**: nobody approves their own entry, and text read by OCR is never approved automatically
- **Bills that cross periods** are split by day, and duplicates are flagged
- **Locked periods**: a locked year can be recalculated at any time to confirm it gives the same result
- **Draft government forms**: Form 06 for one or two years, and Form 02 for reduction results and reduction plans
- **Issue log**: store the PDF your organisation signed outside the app, and record when it is withdrawn
- **Read-only auditor access** that expires, with source documents shared only if you allow it
- **Several companies and sites**, with separate staff, equipment, meters and vehicles
- **Security**: two-step sign-in, recovery codes, automatic locking and password-protected backups

### What is calculated

| Scope | Covered now |
| --- | --- |
| Scope 1 | Stationary and road fuels: diesel, fuel oil, LPG, natural gas, petrol, anthracite. Refrigerants R32, R134a and R410A |
| Scope 2 | Grid electricity, location-based |
| Scope 3 | Contracted freight by tonne-kilometre, using a factor your company supplies |
| Extended inventory | All 15 Scope 3 categories, life cycle and ESG tables. Kept apart from the locked ledger, for internal comparison |

### Built-in factors

The app ships with 32 factor records. Each one stores its source, date and gas.

| Group | Records | Source |
| --- | ---: | --- |
| Fuels | 27 | Decision 2626/QĐ-BTNMT |
| Grid electricity 2023 | 1 | 0.6592 tCO₂/MWh, 1726/BĐKH-PTCBT |
| Grid electricity 2024 | 1 | 0.6187 tCO₂/MWh, 11232/BNNMT-BĐKH |
| Refrigerants | 3 | GHG Protocol, AR5 100-year values |

There is no grid factor after 2024 yet. When a nearby year is used instead, the app marks it. Check which documents apply to your reporting year before you rely on these values.

### Files you can export

| File | Purpose |
| --- | --- |
| Word and Excel, Form 06 | Draft facility inventory with a supporting table |
| Word and Excel, Form 02 | Draft reduction results or plan |
| Excel, CBAM support | Internal product allocation. Not a CBAM declaration |
| ZIP evidence pack | Figures and source files for a reviewer |
| PDF | Any print preview |

---

## Installation

Installers are not published in this repository. Installing or using the app needs written permission from the owner; see [License](#license).

| Platform | State |
| --- | --- |
| macOS 15 or later, Apple silicon | Version 1.5.5, signed locally, not notarized by Apple |
| Windows x64 | Version 1.5.0 test build, unsigned, not yet tried on a real Windows computer |

If you have been given an installer, follow [the setup guide](docs/desktop/CAI-DAT.txt). Make a backup before each upgrade: a ledger opened in 1.5.5 no longer opens in 1.5.4.

---

## Usage

1. **Create a company** with its site, inventory year and data entry account.
2. **Add invoices** by dragging files into *Xác minh chứng từ*. Each file can be up to 10 MiB.
3. **Check each entry** against the highlighted part of the document, then send it for approval.
4. **Review the ledger** in *Sổ phát thải*. Select a row to see its formula and source.
5. **Lock the period** in *Khóa kỳ & xuất báo cáo*, then preview and export.

| Shortcut | Action |
| --- | --- |
| ⌘1 to ⌘4 | Switch between main screens |
| ⌘5 | Emission factors |
| Option+5 | Extended inventory |
| J / K | Next or previous document |
| ⌘Enter | Confirm |
| ⌘⇧L | Lock the app |
| F1 | Help |

To try the extended inventory, import the [52 made-up rows](docs/desktop/mau-noi-bo-2026.tsv).

---

## Development

These steps are for people the owner has authorised.

**Desktop app on an Apple silicon Mac.** You need Xcode command-line tools, Homebrew, .NET SDK 10, Node.js 24 and Python 3.14.

```sh
bash standalone/build.sh
./run-desktop.sh
```

To keep test data apart from a real ledger, open the packaged app with `Thu-noi-bo.command`. It uses its own profile.

**Older Docker setup, for development only.** It has a separate database and does not sync with the desktop app.

```sh
python3 init.py
docker compose up -d --build
```

Open <http://127.0.0.1:5176>. `init.py` writes random passwords to `.env`; keep that file private.

### Tests

```sh
dotnet run --project tests/EngineTests
npm ci --prefix esg-console
npm run build --prefix esg-console
sh tests/run.sh
```

The first command checks the calculations, including saved results from every earlier formula version. It passed on 30 December 2026, and so did the interface build. The last command runs the full integration tests; it needs Docker, Chrome and free ports 15176 and 15186.

Before your first commit, turn on the checks in [Git safety](docs/GIT-SAFETY.md).

---

## Architecture

```mermaid
flowchart LR
    app["Desktop app<br/>Electron + React"] --> api["API<br/>.NET 10, this computer only"]
    api --> db[("PostgreSQL 16")]
    api --> files[("Encrypted<br/>evidence files")]
    worker["Document reader<br/>Python"] --> api
    ocr["System text recognition<br/>macOS or Windows"] --> worker
```

## File structure

```
carbon-ledger-vn/
├── desktop/            # Electron app: startup, upgrades, keys, backup
├── esg-console/        # React interface
├── carbon-core-api/    # .NET API: calculation, approval, locking, export
├── doc-worker/         # Python document reader and report writer
├── infra/              # Database upgrades and sample factors
├── standalone/         # Packaging for macOS and Windows
├── tests/              # Calculation, integration, recovery and upgrade tests
└── docs/               # Setup and form guides, demo video
```

---

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| macOS blocks the app | It is not notarized | Do not turn off Gatekeeper. Ask the owner for a signed build |
| An older version will not open the ledger | The ledger was upgraded | Restore the backup made before the upgrade |
| The period cannot be locked | A document failed to read, or an entry is not approved | Resolve it in the queue, or record why it is excluded |
| A backup will not restore on another system | macOS and Windows backups are not interchangeable | Restore on the same operating system |

## Limits

- Not independently audited or accepted for commercial use yet
- Wastewater, market-based electricity and full Scope 3 accounting are not part of the locked ledger
- XML invoice signatures are not verified
- Form 06 and Form 02 files are drafts: some legal details have to be completed by hand, and signing and submission happen outside the app

---

## Tiếng Việt

<details>
<summary><strong>Xem bản tiếng Việt</strong></summary>

> **Từ hóa đơn đến báo cáo khí nhà kính, số nào cũng truy được nguồn.** Ứng dụng máy tính chạy ngoại tuyến cho nhà máy, doanh nghiệp và đơn vị tư vấn Việt Nam.

> **Bản kiểm thử nội bộ.** Hãy dùng dữ liệu mẫu. Hệ số, phương pháp và dự thảo biểu mẫu cần người có chuyên môn rà soát trước khi lập báo cáo thật.

### Video demo

[Tải video đầy đủ](docs/demo/CarbonLedger-VN-demo-web.mp4?raw=true) (1 phút 2 giây, 10 MB, có giọng đọc và chữ tiếng Việt, kèm [phụ đề](docs/demo/CarbonLedger-VN-demo.vi.srt)) hoặc [bản dọc](docs/demo/CarbonLedger-VN-demo-vertical.mp4?raw=true) (9 MB). Video đi theo một hóa đơn điện còn thiếu, từ lúc tải lên đến khi khóa kỳ và lập dự thảo Mẫu 06. Doanh nghiệp, hóa đơn và số liệu hoạt động đều là giả định.

### Tổng quan

CarbonLedger VN đọc hóa đơn nhiên liệu và điện, để người thứ hai duyệt số liệu, rồi tính phát thải và khóa kỳ. Từ một con số trong báo cáo, bạn có thể lần ngược về đúng ô hoặc vùng trên hóa đơn.

```
Hóa đơn (XML, Excel, PDF hoặc ảnh)
  → Ứng dụng gợi ý ngày, lượng, đơn vị và đánh dấu vị trí đọc được
  → Một người kiểm tra, người khác duyệt
  → Tính phát thải bằng hệ số có nguồn và ngày rõ ràng
  → Khóa kỳ kèm mã kiểm tra
  → Xuất dự thảo Mẫu 06, bảng Excel và gói bằng chứng
```

Mọi thứ chạy trên một máy. Công việc hằng ngày không cần tài khoản đám mây, Docker hay mạng.

### Tính năng

- **Truy vết hai chiều**: từ hóa đơn đến tổng báo cáo và ngược lại
- **Tách nhiệm vụ**: không ai tự duyệt số liệu của mình, kết quả OCR không bao giờ được duyệt tự động
- **Hóa đơn vắt kỳ** được chia theo ngày, chứng từ trùng được cảnh báo
- **Khóa kỳ**: năm đã khóa có thể tính lại bất cứ lúc nào để xác nhận kết quả không đổi
- **Dự thảo biểu mẫu**: Mẫu 06 cho một hoặc hai năm, Mẫu 02 cho kết quả và kế hoạch giảm nhẹ
- **Sổ phát hành**: lưu bản PDF đơn vị đã ký bên ngoài và ghi nhận thu hồi
- **Quyền thẩm định chỉ xem**, có thời hạn, chỉ chia sẻ chứng từ gốc khi bạn cho phép
- **Nhiều doanh nghiệp và cơ sở**, tách nhân viên, thiết bị, công tơ và phương tiện
- **Bảo mật**: đăng nhập hai bước, mã khôi phục, tự khóa và sao lưu có mật khẩu

#### Phạm vi tính

| Phạm vi | Hiện có |
| --- | --- |
| Scope 1 | Nhiên liệu đốt cố định và đường bộ: DO, FO, LPG, khí thiên nhiên, xăng, than antraxit. Môi chất R32, R134a và R410A |
| Scope 2 | Điện lưới, tính theo vị trí |
| Scope 3 | Vận tải thuê ngoài theo tấn-km, dùng hệ số do doanh nghiệp cung cấp |
| Kiểm kê mở rộng | Đủ 15 nhóm Scope 3, bảng vòng đời và ESG. Tách khỏi sổ đã khóa, dùng để đối chiếu nội bộ |

#### Hệ số đi kèm

Có 32 bản ghi hệ số, mỗi bản ghi lưu nguồn, ngày và loại khí.

| Nhóm | Số bản ghi | Nguồn |
| --- | ---: | --- |
| Nhiên liệu | 27 | Quyết định 2626/QĐ-BTNMT |
| Điện lưới 2023 | 1 | 0,6592 tCO₂/MWh, 1726/BĐKH-PTCBT |
| Điện lưới 2024 | 1 | 0,6187 tCO₂/MWh, 11232/BNNMT-BĐKH |
| Môi chất | 3 | GHG Protocol, giá trị AR5 100 năm |

Chưa có hệ số điện sau năm 2024. Khi dùng năm gần nhất thay thế, ứng dụng có đánh dấu. Hãy kiểm tra văn bản đang áp dụng cho năm báo cáo trước khi dùng.

### Cài đặt

Bộ cài không được đăng trong repo này. Muốn cài hoặc sử dụng cần có văn bản đồng ý của chủ sở hữu, xem [giấy phép](#license).

| Nền tảng | Tình trạng |
| --- | --- |
| macOS 15 trở lên, Apple silicon | Bản 1.5.5, ký cục bộ, chưa được Apple công chứng |
| Windows x64 | Bản thử 1.5.0, chưa ký, chưa chạy trên máy Windows thật |

Nếu đã được cấp bộ cài, làm theo [hướng dẫn cài đặt](docs/desktop/CAI-DAT.txt). Hãy sao lưu trước mỗi lần nâng cấp: sổ đã mở bằng 1.5.5 không mở lại được bằng 1.5.4.

### Giới hạn

- Chưa kiểm toán độc lập, chưa nghiệm thu để dùng thương mại
- Nước thải, điện theo thị trường và Scope 3 đầy đủ chưa nằm trong sổ khóa
- Chưa xác thực chữ ký của hóa đơn XML
- Mẫu 06 và Mẫu 02 là dự thảo: một số thông tin pháp lý phải điền tay, việc ký và nộp thực hiện bên ngoài ứng dụng
- Bảng CBAM chỉ hỗ trợ đối chiếu nội bộ, không phải tờ khai

</details>

## Operating guide (Vietnamese)

<details>
<summary><strong>Hướng dẫn thao tác chi tiết</strong></summary>

### Thao tác trên bản desktop

- Trong **Khóa kỳ & xuất báo cáo → Lập Mẫu 06 và 02**, quản lý HSE lập kiểm kê từng năm hoặc hai năm liên tiếp, báo cáo giảm nhẹ và kế hoạch giảm nhẹ. Chọn **Sổ phát hành** để lưu bản PDF đã ký bên ngoài và quản lý thu hồi.
- Bản 1.5.2 chia trang danh sách theo cửa sổ và dùng biểu mẫu riêng khi thêm hoặc sửa. Bấm một dòng trong **Sổ phát thải** để mở hộp thoại chi tiết. Chọn **Xem trước & xuất** để xem bản in A4, in hoặc lưu PDF, Word, Excel.
- **Quản trị → Bảo mật tài khoản** để ghép TOTP. **Doanh nghiệp mới** tạo hồ sơ riêng và tài khoản nhập liệu. **Kiểm tra kho dữ liệu** và **Sao lưu mã hóa** cần tài khoản hse đã bật MFA.
- Dùng **Alt+5** để mở Kiểm kê mở rộng, **⌘1–⌘4** để chuyển phân hệ, **⌘5** để xem hệ số, **⌘W** đóng thẻ, **F1** mở trợ giúp. Trên máy phát triển, chạy `./run-desktop.sh` để mở bản đóng gói.

### Quy trình làm việc

1. Chọn cơ sở. Kéo tệp vào **Xác minh chứng từ** hoặc nhấn **Tải chứng từ**. Tìm theo tên tệp, số hóa đơn, mã số thuế hay nguồn và lọc theo trạng thái, cảnh báo. Hàng chờ hiển thị chứng từ của cơ sở qua các kỳ. Nhập XML, PDF, PNG, JPEG hoặc XLSX tối đa 10 MiB/tệp. Với Excel, dòng đầu là tiêu đề. Các cột A–G lần lượt là mã giao dịch, MST bên bán, ký hiệu, ngày, số lượng, đơn vị và mô tả. Mỗi dòng Excel đại diện một giao dịch có mã riêng.
2. Chọn vùng số lượng trên PDF, dòng XML hoặc ô Excel được đánh dấu để đối chiếu. Phím J/K chuyển tài liệu, F phóng đến vùng, Ctrl/⌘+Enter gửi xác nhận. Kiểm tra kỹ ngày đầu và ngày cuối loại trừ. Tạo cả hai kỳ nếu hóa đơn vắt năm. Biến động lượng trên 10% so với đề xuất gốc hoặc thay bộ hệ số cần một người duyệt khác. Chọn chất lượng theo nguồn dữ liệu. Số liệu ước tính cần lý do và người duyệt khác. Người nhập nên dùng editor để HSE duyệt. Nút **Lịch sử** hiển thị các lần sửa và quyết định theo từng phần của kỳ. Tệp lỗi chặn khóa cho tới khi xử lý xong hoặc HSE ghi lý do loại khỏi kỳ đang chọn. Loại tệp lỗi vẫn giữ bản gốc và nhật ký.
3. Xem **Sổ phát thải**, lọc theo tháng có phát sinh, phạm vi, nguồn, chất lượng và trạng thái. Nhấn Enter trên dòng để xem lượng gốc, lượng trong kỳ, hệ số theo ngày, công thức và chứng từ. Các tổng trên cùng luôn là tổng cả kỳ. Nhấn Escape để đóng chi tiết. Mở **Khóa kỳ & xuất báo cáo**. Hồ sơ thử yêu cầu hoạt động GRID và DO từng tháng. Dùng ⌘+Enter để kiểm tra lại. Nếu cần bảng trao đổi CBAM, chọn **Phân bổ sản phẩm**, nhập mã, CN, tuyến, sản lượng, tỷ lệ và tiền chất cho từng sản phẩm. Tổng tỷ lệ phát thải trực tiếp phải bằng 100%. Áp dụng rồi kiểm tra trước khi khóa. Bảng phân bổ chưa khóa chỉ tồn tại trong thẻ đang mở. Bản đã khóa cố định số liệu.
4. Tạo từng tệp từ kỳ đã khóa. Dùng nút tính lại để so checksum. Chọn mã chỉ tiêu như **S1.DO.CH4** để xem các dòng đóng góp trong sổ. Chọn một dòng để xem phép tính được tô sáng. HSE có thể mở **Nhật ký khách hàng**, lọc loại thao tác và kiểm tra tính toàn vẹn của chuỗi nhật ký.
5. Để thẩm định, HSE chọn hạn từ 1 đến 168 giờ, mặc định 24 giờ và chỉ xem số liệu. Chỉ bật **Cho tải chứng từ gốc** khi có quyền chia sẻ. Sao chép liên kết, đăng nhập tài khoản auditor trên máy này và dán vào **Liên kết thẩm định**. Khi HSE thu hồi, máy chủ chặn yêu cầu tiếp theo. Màn hình đang mở kiểm tra lại quyền sau tối đa 30 giây. Bản đã tải xuống vẫn ở máy người nhận.

</details>

<details>
<summary><strong>Môi trường Docker cũ dành cho phát triển</strong></summary>

### Dữ liệu mẫu

Có thể truy cập cùng dữ liệu từ [trình duyệt](http://127.0.0.1:5176). Đăng nhập bằng tài khoản `hse` với giá trị `HSE_PASS` trong tệp `.env`. Chọn **Dệt may An Phú → Nhà máy Bình Dương · 2026 → Khóa kỳ & xuất báo cáo** để xem lần chạy mẫu đã khóa trên máy này. Xưởng Đồng Nai dùng cho các tình huống sửa, trùng và chờ duyệt.

### Khởi động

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

### Kiểm thử tích hợp

Cần .NET SDK 10, Node.js 24, Python 3, Docker Compose, Chrome và hai cổng trống 15176, 15186. Từ thư mục gốc chạy

```sh
npm ci --prefix esg-console
sh tests/run.sh
```

Bộ kiểm thử tạo dự án Docker tạm, tự dọn các volume thử sau khi chạy. Kiểm tra cách ly, 20 upload đồng thời, trích xuất, phê duyệt, tính toán, hai lệnh khóa, mất stream Redis, quyền thẩm định, tệp xuất, giao diện Chrome, tải 10.000 dòng và khôi phục PostgreSQL. Bộ tạo mẫu sinh 36 cặp PDF/XML và 2 bảng Excel ở `fixtures/generated`. Báo cáo QA nằm ở `fixtures/generated/qa`. Tệp mẫu của phiên làm việc chính ở `fixtures/generated/reports`.

Trên bản cài trống, sau khi tạo fixtures, có thể nạp riêng ví dụ 2026 vào Bình Dương bằng `node tests/phase3.mjs` rồi `node tests/phase4.mjs`. Các lệnh này ghi và khóa dữ liệu thử của cơ sở đó. Dùng `python3 tests/verify_pack.py` để kiểm tra gói mẫu với khóa cục bộ.

### Phạm vi và giới hạn

Bản thử nghiệm dùng .NET 10, EF Core với truy vấn PostgreSQL tham số hóa và RLS, Redis Streams, kho MinIO có version và giữ bản bảy ngày, Python FastAPI/Tesseract, React/TypeScript. API nhận tệp qua proxy và cấp cookie phiên cục bộ. Việc thay container API có thể yêu cầu đăng nhập lại.

- Các doanh nghiệp gắn nhãn “Dữ liệu thử” chỉ dùng hệ số mô phỏng. Hồ sơ doanh nghiệp tách riêng theo [hướng dẫn cài đặt](docs/desktop/CAI-DAT.txt). Dự thảo Mẫu 06 chừa phần thông tin pháp lý, nguồn và thuyết minh cần người phụ trách bổ sung. Cần thẩm tra nghiệp vụ độc lập trước khi sử dụng số liệu thực.
- Luồng chính tính điện lưới theo vị trí và DO với tham số mẫu, có thêm vận tải tấn-km và lượng rò rỉ R32/R410A/R134a đã xác định. Market-based mới có hàm tính và bài thử. Bảng CBAM thử nghiệm phân bổ phát thải trực tiếp cho nhiều sản phẩm, cộng tiền chất khai báo theo sản phẩm. Trình đọc hỗ trợ cấu trúc hóa đơn thử, chữ ký XML chưa được xác thực.
- Hạ tầng ngoài phạm vi bản thử gồm OIDC/MFA, quét mã độc, quản trị hệ số thật, lưu chữ ký bên ngoài hệ thống, sao lưu liên vùng và chuyển đổi dự phòng. ZIP dùng HMAC với khóa cục bộ. Bài khôi phục kiểm tra PostgreSQL và tham chiếu phiên bản MinIO. Gói ZIP giới hạn khoảng 64 MB dữ liệu nén.
- Xem [DDL cơ sở](phase-0-schema.sql) cho các yêu cầu mở rộng.

</details>

## License

Copyright © 2026 J Tuong. All rights reserved. You may read the source on GitHub. Installing, using, copying, changing or distributing the software needs written permission. See [LICENSE](LICENSE). Third-party components keep their own licenses, listed in [NOTICE](NOTICE).
