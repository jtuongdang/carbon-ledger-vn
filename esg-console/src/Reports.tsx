import { Products, type Product } from "./Products";
import { Journal } from "./Journal";
import { useState, useEffect } from "react";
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

type Job = { id: string; status: string; kind: string; hash: string };
type Grant = { id: string; expires_at: string; allow_original: boolean };
const kinds: Record<string, string> = {
  VN06_DOCX: "Mẫu 06 · Word",
  VN06_XLSX: "Mẫu 06 · Excel",
  CBAM_XLSX: "Trao đổi CBAM · Excel",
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
  return (
    <>
      <Summary data={data} />
      <div className="report">
        <div>
          <div className="panel card">
            <div className="tools">
              <h3>Kiểm tra trước khi khóa</h3>
              <span className="tag">{input.rows.length} hoạt động</span>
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
            <h3>Chỉ tiêu phát thải</h3>
            {Object.entries(data.display.lines).map(([key, value]) => (
              <div key={key} className="line">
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
            {report.allocations.map((a) => (
              <div className="line" key={a.product.code}>
                CN {a.product.cn} · {a.product.code} ·{" "}
                {fmt(a.product.ratio * 100)}%<b>{fmt(a.intensity)} tCO₂e/t</b>
              </div>
            ))}
          </div>
          {data.run && manager && (
            <div className="panel card">
              <h3>Quyền thẩm định</h3>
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
                        await request(base + "/grants/" + g.id + "/revoke", {});
                      })
                    }
                  >
                    Thu hồi
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="panel card">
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
          <code>{data.checksum || data.input_hash}</code>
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
              <h3>Tệp báo cáo</h3>
              {client.business && !manager ? (
                <small>Chỉ quản lý HSE được xuất và tải báo cáo.</small>
              ) : (
                Object.entries(kinds).map(([kind, title]) => {
                  const j = jobs.find((x) => x.kind === kind);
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
