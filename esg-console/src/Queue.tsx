import { Pager, pagination, useCapacity } from "./Paging";
import { useState, useEffect } from "react";
import { Upload, FileText, Inbox, Check, Search, History } from "lucide-react";
import { request, type Context } from "./api";
import { sourceName } from "./Business";
import { Viewer } from "./Viewer";

type Row = {
  linked: boolean;
  author_id?: string;
  frozen: boolean;
  id: string;
  document_id: string;
  filename: string;
  fields: Record<string, any>;
  inputs?: Record<string, string>;
  flags: string[];
  revision: number;
  approved?: boolean;
  approval?: string;
  reason: string;
  decision_reason: string;
};
type Doc = {
  excluded: boolean;
  id: string;
  status: string;
  job: string;
  filename: string;
};
const label = (p: Row) =>
  !p.revision
    ? p.linked
      ? "Đã liên kết"
      : "Chờ xác minh"
    : p.approved === false
      ? "Bị trả lại"
      : p.approval && !p.approved
        ? "Chờ duyệt"
        : "Đã ghi sổ";
export function Queue(context: Context) {
  const { base, site, notify } = context;
  const [rows, set] = useState<Row[]>([]),
    [docs, files] = useState<Doc[]>([]),
    [id, select] = useState(""),
    [query, search] = useState(""),
    [warning, onlyWarnings] = useState(false),
    [progress, progressText] = useState(""),
    [filter, change] = useState(""),
    [tick, reload] = useState(0);
  const refresh = () => reload((x) => x + 1);
  useEffect(() => {
    let active = true,
      t: number;
    async function load() {
      try {
        const suffix = "?facility=" + site.id;
        const d: Doc[] = await request(
            base + "/documents" + suffix + "&period=" + site.period,
          ),
          r = await request(base + "/proposals" + suffix);
        if (!active) return;
        files(d);
        const order = new Intl.Collator("vi", { numeric: true });
        set(
          r.sort((a: Row, b: Row) =>
            a.document_id === b.document_id
              ? order.compare(a.fields.line, b.fields.line)
              : 0,
          ),
        );
        if (d.some((x) => ["READY", "LEASED"].includes(x.status)))
          t = window.setTimeout(load, 1800);
      } catch (e) {
        notify(String(e));
      }
    }
    load();
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [tick]);
  const { size, measure } = useCapacity(54, 0);
  const list = rows.filter(
      (p) =>
        (!filter || label(p) === filter) &&
        (!warning || p.flags.length > 0) &&
        [
          p.filename,
          p.fields.number,
          p.fields.seller,
          p.fields.line,
          p.fields.category,
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    ),
    selected = list.find((r) => r.id === id) || list[0];
  const range = pagination(list.length, size, list.indexOf(selected));
  const [checkPage, checkTab] = useState(0);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        document.activeElement === document.body &&
        ["j", "k"].includes(e.key)
      ) {
        const next = list[list.indexOf(selected) + (e.key === "j" ? 1 : -1)];
        if (next) select(next.id);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [list]);
  async function upload(uploads: File[]) {
    if (progress || !uploads.length) return;
    const failed: string[] = [];
    let done = 0;
    for (const f of uploads) {
      progressText("Đang tải " + ++done + "/" + uploads.length);
      const data = new FormData();
      data.append("file", f);
      try {
        await request(base + "/documents?facility=" + site.id, data);
      } catch (err: any) {
        failed.push(
          f.name +
            " · " +
            (err.code === "DUPLICATE_FILE" ? "Tệp đã có" : err.message),
        );
      }
    }
    progressText("");
    notify(
      "Đã nhận " +
        (done - failed.length) +
        "/" +
        done +
        " tệp" +
        (failed.length ? " · " + failed.slice(0, 3).join(", ") : ""),
    );
    select("");
    change("");
    search("");
    onlyWarnings(false);
    refresh();
  }
  return (
    <div
      className="inbox"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void upload(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="tools">
        <Search size={15} />
        <input
          type="search"
          aria-label="Tìm chứng từ"
          placeholder="Tệp, hóa đơn, MST…"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="Trạng thái"
          value={filter}
          onChange={(e) => change(e.target.value)}
        >
          <option value="">Tất cả ({rows.length})</option>
          {[
            "Chờ xác minh",
            "Chờ duyệt",
            "Bị trả lại",
            "Đã ghi sổ",
            "Đã liên kết",
          ].map((x) => (
            <option key={x} value={x}>
              {x} ({rows.filter((r) => label(r) === x).length})
            </option>
          ))}
        </select>
        <label>
          <input
            type="checkbox"
            checked={warning}
            onChange={(e) => onlyWarnings(e.target.checked)}
          />{" "}
          Có cảnh báo
        </label>
        <small>
          {list.length} dòng · {progress || "Thả tệp vào đây"}
        </small>
        <label className="primary">
          <Upload size={16} /> Tải chứng từ
          <input
            hidden
            type="file"
            multiple
            accept=".xml,.xlsx,.pdf,.jpg,.jpeg,.png"
            disabled={!!progress}
            onChange={(e) => {
              const uploads = Array.from(e.target.files || []);
              e.target.value = "";
              void upload(uploads);
            }}
          />
        </label>
      </div>
      {docs
        .filter((d) => d.status !== "DONE")
        .map((d) => (
          <div key={d.id} className="notice">
            {d.filename} ·{" "}
            {d.status === "DEAD" ? (
              <>
                <button
                  onClick={() =>
                    request(base + "/jobs/" + d.job + "/retry", {})
                      .then(refresh)
                      .catch((e) => notify(e.message))
                  }
                >
                  Lỗi đọc · Thử lại
                </button>
                {d.excluded ? (
                  <small> Đã loại khỏi kỳ này</small>
                ) : (
                  context.client.role === "HSE_MANAGER" &&
                  !site.run && (
                    <form
                      className="exclude"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const reason = new FormData(e.currentTarget).get(
                          "reason",
                        );
                        try {
                          await request(
                            base +
                              "/periods/" +
                              site.period +
                              "/jobs/" +
                              d.job +
                              "/exclude",
                            { reason },
                          );
                          refresh();
                        } catch (err) {
                          notify(String(err));
                        }
                      }}
                    >
                      <input
                        required
                        name="reason"
                        placeholder="Lý do loại khỏi kỳ"
                      />
                      <button>Loại khỏi kỳ {site.start.slice(0, 4)}</button>
                    </form>
                  )
                )}
              </>
            ) : (
              "Đang đọc…"
            )}
          </div>
        ))}
      {selected ? (
        <div className="queue panel">
          <section className="queue-pages">
            <div ref={measure} className="queue-list">
              {list.slice(range.start, range.end).map((p) => (
                <button
                  key={p.id}
                  className={selected.id === p.id ? "item chosen" : "item"}
                  onClick={() => select(p.id)}
                >
                  <FileText size={16} />
                  <b>{p.filename}</b>
                  <small>
                    {p.fields.number} · {p.fields.line}
                  </small>
                  <span
                    className={
                      "tag " + (label(p) !== "Đã ghi sổ" ? "warn" : "")
                    }
                  >
                    {label(p)}
                  </span>
                </button>
              ))}
            </div>
            <Pager compact range={range} go={(n) => select(list[n].id)} />
          </section>
          <Viewer
            key={
              selected.fields.locator.type === "XLSX"
                ? selected.document_id
                : selected.id
            }
            url={base + "/documents/" + selected.document_id}
            locator={selected.fields.locator}
            focus={() => {
              checkTab(0);
              requestAnimationFrame(() =>
                document.getElementById("quantity")?.focus(),
              );
            }}
          />
          <Verify
            key={selected.id + selected.revision + selected.approved}
            {...context}
            checkPage={checkPage}
            checkTab={checkTab}
            row={selected}
            refresh={refresh}
          />
        </div>
      ) : (
        <div className="panel empty">
          <Inbox size={36} />
          <h3>Chưa có chứng từ trong danh sách</h3>XML, PDF, ảnh hóa đơn hoặc
          bảng kê XLSX
        </div>
      )}
    </div>
  );
}
function Verify({
  row: p,
  checkPage,
  checkTab,
  base,
  notify,
  refresh,
  client,
  user,
  site,
}: Context & { row: Row; checkPage: number; checkTab: (n: number) => void }) {
  const f = p.fields,
    i = p.inputs;
  const start = i?.Start || f.day || site.start;
  const end = new Date(Date.parse(start) + 86400000);
  const fields = [
    ["seller", "MST bên bán"],
    ["serial", "Ký hiệu"],
    ["number", "Số hóa đơn"],
    ["quantity", "Số lượng"],
    ["unit", "Đơn vị"],
  ];
  const [busy, set] = useState(false);
  const [history, showHistory] = useState<any[]>();
  const live = client.business,
    reviewer = live && client.role === "HSE_MANAGER";
  const suggested = i?.Category || f.category || "";
  const [category, pick] = useState(
    live && !site.profile.expected.includes(suggested) ? "" : suggested,
  );
  const pending = p.approval && p.approved == null;
  return (
    <form
      className="verify"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter")
          e.currentTarget.requestSubmit();
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || p.frozen || (!p.revision && p.linked)) return;
        const data = Object.fromEntries(new FormData(e.currentTarget));
        const action = (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
          "value",
        );
        set(true);
        try {
          if (reviewer && !["yes", "no"].includes(action || "")) return;
          if (action === "yes" || action === "no")
            await request(base + "/approvals/" + p.approval, {
              approved: action === "yes",
              reason: data.reason,
            });
          else
            await request(base + "/proposals/" + p.id + "/verify", {
              ...data,
              density: data.density ? Number(data.density) : null,
              ncv: data.ncv ? Number(data.ncv) : null,
              uncertainty: data.uncertainty ? Number(data.uncertainty) : null,
              revision: p.revision || 0,
            });
          notify("Đã lưu thay đổi");
          refresh();
        } catch (err: any) {
          if (
            err.invoice &&
            confirm(
              "Hóa đơn đã tồn tại. Liên kết chứng từ này với hóa đơn đã ghi mà không cộng thêm số lượng?",
            )
          ) {
            try {
              await request(
                base +
                  "/invoices/" +
                  err.invoice +
                  "/documents/" +
                  p.document_id,
                { reason: "Đã đối chiếu bản khác của cùng hóa đơn" },
              );
              notify("Đã liên kết");
              refresh();
            } catch (e) {
              notify(String(e));
            }
          } else notify(String(err));
        } finally {
          set(false);
        }
      }}
    >
      <div className="bar">
        <strong>Kiểm tra dữ liệu</strong>
        {!!p.revision && (
          <button
            type="button"
            onClick={() =>
              history
                ? showHistory(undefined)
                : request(base + "/proposals/" + p.id + "/history")
                    .then(showHistory)
                    .catch((e) => notify(e.message))
            }
          >
            <History size={14} /> Lịch sử
          </button>
        )}
        <span className="tag">{Math.round(f.confidence * 100)}%</span>
      </div>
      <div className="check-tabs">
        <button
          type="button"
          aria-pressed={checkPage === 0}
          onClick={() => checkTab(0)}
        >
          Chứng từ
        </button>
        <button
          type="button"
          aria-pressed={checkPage === 1}
          onClick={() => checkTab(1)}
        >
          Kỳ & hệ số
        </button>
        <button
          type="button"
          aria-pressed={checkPage === 2}
          onClick={() => checkTab(2)}
        >
          Ghi chú
        </button>
      </div>
      {history && (
        <div className="versions">
          {history.map((h) => (
            <div key={h.revision + h.start}>
              <b>
                v{h.revision} · {h.quantity} {h.unit} · {h.edition}
              </b>
              <p>
                {h.start} → {h.finish}
              </p>
              {h.reason}{" "}
              {h.requires_approval && (
                <p>
                  {h.approved == null
                    ? "Chờ duyệt"
                    : h.approved
                      ? "Đã duyệt"
                      : "Trả lại"}{" "}
                  {h.decision}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
      {p.frozen && <small className="warn">Kỳ đã khóa · Chỉ xem</small>}
      {pending && user === p.author_id && (
        <small className="warn">Cần một người khác phê duyệt.</small>
      )}
      {p.flags.length > 0 && (
        <small className="warn">
          {p.flags
            .map((flag) =>
              flag === "OCR_CHECK"
                ? "OCR · Đối chiếu số hóa đơn và số lượng với bản gốc"
                : flag,
            )
            .join(" · ")}
        </small>
      )}
      <fieldset
        disabled={p.frozen || (!p.revision && p.linked)}
        onInvalid={(e) => {
          const target = e.target as HTMLElement;
          if (!target.closest("[hidden]")) return;
          const page = target
            .closest("[data-check]")
            ?.getAttribute("data-check");
          if (page) {
            checkTab(Number(page));
            requestAnimationFrame(() => target.focus());
          }
        }}
      >
        <fieldset disabled={reviewer}>
          <div className="check-part" hidden={checkPage !== 0} data-check="0">
            {fields.map(([name, label]) => (
              <label key={name}>
                {label}
                <input
                  id={name}
                  name={name}
                  required
                  defaultValue={
                    i?.[name[0].toUpperCase() + name.slice(1)] ?? f[name]
                  }
                />
              </label>
            ))}
            <small>
              Gốc · {f.quantity} {f.unit} · {f.category}
            </small>
          </div>
          <div className="check-part" hidden={checkPage !== 1} data-check="1">
            <label>
              Nguồn
              <select
                name="category"
                value={category}
                onChange={(e) => pick(e.target.value)}
                required
              >
                <option value="">Chọn nguồn</option>
                {(live
                  ? Object.keys(sourceName).filter((x) =>
                      site.profile.expected.includes(x),
                    )
                  : ["GRID", "DO", "FREIGHT", "R32", "R410A", "R134A"]
                ).map((x) => (
                  <option key={x} value={x}>
                    {live ? sourceName[x] : x}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Từ ngày
              <input name="start" type="date" required defaultValue={start} />
            </label>
            <label>
              Đến (loại trừ)
              <input
                name="end"
                type="date"
                required
                defaultValue={
                  i?.End || (!isNaN(+end) ? end.toISOString().slice(0, 10) : "")
                }
              />
            </label>
            <label>
              Chất lượng
              <select name="quality" defaultValue={i?.Quality || "INVOICED"}>
                <option value="INVOICED">Hóa đơn</option>
                <option value="MEASURED">Đo trực tiếp</option>
                <option value="ESTIMATED">Ước tính · Cần duyệt</option>
              </select>
            </label>
            <label>
              Sai số (%)
              <input
                type="number"
                name="uncertainty"
                min="0"
                max="10000"
                step="any"
                defaultValue={i?.Uncertainty ?? ""}
              />
            </label>
            {live && (category.startsWith("R") || category === "FREIGHT") && (
              <>
                <small>
                  {category === "FREIGHT"
                    ? "Nhập tấn-km thuê ngoài. Đối chiếu hệ số theo kỳ."
                    : "Chỉ nhập kg thất thoát đã xác minh, không dùng trực tiếp lượng môi chất mua."}
                </small>
                <label>
                  Căn cứ
                  <input
                    name="basis"
                    required
                    minLength={5}
                    defaultValue={i?.Basis ?? ""}
                  />
                </label>
              </>
            )}
            {live &&
              category &&
              !category.startsWith("R") &&
              category !== "FREIGHT" &&
              category !== "GRID" && (
                <>
                  <small>
                    Nhập NCV cho kg, tấn hoặc lít. Với lít, bổ sung khối lượng
                    riêng. Có thể nhập trực tiếp TJ.
                  </small>
                  <label>
                    kg/L
                    <input
                      name="density"
                      type="number"
                      min="0.00001"
                      max="2"
                      step="any"
                      defaultValue={i?.Density ?? ""}
                    />
                  </label>
                  <label>
                    NCV (MJ/kg)
                    <input
                      name="ncv"
                      type="number"
                      step="any"
                      min="0.00001"
                      max="100"
                      defaultValue={i?.Ncv ?? ""}
                    />
                  </label>
                  <label>
                    Căn cứ
                    <input
                      name="basis"
                      required
                      minLength={5}
                      defaultValue={i?.Basis ?? ""}
                    />
                  </label>
                </>
              )}
            <label>
              Bộ hệ số
              <select name="edition" defaultValue={i?.Edition}>
                {live ? (
                  <option>{site.profile.edition}</option>
                ) : (
                  <>
                    <option>TEST-v1</option>
                    <option>TEST-v2</option>
                  </>
                )}
              </select>
            </label>
          </div>
        </fieldset>
        <div className="check-part" data-check="2" hidden={checkPage !== 2}>
          {live && (
            <small>
              {reviewer
                ? "HSE chỉ duyệt dữ liệu do nhân viên gửi."
                : "Các dòng doanh nghiệp cần ghi căn cứ và được HSE duyệt."}
            </small>
          )}
          {p.reason && (
            <small>
              {p.reason} {p.decision_reason}
            </small>
          )}
          {!live && !p.reason && <small>Không có ghi chú trước đó.</small>}
        </div>
        <textarea
          data-check="2"
          hidden={checkPage !== 2 && (!live || p.frozen)}
          required={live}
          name="reason"
          placeholder="Lý do điều chỉnh hoặc phê duyệt"
        />
        {!reviewer && !p.frozen && (
          <button disabled={busy} className="primary">
            <Check size={15} />
            {i ? "Ghi phiên bản mới" : "Xác nhận"}
          </button>
        )}
        {pending && user !== p.author_id && client.role === "HSE_MANAGER" && (
          <div className="bar">
            <button value="yes" disabled={busy}>
              Duyệt
            </button>
            <button value="no" disabled={busy}>
              Trả lại
            </button>
          </div>
        )}
      </fieldset>
    </form>
  );
}
