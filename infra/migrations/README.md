# Thay đổi lược đồ sau mốc 3

Sổ đang dùng đã ở mốc 3 nên không chạy lại `infra/upgrade.sql`. Mỗi thay đổi mới:

1. Thêm tệp `004-mo-ta.sql` (số tăng liên tục) vào thư mục này.
2. Thêm `{ version: 4, file: "004-mo-ta.sql" }` vào `migrations` trong `desktop/schema.cjs`.
3. Không viết `BEGIN`, `COMMIT`, `ROLLBACK` trong tệp. Ứng dụng tự bọc mỗi bước trong một giao dịch.
4. Chạy `node tests/migrate.cjs`.

Khi sổ đã lên mốc mới, bản ứng dụng cũ sẽ từ chối mở. Muốn quay lại bản cũ phải phục hồi bản sao
lưu tạo trước khi nâng cấp.
