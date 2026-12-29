import { useState, useRef, type ReactNode } from "react";
import { Pager, pagination, useCapacity } from "./Paging";
import {
  options,
  units,
  kinds,
  type Line,
  type Summary,
} from "./supplementData";

type RecordRow = {
  cells: string[];
  item?: Line;
  tools?: ReactNode;
  extra?: string;
};
export function Sheet({
  columns,
  rows,
  offset,
  go,
  empty = "Không có dữ liệu phù hợp.",
  widths = [],
  numeric = [],
}: {
  columns: string[];
  rows: RecordRow[];
  offset: number;
  go: (offset: number) => void;
  empty?: string;
  widths?: number[];
  numeric?: number[];
}) {
  const { size, measure } = useCapacity();
  const range = pagination(rows.length, size, offset);
  const dialog = useRef<HTMLDialogElement>(null);
  const [detail, inspect] = useState<RecordRow>();
  const i = detail?.item;
  return (
    <>
      <div className="ext-table" ref={measure}>
        <table>
          <colgroup>
            {columns.map((k, n) => (
              <col
                key={k}
                style={{ width: widths[n] ? widths[n] + "%" : undefined }}
              />
            ))}
          </colgroup>
          <thead>
            <tr>
              {columns.map((c, n) => (
                <th key={c} className={numeric.includes(n) ? "num" : ""}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(range.start, range.end).map((row, no) => (
              <tr key={no}>
                {columns.map((k, n) => {
                  const val = row.cells[n];
                  return (
                    <td
                      key={k}
                      className={numeric.includes(n) ? "num" : ""}
                      title={val}
                    >
                      {n === 0 ? (
                        <button
                          className="ext-detail"
                          type="button"
                          onClick={() => {
                            inspect(row);
                            dialog.current?.showModal();
                          }}
                          title={"Xem chi tiết · " + val}
                        >
                          {val}
                        </button>
                      ) : (
                        (val ?? row.tools)
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="ext-empty">{empty}</p>}
      </div>
      <Pager range={range} go={go}>
        <span className="page-help">Bấm cột đầu để xem chi tiết</span>
      </Pager>
      <dialog
        ref={dialog}
        className="ext-info"
        onClose={() => inspect(undefined)}
      >
        <div className="ext-actions">
          <h3>Chi tiết · {detail?.cells[0]}</h3>
          <button type="button" onClick={() => dialog.current?.close()}>
            Đóng
          </button>
        </div>
        <dl>
          {(i
            ? [
                ["Ngày ghi nhận", i.date],
                ["Chứng từ", i.reference],
                ["Nghiệp vụ", kinds[i.kind] + " · " + options[i.kind][i.code]],
                ["Nội dung", i.name],
                ["Số lượng", i.quantity + " " + i.unit],
                [
                  "Hệ số",
                  i.factor ? i.factor + " kg " + i.gas + " · GWP " + i.gwp : "",
                ],
                ["Thu hồi CH₄", i.captured !== "0" ? i.captured + " kg" : ""],
                ["Căn cứ", i.basis],
                ["Mã lô / sản phẩm", i.product],
                ["Ghi chú", i.note],
                ...(detail?.extra ? [["Kết quả", detail.extra]] : []),
              ]
            : (detail?.cells.map((value, n) => [columns[n], value]) ?? [])
          )
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
        </dl>
      </dialog>
    </>
  );
}

export function SummaryView({
  data,
  core,
  downloads,
  preview,
}: {
  data: Summary;
  core: string;
  downloads: ReactNode;
  preview: boolean;
}) {
  const [tab, pick] = useState("lines"),
    [offset, go] = useState(0),
    [query, search] = useState("");
  const sections: Record<
    string,
    {
      label: string;
      columns: string[];
      widths?: number[];
      numeric?: number[];
      rows: RecordRow[];
      note?: string;
    }
  > = {
    lines: {
      label: "Đối chiếu",
      columns: ["Chứng từ", "Nghiệp vụ", "Diễn giải", "tCO₂e", "Số dư"],
      widths: [16, 26, 28, 16, 14],
      numeric: [3, 4],
      rows: data.rows.map(({ item, tonnes, balance }) => ({
        item,
        cells: [
          item.reference,
          options[item.kind][item.code],
          item.name,
          tonnes || "—",
          balance || "—",
        ],
        extra:
          (tonnes ? tonnes + " tCO₂e" : "") +
          (balance ? "Số dư " + balance + " tCO₂e" : ""),
      })),
    },
    scope: {
      label: "Scope 3",
      columns: ["Nhóm phát thải", "tCO₂e"],
      numeric: [1],
      rows: Object.entries(data.scope3).map(([key, v]) => ({
        cells: [options.S3[key], v],
      })),
    },
    esg: {
      label: "ESG",
      columns: ["Chỉ tiêu", "Giá trị"],
      numeric: [1],
      rows: Object.entries(data.metrics).map(([key, v]) => ({
        cells: [options.ESG[key], v + " " + (units[key] ?? "%")],
      })),
    },
    lots: {
      label: "Số dư",
      columns: ["Mã lô", "Loại", "Số dư (tCO₂e)"],
      numeric: [2],
      rows: Object.entries(data.balances).map(([key, v]) => ({
        cells: [key.slice(key.indexOf("/") + 1), kinds[key.split("/")[0]], v],
      })),
    },
    products: {
      label: "Vòng đời",
      columns: [
        "Sản phẩm",
        "Sản lượng",
        "Tổng tCO₂e",
        "Cường độ",
        "Giai đoạn thiếu",
      ],
      numeric: [1, 2, 3],
      rows: data.products.map((p) => ({
        cells: [
          p.code,
          p.output + " " + p.unit,
          p.total,
          p.intensity + " tCO₂e/" + p.unit,
          p.missing.map((k) => options.LCA[k]).join(", ") || "—",
        ],
      })),
    },
    cbam: {
      label: "CBAM",
      columns: [
        "Mã hàng",
        "Mã CN",
        "Sản xuất (t)",
        "Nhập (t)",
        "SEE trực tiếp",
        "SEE gián tiếp",
      ],
      numeric: [2, 3, 4, 5],
      rows: data.goods.map((g) => ({
        cells: [
          g.code,
          g.cn,
          g.tonnes,
          g.imported,
          g.directPerTonne,
          g.indirectPerTonne,
        ],
      })),
      note: "SEE tính bằng tCO₂e/t. Trực tiếp gồm tiền chất. Cần kiểm tra phạm vi và công nghệ. Mẫu Excel chỉ điền tên, cơ sở và mã hàng, chưa phải tờ khai.",
    },
    warning: {
      label: "Cảnh báo",
      columns: ["Nội dung cần kiểm tra"],
      rows: data.warnings.map((w) => ({ cells: [w] })),
    },
  };
  const active = sections[tab]?.rows.length ? tab : "lines";
  const section = sections[active];
  const filtered = query
    ? section.rows.filter((r) =>
        r.cells
          .join(" ")
          .toLocaleLowerCase("vi")
          .includes(query.trim().toLocaleLowerCase("vi")),
      )
    : section.rows;
  return (
    <>
      <div className="ext-metrics">
        {Object.entries({
          "Gốc đã khóa": core || "Chưa khóa",
          "Trực tiếp bổ sung": data.direct,
          "Scope 3 bổ sung": data.valueChain,
          "Tổng tham khảo": data.combined ?? "Chưa khóa",
        }).map(([key, v]) => (
          <div key={key}>
            {key} <small>tCO₂e</small>
            <strong title={v}>{v}</strong>
          </div>
        ))}
      </div>
      <div className="ext-actions ext-groups">
        {Object.entries(sections)
          .filter(([key, s]) => key === "lines" || s.rows.length > 0)
          .map(([key, s]) => (
            <button
              key={key}
              className={key === "warning" ? "ext-caution" : ""}
              aria-pressed={active === key}
              onClick={() => {
                pick(key);
                go(0);
                search("");
              }}
            >
              {s.label} <span>{s.rows.length}</span>
            </button>
          ))}
      </div>
      <div className="ext-actions ext-report-tools">
        <input
          aria-label="Tìm trong báo cáo"
          placeholder="Tìm trong nhóm đang xem…"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            go(0);
          }}
        />
        <small>
          {preview
            ? "Tính thử · Tệp xuất theo bản đã lưu."
            : "Tổng tham khảo chỉ cộng phần trực tiếp và Scope 3 vào sổ gốc."}
        </small>
        {downloads}
      </div>
      {section.note && <small>{section.note}</small>}
      <Sheet
        key={active}
        columns={section.columns}
        rows={filtered}
        widths={section.widths}
        numeric={section.numeric}
        offset={offset}
        go={go}
      />
    </>
  );
}
