import { useState, useLayoutEffect, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Printer, ZoomIn, ZoomOut, X } from "lucide-react";
import { Pager, pagination } from "./Paging";
import {
  internalLabel,
  word,
  excel,
  dateLine,
  nationalTitle,
  motto,
  type Administration,
} from "./printOffice";
import type { PrintRow, ReportPrint } from "./printOffice";
import type { FormBlock, Mau06 } from "./mau06";
import { selectPrintPages } from "./printPages";
import "./print.css";

type Kind = "pdf" | "docx" | "xlsx";
type PrinterOption = { name: string; displayName: string; isDefault: boolean };
type PrinterSettings = { deviceName: string; copies: number; duplex: boolean };
declare global {
  interface Window {
    carbonExport?: (
      kind: Kind,
      bytes?: Uint8Array,
      name?: string,
    ) => Promise<boolean>;
    carbonPrint?: (
      settings: PrinterSettings,
    ) => Promise<"printed" | "cancelled">;
    carbonPrinters?: () => Promise<PrinterOption[]>;
  }
}
const fileNames = { pdf: "PDF", docx: "Word", xlsx: "Excel" };
function Page({
  data: d,
  last,
  rows,
  no,
  partial,
}: {
  data: ReportPrint;
  last: boolean;
  rows: PrintRow[];
  no: number;
  partial: boolean;
}) {
  return (
    <article className="print-sheet">
      {no > 1 && <div className="sheet-number">{no}</div>}
      {d.administration && no === 1 ? (
        <div className="internal-title">
          <div className="internal-columns">
            <div>
              <b>{d.company.toUpperCase()}</b>
              <div>Số: {d.administration.number}</div>
            </div>
            <div>
              <b>{nationalTitle}</b>
              <div>
                <b>{motto}</b>
              </div>
              <i>{dateLine(d.administration)}</i>
            </div>
          </div>
          <h1>
            BÁO CÁO
            <br />
            {d.title}
          </h1>
        </div>
      ) : (
        <>
          <div className="print-brand">
            <b>CarbonLedger VN</b>
            <span>{internalLabel(d)}</span>
          </div>
          <h1>{d.title}</h1>
          <b>{d.company}</b>
        </>
      )}
      <div>{d.site}</div>
      <p>{d.status}</p>
      <table>
        <colgroup>
          <col style={{ width: "28%" }} />
          <col style={{ width: "45%" }} />
          <col style={{ width: "27%" }} />
        </colgroup>
        <thead>
          <tr>
            {d.head.map((v, i) => (
              <th key={i}>{v}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, n) => (
            <tr key={n}>
              {r.map((v, i) => (
                <td key={i}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {last && d.administration && (
        <div className="internal-columns internal-sign">
          <div>
            <b>Nơi nhận:</b>
            <div>{d.administration.recipients}</div>
          </div>
          <div>
            <b>{d.administration.role.toUpperCase()}</b>
            <div>{d.administration.signer}</div>
          </div>
        </div>
      )}
      <div className="print-foot">
        <span>
          {internalLabel(d)} · {d.title}
        </span>
        {partial && <span>TRÍCH TRANG</span>}
      </div>
    </article>
  );
}
function paginate(data: ReportPrint) {
  const expanded: PrintRow[] = [];
  for (const row of data.rows) {
    const split = row.map((v) => Array.from(v));
    while (split.some((v) => v.length))
      expanded.push(
        split.map((v, i) =>
          v.splice(0, [230, 350, 220][i]).join(""),
        ) as PrintRow,
      );
  }
  return expanded;
}
export type InventoryPrint = {
  form: Mau06;
  document: Uint8Array;
  workbook: () => Promise<Uint8Array>;
};

type PreviewLine = PrintRow | FormBlock;

function Mau06Page({
  form,
  rows,
  no,
  partial,
}: {
  form: Mau06;
  rows: FormBlock[];
  no: number;
  partial: boolean;
}) {
  return (
    <article className="print-sheet mau06-sheet">
      {no > 1 && <div className="sheet-number">{no}</div>}
      {no === 1 && (
        <header className="mau06-title">
          <div className="mau06-number">{form.number}</div>
          <div className="mau06-identity">
            {form.header.map((column, index) => (
              <div key={index}>
                {column.map((text, i) => (
                  <div key={i}>{text}</div>
                ))}
              </div>
            ))}
          </div>
          <h1>{form.title}</h1>
          <h2>{form.subtitle}</h2>
          <div className="mau06-status">{form.status}</div>
        </header>
      )}
      <div className="mau06-body">
        {rows.map((row, n) => {
          if (row.style === "break")
            return <div className="mau06-line" key={n} />;
          if (row.style === "signature")
            return (
              <div className="mau06-line mau06-signature" key={n}>
                <b>{row.cells[0]}</b>
                <span>{row.cells[1]}</span>
              </div>
            );
          if (row.style === "heading")
            return (
              <h3 className="mau06-line" key={n}>
                {row.cells[0]}
              </h3>
            );
          if (row.style === "row" || row.style === "table-head")
            return (
              <div
                className={"mau06-line mau06-grid " + row.style}
                style={{
                  gridTemplateColumns:
                    "repeat(" + row.cells.length + ", minmax(0,1fr))",
                }}
                key={n}
              >
                {row.cells.map((value, i) => (
                  <span key={i}>{value}</span>
                ))}
              </div>
            );
          return (
            <div className="mau06-line mau06-text" key={n}>
              {row.lead && <b>{row.lead}</b>}
              {row.cells[0]}
            </div>
          );
        })}
      </div>
      <div className="print-foot">
        <span>
          {form.status.includes("DỮ LIỆU THỬ") && "DỮ LIỆU THỬ · "}DỰ THẢO ·
          CHƯA PHÊ DUYỆT ĐỂ NỘP
        </span>
        {partial && <span>TRÍCH TRANG</span>}
      </div>
    </article>
  );
}
export function Preview({
  data,
  close,
  configure,
}: {
  data: ReportPrint | InventoryPrint;
  configure?: (meta?: Administration) => void;
  close: () => void;
}) {
  const frame = useRef<HTMLDivElement>(null),
    sample = useRef<HTMLDivElement>(null);
  const [page, go] = useState(0),
    [zoom, scale] = useState(0),
    [fit, setFit] = useState(0.55),
    [pages, set] = useState<PreviewLine[][]>([]),
    [status, note] = useState(""),
    [busy, wait] = useState(false);
  const [scope, setScope] = useState("all");
  const [rangeText, editRange] = useState("");
  const [deviceName, setPrinter] = useState("");
  const [copies, setCopies] = useState("1");
  const [duplex, setDuplex] = useState(false);
  const [printers, listPrinters] = useState<PrinterOption[]>();
  const inventory = "form" in data;
  const [lines] = useState<PreviewLine[]>(() =>
    inventory ? data.form.blocks : paginate(data),
  );
  const printPage = (rows: PreviewLine[], page: number, partial: boolean) =>
    inventory ? (
      <Mau06Page
        form={data.form}
        rows={rows as FormBlock[]}
        no={page}
        partial={partial}
      />
    ) : (
      <Page
        last={pages.length === 0 || page === pages.length}
        data={data}
        rows={rows as PrintRow[]}
        no={page}
        partial={partial}
      />
    );
  const factor = zoom || fit;
  const selectedPages =
    scope === "custom"
      ? selectPrintPages(rangeText, pages.length)
      : scope === "current"
        ? [page]
        : pages.map((_, index) => index);
  const selected = new Set(selectedPages ?? []);
  const lastSelected = selectedPages?.at(-1);
  const copyCount = Number(copies);
  const hasValidCopies =
    Number.isInteger(copyCount) && copyCount >= 1 && copyCount <= 99;
  const canPrint = !busy && pages.length > 0 && selected.size > 0;
  useEffect(() => {
    let active = true;
    window.carbonPrinters?.().then(
      (printers) => {
        if (active) listPrinters(printers);
      },
      () => {
        if (active) listPrinters([]);
      },
    );
    return () => {
      active = false;
    };
  }, []);
  async function print() {
    if (!canPrint || !hasValidCopies) return;
    note("");
    if (!window.carbonPrint) {
      window.print();
      return;
    }
    wait(true);
    try {
      const result = await window.carbonPrint({
        deviceName,
        copies: copyCount,
        duplex,
      });
      note(result === "printed" ? "Đã gửi lệnh in." : "Đã hủy in.");
    } catch {
      note("Không gửi được lệnh in. Kiểm tra máy in hoặc lưu PDF.");
    } finally {
      wait(false);
    }
  }
  useLayoutEffect(() => {
    const frameBox = frame.current!;
    const resize = () =>
      setFit(
        Math.max(
          0.2,
          Math.min(
            (frameBox.clientHeight - 22) / 1122,
            (frameBox.clientWidth - 28) / 794,
            1,
          ),
        ),
      );
    const observer = new ResizeObserver(resize);
    observer.observe(frameBox);
    resize();
    const app = document.querySelector<HTMLElement>(".app");
    const focused = document.activeElement;
    if (app) app.inert = true;
    frameBox.focus();
    let alive = true;
    document.fonts.ready.then(() => {
      if (!alive || !sample.current) return;
      const box = sample.current;
      const body = box.querySelector(inventory ? ".mau06-body" : "tbody")!;
      const available =
        box.querySelector(".print-foot")!.getBoundingClientRect().top -
        body.getBoundingClientRect().top -
        30;
      const later = inventory
        ? available +
          box.querySelector(".mau06-title")!.getBoundingClientRect().height
        : available;
      const result: PreviewLine[][] = [[]];
      let height = 0;
      let tableHeader: { line: FormBlock; height: number } | undefined;
      Array.from(body.children).forEach((node, i, all) => {
        const entry = lines[i];
        const next = lines[i + 1];
        const limit = result.length === 1 ? available : later;
        const measured = node.getBoundingClientRect().height;
        const tableRow =
          inventory && !Array.isArray(entry) && entry.style === "row";
        if (inventory && !Array.isArray(entry) && entry.style === "table-head")
          tableHeader = { line: entry, height: measured };
        else if (!tableRow) tableHeader = undefined;
        const explicitBreak =
          inventory && !Array.isArray(entry) && entry.style === "break";
        const keepWithNext =
          inventory &&
          !Array.isArray(entry) &&
          (entry.style === "heading" ||
            entry.style === "table-head" ||
            (!Array.isArray(next) && next?.style === "signature")) &&
          next &&
          !Array.isArray(next) &&
          next.style !== "break";
        const signature = !next ? box.querySelector(".internal-sign") : null;
        const required =
          measured +
          (signature ? signature.getBoundingClientRect().height + 18 : 0) +
          (keepWithNext ? all[i + 1].getBoundingClientRect().height : 0);
        if (height && (explicitBreak || height + required > limit)) {
          result.push([]);
          height = 0;
          if (tableRow && tableHeader) {
            result.at(-1)!.push(tableHeader.line);
            height = tableHeader.height;
          }
        }
        if (!explicitBreak) {
          result.at(-1)!.push(entry);
          height += measured;
        }
      });
      if (result.length > 1 && result.at(-1)!.length === 0) result.pop();
      set(result);
    });
    return () => {
      alive = false;
      observer.disconnect();
      if (app) app.inert = false;
      if (focused instanceof HTMLElement) focused.focus();
    };
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        close();
      }
      if (e.key === "PageDown" || e.key === "PageUp") {
        e.preventDefault();
        frame.current?.scrollTo(0, 0);
        go((n) =>
          Math.max(
            0,
            Math.min(pages.length - 1, n + (e.key === "PageUp" ? -1 : 1)),
          ),
        );
      }
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [busy, close, pages.length]);
  async function save(kind: Kind) {
    if (busy || !pages.length || (kind === "pdf" && !canPrint)) return;
    wait(true);
    note("");
    try {
      if (kind === "pdf" && !window.carbonExport) {
        window.print();
        return;
      }
      let bytes: Uint8Array | undefined;
      if (kind !== "pdf") {
        if (inventory)
          bytes = kind === "docx" ? data.document : await data.workbook();
        else {
          bytes = kind === "docx" ? word(data) : excel(data);
        }
      }
      const formName = inventory
        ? data.form.title === "KẾ HOẠCH"
          ? "Mau-02-IV-Ke-hoach"
          : data.form.number.startsWith("Mẫu số 02")
            ? "Mau-02-III-Bao-cao"
            : "Mau-06"
        : "Doi-chieu-noi-bo";
      const test = inventory
        ? data.form.status.includes("DỮ LIỆU THỬ")
        : data.test;
      const fileName =
        (test ? "Thu-" : "") +
        formName +
        (inventory ? "-Du-thao" : "") +
        (kind === "pdf" && selected.size < pages.length ? "-Trich-trang" : "");
      if (window.carbonExport) {
        const done = await window.carbonExport(kind, bytes, fileName);
        note(done ? "Đã lưu " + fileNames[kind] : "Đã hủy lưu.");
      } else if (bytes) {
        const href = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
        const a = document.createElement("a");
        a.href = href;
        a.download = fileName + "." + kind;
        a.click();
        setTimeout(() => URL.revokeObjectURL(href), 10000);
      }
    } catch {
      note("Không lưu được tệp. Kiểm tra thư mục và thử lại.");
    } finally {
      wait(false);
    }
  }
  return createPortal(
    <section
      className="print-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Xem trước bản in"
    >
      <div className="preview-titlebar">
        <div>
          <h2>Xem trước bản in</h2>
          <span>
            {inventory ? data.form.number + " · Dự thảo" : data.title}
          </span>
        </div>
        <button type="button" disabled={busy} onClick={close}>
          <X size={15} aria-hidden="true" /> Đóng
        </button>
      </div>
      <div className="preview-workspace">
        <aside className="preview-setup" aria-label="Thiết lập in">
          <div className="preview-print-top">
            <button
              type="button"
              className="primary"
              disabled={!canPrint || !hasValidCopies}
              onClick={() => void print()}
            >
              <Printer size={22} aria-hidden="true" /> In
            </button>
            <label>
              Số bản
              <input
                type="number"
                inputMode="numeric"
                min="1"
                max="99"
                step="1"
                value={copies}
                disabled={!window.carbonPrint || busy}
                onChange={(e) => setCopies(e.target.value)}
              />
            </label>
          </div>
          <div className="preview-options">
            <label>
              Máy in
              <select
                aria-label="Máy in"
                value={deviceName}
                disabled={busy || !printers?.length}
                onChange={(e) => setPrinter(e.target.value)}
              >
                <option value="">
                  {printers?.length
                    ? "Máy in hệ thống"
                    : "Chọn trong hộp thoại in"}
                </option>
                {printers?.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.displayName || p.name}
                    {p.isDefault ? " (mặc định)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Phạm vi trang
              <select
                aria-label="Phạm vi trang"
                value={scope}
                onChange={(e) => setScope(e.target.value)}
                disabled={busy}
              >
                <option value="all">Tất cả các trang</option>
                <option value="current">Trang đang xem</option>
                <option value="custom">Các trang chỉ định</option>
              </select>
            </label>
            {scope === "custom" && (
              <label>
                Trang in
                <input
                  value={rangeText}
                  placeholder="Ví dụ 1, 3-4"
                  aria-invalid={!selectedPages}
                  disabled={busy}
                  onChange={(e) => editRange(e.target.value)}
                />
              </label>
            )}
            {scope === "custom" && rangeText && !selectedPages && (
              <small className="preview-range-error" role="alert">
                Nhập trang hợp lệ từ 1 đến {pages.length}.
              </small>
            )}
            <label className="preview-duplex">
              <input
                type="checkbox"
                checked={duplex}
                disabled={!window.carbonPrint || busy}
                onChange={(e) => setDuplex(e.target.checked)}
              />
              In hai mặt
            </label>
            <div className="preview-paper">
              <span>Khổ giấy</span>
              <b>A4 · Dọc</b>
            </div>
          </div>
          <div className="preview-exports">
            <h3>Xuất tệp</h3>
            <div>
              {(["pdf", "docx", "xlsx"] as const).map((kind) => (
                <button
                  type="button"
                  key={kind}
                  data-format={kind}
                  disabled={
                    busy || !pages.length || (kind === "pdf" && !canPrint)
                  }
                  onClick={() => void save(kind)}
                >
                  {fileNames[kind]}
                </button>
              ))}
            </div>
            <small>
              In và PDF theo phạm vi trang đã chọn. Word và Excel lưu toàn bộ
              nội dung.
            </small>
          </div>
          {!inventory && configure && (
            <details className="admin-options">
              <summary>Thể thức hành chính</summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  configure(
                    Object.fromEntries(
                      new FormData(e.currentTarget),
                    ) as Administration,
                  );
                }}
              >
                <label>
                  Số và ký hiệu
                  <input
                    name="number"
                    maxLength={35}
                    defaultValue={data.administration?.number}
                    required
                  />
                </label>
                <label>
                  Địa danh
                  <input
                    name="place"
                    maxLength={45}
                    defaultValue={data.administration?.place}
                    required
                  />
                </label>
                <label>
                  Ngày văn bản
                  <input
                    name="date"
                    type="date"
                    defaultValue={data.administration?.date}
                    required
                  />
                </label>
                <label>
                  Chức vụ
                  <input
                    name="role"
                    maxLength={60}
                    defaultValue={data.administration?.role}
                    required
                  />
                </label>
                <label>
                  Người ký
                  <input
                    name="signer"
                    maxLength={80}
                    defaultValue={data.administration?.signer}
                    required
                  />
                </label>
                <label>
                  Nơi nhận
                  <input
                    name="recipients"
                    maxLength={120}
                    defaultValue={data.administration?.recipients}
                    required
                  />
                </label>
                <button disabled={busy}>Áp dụng cho dự thảo</button>
                {data.administration && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => configure()}
                  >
                    Về bảng đối chiếu
                  </button>
                )}
                <small>
                  PDF và Word có phần ký. Excel là bảng số liệu kèm theo.
                </small>
              </form>
            </details>
          )}
        </aside>
        <div className="print-stage" tabIndex={-1} ref={frame}>
          {!pages.length && (
            <div ref={sample} className="print-sample">
              {printPage(lines, 1, false)}
            </div>
          )}
          <div className="print-scale" style={{ zoom: factor }}>
            {pages.map((rows, n) => (
              <div
                key={n}
                className={[
                  n === page ? "print-current" : "print-other",
                  !selected.has(n)
                    ? "print-omit"
                    : n !== lastSelected
                      ? "print-page-break"
                      : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                {printPage(rows, n + 1, selected.size < pages.length)}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="preview-footer">
        <span className="preview-feedback" role="status">
          {busy
            ? "Đang xử lý…"
            : status ||
              (pages.length
                ? selected.size + " / " + pages.length + " trang được chọn"
                : "Đang dựng trang…")}
        </span>
        <Pager
          range={pagination(pages.length, 1, page)}
          go={(n) => {
            go(n);
            frame.current?.scrollTo(0, 0);
          }}
        />
        <div className="preview-zoom">
          <button type="button" title="Vừa trang" onClick={() => scale(0)}>
            Vừa trang
          </button>
          <button
            type="button"
            aria-label="Thu nhỏ"
            title="Thu nhỏ"
            disabled={factor <= 0.25}
            onClick={() => scale(Math.max(0.25, factor - 0.1))}
          >
            <ZoomOut size={16} />
          </button>
          <input
            type="range"
            min={25}
            max={200}
            step={1}
            aria-label="Mức thu phóng"
            value={Math.round(factor * 100)}
            onChange={(e) => scale(Number(e.target.value) / 100)}
          />
          <button
            type="button"
            aria-label="Phóng to"
            title="Phóng to"
            disabled={factor >= 2}
            onClick={() => scale(Math.min(2, factor + 0.1))}
          >
            <ZoomIn size={16} />
          </button>
          <output aria-label="Tỷ lệ xem">{Math.round(factor * 100)}%</output>
        </div>
      </div>
    </section>,
    document.body,
  );
}
export function PrintButton({
  build,
  label = "Xem trước & xuất",
}: {
  build: () => ReportPrint;
  label?: string;
}) {
  const [doc, show] = useState<ReportPrint>();
  return (
    <>
      <button
        type="button"
        className="print-open"
        onClick={() => show(build())}
      >
        <Printer size={15} />
        {label}
      </button>
      {doc && (
        <Preview
          key={JSON.stringify(doc.administration)}
          data={doc}
          configure={(administration) => show({ ...doc, administration })}
          close={() => show(undefined)}
        />
      )}
    </>
  );
}

export function InventoryPrintButton({
  load,
}: {
  load: () => Promise<InventoryPrint>;
}) {
  const [doc, show] = useState<InventoryPrint>();
  const [busy, wait] = useState(false);
  const [error, note] = useState("");
  return (
    <>
      <button
        type="button"
        className="primary"
        disabled={busy}
        onClick={async () => {
          wait(true);
          note("");
          try {
            show(await load());
          } catch (e) {
            note(
              e instanceof Error
                ? e.message
                : "Không mở được dự thảo Mẫu số 06.",
            );
          } finally {
            wait(false);
          }
        }}
      >
        <Printer size={15} />
        {busy ? "Đang chuẩn bị Mẫu số 06…" : "Xem trước dự thảo Mẫu số 06"}
      </button>
      {error && (
        <small role="alert" className="error">
          {error}
        </small>
      )}
      {doc && <Preview data={doc} close={() => show(undefined)} />}
    </>
  );
}
