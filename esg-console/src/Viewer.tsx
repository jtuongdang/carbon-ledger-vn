import { useEffect, useState, useRef } from "react";
import type { Row } from "read-excel-file";
import { Minus, Plus, RotateCw, Download } from "lucide-react";
type Locator = {
  type: string;
  page?: number;
  bounding_box?: number[];
  xpath?: string;
  sheet?: string;
  cell?: string;
  rotation?: number;
};
function column(i: number): string {
  return (
    (i >= 26 ? column(Math.floor(i / 26) - 1) : "") +
    String.fromCharCode(65 + (i % 26))
  );
}
export function Viewer({
  url,
  locator,
  focus,
}: {
  url: string;
  locator: Locator;
  focus?: () => void;
}) {
  const [src, setSrc] = useState(""),
    [xml, text] = useState(""),
    [zoom, scale] = useState(1),
    [angle, rotate] = useState(0);
  const mark = useRef<HTMLButtonElement>(null);
  const type = locator.type;
  const [sheet, setSheet] = useState<Row[]>([]);
  const selectedCell = useRef<HTMLTableCellElement>(null);
  useEffect(() => {
    selectedCell.current?.scrollIntoView({ block: "center", inline: "center" });
  }, [sheet, locator.cell]);
  useEffect(() => {
    let active = true,
      object = "";
    async function load() {
      const res = await fetch("/api" + url);
      if (!res.ok) throw Error("Không thể mở chứng từ");
      if (type === "XLSX") {
        const read = (await import("read-excel-file")).default;
        const rows = await read(await res.arrayBuffer(), {
          sheet: locator.sheet,
          trim: false,
        });
        if (active) setSheet(rows);
        return;
      }
      if (type === "XML") {
        const content = await res.text();
        if (active) text(content.replace(/></g, ">\n<"));
        return;
      }
      if (type === "PDF") {
        const pdf = await import("pdfjs-dist");
        pdf.GlobalWorkerOptions.workerSrc = (
          await import("pdfjs-dist/build/pdf.worker.min.mjs?url")
        ).default;
        const loading = pdf.getDocument({ data: await res.arrayBuffer() });
        try {
          const doc = await loading.promise;
          const p = await doc.getPage(locator.page || 1),
            canvas = document.createElement("canvas");
          const viewport = p.getViewport({ scale: 1.7, rotation: 0 });
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          await p.render({ canvas, viewport }).promise;
          if (active) setSrc(canvas.toDataURL());
        } finally {
          await loading.destroy();
        }
      } else if (type === "IMAGE") {
        object = URL.createObjectURL(await res.blob());
        if (active) setSrc(object);
      }
    }
    load().catch((e) => {
      if (active) text(e.message);
    });
    return () => {
      active = false;
      URL.revokeObjectURL(object);
    };
  }, [url, locator.sheet]);
  const box = locator.bounding_box;
  const fit = () => {
    scale(1.7);
    setTimeout(
      () => mark.current?.scrollIntoView({ block: "center", inline: "center" }),
      50,
    );
  };
  useEffect(() => {
    function press(e: KeyboardEvent) {
      if (e.key === "f" && document.activeElement === document.body) fit();
    }
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);
  let xmlLine = 0;
  const sourceLine = Number(locator.xpath?.match(/HHDVu\[(\d+)\]/)?.[1]);
  return (
    <div className="viewer">
      <div className="bar">
        <b>
          {type} {locator.page ? "· Trang " + locator.page : ""}
        </b>
        {box && (
          <>
            <button onClick={() => scale(Math.max(0.5, zoom - 0.25))}>
              <Minus size={14} />
            </button>
            <button onClick={fit}>{Math.round(zoom * 100)}%</button>
            <button onClick={() => scale(Math.min(4, zoom + 0.25))}>
              <Plus size={14} />
            </button>
            <button onClick={() => rotate(angle + 90)}>
              <RotateCw size={14} />
            </button>
          </>
        )}
        <a href={"/api" + url} download title="Tải bản gốc">
          <Download size={16} />
        </a>
      </div>
      <div className="paper">
        {xml && (
          <pre>
            {xml.split("\n").map((line, i) => {
              if (/<(?:[\w.-]+:)?HHDVu(?:\s|>)/.test(line)) xmlLine++;
              return xmlLine === sourceLine &&
                /<(?:[\w.-]+:)?SLuong(?:\s|>)/.test(line) ? (
                <mark key={i} onClick={focus}>
                  {line + "\n"}
                </mark>
              ) : (
                line + "\n"
              );
            })}
          </pre>
        )}
        {locator.xpath && <code>{locator.xpath}</code>}
        {locator.cell && (
          <h3>
            {locator.sheet} · {locator.cell}
          </h3>
        )}
        {sheet.length > 0 && (
          <table className="workbook" aria-label="Bảng tính gốc">
            <thead>
              <tr>
                <th></th>
                {sheet[0].map((_, i) => (
                  <th key={i}>{column(i)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sheet.map((cells, rowIndex) => (
                <tr key={rowIndex}>
                  <th>{rowIndex + 1}</th>
                  {cells.map((v, index) => {
                    const address = column(index) + (rowIndex + 1);
                    const selected = locator.cell === address;
                    return (
                      <td
                        key={index}
                        className={selected ? "source-cell" : ""}
                        ref={selected ? selectedCell : null}
                        onClick={selected ? focus : undefined}
                        title={address}
                      >
                        {v instanceof Date
                          ? v.toISOString().slice(0, 10)
                          : String(v ?? "")}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {src && (
          <div
            className="sheet"
            style={{
              width: zoom * 100 + "%",
              transform: "rotate(" + angle + "deg)",
            }}
          >
            <img src={src} />
            {box && (
              <button
                aria-label="Vùng số lượng"
                className="bbox"
                ref={mark}
                onClick={focus}
                style={{
                  left: box[0] * 100 + "%",
                  top: box[1] * 100 + "%",
                  width: (box[2] - box[0]) * 100 + "%",
                  height: (box[3] - box[1]) * 100 + "%",
                }}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
