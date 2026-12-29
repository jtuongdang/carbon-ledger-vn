import { useRef, useState } from "react";
import { Plus, Trash2, Factory } from "lucide-react";
import { request } from "./api";
import type { Data } from "./Ledger";
export type Product = {
  code: string;
  cn: string;
  route: string;
  output: number;
  ratio: number;
  precursor_mass: number;
  precursor_see: number;
};
type Draft = Record<keyof Product, string>;
const blank = (): Draft => ({
  code: "",
  cn: "",
  route: "",
  output: "",
  ratio: "",
  precursor_mass: "0",
  precursor_see: "0",
});
const columns: [keyof Product, string][] = [
  ["code", "Mã sản phẩm"],
  ["cn", "CN 8 số"],
  ["route", "Tuyến công nghệ"],
  ["output", "Sản lượng (t)"],
  ["ratio", "Tỷ lệ (%)"],
  ["precursor_mass", "Tiền chất (t)"],
  ["precursor_see", "SEE (tCO₂e/t)"],
];
export function Products({
  items,
  path,
  apply,
}: {
  items: Product[];
  path: string;
  apply: (items: Product[], data: Data) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [rows, change] = useState<Draft[]>([]),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  const units = (v: string) => Math.round(Number(v) * 10000);
  const total = rows.reduce((sum, r) => sum + units(r.ratio), 0);
  return (
    <>
      <button
        onClick={() => {
          change(
            items.length
              ? items.map((p) => ({
                  code: p.code,
                  cn: p.cn,
                  route: p.route,
                  output: String(p.output),
                  ratio: String(Math.round(p.ratio * 1000000) / 10000),
                  precursor_mass: String(p.precursor_mass),
                  precursor_see: String(p.precursor_see),
                }))
              : [{ ...blank(), ratio: "100" }],
          );
          warn("");
          dialog.current?.showModal();
        }}
      >
        <Factory size={15} />
        Phân bổ sản phẩm ({items.length})
      </button>
      <dialog
        ref={dialog}
        className="wide"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (total !== 1000000) return warn("Tổng tỷ lệ phải bằng 100%.");
            const products = rows.map((r) => ({
              code: r.code.trim(),
              cn: r.cn,
              route: r.route.trim(),
              output: Number(r.output),
              ratio: units(r.ratio) / 1000000,
              precursor_mass: Number(r.precursor_mass),
              precursor_see: Number(r.precursor_see),
            }));
            if (
              new Set(products.map((p) => p.code.toUpperCase())).size !==
              products.length
            )
              return warn("Mã sản phẩm bị trùng.");
            wait(true);
            try {
              const result = await request(path + "/preflight", { products });
              if (result.run) return warn("Kỳ đã khóa. Hãy đóng và làm mới.");
              apply(products, result);
              dialog.current?.close();
            } catch {
              warn("Không thể áp dụng. Kiểm tra dữ liệu và kết nối.");
            } finally {
              wait(false);
            }
          }}
        >
          <h3>Phân bổ phát thải trực tiếp · Bảng trao đổi CBAM thử nghiệm</h3>
          <p>
            Nhập tỷ lệ cho từng sản phẩm. Tiền chất được cộng riêng khi tính
            cường độ.
          </p>
          <div className="panel">
            <table>
              <thead>
                <tr>
                  {columns.map(([k, n]) => (
                    <th key={k}>{n}</th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    {columns.map(([k, n]) => {
                      const numeric = !["code", "cn", "route"].includes(k);
                      return (
                        <td key={k}>
                          <input
                            required
                            aria-label={n + " " + (i + 1)}
                            value={r[k]}
                            type={numeric ? "number" : "text"}
                            min={
                              k === "ratio"
                                ? 0.0001
                                : k === "output"
                                  ? 0.000001
                                  : 0
                            }
                            step={k === "ratio" ? 0.0001 : "any"}
                            max={k === "ratio" ? 100 : undefined}
                            pattern={k === "cn" ? "[0-9]{8}" : undefined}
                            onChange={(e) => {
                              change(
                                rows.map((x, j) =>
                                  j === i ? { ...x, [k]: e.target.value } : x,
                                ),
                              );
                              warn("");
                            }}
                          />
                        </td>
                      );
                    })}
                    <td>
                      <button
                        type="button"
                        aria-label={"Xóa dòng " + (i + 1)}
                        disabled={rows.length === 1 || busy}
                        onClick={() => change(rows.filter((_, j) => i !== j))}
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="bar">
            <button
              type="button"
              disabled={busy}
              onClick={() => change([...rows, blank()])}
            >
              <Plus size={14} />
              Thêm dòng
            </button>
            <b className={total === 1000000 ? "ok" : "error"}>
              Tổng {total / 10000}%
            </b>
            <button
              type="button"
              style={{ marginLeft: "auto" }}
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              Hủy
            </button>
            <button disabled={busy} className="primary">
              Áp dụng
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
