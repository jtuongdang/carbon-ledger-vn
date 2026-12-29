import { PrintButton } from "./PrintPreview";
import type { PrintRow } from "./printOffice";
import { useEffect, useState, useRef } from "react";
import { request, type Context } from "./api";
import {
  blank,
  fixed,
  kinds,
  labels,
  options,
  units,
  explain,
  header,
  importRows,
  emits,
  rateBasis,
  staleRate,
  remember,
  type Known,
  type NumberStyle,
  type Book,
  type Line,
  type Feed,
  type Summary,
} from "./supplementData";
import "./supplement.css";

import { Sheet, SummaryView } from "./SupplementGrid";

type Connections = {
  sap: boolean;
  invoices: boolean;
  factors: boolean;
  share: boolean;
};
type Packet = { digest: string; revision: number; items: Line[] };
export function Supplement({ base, site, client, notify }: Context) {
  const url = base + "/periods/" + site.period + "/supplement";
  const [book, setBook] = useState<Book>(),
    [items, setItems] = useState<Line[]>([]),
    [form, setForm] = useState(blank(site.start));
  const [previewCore, setPreviewCore] = useState<string>();
  const [dirty, changed] = useState(false),
    [index, edit] = useState(-1),
    [busy, wait] = useState(false),
    [issue, warn] = useState(""),
    [reason, setReason] = useState("");
  const [pane, select] = useState("lines"),
    [summary, show] = useState<Summary>(),
    [filter, search] = useState("");
  const [connected, config] = useState<Connections>(),
    [feed, rates] = useState<Feed>(),
    [packet, sync] = useState<Packet | null>(),
    [connectionError, connectionWarn] = useState(""),
    [factorError, factorWarn] = useState("");
  const [numbers, setNumbers] = useState<NumberStyle>("auto");
  const known = useRef<Known>(new Map());
  const [invoice, id] = useState(""),
    [vendor, provider] = useState("INVOICE");
  const previousFeed = useRef<Feed | undefined>(undefined);
  const readId = useRef(0);
  const manager = client.role === "HSE_MANAGER",
    editor = client.role === "EDITOR";
  const current = book?.current,
    revision = current?.revision ?? 0;
  const old = !!current && book?.history[0]?.revision !== revision;
  const writable = (editor || manager) && !old && current?.state !== "REVIEW";
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    wait(true);
    warn("");
    try {
      await fn();
    } catch (err) {
      warn(explain(err));
    } finally {
      wait(false);
    }
  }
  async function read(n?: number) {
    const rid = ++readId.current;
    const b: Book = await request(url + (n ? "?revision=" + n : ""));
    if (rid !== readId.current) return;
    setPreviewCore(undefined);
    setBook(b);
    openForm(!b.current?.snapshot.input.items.length);
    search("");
    chooseGroup("");
    setPage(0);
    setItems(b.current?.snapshot.input.items ?? []);
    changed(false);
    edit(-1);
    setForm(blank(site.start));
    setReason("");
    show(b.current?.snapshot.report);
  }
  useEffect(() => {
    if (!book) void run(() => read());
  }, [url]);
  useEffect(() => {
    if (!editor && !manager) return;
    let active = true;
    async function refresh() {
      try {
        const c: Connections = await request(url + "/connections");
        if (!active) return;
        config(c);
        connectionWarn("");
        if (!c.factors) {
          rates(undefined);
          factorWarn("");
          return;
        }
        // A factor source that is down must not switch off the other connections.
        try {
          const f: Feed = await request(url + "/factors");
          if (!active) return;
          const last = previousFeed.current;
          if (
            last &&
            (f.revision < last.revision ||
              (f.revision === last.revision && f.hash !== last.hash))
          )
            throw Error("Phiên bản hệ số bị lùi hoặc thay đổi cùng mã.");
          remember(known.current, f);
          rates(f);
          previousFeed.current = f;
          factorWarn("");
        } catch (e) {
          if (!active) return;
          rates(undefined);
          factorWarn(explain(e));
        }
      } catch (e) {
        if (active) {
          config(undefined);
          rates(undefined);
          connectionWarn(explain(e));
        }
      }
    }
    void refresh();
    const timer = setInterval(refresh, 3600000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [url, editor, manager]);
  const [page, setPage] = useState(0);
  const [entry, openForm] = useState(false);
  const [group, chooseGroup] = useState("");
  const [channel, setChannel] = useState("files");
  const [historyPage, changeHistory] = useState(0);
  const entering = pane === "lines" && entry && writable;
  function replace(next: Line[], preserve = false) {
    setItems(next);
    changed(true);
    setPreviewCore(undefined);
    show(undefined);
    openForm(false);
    if (!preserve) {
      search("");
      chooseGroup("");
      setPage(0);
    }
    edit(-1);
    warn("");
  }
  async function action(action: string) {
    if (editing)
      throw Error("Hoàn tất hoặc hủy chỉnh sửa dòng trước khi tiếp tục.");
    const value = await request(url, {
      revision,
      action,
      reason: reason.trim(),
      items: action === "ACCEPT" || action === "RETURN" ? null : items,
    });
    if (action === "PREVIEW") {
      setPreviewCore(value.core.total);
      show(value.report);
      select("report");
      return;
    }
    await read();
    notify("Đã ghi phiên bản " + value.revision + " · " + labels[value.state]);
  }
  const line = form.kind,
    emission = emits(line),
    lot = ["CREDIT", "QUOTA"].includes(line),
    cbam = line === "CBAM";
  const matches =
    feed?.rates.filter(
      (r) =>
        r.kind === line &&
        r.code === form.code &&
        r.from <= form.date &&
        r.until >= form.date,
    ) ?? [];
  const rows = items
    .map((item, n) => ({ item, n }))
    .filter(
      ({ item }) =>
        (!group || item.kind === group) &&
        [
          item.reference,
          item.name,
          item.product,
          item.code,
          kinds[item.kind],
          options[item.kind][item.code],
        ]
          .join(" ")
          .toLocaleLowerCase("vi")
          .includes(filter.toLocaleLowerCase("vi")),
    );

  const update = (values: Partial<Line>) => setForm({ ...form, ...values });
  function field(
    key: keyof Line,
    title: string,
    required = true,
    decimal = false,
  ) {
    return (
      <label>
        {title}
        <input
          name={key}
          required={required}
          value={form[key]}
          inputMode={decimal ? "decimal" : "text"}
          type={key === "date" ? "date" : "text"}
          maxLength={key === "reference" ? 160 : 600}
          onChange={(e) =>
            update({
              [key]: decimal
                ? e.target.value.replace(",", ".")
                : e.target.value,
            })
          }
        />
      </label>
    );
  }
  const editing =
    index >= 0 ||
    !!(
      form.reference ||
      form.name ||
      (form.quantity && form.quantity !== "0") ||
      form.note
    );
  const pending = dirty || editing || !!reason.trim();
  const safeRead = (n?: number) => {
    if (!pending || confirm("Bỏ các dòng chưa lưu để tải lại?"))
      void run(() => read(n));
  };
  const link = (format: string) =>
    "/api" + url + "/export/" + revision + "/" + format;
  const reportCore = previewCore ?? current?.snapshot.core.total;
  return (
    <section className="supplement" data-pending={pending ? "yes" : "no"}>
      <div className="ext-header">
        <div>
          <h2>Kiểm kê mở rộng</h2>
          <small>
            {site.name} · {site.start.slice(0, 4)} ·{" "}
            {current ? labels[current.state] + " v" + revision : "Chưa lập"}
            {pending ? " · Chưa lưu" : ""}
            {old ? " · Lịch sử" : ""}
          </small>
        </div>
        <div className="ext-actions">
          {Object.entries({
            lines: "Nhập liệu",
            report: "Báo cáo",
            exchange: "Kết nối",
            history: "Lịch sử",
          }).map(([k, t]) => (
            <button key={k} aria-pressed={pane === k} onClick={() => select(k)}>
              {t}
            </button>
          ))}
          <button disabled={busy} onClick={() => safeRead()}>
            Tải lại
          </button>
        </div>
      </div>
      {issue && (
        <div role="alert" className="ext-alert">
          {issue}
        </div>
      )}
      {book && (
        <>
          <div className={"ext-body ext-" + (entering ? "editing" : pane)}>
            {pane === "lines" && (
              <>
                {entering && (
                  <>
                    <div className="ext-actions">
                      <h3>
                        {index < 0
                          ? "Thêm dòng mới"
                          : "Sửa dòng · " + items[index]?.reference}
                      </h3>
                      <button type="button" onClick={() => openForm(false)}>
                        Về danh sách
                      </button>
                    </div>
                    <form
                      className="ext-entry"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (staleRate(form, items[index], known.current)) {
                          warn(
                            "Hệ số kết nối đã chọn không khớp ngày, đơn vị hoặc giá trị của dòng này. Chọn lại hệ số hoặc ghi căn cứ khác.",
                          );
                          return;
                        }
                        const next = [...items];
                        if (index === -1) next.push(form);
                        else next[index] = form;
                        replace(next, index >= 0);
                        if (index < 0) setPage(next.length - 1);
                        setForm({
                          ...blank(form.date, line, form.code),
                          product: form.product,
                        });
                      }}
                    >
                      <label>
                        Loại nghiệp vụ
                        <select
                          name="kind"
                          value={line}
                          onChange={(e) =>
                            setForm(blank(form.date, e.target.value))
                          }
                        >
                          {Object.entries(kinds).map(([k, v]) => (
                            <option value={k} key={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Nhóm
                        <select
                          name="code"
                          title={options[line][form.code]}
                          value={form.code}
                          onChange={(e) =>
                            setForm({
                              ...blank(form.date, line, e.target.value),
                              product: form.product,
                            })
                          }
                        >
                          {Object.entries(options[line])
                            .filter(([k]) => !k.endsWith("_PCT"))
                            .map(([k, v]) => (
                              <option value={k} key={k}>
                                {v}
                              </option>
                            ))}
                        </select>
                      </label>
                      {field("date", "Ngày ghi nhận")}
                      {field("reference", "Chứng từ / số dòng")}
                      {field(
                        "name",
                        lot ? "Tên lô / chương trình" : "Diễn giải",
                      )}
                      {(lot || ["LCA", "PRODUCT", "CBAM"].includes(line)) &&
                        field(
                          "product",
                          lot ? "Mã lô / số sê-ri" : "Mã sản phẩm",
                        )}
                      {line !== "EXCLUDED" &&
                        field("quantity", "Số lượng", true, true)}
                      {!fixed(line, form.code) ? (
                        field("unit", "Đơn vị hoạt động")
                      ) : (
                        <label>
                          Đơn vị
                          <input readOnly value={form.unit} />
                        </label>
                      )}
                      {emission && (
                        <>
                          {matches.length > 0 && (
                            <label>
                              Hệ số kết nối
                              <select
                                value=""
                                onChange={(e) => {
                                  if (e.target.value === "") return;
                                  const r = matches[+e.target.value];
                                  update({
                                    factor: r.factor,
                                    unit: r.unit,
                                    gas: r.gas,
                                    gwp: r.gwp,
                                    captured: "0",
                                    basis: rateBasis(r, feed!),
                                  });
                                }}
                              >
                                <option value="">Chọn để áp dụng</option>
                                {matches.map((r, n) => (
                                  <option key={n} value={n}>
                                    {r.factor} kg {r.gas}/{r.unit} · {r.source}
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}
                          <label>
                            Khí
                            <select
                              name="gas"
                              value={form.gas}
                              onChange={(e) =>
                                update({
                                  gas: e.target.value,
                                  gwp: ["CO2e", "CO2"].includes(e.target.value)
                                    ? "1"
                                    : "",
                                  captured: "0",
                                })
                              }
                            >
                              {["CO2e", "CO2", "CH4", "N2O", "HFC", "PFC"].map(
                                (g) => (
                                  <option key={g}>{g}</option>
                                ),
                              )}
                            </select>
                          </label>
                          {field(
                            "factor",
                            "Hệ số · kg khí / đơn vị",
                            true,
                            true,
                          )}
                          {!["CO2e", "CO2"].includes(form.gas) &&
                            field("gwp", "GWP 100 năm", true, true)}
                          {line === "DIRECT" &&
                            form.gas === "CH4" &&
                            field("captured", "CH₄ thu hồi (kg)", true, true)}
                        </>
                      )}
                      {(emission || cbam) &&
                        field(
                          "basis",
                          cbam ? "Căn cứ phân bổ" : "Nguồn, năm hệ số và GWP",
                        )}
                      {field(
                        "note",
                        cbam && form.code === "OUTPUT"
                          ? "Mã CN · 8 hoặc 10 số"
                          : line === "EXCLUDED"
                            ? "Lý do loại trừ"
                            : "Ghi chú / ranh giới",
                        line === "EXCLUDED" || cbam || form.captured !== "0",
                      )}
                      <div className="ext-actions">
                        <button disabled={busy} className="primary">
                          {index < 0 ? "Thêm dòng" : "Cập nhật"}
                        </button>
                        {
                          <button
                            type="button"
                            onClick={() => {
                              openForm(false);
                              edit(-1);
                              setForm(blank(site.start));
                            }}
                          >
                            Hủy
                          </button>
                        }
                      </div>
                      <small className="ext-guide">
                        {emission
                          ? "tCO₂e = (lượng × hệ số − kg CH₄ thu hồi nếu có) × GWP / 1.000. Kiểm tra phạm vi, tránh trùng sổ gốc."
                          : lot
                            ? "Nhập số dư đầu kỳ từng lô trước các giao dịch. Lô chỉ áp dụng tại cơ sở và kỳ này."
                            : cbam
                              ? "Nhập từng thành phần cùng mã sản phẩm. Giá trị bằng 0 cũng cần căn cứ."
                              : "Ghi số liệu có thể truy về nguồn. Dùng dấu chấm thập phân, không tách hàng nghìn."}
                      </small>
                    </form>
                  </>
                )}
                {!entering && (
                  <>
                    <div className="ext-actions ext-filters">
                      {writable && (
                        <button
                          className="primary"
                          onClick={() => openForm(true)}
                        >
                          {editing ? "Tiếp tục nhập" : "Thêm mới"}
                        </button>
                      )}
                      <input
                        aria-label="Tìm trong danh sách"
                        placeholder="Chứng từ, mã lô, nội dung…"
                        value={filter}
                        onChange={(e) => {
                          search(e.target.value);
                          setPage(0);
                        }}
                      />
                      <select
                        aria-label="Lọc nghiệp vụ"
                        value={group}
                        onChange={(e) => {
                          chooseGroup(e.target.value);
                          setPage(0);
                        }}
                      >
                        <option value="">Tất cả nghiệp vụ</option>
                        {Object.entries(kinds).map(([k, t]) => (
                          <option key={k} value={k}>
                            {t}
                          </option>
                        ))}
                      </select>
                      {(filter || group) && (
                        <button
                          onClick={() => {
                            chooseGroup("");
                            search("");
                            setPage(0);
                          }}
                        >
                          Xóa lọc
                        </button>
                      )}
                      {writable && (
                        <button
                          onClick={() => {
                            setChannel("files");
                            select("exchange");
                          }}
                        >
                          Nhập từ tệp
                        </button>
                      )}
                    </div>
                    <Sheet
                      columns={[
                        "Chứng từ",
                        "Ngày",
                        "Nghiệp vụ",
                        "Nội dung",
                        "Lượng",
                        "Mã lô / SP",
                        ...(writable ? ["Thao tác"] : []),
                      ]}
                      widths={
                        writable
                          ? [13, 12, 22, 19, 12, 10, 12]
                          : [15, 12, 22, 24, 14, 13]
                      }
                      numeric={[4]}
                      offset={page}
                      go={setPage}
                      empty={
                        items.length
                          ? "Không có dòng phù hợp."
                          : "Chưa có dữ liệu. Chọn Thêm mới hoặc Nhập từ tệp."
                      }
                      rows={rows.map(({ item: i, n }) => ({
                        item: i,
                        cells: [
                          i.reference,
                          i.date,
                          options[i.kind][i.code],
                          i.name,
                          i.quantity + " " + i.unit,
                          i.product || "—",
                        ],
                        tools: writable && (
                          <span className="ext-tool">
                            <button
                              disabled={busy}
                              onClick={() => {
                                if (editing && !confirm("Bỏ dòng đang nhập?"))
                                  return;
                                setForm(i);
                                edit(n);
                                openForm(true);
                              }}
                            >
                              Sửa
                            </button>
                            <button
                              disabled={busy || editing}
                              onClick={() => {
                                if (
                                  confirm(
                                    "Bỏ dòng " +
                                      i.reference +
                                      " khỏi bản đang soạn?",
                                  )
                                )
                                  replace(
                                    items.filter((_, p) => p !== n),
                                    true,
                                  );
                              }}
                            >
                              Bỏ
                            </button>
                          </span>
                        ),
                      }))}
                    />
                  </>
                )}
              </>
            )}
            {pane === "report" && (
              <>
                {summary ? (
                  <>
                    <SummaryView
                      data={summary}
                      core={reportCore ?? ""}
                      preview={previewCore !== undefined}
                      downloads={
                        manager &&
                        current &&
                        !dirty && (
                          <div className="ext-actions">
                            <PrintButton
                              build={() => ({
                                title: "Kiểm kê mở rộng",
                                company: client.name,
                                test: !client.business,
                                site:
                                  site.name + " · " + site.start.slice(0, 4),
                                status:
                                  (previewCore !== undefined
                                    ? "Tính thử"
                                    : labels[current.state] +
                                      " · v" +
                                      revision) + " · Đơn vị phát thải tCO₂e",
                                head: [
                                  "Nhóm / Chứng từ",
                                  "Chỉ tiêu / Diễn giải",
                                  "Kết quả",
                                ],
                                rows: [
                                  [
                                    "Sổ gốc",
                                    "Đã khóa",
                                    reportCore || "Chưa khóa",
                                  ],
                                  ["Bổ sung", "Trực tiếp", summary.direct],
                                  ["Bổ sung", "Scope 3", summary.valueChain],
                                  [
                                    "Tổng",
                                    "Tham khảo",
                                    summary.combined ?? "Chưa khóa",
                                  ],
                                  ...summary.warnings.map(
                                    (v) => ["Cảnh báo", v, ""] as PrintRow,
                                  ),
                                  ...Object.entries(summary.scope3).map(
                                    ([k, v]) =>
                                      ["Scope 3", options.S3[k], v] as PrintRow,
                                  ),
                                  ...Object.entries(summary.metrics).map(
                                    ([k, v]) =>
                                      [
                                        "ESG",
                                        options.ESG[k],
                                        v + " " + (units[k] ?? "%"),
                                      ] as PrintRow,
                                  ),
                                  ...Object.entries(summary.balances).map(
                                    ([k, v]) => ["Số dư", k, v] as PrintRow,
                                  ),
                                  ...summary.products.map(
                                    (v) =>
                                      [
                                        "Vòng đời · " + v.code,
                                        v.output +
                                          " " +
                                          v.unit +
                                          " · " +
                                          v.total +
                                          " tCO₂e",
                                        v.intensity + " tCO₂e/" + v.unit,
                                      ] as PrintRow,
                                  ),
                                  ...summary.goods.map(
                                    (v) =>
                                      [
                                        "CBAM · " + v.code,
                                        "CN " +
                                          v.cn +
                                          " · Sản xuất " +
                                          v.tonnes +
                                          " t · Nhập " +
                                          v.imported +
                                          " t",
                                        "Trực tiếp " +
                                          v.directPerTonne +
                                          " · Gián tiếp " +
                                          v.indirectPerTonne +
                                          " tCO₂e/t",
                                      ] as PrintRow,
                                  ),
                                  ...summary.rows.map(
                                    ({ item: i, tonnes, balance }) =>
                                      [
                                        i.reference + " · " + i.date,
                                        options[i.kind][i.code] +
                                          " · " +
                                          i.name +
                                          (i.product ? " · " + i.product : "") +
                                          " · " +
                                          i.quantity +
                                          " " +
                                          i.unit,
                                        tonnes ||
                                          (balance ? "Số dư " + balance : "—"),
                                      ] as PrintRow,
                                  ),
                                ],
                              })}
                            />
                            <a download href={link("csv")}>
                              Báo cáo CSV
                            </a>
                            <a download href={link("json")}>
                              Hồ sơ JSON
                            </a>
                            {current.state === "ACCEPTED" &&
                              summary.goods.length > 0 &&
                              book.core.year === "2026" && (
                                <a
                                  href={link("cbam")}
                                  download
                                  onClick={(e) => {
                                    if (
                                      !confirm(
                                        "Cần có tệp CBAM-2026.xlsx trong thư mục kết nối. Chỉ điền thông tin cơ sở và mã hàng trên máy. Tiếp tục?",
                                      )
                                    )
                                      e.preventDefault();
                                  }}
                                >
                                  Mẫu EU 2026 · điền một phần
                                </a>
                              )}
                          </div>
                        )
                      }
                    />
                  </>
                ) : (
                  <p>Chọn Tính thử để xem kết quả trước khi lưu.</p>
                )}
              </>
            )}
            {pane === "history" && (
              <>
                <Sheet
                  columns={[
                    "Phiên bản",
                    "Trạng thái",
                    "Thời điểm",
                    "Lý do",
                    "Người ghi",
                    "SHA-256",
                    "Thao tác",
                  ]}
                  widths={[12, 13, 19, 23, 13, 12, 8]}
                  rows={book.history.map((v) => ({
                    cells: [
                      "v" + v.revision,
                      labels[v.state],
                      new Date(v.created_at).toLocaleString("vi-VN"),
                      v.reason,
                      v.actor,
                      v.digest,
                    ],
                    tools: (
                      <span className="ext-tool">
                        <button
                          onClick={() => {
                            if (!pending || confirm("Bỏ thay đổi chưa lưu?"))
                              void run(async () => {
                                await read(v.revision);
                                select("report");
                              });
                          }}
                        >
                          Xem
                        </button>
                      </span>
                    ),
                  }))}
                  offset={historyPage}
                  go={changeHistory}
                  empty="Chưa có phiên bản đã lưu."
                />
              </>
            )}
            {pane === "exchange" && (
              <div
                className="ext-exchange"
                data-view={
                  channel === "files" && !writable ? "config" : channel
                }
              >
                <div className="ext-actions ext-groups">
                  {Object.entries({
                    ...(writable ? { files: "Nhập tệp" } : {}),
                    config: "Cấu hình và hệ số",
                    ...(manager ? { invoice: "Hóa đơn" } : {}),
                    lan: "Thư mục LAN",
                  }).map(([k, t]) => (
                    <button
                      key={k}
                      aria-pressed={
                        k ===
                        (channel === "files" && !writable ? "config" : channel)
                      }
                      onClick={() => setChannel(k)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                {writable && (
                  <article data-card="files">
                    <h3>MISA, SAP và ERP · nhập Excel hoặc CSV</h3>
                    <p>
                      Chọn loại, nhóm và hệ số mặc định ở Nhập liệu → Thêm mới.
                      Tệp phải có ngày, số chứng từ, diễn giải, số lượng, đơn
                      vị. Chọn bảng đầu tiên, mỗi dòng một hoạt động.
                    </p>
                    <code>{header}</code>
                    <p>
                      Hiện chọn {kinds[line]} · {options[line][form.code]}
                    </p>
                    <label>
                      Kiểu số trong tệp{" "}
                      <select
                        name="numbers"
                        value={numbers}
                        onChange={(e) =>
                          setNumbers(e.target.value as NumberStyle)
                        }
                      >
                        <option value="auto">Tự nhận biết</option>
                        <option value="comma">1.234,5 · kiểu Việt Nam</option>
                        <option value="dot">
                          1,234.5 · dấu chấm thập phân
                        </option>
                      </select>
                    </label>
                    <input
                      aria-label="Nhập ERP"
                      type="file"
                      accept=".csv,.tsv,.xlsx"
                      disabled={busy || editing}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file)
                          void run(async () => {
                            const imported = await importRows(
                              file,
                              form,
                              numbers,
                              known.current,
                            );
                            const next = items.concat(imported);
                            const result = await request(url, {
                              action: "PREVIEW",
                              revision,
                              items: next,
                              reason: "Import",
                            });
                            replace(next);
                            setPreviewCore(result.core.total);
                            show(result.report);
                            select("lines");
                            notify("Đã thêm vào bản nháp. Kiểm tra rồi lưu.");
                          });
                      }}
                    />
                  </article>
                )}
                <article data-card="config">
                  <h3>
                    {connectionError
                      ? "Lỗi cấu hình"
                      : !connected
                        ? "Kết nối"
                        : Object.values(connected).some(Boolean)
                          ? "Đã cấu hình kết nối"
                          : "Chỉ dùng trên máy"}
                  </h3>
                  <p>
                    {connected &&
                      (
                        Object.entries({
                          invoices: "Hóa đơn",
                          sap: "SAP",
                          factors: "Hệ số",
                          share: "Thư mục chung",
                        }) as [keyof Connections, string][]
                      )
                        .map(
                          ([k, label]) =>
                            label + " " + (connected[k] ? "bật" : "tắt"),
                        )
                        .join(" · ")}
                  </p>
                  {manager && (
                    <>
                      <a download href={"/api" + url + "/connections/template"}>
                        Tải mẫu cấu hình
                      </a>
                      <p>
                        Chọn Nghiệp vụ → Mở thư mục kết nối. Đặt tệp JSON đúng
                        tên bên dưới vào đó khi cần. Chỉ bật từng dịch vụ đã sẵn
                        sàng rồi mở lại thẻ.
                      </p>
                    </>
                  )}
                  <code>{client.id}.json</code>
                  {connectionError && <p role="alert">{connectionError}</p>}
                  <h3>Hệ số tự động</h3>
                  <p>
                    {feed
                      ? "Bản " +
                        feed.revision +
                        " · " +
                        feed.rates.length +
                        " hệ số. Kiểm tra mỗi giờ khi mở phân hệ."
                      : "Chưa nhận danh mục hệ số từ nguồn cấu hình."}{" "}
                    Hệ số mới chỉ áp dụng khi được chọn cho dòng nhập mới.
                  </p>
                  {factorError && <p role="alert">{factorError}</p>}
                </article>
                {manager && (
                  <article data-card="invoice">
                    <h3>Hóa đơn trực tiếp</h3>
                    <p>
                      Nhận tệp vào hàng chờ xác minh. Cần cấu hình dịch vụ và
                      quyền truy cập trước.
                    </p>
                    <div className="ext-actions">
                      <select
                        value={vendor}
                        onChange={(e) => provider(e.target.value)}
                      >
                        <option value="INVOICE">Nhà cung cấp XML/PDF</option>
                        <option value="SAP">SAP Billing PDF</option>
                      </select>
                      <input
                        placeholder="Mã hóa đơn"
                        value={invoice}
                        onChange={(e) => id(e.target.value)}
                      />
                      <button
                        disabled={
                          busy ||
                          !(vendor === "SAP"
                            ? connected?.sap
                            : connected?.invoices)
                        }
                        onClick={() =>
                          run(async () => {
                            await request(url + "/invoice", {
                              source: vendor,
                              number: invoice.trim(),
                            });
                            notify("Đã nhận chứng từ. Mở Xác minh chứng từ.");
                            id("");
                          })
                        }
                      >
                        Nhận hóa đơn
                      </button>
                    </div>
                  </article>
                )}
                <article data-card="lan">
                  <h3>Đồng bộ qua thư mục LAN</h3>
                  <p>
                    Chỉ trao đổi các dòng đã duyệt theo mã số thuế, mã cơ sở và
                    năm. Đọc bản mạng trước khi gửi. Bản nhận phải được lưu và
                    duyệt lại tại máy.
                  </p>
                  <div className="ext-actions">
                    <button
                      disabled={!connected?.share || busy}
                      onClick={() =>
                        run(async () => {
                          const result = await request(url + "/sync");
                          sync(result.packet);
                        })
                      }
                    >
                      Đọc bản mạng
                    </button>
                    {packet !== undefined && manager && (
                      <button
                        disabled={
                          busy || dirty || current?.state !== "ACCEPTED" || old
                        }
                        onClick={() =>
                          run(async () => {
                            if (
                              confirm(
                                "Thay bản dùng chung bằng bản đã duyệt tại máy?",
                              )
                            ) {
                              await request(url + "/sync", {
                                revision,
                                previous: packet?.digest ?? "",
                              });
                              sync(undefined);
                              notify("Đã gửi bản mạng.");
                            }
                          })
                        }
                      >
                        Gửi bản đã duyệt
                      </button>
                    )}
                    {packet && writable && (
                      <button
                        disabled={busy || dirty || editing}
                        onClick={() => {
                          if (
                            confirm(
                              "Dùng " +
                                packet.items.length +
                                " dòng từ mạng làm bản nháp mới?",
                            )
                          ) {
                            replace(packet.items);
                            select("lines");
                          }
                        }}
                      >
                        Nhận vào nháp
                      </button>
                    )}
                  </div>
                  <small>
                    {packet === undefined
                      ? connected?.share
                        ? "Đã cấu hình"
                        : "Chưa cấu hình"
                      : packet
                        ? "v" + packet.revision + " · " + packet.digest
                        : "Chưa có bản mạng"}
                  </small>
                </article>
              </div>
            )}
          </div>
          {!entering && (
            <div className="ext-actions ext-bottom">
              {writable && (
                <button
                  disabled={busy}
                  onClick={() => run(() => action("PREVIEW"))}
                >
                  Tính thử
                </button>
              )}
              {!old && (writable || manager) && (
                <input
                  placeholder="Lý do lưu hoặc quyết định"
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              )}
              {writable && (
                <button
                  disabled={busy}
                  onClick={() => run(() => action("SAVE"))}
                >
                  Lưu nháp
                </button>
              )}
              {editor && writable && (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => run(() => action("SUBMIT"))}
                >
                  Gửi duyệt
                </button>
              )}
              {manager && !old && current?.state === "REVIEW" && (
                <>
                  <button
                    disabled={busy}
                    onClick={() => run(() => action("RETURN"))}
                  >
                    Trả lại
                  </button>
                  <button
                    disabled={busy}
                    className="primary"
                    onClick={() => run(() => action("ACCEPT"))}
                  >
                    Duyệt phiên bản
                  </button>
                </>
              )}
              {old && (
                <button onClick={() => safeRead()}>Về bản mới nhất</button>
              )}
              {busy && <small>Đang xử lý…</small>}
            </div>
          )}
        </>
      )}
    </section>
  );
}
