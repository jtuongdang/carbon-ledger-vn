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
  type Book,
  type Line,
  type Feed,
  type Summary,
} from "./supplementData";
import "./supplement.css";

function SummaryView({ data, core }: { data: Summary; core: string }) {
  return (
    <div className="ext-report">
      <div className="ext-metrics">
        {Object.entries({
          "Gốc đã khóa": core || "Chưa khóa",
          "Trực tiếp bổ sung": data.direct,
          "Scope 3 bổ sung": data.valueChain,
          "Tổng tham khảo": data.combined ?? "Chưa khóa",
        }).map(([label, value]) => (
          <div key={label}>
            {label}
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <small>
        Đơn vị tCO₂e. Tổng tham khảo gồm sổ gốc và phát thải bổ sung. Tín chỉ,
        hạn ngạch, vòng đời và CBAM được theo dõi riêng.
      </small>
      {data.warnings.map((w) => (
        <p key={w} className="ext-warning">
          {w}
        </p>
      ))}
      {Object.keys(data.scope3).length > 0 && <h3>Scope 3 bổ sung</h3>}
      {Object.entries(data.scope3).map(([key, v]) => (
        <p key={key}>
          {options.S3[key]} · <b>{v} tCO₂e</b>
        </p>
      ))}
      {Object.keys(data.metrics).length > 0 && (
        <h3>Chỉ tiêu môi trường, xã hội và quản trị</h3>
      )}
      {Object.entries(data.metrics).map(([key, v]) => (
        <p key={key}>
          {options.ESG[key]} ·{" "}
          <b>
            {v} {units[key] ?? "%"}
          </b>
        </p>
      ))}
      {Object.entries(data.balances).map(([key, v]) => (
        <p key={key}>
          Số dư {key} · <b>{v} tCO₂e</b>
        </p>
      ))}
      {data.products.map((p) => (
        <p key={p.code}>
          <b>{p.code}</b> · {p.total} tCO₂e / {p.output} {p.unit} ·{" "}
          {p.intensity} tCO₂e/{p.unit}{" "}
          {p.missing.length > 0
            ? "· Thiếu " + p.missing.map((v) => options.LCA[v]).join(", ")
            : ""}
        </p>
      ))}
      {data.goods.length > 0 && (
        <>
          <h3>CBAM · đối chiếu nội bộ</h3>
          <p>
            Chỉ nhập phát thải thuộc phạm vi sản phẩm đã phân bổ. SEE trực tiếp
            gồm tiền chất trực tiếp. Xác minh từng tuyến công nghệ, ranh giới và
            mã hàng trước khi sử dụng.
          </p>
          {data.goods.map((g) => (
            <p key={g.code}>
              <b>
                {g.code} · CN {g.cn}
              </b>{" "}
              · Sản xuất {g.tonnes} t · Nhập {g.imported} t · SEE trực tiếp{" "}
              {g.directPerTonne}, gián tiếp {g.indirectPerTonne} tCO₂e/t
            </p>
          ))}
          <p>
            Mẫu EU 2026 chỉ điền tên đơn vị, cơ sở và chọn mã hàng. Cần bổ sung
            số liệu, kiểm tra trong Excel và thẩm tra. Đây chưa phải tờ khai đã
            nộp.
          </p>
        </>
      )}
    </div>
  );
}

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
    [connectionError, connectionWarn] = useState("");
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
        if (c.factors) {
          const f: Feed = await request(url + "/factors");
          if (!active) return;
          const last = previousFeed.current;
          if (
            last &&
            (f.revision < last.revision ||
              (f.revision === last.revision && f.hash !== last.hash))
          )
            throw Error("Phiên bản hệ số bị lùi hoặc thay đổi cùng mã.");
          rates(f);
          previousFeed.current = f;
        } else rates(undefined);
        if (active) connectionWarn("");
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
  function replace(next: Line[]) {
    setItems(next);
    changed(true);
    setPreviewCore(undefined);
    show(undefined);
    search("");
    setPage(0);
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
    emission = ["S3", "DIRECT", "LCA"].includes(line),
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
    .filter(({ item }) =>
      [item.reference, item.name, item.product, item.code, kinds[item.kind]]
        .join(" ")
        .toLocaleLowerCase("vi")
        .includes(filter.toLocaleLowerCase("vi")),
    );
  const shown = Math.min(page, Math.max(0, Math.ceil(rows.length / 60) - 1));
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
          <div className="ext-body">
            {pane === "lines" && (
              <>
                {writable && (
                  <form
                    className="ext-entry"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const next = [...items];
                      if (index === -1) next.push(form);
                      else next[index] = form;
                      replace(next);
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
                    {field("name", lot ? "Tên lô / chương trình" : "Diễn giải")}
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
                                  basis:
                                    r.source +
                                    " · v" +
                                    feed!.revision +
                                    " · " +
                                    feed!.hash,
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
                        {field("factor", "Hệ số · kg khí / đơn vị", true, true)}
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
                      {editing && (
                        <button
                          type="button"
                          onClick={() => {
                            edit(-1);
                            setForm(blank(site.start));
                          }}
                        >
                          Hủy
                        </button>
                      )}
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
                )}
                <div className="ext-actions">
                  <input
                    placeholder="Tìm chứng từ, mã lô, nhóm…"
                    value={filter}
                    onChange={(e) => {
                      search(e.target.value);
                      setPage(0);
                    }}
                  />
                  <b>{rows.length} dòng</b>
                  <button
                    disabled={shown === 0}
                    onClick={() => setPage(shown - 1)}
                  >
                    Trước
                  </button>
                  {shown + 1}
                  <button
                    disabled={(shown + 1) * 60 >= rows.length}
                    onClick={() => setPage(shown + 1)}
                  >
                    Sau
                  </button>
                </div>
                <div className="ext-table">
                  <table>
                    <thead>
                      <tr>
                        {[
                          "Ngày",
                          "Nghiệp vụ",
                          "Chứng từ",
                          "Nội dung",
                          "Lượng",
                          "Hệ số / căn cứ",
                          "Mã lô / SP",
                          "",
                        ].map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows
                        .slice(shown * 60, shown * 60 + 60)
                        .map(({ item: i, n }) => (
                          <tr key={n}>
                            <td>{i.date}</td>
                            <td>
                              {kinds[i.kind]}
                              <br />
                              {options[i.kind][i.code]}
                            </td>
                            <td>{i.reference}</td>
                            <td>
                              {i.name}
                              <br />
                              {i.note}
                            </td>
                            <td>
                              {i.quantity} {i.unit}
                            </td>
                            <td>
                              {i.factor &&
                                i.factor + " kg " + i.gas + " · GWP " + i.gwp}
                              {i.captured !== "0"
                                ? " · Thu hồi " + i.captured
                                : ""}
                              <br />
                              {i.basis}
                            </td>
                            <td>{i.product}</td>
                            <td>
                              {writable && (
                                <>
                                  <button
                                    onClick={() => {
                                      if (
                                        editing &&
                                        !confirm("Bỏ dòng đang nhập?")
                                      )
                                        return;
                                      setForm(i);
                                      edit(n);
                                    }}
                                  >
                                    Sửa
                                  </button>{" "}
                                  <button
                                    disabled={editing}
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
                                        );
                                    }}
                                  >
                                    Bỏ
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        ))}
                      {!rows.length && (
                        <tr>
                          <td colSpan={8}>
                            Chưa có dòng phù hợp. Thêm số liệu ở trên hoặc nhập
                            tệp trong Kết nối.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            {pane === "report" && (
              <>
                {summary ? (
                  <>
                    {previewCore !== undefined && (
                      <p>
                        Tính thử với sổ gốc hiện tại. Tệp xuất dùng phiên bản đã
                        lưu.
                      </p>
                    )}
                    <SummaryView data={summary} core={reportCore ?? ""} />
                    {manager && current && !dirty && (
                      <div className="ext-actions">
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
                    )}
                    <h3>Đối chiếu từng dòng</h3>
                    <div className="ext-table">
                      <table>
                        <thead>
                          <tr>
                            <th>Chứng từ</th>
                            <th>Nghiệp vụ</th>
                            <th>Diễn giải</th>
                            <th>tCO₂e</th>
                            <th>Số dư</th>
                          </tr>
                        </thead>
                        <tbody>
                          {summary.rows.map((r, i) => (
                            <tr key={i}>
                              <td>{r.item.reference}</td>
                              <td>{options[r.item.kind][r.item.code]}</td>
                              <td>{r.item.name}</td>
                              <td>{r.tonnes || "—"}</td>
                              <td>{r.balance || "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <p>Chọn Tính thử để xem kết quả trước khi lưu.</p>
                )}
              </>
            )}
            {pane === "history" && (
              <>
                <h3>Lịch sử phiên bản</h3>
                {book.history.map((v) => (
                  <article key={v.revision}>
                    <button onClick={() => safeRead(v.revision)}>
                      Xem v{v.revision}
                    </button>{" "}
                    {labels[v.state]} ·{" "}
                    {new Date(v.created_at).toLocaleString("vi-VN")} ·{" "}
                    {v.reason}
                    <small>
                      Người ghi {v.actor} · SHA-256 {v.digest}
                    </small>
                  </article>
                ))}
              </>
            )}
            {pane === "exchange" && (
              <div className="ext-exchange">
                {writable && (
                  <article>
                    <h3>MISA, SAP và ERP · nhập Excel hoặc CSV</h3>
                    <p>
                      Chọn loại, nhóm và hệ số mặc định ở Nhập liệu. Tệp phải có
                      ngày, số chứng từ, diễn giải, số lượng, đơn vị. Chọn bảng
                      đầu tiên, mỗi dòng một hoạt động.
                    </p>
                    <code>{header}</code>
                    <p>
                      Hiện chọn {kinds[line]} · {options[line][form.code]}
                    </p>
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
                            const imported = await importRows(file, form);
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
                <article>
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
                </article>
                {manager && (
                  <article>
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
                <article>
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
              <button disabled={busy} onClick={() => run(() => action("SAVE"))}>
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
            {old && <button onClick={() => safeRead()}>Về bản mới nhất</button>}
            {busy && <small>Đang xử lý…</small>}
          </div>
        </>
      )}
    </section>
  );
}
