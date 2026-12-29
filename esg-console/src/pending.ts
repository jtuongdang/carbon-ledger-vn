// Every action that reloads the app or changes the period must ask here first.
export function discardSupplement() {
  return (
    !document.querySelector('.supplement[data-pending="yes"]') ||
    window.confirm("Kiểm kê mở rộng có dữ liệu chưa lưu. Bỏ thay đổi?")
  );
}
