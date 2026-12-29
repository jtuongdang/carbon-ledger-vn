import { useEffect, useRef, useState } from "react";
import { History, ShieldCheck } from "lucide-react";
import { request } from "./api";
const actions: Record<string, string> = {
  FORM_SAVE: "Lưu dự thảo",
  FORM_ISSUE: "Ghi sổ phát hành",
  FORM_WITHDRAW: "Thu hồi văn bản",
  ONBOARD: "Mở doanh nghiệp",
  LOCK: "Khóa kỳ",
  VERIFY: "Xác minh",
  DECISION: "Quyết định duyệt",
  UPLOAD: "Tải lên",
  DOWNLOAD: "Tải bản gốc",
  LINK: "Liên kết",
  RETRY: "Thử lại",
  EXCLUDE_FAILED: "Loại tệp lỗi",
  CREATE_PERIOD: "Tạo kỳ",
  GRANT: "Cấp quyền",
  REVOKE: "Thu hồi",
  AUDITOR_VIEW: "Thẩm định",
  JOB_DONE: "Xử lý xong",
  EXPORT_REQUEST: "Yêu cầu xuất",
  DOWNLOAD_EXPORT: "Tải báo cáo",
};
type EventRow = {
  seq: number;
  occurred_at: string;
  actor_id: string;
  action: string;
  reason: string;
  target: string;
  hash: string;
};
export function Journal({ base }: { base: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [action, pick] = useState(""),
    [pages, turn] = useState<number[]>([]),
    [rows, set] = useState<EventRow[]>([]),
    [status, show] = useState(""),
    [error, fail] = useState("");
  useEffect(() => {
    if (!dialog.current?.open) return;
    let active = true;
    set([]);
    fail("");
    request(
      base +
        "/audit/events?action=" +
        action +
        (pages.length ? "&before=" + pages.at(-1) : ""),
    )
      .then((data) => {
        if (active) set(data);
      })
      .catch(() => {
        if (active) fail("Không thể đọc nhật ký.");
      });
    return () => {
      active = false;
    };
  }, [base, action, pages]);
  return (
    <>
      <button
        onClick={() => {
          pick("");
          turn([]);
          show("");
          dialog.current?.showModal();
        }}
      >
        <History size={15} />
        Nhật ký khách hàng
      </button>
      <dialog ref={dialog} className="wide">
        <form method="dialog">
          <h3>Nhật ký thao tác · Tất cả cơ sở của khách hàng</h3>
          <div className="bar">
            <select
              aria-label="Loại thao tác"
              value={action}
              onChange={(e) => {
                pick(e.target.value);
                turn([]);
              }}
            >
              <option value="">Tất cả thao tác</option>
              {Object.entries(actions).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={async () => {
                show("Đang kiểm tra…");
                try {
                  const result = await request(base + "/audit/verify");
                  show("Chuỗi hợp lệ · " + result.count + " sự kiện");
                } catch {
                  show("Không xác minh được chuỗi nhật ký.");
                }
              }}
            >
              <ShieldCheck size={14} />
              Kiểm tra toàn vẹn
            </button>
            {status}
          </div>
          <div className="panel">
            <table>
              <thead>
                <tr>
                  <th>STT</th>
                  <th>Thời gian</th>
                  <th>Thao tác</th>
                  <th>Người dùng</th>
                  <th>Lý do</th>
                  <th>Đối tượng</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 100).map((r) => (
                  <tr key={r.seq} title={r.hash}>
                    <td>{r.seq}</td>
                    <td>{new Date(r.occurred_at).toLocaleString("vi-VN")}</td>
                    <td>{actions[r.action] || r.action}</td>
                    <td title={r.actor_id}>
                      {!r.actor_id.startsWith(
                        "30000000-0000-0000-0000-00000000000",
                      )
                        ? r.actor_id.slice(0, 8)
                        : ["editor", "hse", "consultant", "auditor"][
                            Number(r.actor_id.slice(-1)) - 1
                          ] || r.actor_id}
                    </td>
                    <td className="wrap">{r.reason}</td>
                    <td title={r.target}>{r.target.slice(0, 12)}…</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="bar">
            <button
              type="button"
              disabled={!pages.length}
              onClick={() => turn(pages.slice(0, -1))}
            >
              Trước
            </button>
            Trang {pages.length + 1}
            <button
              type="button"
              disabled={rows.length <= 100}
              onClick={() => turn([...pages, rows[99].seq])}
            >
              Sau
            </button>
            {error}
            <button className="primary" style={{ marginLeft: "auto" }}>
              Đóng
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
