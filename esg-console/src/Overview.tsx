import { PrintButton } from "./PrintPreview";
import { Pager, pagination, useCapacity } from "./Paging";
import { useEffect, useState } from "react";
import {
  Building2,
  ClipboardCheck,
  Files,
  FolderOpen,
  Table2,
  FileCheck2,
} from "lucide-react";
import { request, type Context } from "./api";
import { Trends } from "./Trends";
import { sourceName } from "./Business";
type Row = {
  category: string;
  records: number;
  waiting: number;
  rejected: number;
  spans: string[];
};
type Summary = {
  info: {
    expected: string[];
    totals: Record<string, string> | null;
    total: string | null;
    documents: number;
    exports: number;
  };
  rows: Row[];
};
// The server sends the sealed decimal text. Formatting the string keeps every digit;
// the screen never adds or converts these figures itself.
const tonnes = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 9 });
const amount = (text: string) => tonnes.format(text as unknown as number);
function lineLabel(key: string) {
  const [, source, gas] = key.split(".");
  if (!sourceName[source]) return key;
  const gases: Record<string, string> = {
    CO2: "CO₂",
    CH4: "CH₄",
    N2O: "N₂O",
    CO2e: "CO₂e",
  };
  return sourceName[source] + (gas ? " · " + (gases[gas] || gas) : "");
}
export function Overview({
  site,
  client,
  base,
  open,
  notify,
}: Context & { open: (i: number) => void }) {
  const [data, set] = useState<Summary>(),
    [error, fail] = useState(false);
  useEffect(() => {
    let live = true;
    request(base + "/periods/" + site.period + "/overview")
      .then((r) => {
        if (live) set(r);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [base, site.period, site.run]);
  const year = Number(site.start.slice(0, 4));
  const sources = Array.from(
    new Set([
      ...(data?.info.expected || []),
      ...(data?.rows.map((x) => x.category) || []),
    ]),
  );
  const sum = (key: "records" | "waiting" | "rejected") =>
    data?.rows.reduce((n, r) => n + r[key], 0) ?? 0;
  const totals = Object.entries(data?.info.totals || {}).filter(([k]) =>
    /^S[123]\./.test(k),
  );
  const [pos, move] = useState(0);
  const [monthPos, moveMonth] = useState(0);
  const { measure, size } = useCapacity(29, 0);
  const { measure: measureMonths, size: monthRows } = useCapacity(32, 32);
  const r = pagination(totals.length, size, pos);
  const months = pagination(sources.length, monthRows, monthPos);
  useEffect(() => {
    move(0);
    moveMonth(0);
  }, [site.period]);
  const metrics = [
    { icon: Files, name: "Chứng từ toàn cơ sở", n: data?.info.documents, i: 1 },
    { icon: Table2, name: "Hoạt động trong kỳ", n: sum("records"), i: 2 },
    { icon: ClipboardCheck, name: "Chờ phê duyệt", n: sum("waiting"), i: 1 },
    { icon: FolderOpen, name: "Tệp báo cáo", n: data?.info.exports, i: 3 },
  ];
  return (
    <div className="home overview">
      <div className="ov-head">
        <div>
          <b>{client.name}</b>
          <h1>
            <Building2 size={21} /> {site.name} · Năm {year}
          </h1>
        </div>
        <span className={site.run ? "tag" : "tag warn"}>
          {site.run ? "Đã khóa" : "Đang lập"}
        </span>
        <Trends base={base} site={site} client={client} />
        {data && (
          <PrintButton
            label="In tổng quan"
            build={() => ({
              title: "Tổng quan kiểm kê",
              company: client.name,
              test: !client.business,
              site: site.name + " · " + year,
              status: site.run
                ? "Đã khóa · Tổng " + (data.info.total ?? "—") + " tCO₂e"
                : "Đang lập · Dữ liệu tạm tính",
              head: ["Nhóm", "Chỉ tiêu", "Giá trị"],
              rows: [
                ...metrics.map(
                  (m) =>
                    ["Tổng quan", m.name, String(m.n ?? 0)] as [
                      string,
                      string,
                      string,
                    ],
                ),
                ...totals.map(
                  ([k, v]) =>
                    ["Phát thải", lineLabel(k), v + " tCO₂e"] as [
                      string,
                      string,
                      string,
                    ],
                ),
                ...data.rows.map(
                  (row) =>
                    [
                      sourceName[row.category] || row.category,
                      "Dòng chờ duyệt / trả lại",
                      row.waiting + " / " + row.rejected,
                    ] as [string, string, string],
                ),
              ],
            })}
          />
        )}
        <button className="primary" onClick={() => open(site.run ? 3 : 1)}>
          {site.run ? "Xem báo cáo đã khóa" : "Mở hàng chờ xác minh"}
        </button>
      </div>
      {error ? (
        <p role="alert">Không tải được số liệu. Nhấn F5 để thử lại.</p>
      ) : !data ? (
        <p>Đang tải tổng quan…</p>
      ) : (
        <>
          <section className="ov-stats">
            {metrics.map(({ icon: Icon, name, n, i }) => (
              <button onClick={() => open(i)} key={name}>
                <Icon size={20} />
                {name}
                <strong>{n?.toLocaleString("vi-VN")}</strong>
              </button>
            ))}
          </section>
          <section className="ov-body">
            <article className="ov-months">
              <div className="ov-title">
                Theo dõi dữ liệu theo tháng
                {months.pages > 1 && (
                  <Pager compact range={months} go={moveMonth} />
                )}
              </div>
              <div ref={measureMonths} className="ov-month-body">
                <table>
                  <thead>
                    <tr>
                      <th>Nguồn phát thải</th>
                      {Array.from({ length: 12 }, (_, i) => (
                        <th key={i}>{i + 1}</th>
                      ))}
                      <th>Đã nhập</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sources.map((code, n) => {
                      const item = data.rows.find((r) => r.category === code);
                      let hits = 0;
                      return (
                        <tr
                          key={code}
                          className={
                            n < months.start || n >= months.end
                              ? "ov-other"
                              : ""
                          }
                        >
                          <td>{sourceName[code] || code}</td>
                          {Array.from({ length: 12 }, (_, i) => {
                            const a =
                                year +
                                "-" +
                                String(i + 1).padStart(2, "0") +
                                "-01",
                              b =
                                i === 11
                                  ? year + 1 + "-01-01"
                                  : year +
                                    "-" +
                                    String(i + 2).padStart(2, "0") +
                                    "-01";
                            const hit = item?.spans.some(
                              (r) => r.slice(1, 11) < b && r.slice(12, 22) > a,
                            );
                            if (hit) hits++;
                            return (
                              <td key={i}>
                                <span
                                  title={"Tháng " + (i + 1)}
                                  className={hit ? "done" : "miss"}
                                >
                                  {hit ? "✓" : "–"}
                                </span>
                              </td>
                            );
                          })}
                          <td>{hits}/12</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <small>
                ✓ Có hoạt động trong tháng, kể cả dòng chưa duyệt. Dấu – cho
                biết chưa có dữ liệu.
              </small>
            </article>
            <article>
              <div className="ov-title">Việc cần kiểm tra</div>
              <button onClick={() => open(1)}>
                Dòng trả lại <b>{sum("rejected")}</b>
              </button>
              <button onClick={() => open(1)}>
                Dòng chờ duyệt <b>{sum("waiting")}</b>
              </button>
              <button onClick={() => open(3)}>
                <FileCheck2 size={16} />{" "}
                {site.run ? "Đối chiếu kỳ đã khóa" : "Kiểm tra trước khi khóa"}
              </button>
              {site.profile.gridYear && site.profile.gridYear !== year && (
                <p className="warn">
                  Đang dùng hệ số điện năm {site.profile.gridYear}
                </p>
              )}
            </article>
          </section>
          <article className="ov-results">
            <div className="ov-title sum-title">
              <span>Phát thải đã khóa · tCO₂e</span>
              {r.pages > 1 && <Pager compact range={r} go={move} />}
              {data.info.total !== null && (
                <strong>
                  <span>Tổng cộng</span>
                  <span>{amount(data.info.total)} tCO₂e</span>
                </strong>
              )}
            </div>
            <div className="ov-chart-body" ref={measure}>
              {totals.length ? (
                totals.map(([key, v], n) => (
                  <div
                    className={
                      "ov-chart" +
                      (n < r.start || n >= r.end ? " ov-other" : "")
                    }
                    key={key}
                  >
                    <span title={key}>{lineLabel(key)}</span>
                    <meter
                      aria-label={lineLabel(key)}
                      data-scope={key.slice(0, 2)}
                      min={0}
                      max={Math.max(
                        ...totals.map((x) => Number(x[1])),
                        0.000001,
                      )}
                      value={Number(v)}
                    />
                    <b>{amount(v)}</b>
                  </div>
                ))
              ) : (
                <small>
                  Kết quả đã khóa sẽ hiển thị tại đây. Xem số tạm tính trong
                  phân hệ báo cáo.
                </small>
              )}
            </div>
          </article>
          <small>
            {client.workspace} · {site.profile.edition} ·{" "}
            {client.business ? "Hồ sơ nội bộ" : "Dữ liệu thử"}
          </small>
        </>
      )}
    </div>
  );
}
