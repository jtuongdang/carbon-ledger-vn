import { useState, useLayoutEffect, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Printer, ZoomIn, ZoomOut, X } from "lucide-react";
import { Pager, pagination } from "./Paging";
import type { PrintRow, ReportPrint } from "./printOffice";
import "./print.css";

type Kind = "pdf" | "docx" | "xlsx";
declare global {
  interface Window {
    carbonExport?: (kind: Kind, bytes?: Uint8Array) => Promise<boolean>;
  }
}
const fileNames = { pdf: "PDF", docx: "Word", xlsx: "Excel" };
function Page({
  data: d,
  rows,
  no,
  total,
}: {
  data: ReportPrint;
  rows: PrintRow[];
  no: number;
  total: number;
}) {
  return (
    <article className="print-sheet">
      <div className="print-brand">
        <b>CarbonLedger VN</b>
        <span>ĐỐI CHIẾU NỘI BỘ</span>
      </div>
      <h1>{d.title}</h1>
      <b>{d.company}</b>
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
      <div className="print-foot">
        <span>CarbonLedger VN · {d.title}</span>
        <span>
          Trang {no} / {total}
        </span>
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
          v.splice(0, [330, 520, 320][i]).join(""),
        ) as PrintRow,
      );
  }
  return expanded;
}
function Preview({ data, close }: { data: ReportPrint; close: () => void }) {
  const frame = useRef<HTMLDivElement>(null),
    sample = useRef<HTMLDivElement>(null);
  const [page, go] = useState(0),
    [zoom, scale] = useState(0),
    [fit, setFit] = useState(0.55),
    [pages, set] = useState<PrintRow[][]>([]),
    [status, note] = useState(""),
    [busy, wait] = useState(false);
  const [lines] = useState(() => paginate(data));
  const factor = zoom || fit;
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
      const available =
        box.querySelector(".print-foot")!.getBoundingClientRect().top -
        box.querySelector("thead")!.getBoundingClientRect().bottom -
        12;
      const result: PrintRow[][] = [[]];
      let h = 0;
      box.querySelectorAll("tbody tr").forEach((row, i) => {
        const height = row.getBoundingClientRect().height;
        if (h && h + height > available) {
          result.push([]);
          h = 0;
        }
        result[result.length - 1].push(lines[i]);
        h += height;
      });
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
    if (busy) return;
    wait(true);
    note("");
    try {
      if (kind === "pdf" && !window.carbonExport) {
        window.print();
        return;
      }
      const office = kind === "pdf" ? undefined : await import("./printOffice");
      const bytes =
        kind === "docx"
          ? office!.word(data)
          : kind === "xlsx"
            ? office!.excel(data)
            : undefined;
      if (window.carbonExport) {
        const done = await window.carbonExport(kind, bytes);
        note(done ? "Đã lưu " + fileNames[kind] : "Đã hủy lưu.");
      } else if (bytes) {
        const href = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
        const a = document.createElement("a");
        a.href = href;
        a.download = "CarbonLedger-VN." + kind;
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
      <div className="print-buttons">
        <strong>Xem trước bản in</strong>
        <span>A4 · {data.rows.length} dòng</span>
        <button
          title="Thu nhỏ"
          aria-label="Thu nhỏ"
          disabled={factor <= 0.25}
          onClick={() => scale(Math.max(0.25, factor - 0.15))}
        >
          <ZoomOut size={16} />
        </button>
        <button title="Vừa trang" onClick={() => scale(0)}>
          {Math.round(factor * 100)}% · Vừa trang
        </button>
        <button
          title="Phóng to"
          aria-label="Phóng to"
          disabled={factor >= 2}
          onClick={() => scale(Math.min(2, factor + 0.15))}
        >
          <ZoomIn size={16} />
        </button>
        <span className="print-spacer" />
        {(["pdf", "docx", "xlsx"] as const).map((k) => (
          <button
            key={k}
            data-format={k}
            disabled={busy || !pages.length}
            onClick={() => save(k)}
          >
            {fileNames[k]}
          </button>
        ))}
        <button
          className="primary"
          disabled={busy || !pages.length}
          onClick={() => window.print()}
        >
          <Printer size={16} />
          In
        </button>
        <button disabled={busy} onClick={close}>
          <X size={15} />
          Đóng
        </button>
      </div>
      <div className="print-stage" tabIndex={-1} ref={frame}>
        {!pages.length && (
          <div ref={sample} className="print-sample">
            <Page data={data} rows={lines} no={1} total={1} />
          </div>
        )}
        <div className="print-scale" style={{ zoom: factor }}>
          {pages.map((rows, n) => (
            <div
              key={n}
              className={n === page ? "print-current" : "print-other"}
            >
              <Page data={data} rows={rows} no={n + 1} total={pages.length} />
            </div>
          ))}
        </div>
      </div>
      <Pager
        range={pagination(pages.length, 1, page)}
        go={(n) => {
          go(n);
          frame.current?.scrollTo(0, 0);
        }}
      >
        <span role="status">
          {busy ? "Đang xuất…" : status || "In và xuất toàn bộ báo cáo"}
        </span>
      </Pager>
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
      {doc && <Preview data={doc} close={() => show(undefined)} />}
    </>
  );
}
