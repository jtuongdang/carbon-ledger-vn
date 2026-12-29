import { useState, useRef } from "react";
import { ChartNoAxesCombined } from "lucide-react";
import { request, type Context } from "./api";
type Run = {
  id: string;
  year: number;
  sources: string[];
  total: string;
  plan?: {
    reason: string;
    detail: { Year: number; Owner: string; Reduction: number; limit: number };
  };
};
const tonnes = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 6 });
// Decimal text is formatted as written, without a floating point step.
const fmt = (v: number | string) => tonnes.format(v as number);
export function Trends({
  base,
  site,
  client,
}: Pick<Context, "base" | "site" | "client">) {
  const ref = useRef<HTMLDialogElement>(null),
    [rows, set] = useState<Run[]>([]),
    [msg, warn] = useState(""),
    [busy, wait] = useState(false);
  async function load() {
    set(await request(base + "/facilities/" + site.id + "/history"));
  }
  const max = Math.max(...rows.map((x) => Number(x.total)), 1);
  return (
    <>
      <button
        onClick={async () => {
          warn("");
          ref.current?.showModal();
          try {
            await load();
          } catch {
            warn("Không tải được dữ liệu.");
          }
        }}
      >
        <ChartNoAxesCombined size={16} />
        Xu hướng
      </button>
      <dialog ref={ref} className="wide trends">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            wait(true);
            warn("");
            const data = Object.fromEntries(new FormData(e.currentTarget));
            try {
              await request(base + "/runs/" + data.run + "/goals", {
                ...data,
                year: Number(data.year),
                reduction: Number(data.reduction),
              });
              await load();
              warn("Đã ghi kế hoạch vào nhật ký.");
            } catch {
              warn("Kiểm tra năm đích, mức giảm và nội dung kế hoạch.");
            } finally {
              wait(false);
            }
          }}
        >
          <h3>So sánh năm và mục tiêu giảm phát thải · {site.name}</h3>
          <small>
            Chỉ so sánh các kỳ đã khóa có cùng ranh giới và phương pháp. Việc
            ghi kế hoạch không thay đổi kết quả khóa kỳ.
          </small>
          <div className="panel">
            <table>
              <thead>
                <tr>
                  <th>Năm</th>
                  <th>Nguồn</th>
                  <th>Tổng tCO₂e</th>
                  <th>Kế hoạch gần nhất</th>
                  <th>Tiến độ</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const goal = r.plan?.detail,
                    actual = rows.find((x) => x.year === goal?.Year);
                  return (
                    <tr key={r.id}>
                      <td>{r.year}</td>
                      <td className="wrap">{r.sources.join(", ")}</td>
                      <td className="num">
                        {fmt(r.total)}
                        <br />
                        <meter value={+r.total} max={max} />
                      </td>
                      <td className="wrap">
                        {goal ? (
                          <>
                            {goal.Year} · Giảm {fmt(goal.Reduction)}% · ≤{" "}
                            {fmt(goal.limit)} tCO₂e
                            <br />
                            {goal.Owner} · {r.plan?.reason}
                          </>
                        ) : (
                          "Chưa lập"
                        )}
                      </td>
                      <td>
                        {goal && actual
                          ? JSON.stringify(r.sources) !==
                            JSON.stringify(actual.sources)
                            ? "Khác nguồn"
                            : +actual.total <= goal.limit
                              ? "Đạt"
                              : "Vượt " + fmt(+actual.total - goal.limit)
                          : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!rows.length && <p>Khóa kỳ đầu tiên để có dữ liệu năm cơ sở.</p>}
          </div>
          {rows.length > 0 && client.role === "HSE_MANAGER" && (
            <div className="pair">
              <label>
                Năm cơ sở
                <select name="run">
                  {rows.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.year}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Năm đích
                <input
                  type="number"
                  required
                  max={2100}
                  name="year"
                  defaultValue={rows[0].year + 1}
                />
              </label>
              <label>
                Tỷ lệ giảm (%)
                <input
                  type="number"
                  step="0.01"
                  min=".01"
                  max="100"
                  name="reduction"
                  required
                />
              </label>
              <label>
                Người phụ trách
                <input required name="owner" maxLength={100} />
              </label>
              <label style={{ gridColumn: "1/-1" }}>
                Biện pháp thực hiện
                <input required name="measure" minLength={5} maxLength={500} />
              </label>
            </div>
          )}
          {msg && <p role="status">{msg}</p>}
          <div className="actions">
            <button type="button" onClick={() => ref.current?.close()}>
              Đóng
            </button>
            {rows.length > 0 && client.role === "HSE_MANAGER" && (
              <button disabled={busy} className="primary">
                Ghi kế hoạch
              </button>
            )}
          </div>
        </form>
      </dialog>
    </>
  );
}
