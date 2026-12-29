# Đưa mã nguồn lên GitHub

Repo dùng cho mã nguồn, tài liệu, ảnh dữ liệu thử và khóa công khai xác minh giấy phép. Khi bàn giao lần đầu, chủ dự án cho phép đẩy các tệp đã rà soát lên repo công khai jtuongdang/carbon-ledger-vn.

.gitignore chặn cấu hình .env và biến thể, khóa riêng và chứng thư, tệp tài khoản, giấy phép khách hàng, dữ liệu sổ, chứng từ, bản sao lưu, thư mục .native, thư viện phụ thuộc và bộ cài. Những tệp bị bỏ qua vẫn nằm trên máy. desktop/issuer.pub chứa khóa công khai và cần đi cùng mã nguồn. Khóa riêng của nhà phát hành nằm ngoài dự án.

Sau khi clone, cài Python 3, Git và Gitleaks, sau đó bật hook bằng lệnh sau.

```sh
git config core.hooksPath .githooks
python3 scripts/check_git.py
```

Trên Mac có Homebrew có thể cài bộ quét bằng `brew install gitleaks`. Hook pre-commit kiểm tra toàn bộ danh sách tệp trong index, so với .gitignore, tên tệp nhạy cảm, dấu hiệu khóa và các giá trị trong .env cục bộ. Tiếp theo Gitleaks quét phần đang commit. Hook pre-push quét lịch sử Git bằng Gitleaks. Các thông báo không in nội dung bí mật.

Kiểm tra trước khi commit hoặc push bằng các lệnh sau.

```sh
git status --short --ignored
git diff --cached --stat
python3 scripts/check_git.py
gitleaks git --staged --redact --no-banner
gitleaks git --redact --no-banner
```

.gitignore không tự bỏ theo dõi tệp đã commit. Nếu vô tình thêm một tệp riêng tư, bỏ khỏi index và rà soát trước khi đẩy. Nếu bí mật đã được công bố, thu hồi hoặc thay bí mật đó và xử lý lịch sử đã lộ.

Hook là lớp kiểm tra cục bộ, cần bật riêng cho từng bản clone và có thể bị bỏ qua. Bộ quét không đảm bảo phát hiện mọi thông tin nhạy cảm, đặc biệt trong ảnh hoặc tài liệu nhị phân. Chỉ đưa ảnh dữ liệu mẫu đã xem lại vào docs. Không thêm chứng từ khách hàng vào repo.

