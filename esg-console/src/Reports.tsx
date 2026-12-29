import { readMau06 } from "./mau06";
import { FacilityForms } from "./FacilityForms";
import { InventoryPrintButton, PrintButton } from "./PrintPreview";
import type { PrintRow } from "./printOffice";
import { Pager, pagination, useCapacity } from "./Paging";
import { Products, type Product } from "./Products";
import { Journal } from "./Journal";
import { useState, useEffect, useRef } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Lock,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { request, type Context } from "./api";
import { type Data, Summary, fmt } from "./Ledger";

type Job = {
  id: string;
  status: string;
  kind: string;
  hash: string;
  current: boolean;
  template: string;
};
type Grant = { id: string; expires_at: string; allow_original: boolean };
const kinds: Record<string, string> = {
  VN06_DOCX: "Mẫu 06 · Dự thảo Word",
  VN06_XLSX: "Mẫu 06 · Bảng số liệu Excel",
  CBAM_XLSX: "CBAM · Bảng đối chiếu Excel",
  EVIDENCE_ZIP: "Gói bằng chứng · ZIP",
};
const auditor = "30000000-0000-0000-0000-000000000004";
function explain(code: string) {
  return code
    .replace(
      "GRID_PROXY",
      "Dùng hệ số lưới của năm khác · Xem căn cứ trước khi khóa",
    )
    .replace("ESTIMATED", "Ước tính · Hóa đơn")
    .replace("MISSING_DO_ROAD", "Thiếu DO đường bộ tháng")
    .replace("MISSING_LPG", "Thiếu LPG tháng")
    .replace("MISSING_GRID", "Thiếu điện lưới tháng")
    .replace("MISSING_DO", "Thiếu dầu DO tháng")
    .replace("APPROVAL_REQUIRED", "Cần duyệt hóa đơn")
    .replace("REVIEW_PENDING", "Còn chứng từ chưa xác minh")
    .replace("EMPTY_PERIOD", "Kỳ chưa có hoạt động")
    .replace("UNCERTAINTY_UNKNOWN", "Có dòng thiếu độ không chắc chắn")
    .replace("SPIKE_", "Biến động lớn · ");
}
export function Reports({
  base,
  site,
  client,
  refresh,
  notify,
  trace,
  queue,
}: Context & { trace: (key: string) => void; queue: () => void }) {
  const permission = useRef<HTMLDialogElement>(null);
  const [offset, move] = useState(0);
  const { size, measure } = useCapacity(32, 0);
  const [data, set] = useState<Data>(),
    [jobs, save] = useState<Job[]>([]),
    [grants, permissions] = useState<Grant[]>([]);
  const [busy, block] = useState(false),
    [tick, reload] = useState(0),
    [reason, edit] = useState(""),
    [product, allocate] = useState<Product[]>([]),
    [hours, duration] = useState(24),
    [original, permit] = useState(false),
    [error, fail] = useState("");
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        !document.querySelector("dialog[open]") &&
        (e.metaKey || e.ctrlKey) &&
        e.key === "Enter"
      ) {
        e.preventDefault();
        reload((t) => t + 1);
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  const path = base + "/periods/" + site.period;
  const manager = client.role === "HSE_MANAGER";
  useEffect(() => {
    let active = true,
      t: number;
    async function load() {
      try {
        const next: Data = await request(path + "/preflight", {
          products: product,
        });
        if (!active) return;
        fail("");
        set(next);
        if (next.run) {
          const root = base + "/runs/" + next.run;
          const list: Job[] = await request(root + "/exports");
          if (!active) return;
          save(list);
          if (manager) permissions(await request(root + "/grants"));
          if (list.some((j) => j.status === "READY" || j.status === "LEASED"))
            t = window.setTimeout(load, 2000);
        }
      } catch (e) {
        if (active) {
          fail("Không tải được dữ liệu báo cáo.");
          notify(String(e));
        }
      }
    }
    load();
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [tick, product]);
  async function action(work: () => Promise<void>) {
    block(true);
    try {
      await work();
      reload((t) => t + 1);
    } catch (e) {
      notify(String(e));
    } finally {
      block(false);
    }
  }
  if (error)
    return (
      <div className="empty">
        {error}
        <button
          onClick={() => {
            fail("");
            reload((t) => t + 1);
          }}
        >
          Thử lại
        </button>
      </div>
    );
  if (!data) return <p>Đang kiểm tra…</p>;
  const { report, input } = data.snapshot,
    root = base + "/runs/" + data.run;
  async function exportBytes(kind: "VN06_DOCX" | "VN06_XLSX") {
    const job: Job = await request(root + "/exports", { kind });
    if (job.status === "DEAD")
      throw Error("Tệp xuất bị lỗi. Chọn Thử lại trong danh sách tệp báo cáo.");
    for (let attempt = 0; attempt < 44; attempt++) {
      const list: Job[] = await request(root + "/exports");
      const result = list.find((item) => item.id === job.id && item.current);
      if (result?.status === "DEAD")
        throw Error(
          "Không tạo được tệp. Chọn Thử lại trong danh sách tệp báo cáo.",
        );
      if (result?.status === "DONE") {
        save(list);
        const res = await fetch("/api" + base + "/exports/" + result.id);
        if (!res.ok) throw Error("Không tải được tệp báo cáo.");
        return new Uint8Array(await res.arrayBuffer());
      }
      await new Promise((resolve) => setTimeout(resolve, 1200));
    }
    reload((n) => n + 1);
    throw Error("Tệp đang được xử lý. Hãy thử mở lại.");
  }

  const entries = Object.entries(data.display.lines);
  const range = pagination(
    entries.length + report.allocations.length,
    size,
    offset,
  );
  return (
    <>
      <Summary data={data} />
      <div className="report">
        <div>
          <div className="panel card">
            <div className="tools">
              <h3>Kiểm tra trước khi khóa</h3>
              <span className="tag">{input.rows.length} hoạt động</span>
              {data.run && manager && (
                <button onClick={() => permission.current?.showModal()}>
                  Thẩm định
                </button>
              )}
              <button onClick={() => reload((t) => t + 1)}>
                <RefreshCw size={14} />
                Kiểm tra lại
              </button>
            </div>
            {!report.blockers.length && (
              <p className="ok">
                <CheckCircle2 size={17} />{" "}
                {client.business
                  ? "Đủ bước kiểm tra nội bộ"
                  : "Đủ dữ liệu cho dự thảo thử nghiệm"}
              </p>
            )}
            <div className="line">
              <span>
                {report.blockers.length} lỗi chặn · {report.warnings.length}{" "}
                cảnh báo ·{" "}
                {input.rows.filter((r) => r.quality === "ESTIMATED").length} ước
                tính
              </span>
              {!!report.blockers.length && (
                <button onClick={queue}>Mở hàng chờ</button>
              )}
            </div>
            <section>
              {report.blockers.map((x, i) => (
                <p key={i} className="error">
                  <AlertCircle size={16} />
                  {explain(x)}
                </p>
              ))}
              {report.warnings.map((x) => (
                <p key={x} className="warn">
                  {explain(x)}
                </p>
              ))}
            </section>
            <div className="report-sub">
              <h3>Chỉ tiêu phát thải</h3>
              {range.pages > 1 && <Pager compact range={range} go={move} />}
            </div>
            <div className="indicator-rows" ref={measure}>
              {entries.map(([key, value], n) => (
                <div
                  key={key}
                  className={
                    "line" +
                    (n < range.start || n >= range.end ? " ov-other" : "")
                  }
                >
                  <button
                    className="link"
                    title="Truy ngược đến sổ phát thải"
                    onClick={() => trace(key)}
                  >
                    {key}
                  </button>
                  <b>{fmt(value)} tCO₂e</b>
                </div>
              ))}
              {report.allocations.map((a, n) => (
                <div
                  className={
                    "line" +
                    (entries.length + n < range.start ||
                    entries.length + n >= range.end
                      ? " ov-other"
                      : "")
                  }
                  key={a.product.code}
                >
                  CN {a.product.cn} · {a.product.code} ·{" "}
                  {fmt(a.product.ratio * 100)}%<b>{fmt(a.intensity)} tCO₂e/t</b>
                </div>
              ))}
            </div>
          </div>
          {data.run && manager && (
            <dialog className="permissions-dialog" ref={permission}>
              <div className="panel card">
                <h3>
                  Quyền thẩm định{" "}
                  <button onClick={() => permission.current?.close()}>
                    Đóng
                  </button>
                </h3>
                <div className="bar">
                  auditor · Chỉ đọc
                  <select
                    aria-label="Thời hạn"
                    value={hours}
                    onChange={(e) => duration(Number(e.target.value))}
                  >
                    {[1, 8, 24, 72, 168].map((h) => (
                      <option key={h} value={h}>
                        {h} giờ
                      </option>
                    ))}
                  </select>
                  <label>
                    <input
                      type="checkbox"
                      checked={original}
                      onChange={(e) => permit(e.target.checked)}
                    />{" "}
                    Cho tải chứng từ gốc
                  </label>
                </div>
                <button
                  disabled={busy}
                  onClick={() =>
                    action(async () => {
                      await request(root + "/grants", {
                        subject: auditor,
                        hours,
                        allowOriginal: original,
                      });
                      permit(false);
                    })
                  }
                >
                  {original
                    ? "Cấp quyền xem và tải bản gốc"
                    : "Cấp quyền xem số liệu"}
                </button>
                {grants.map((g) => (
                  <div key={g.id} className="grant">
                    <input
                      readOnly
                      aria-label="Liên kết thẩm định"
                      onFocus={(e) => e.target.select()}
                      value={
                        location.origin + "/?review=" + client.id + "/" + g.id
                      }
                    />
                    <button
                      onClick={() =>
                        navigator.clipboard
                          .writeText(
                            location.origin +
                              "/?review=" +
                              client.id +
                              "/" +
                              g.id,
                          )
                          .then(() => notify("Đã sao chép liên kết"))
                          .catch(() =>
                            notify("Chọn liên kết và nhấn ⌘C để sao chép."),
                          )
                      }
                    >
                      Sao chép liên kết
                    </button>
                    <small>
                      {g.allow_original ? "Kèm tệp gốc" : "Chỉ số liệu"} ·{" "}
                      {new Date(g.expires_at).toLocaleString("vi-VN")}
                    </small>
                    <button
                      disabled={busy}
                      onClick={() =>
                        action(async () => {
                          await request(
                            base + "/grants/" + g.id + "/revoke",
                            {},
                          );
                        })
                      }
                    >
                      Thu hồi
                    </button>
                  </div>
                ))}
              </div>
            </dialog>
          )}
        </div>
        <div className="panel card report-files">
          <h3>
            <Lock size={16} /> {data.run ? "Đã khóa kỳ" : "Kỳ đang mở"}
          </h3>
          <p>
            {site.name} · {site.start.slice(0, 4)}
          </p>
          {client.business && (
            <>
              <p>
                {site.profile.boundary} · {site.profile.representative}
              </p>
              <small>GWP100 AR5 · {site.profile.expected.join(", ")}</small>
              {site.profile.gridYear && (
                <p className={site.profile.gridReason ? "warn" : ""}>
                  Điện lưới năm {site.profile.gridYear}{" "}
                  {site.profile.gridReason &&
                    " · Thay thế · " + site.profile.gridReason}
                </p>
              )}
            </>
          )}
          {data.locked_at && (
            <small>
              Đã khóa lúc {new Date(data.locked_at).toLocaleString("vi-VN")} ·{" "}
              {data.locked_by?.endsWith("0002") ? "hse" : data.locked_by}
            </small>
          )}
          {manager && <Journal base={base} />}
          <details>
            <summary>Mã kiểm tra dữ liệu</summary>
            <code>{data.checksum || data.input_hash}</code>
          </details>
          {(!client.business || manager) && (
            <PrintButton
              build={() => ({
                title: "Bảng đối chiếu phát thải nội bộ",
                company: client.name,
                test: !client.business,
                site: site.name + " · " + site.start.slice(0, 4),
                status:
                  (data.run ? "Đã khóa" : "Dự thảo chưa khóa") +
                  " · " +
                  input.rows.length +
                  " hoạt động · " +
                  report.blockers.length +
                  " lỗi chặn · " +
                  report.warnings.length +
                  " cảnh báo",
                head: ["Hạng mục", "Nội dung", "Giá trị"],
                rows: [
                  ["Kiểm kê", "Tổng phát thải", data.display.total + " tCO₂e"],
                  ...Object.entries(data.display.scopes).map(
                    ([k, v]) =>
                      ["Phạm vi", "Scope " + k, v + " tCO₂e"] as PrintRow,
                  ),
                  ...entries.map(
                    ([k, v]) => ["Chỉ tiêu", k, v + " tCO₂e"] as PrintRow,
                  ),
                  ...report.allocations.map(
                    (a) =>
                      [
                        "CN " + a.product.cn,
                        a.product.code,
                        fmt(a.intensity) + " tCO₂e/t",
                      ] as PrintRow,
                  ),
                  ...report.blockers.map(
                    (x) => ["Lỗi chặn", explain(x), ""] as PrintRow,
                  ),
                  ...report.warnings.map(
                    (x) => ["Cảnh báo", explain(x), ""] as PrintRow,
                  ),
                  ...input.rows.map(
                    (r) =>
                      [
                        r.number + " · " + r.start,
                        r.category + " · " + r.quantity + " " + r.unit,
                        (data.display.activities[r.id] ?? "—") + " tCO₂e",
                      ] as PrintRow,
                  ),
                  ["Đối chiếu", data.checksum || data.input_hash, ""],
                ],
              })}
            />
          )}
          {data.run ? (
            <>
              <button
                disabled={busy}
                onClick={() =>
                  action(async () => {
                    const result = await request(root + "/replay").catch(
                      (e) => {
                        if (e.message !== "ENGINE_UNSUPPORTED") throw e;
                      },
                    );
                    if (!result)
                      return notify(
                        "Bản này không có phép tính của kỳ đã khóa. Dùng bản ứng dụng mới hơn.",
                      );
                    notify(
                      result.match
                        ? "Tính lại khớp checksum"
                        : "Checksum không khớp",
                    );
                  })
                }
              >
                <ShieldCheck size={16} />
                Tính lại và đối chiếu
              </button>
              {(!client.business || manager) && (
                <InventoryPrintButton
                  load={async () => {
                    const document = await exportBytes("VN06_DOCX");
                    return {
                      form: readMau06(document),
                      document,
                      workbook: () => exportBytes("VN06_XLSX"),
                    };
                  }}
                />
              )}
              {manager && (
                <FacilityForms
                  key={root}
                  root={root}
                  base={base}
                  site={site.name}
                />
              )}
              <h3>Tệp báo cáo</h3>
              {client.business && !manager ? (
                <small>Chỉ quản lý HSE được xuất và tải báo cáo.</small>
              ) : (
                Object.entries(kinds).map(([kind, title]) => {
                  const j = jobs.find(
                    (x) => x.kind === kind && x.current !== false,
                  );
                  return (
                    <div className="line" key={kind}>
                      {title}
                      {j?.status === "DONE" ? (
                        <a href={"/api" + base + "/exports/" + j.id} download>
                          <Download size={15} /> Tải
                        </a>
                      ) : (
                        <button
                          disabled={
                            busy ||
                            (!!j && j.status !== "DEAD") ||
                            (kind === "CBAM_XLSX" && !report.allocations.length)
                          }
                          onClick={() =>
                            action(async () => {
                              if (j)
                                await request(
                                  base + "/jobs/" + j.id + "/retry",
                                  {},
                                );
                              else await request(root + "/exports", { kind });
                            })
                          }
                        >
                          {j
                            ? j.status === "DEAD"
                              ? "Thử lại"
                              : "Đang tạo…"
                            : "Tạo tệp"}
                        </button>
                      )}
                    </div>
                  );
                })
              )}
              {(!client.business || manager) &&
                jobs.some(
                  (j) => j.current === false && j.status === "DONE",
                ) && (
                  <details>
                    <summary>Tệp xuất theo phiên bản mẫu trước</summary>
                    {jobs
                      .filter((j) => j.current === false && j.status === "DONE")
                      .map((j) => (
                        <div key={j.id} className="line">
                          <span>{kinds[j.kind]}</span>
                          <a href={"/api" + base + "/exports/" + j.id} download>
                            Tải bản cũ
                          </a>
                        </div>
                      ))}
                  </details>
                )}
              {!report.allocations.length && (
                <small>Bảng CBAM cần dữ liệu sản phẩm trước khi khóa.</small>
              )}
            </>
          ) : manager ? (
            <>
              <Products
                items={product}
                path={path}
                apply={(items, result) => {
                  allocate(items);
                  set(result);
                }}
              />
              {product.length > 0 && (
                <button
                  onClick={() => {
                    allocate([]);
                    set(undefined);
                  }}
                >
                  Bỏ phân bổ
                </button>
              )}
              <textarea
                value={reason}
                onChange={(e) => edit(e.target.value)}
                placeholder="Lý do khóa và xác nhận cảnh báo"
              />
              <button
                className="primary"
                disabled={busy || !!report.blockers.length || !reason.trim()}
                onClick={() =>
                  action(async () => {
                    if (
                      !confirm(
                        "Khóa " +
                          site.name +
                          " năm " +
                          site.start.slice(0, 4) +
                          "? Các hoạt động sẽ được cố định.",
                      )
                    )
                      return;
                    await request(
                      path + "/lock",
                      { products: product, reason },
                      { "If-Match": data.input_hash },
                    );
                    refresh();
                  })
                }
              >
                Khóa kỳ
              </button>
            </>
          ) : (
            <p>HSE Manager có quyền khóa kỳ.</p>
          )}
        </div>
      </div>
    </>
  );
}

export function AuditView({ token }: { token: string }) {
  const [data, set] = useState<any>();
  useEffect(() => {
    let active = true,
      timer: number;
    async function load() {
      try {
        const result = await request("/review/" + token);
        if (!active) return;
        set(result);
        timer = window.setTimeout(
          load,
          Math.max(
            1000,
            Math.min(30000, Date.parse(result.grant.expires_at) - Date.now()),
          ),
        );
      } catch {
        if (active) set({ error: true });
      }
    }
    load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [token]);
  if (!data) return <p>Đang kiểm tra quyền…</p>;
  if (data.error)
    return <p>Liên kết đã hết hạn hoặc quyền truy cập đã được thu hồi.</p>;
  return (
    <div className="panel card">
      <h3>
        Thẩm định · Chỉ đọc đến{" "}
        {new Date(data.grant.expires_at).toLocaleString("vi-VN")}
      </h3>
      <code>{data.grant.checksum}</code>
      <table>
        <thead>
          <tr>
            <th>Chỉ tiêu</th>
            <th>Phương pháp</th>
            <th>tCO₂e</th>
            <th>Chứng từ</th>
          </tr>
        </thead>
        <tbody>
          {data.entries.map((e: any, i: number) => (
            <tr key={i}>
              <td>{e.component}</td>
              <td>{e.formula_text}</td>
              <td>{fmt(e.tco2e)}</td>
              <td>
                {data.grant.allow_original ? (
                  <a
                    download
                    href={"/api/review/" + token + "?document=" + e.document_id}
                  >
                    Tải gốc
                  </a>
                ) : (
                  e.hash.slice(0, 12)
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
