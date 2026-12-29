import { PrintButton } from "./PrintPreview";
import { Pager, pagination, useCapacity } from "./Paging";
import { useEffect, useLayoutEffect, useId, useRef, useState } from "react";
import { LockKeyhole, Search, ShieldCheck, X, FileSearch } from "lucide-react";
import { type Context, request } from "./api";
import { Viewer } from "./Viewer";
import "./ledger-detail.css";
const formatter = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 12 });
export const fmt = (n: number | string) => formatter.format(n as number);
const qualityNames: Record<string, string> = {
  INVOICED: "Hóa đơn",
  MEASURED: "Đo trực tiếp",
  ESTIMATED: "Ước tính",
};
function status(row: Row, calculated: boolean) {
  if (row.approved === false) return "Bị trả lại";
  if (row.requires_approval && !row.approved) return "Chờ duyệt";
  return calculated ? "Đã tính" : "Thiếu hệ số";
}
export type Row = {
  id: string;
  document_id: string;
  number: string;
  category: string;
  quantity: number;
  unit: string;
  start: string;
  end: string;
  revision: number;
  quality: string;
  uncertainty: number | null;
  reason?: string;
  decision?: string;
  seller: string;
  inputs: {
    Quantity: string;
    Unit: string;
    Start: string;
    End: string;
    Reason: string;
  };
  requires_approval: boolean;
  approved: boolean;
  locator: any;
  filename: string;
  hash: string;
};
export type Entry = {
  activity: string;
  line: string;
  scope: number;
  quantity: number;
  start: string;
  end: string;
  uncertainty: number | null;
  formula: string;
  tco2e: number;
  gwp: number;
  gas_kg: number;
  factor: {
    gas: string;
    method: string;
    valid_from: string;
    valid_to: string;
    edition: string;
    value: number;
    gwp_version: string;
    numerator: string;
    denominator: string;
    source_citation: string;
  };
};
export type Data = {
  run?: string;
  locked_at?: string;
  locked_by?: string;
  display: {
    total: string;
    scopes: Record<number, string>;
    activities: Record<string, string>;
    byLine: Record<string, Record<string, string>>;
    lines: Record<string, string>;
  };
  checksum?: string;
  input_hash: string;
  snapshot: {
    input: { rows: Row[]; facility: string };
    report: {
      total: number;
      totals: Record<string, number>;
      entries: Entry[];
      blockers: string[];
      warnings: string[];
      allocations: any[];
    };
  };
};
export function Summary({ data }: { data: Data }) {
  const { display } = data;
  return (
    <div className="summary panel">
      {[0, 1, 2, 3].map((i) => (
        <div key={i}>
          <small>{i ? "Scope " + i : "Tổng đã tính"} · tCO₂e</small>
          <strong>{fmt(i ? (display.scopes[i] ?? 0) : display.total)}</strong>
        </div>
      ))}
    </div>
  );
}
export function Ledger({
  base,
  client,
  site,
  notify,
  trace,
}: Context & { trace?: { line: string; period: string } }) {
  const [data, set] = useState<Data>(),
    [filter, change] = useState(""),
    [scope, pick] = useState(""),
    [category, source] = useState(""),
    [quality, grade] = useState(""),
    [state, flag] = useState(""),
    [line, component] = useState(""),
    [month, when] = useState(""),
    [row, select] = useState<Row>(),
    [page, go] = useState(0);
  const reset = () => {
    go(0);
    change("");
    pick("");
    source("");
    grade("");
    flag("");
    component("");
    when("");
    select(undefined);
  };
  const [seen, mark] = useState<typeof trace>();
  useEffect(() => {
    if (trace && trace.period === site.period && seen !== trace) {
      reset();
      component(trace.line);
      mark(trace);
    }
  }, [trace]);
  useEffect(() => {
    let active = true;
    request(base + "/periods/" + site.period + "/preflight", {})
      .then((d) => {
        if (active) {
          set(d);
          select((old) =>
            d.snapshot.input.rows.find((r: Row) => r.id === old?.id),
          );
        }
      })
      .catch((e) => notify(e.message));
    function key(e: KeyboardEvent) {
      if (e.key === "/" && document.activeElement === document.body) {
        e.preventDefault();
        document.getElementById("search")?.focus();
      }
    }
    window.addEventListener("keydown", key);
    return () => {
      active = false;
      window.removeEventListener("keydown", key);
    };
  }, []);
  const { measure, size } = useCapacity();
  if (!data) return <p>Đang tải sổ…</p>;
  const { input, report } = data.snapshot;
  const entries = new Map<string, Entry[]>();
  report.entries.forEach((e) => {
    if (!entries.has(e.activity)) entries.set(e.activity, []);
    entries.get(e.activity)!.push(e);
  });
  const rows = input.rows
    .filter(
      (r) =>
        [r.number, r.category, r.filename, r.seller]
          .join(" ")
          .toLowerCase()
          .includes(filter.toLowerCase()) &&
        (!scope || String(entries.get(r.id)?.[0]?.scope) === scope) &&
        (!quality || quality === r.quality) &&
        (!category || category === r.category) &&
        (!state || status(r, entries.has(r.id)) === state) &&
        (!line || entries.get(r.id)?.some((e) => e.line === line)) &&
        (!month || (r.start.slice(0, 7) <= month && r.end > month + "-01")),
    )
    .sort((a, b) => a.start.localeCompare(b.start));
  const range = pagination(rows.length, size, page);
  return (
    <>
      <Summary data={data} />
      <div className="tools">
        <Search size={16} />
        <input
          id="search"
          placeholder="Hóa đơn, nguồn, tệp…"
          maxLength={100}
          value={filter}
          onChange={(e) => {
            change(e.target.value);
            go(0);
          }}
        />
        <select
          aria-label="Phạm vi"
          value={scope}
          onChange={(e) => {
            pick(e.target.value);
            go(0);
          }}
        >
          <option value="">Tất cả phạm vi</option>
          {[1, 2, 3].map((i) => (
            <option key={i} value={i}>
              Scope {i}
            </option>
          ))}
        </select>
        <select
          aria-label="Nguồn phát thải"
          value={category}
          onChange={(e) => {
            source(e.target.value);
            go(0);
          }}
        >
          <option value="">Mọi nguồn</option>
          {[...new Set(input.rows.map((r) => r.category))].sort().map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select
          aria-label="Chất lượng"
          value={quality}
          onChange={(e) => {
            grade(e.target.value);
            go(0);
          }}
        >
          <option value="">Mọi chất lượng</option>
          {Object.entries(qualityNames).map(([x, n]) => (
            <option key={x} value={x}>
              {n}
            </option>
          ))}
        </select>
        <select
          aria-label="Tình trạng tính"
          value={state}
          onChange={(e) => {
            flag(e.target.value);
            go(0);
          }}
        >
          <option value="">Mọi trạng thái</option>
          {["Đã tính", "Chờ duyệt", "Bị trả lại", "Thiếu hệ số"].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select
          aria-label="Tháng hoạt động"
          value={month}
          onChange={(e) => {
            when(e.target.value);
            go(0);
          }}
        >
          <option value="">Cả năm</option>
          {Array.from({ length: 12 }, (_, i) => (
            <option
              key={i}
              value={site.start.slice(0, 5) + String(i + 1).padStart(2, "0")}
            >
              Tháng {i + 1}
            </option>
          ))}
        </select>
        <button onClick={reset}>Xóa lọc</button>
        <small>
          {rows.length}/{input.rows.length} hoạt động ·{" "}
          {input.rows.length - entries.size} chưa tính
        </small>
        {data.run ? (
          <span className="tag">
            <LockKeyhole size={13} /> Đã khóa
          </span>
        ) : (
          <span className="tag warn">Đang mở</span>
        )}
      </div>
      {line && (
        <div className="bar trace">
          Chỉ tiêu {line} · {fmt(data.display.lines[line] ?? 0)} tCO₂e cả kỳ
          <button onClick={reset}>Xem toàn sổ</button>
        </div>
      )}
      <div className="panel grid" ref={measure}>
        <table>
          <thead>
            <tr>
              {[
                "Từ ngày",
                "Hóa đơn",
                "Nguồn",
                "Scope",
                "Số lượng",
                "Đơn vị",
                "Chất lượng",
                "Sai số (%)",
                "Phiên bản",
                "Phương pháp",
                "Bộ hệ số",
                "Khí",
                "tCO₂e",
                "Trạng thái",
                "",
              ].map((t, i) => (
                <th key={i} className={i === 4 || i === 12 ? "num" : ""}>
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(range.start, range.end).map((r) => {
              const e = (entries.get(r.id) || []).filter(
                (x) => !line || x.line === line,
              );
              return (
                <tr
                  key={r.id}
                  onClick={() => select(r)}
                  aria-haspopup="dialog"
                  title="Xem chi tiết hoạt động"
                  tabIndex={0}
                  onKeyDown={(ev) => {
                    if (ev.key === "Enter" || ev.key === " ") {
                      ev.preventDefault();
                      select(r);
                    }
                  }}
                >
                  <td>{r.start}</td>
                  <td>
                    <b>{r.number}</b>
                  </td>
                  <td>{r.category}</td>
                  <td>{e[0]?.scope ?? "—"}</td>
                  <td className="num">{fmt(r.quantity)}</td>
                  <td>{r.unit}</td>
                  <td>{qualityNames[r.quality]}</td>
                  <td>{r.uncertainty ?? "—"}</td>
                  <td>v{r.revision}</td>
                  <td>{e[0]?.factor.method ?? "—"}</td>
                  <td>{e[0]?.factor.edition ?? "—"}</td>
                  <td>{e.map((x) => x.factor.gas).join(", ")}</td>
                  <td className="num">
                    <b>
                      {e.length
                        ? fmt(
                            line
                              ? data.display.byLine[line][r.id]
                              : data.display.activities[r.id],
                          )
                        : "—"}
                    </b>
                  </td>
                  <td>
                    <span className={e.length ? "tag" : "tag warn"}>
                      {status(r, !!e.length)}
                    </span>
                  </td>
                  <td>
                    <FileSearch size={16} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && (
          <div className="empty">Chưa có hoạt động phù hợp.</div>
        )}
      </div>
      <Pager range={range} go={go}>
        {(!client.business || client.role === "HSE_MANAGER") &&
          rows.length > 0 && (
            <PrintButton
              build={() => ({
                title: "Sổ phát thải",
                company: client.name,
                test: !client.business,
                site: site.name + " · " + site.start.slice(0, 4),
                status:
                  (site.run ? "Đã khóa" : "Đang lập") +
                  " · " +
                  rows.length +
                  " hoạt động theo bộ lọc" +
                  [
                    line,
                    month,
                    scope && "Scope " + scope,
                    category,
                    qualityNames[quality],
                    state,
                    filter && "Tìm “" + filter + "”",
                  ]
                    .filter(Boolean)
                    .map((value) => " · " + value)
                    .join(""),
                head: [
                  "Ngày · Hóa đơn",
                  "Nguồn · Số lượng",
                  "Phát thải (tCO₂e)",
                ],
                rows: rows.map((x) => [
                  x.start + " · " + x.number,
                  x.category + " · " + x.quantity + " " + x.unit,
                  (line
                    ? data.display.byLine[line]?.[x.id]
                    : data.display.activities[x.id]) ?? "—",
                ]),
              })}
            />
          )}
      </Pager>
      {row && (
        <LedgerDetail
          key={row.id}
          row={row}
          records={entries.get(row.id) ?? []}
          base={base}
          traceLine={line}
          onClose={() => select(undefined)}
        />
      )}
    </>
  );
}

function LedgerDetail({
  row,
  records,
  base,
  traceLine,
  onClose,
}: {
  row: Row;
  records: Entry[];
  base: string;
  traceLine: string;
  onClose: () => void;
}) {
  const titleId = useId();
  const modal = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const match = records.findIndex((entry) => entry.line === traceLine);
  const [tab, selectTab] = useState(match >= 0 ? "calc" : "info");
  const [offset, go] = useState(Math.max(0, match));
  const range = pagination(records.length, 1, offset);
  const record = records[range.start];
  useLayoutEffect(() => {
    const dialog = modal.current!;
    const opener = document.activeElement;
    dialog.showModal();
    closeButton.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog
      className="ledger-detail"
      ref={modal}
      aria-labelledby={titleId}
      onClose={onClose}
    >
      <div className="ledger-detail-heading">
        <ShieldCheck size={23} aria-hidden="true" />
        <div>
          <h2 id={titleId}>Chi tiết hoạt động · {row.number}</h2>
          <small>
            Phiên bản {row.revision} · {status(row, records.length > 0)}
          </small>
        </div>
        <button
          ref={closeButton}
          type="button"
          onClick={() => modal.current?.close()}
        >
          <X size={16} aria-hidden="true" /> Đóng
        </button>
      </div>
      <div
        className="ledger-detail-tabs"
        role="group"
        aria-label="Nội dung hoạt động"
      >
        {Object.entries({
          info: "Thông tin",
          calc: "Phép tính",
          source: "Chứng từ gốc",
        }).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={tab === key}
            onClick={() => selectTab(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        className={
          "ledger-detail-body" + (tab === "source" ? " ledger-source" : "")
        }
      >
        {tab === "info" && (
          <>
            <dl className="ledger-fields">
              <div>
                <dt>Số hóa đơn</dt>
                <dd>{row.number}</dd>
              </div>
              <div>
                <dt>Nguồn phát thải</dt>
                <dd>{row.category}</dd>
              </div>
              <div>
                <dt>Số lượng gốc</dt>
                <dd>
                  {row.inputs.Quantity} {row.inputs.Unit}
                </dd>
              </div>
              <div>
                <dt>Số lượng trong kỳ</dt>
                <dd>
                  {fmt(row.quantity)} {row.unit}
                </dd>
              </div>
              <div>
                <dt>Thời gian gốc</dt>
                <dd>
                  {row.inputs.Start} → {row.inputs.End}
                </dd>
              </div>
              <div>
                <dt>Thời gian trong kỳ</dt>
                <dd>
                  {row.start} → {row.end}
                </dd>
              </div>
              <div>
                <dt>Chất lượng</dt>
                <dd>{qualityNames[row.quality]}</dd>
              </div>
              <div>
                <dt>Sai số</dt>
                <dd>
                  {row.uncertainty == null
                    ? "Chưa xác định"
                    : fmt(row.uncertainty) + "%"}
                </dd>
              </div>
            </dl>
            {row.inputs.Reason && (
              <p className="ledger-note">
                <b>Căn cứ</b>
                {row.inputs.Reason}
              </p>
            )}
            {row.decision && (
              <p className="ledger-note">
                <b>Ý kiến duyệt</b>
                {row.decision}
              </p>
            )}
          </>
        )}
        {tab === "calc" &&
          (record ? (
            <div
              className={traceLine === record.line ? "calc matched" : "calc"}
            >
              <b>
                {record.line} · {fmt(record.tco2e)} tCO₂e
              </b>
              <dl className="ledger-fields">
                <div>
                  <dt>Hoạt động</dt>
                  <dd>
                    {fmt(record.quantity)} {row.unit}
                  </dd>
                </div>
                <div>
                  <dt>Giai đoạn</dt>
                  <dd>
                    {record.start} → {record.end}
                  </dd>
                </div>
                <div>
                  <dt>Hệ số</dt>
                  <dd>
                    {fmt(record.factor.value)} {record.factor.numerator}/
                    {record.factor.denominator}
                  </dd>
                </div>
                <div>
                  <dt>GWP</dt>
                  <dd>
                    {record.gwp} ({record.factor.gwp_version})
                  </dd>
                </div>
                <div>
                  <dt>Bộ hệ số</dt>
                  <dd>{record.factor.edition}</dd>
                </div>
                <div>
                  <dt>Hiệu lực hệ số</dt>
                  <dd>
                    {record.factor.valid_from} → {record.factor.valid_to}
                  </dd>
                </div>
                <div>
                  <dt>Sai số</dt>
                  <dd>
                    {record.uncertainty == null
                      ? "Chưa xác định"
                      : fmt(record.uncertainty) + "%"}
                  </dd>
                </div>
                <div>
                  <dt>Nguồn hệ số</dt>
                  <dd>{record.factor.source_citation}</dd>
                </div>
              </dl>
              <p className="ledger-note">
                <b>Công thức</b>
                {record.formula}
              </p>
            </div>
          ) : (
            <p>Hoạt động này chưa có kết quả tính.</p>
          ))}
        {tab === "source" && (
          <>
            <b className="ledger-filename">{row.filename}</b>
            <Viewer
              url={base + "/documents/" + row.document_id}
              locator={row.locator}
            />
            <code>SHA-256 · {row.hash}</code>
          </>
        )}
      </div>
      {tab === "calc" && records.length > 1 && (
        <div className="ledger-detail-footer">
          <span>{records.length} phép tính</span>
          <Pager compact range={range} go={go} />
        </div>
      )}
    </dialog>
  );
}
