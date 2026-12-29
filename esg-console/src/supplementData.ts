export const kinds: Record<string, string> = {
  DIRECT: "Phát thải trực tiếp",
  S3: "Scope 3 · Chuỗi giá trị",
  EXCLUDED: "Scope 3 · Loại trừ",
  CREDIT: "Tín chỉ carbon",
  QUOTA: "Hạn ngạch",
  PRODUCT: "Sản lượng vòng đời",
  LCA: "Vòng đời sản phẩm",
  ESG: "Chỉ tiêu ESG",
  CBAM: "Hàng hóa CBAM",
};
export const categories = [
  "Hàng hóa và dịch vụ mua vào",
  "Tài sản vốn",
  "Nhiên liệu và năng lượng ngoài Scope 1–2",
  "Vận chuyển và phân phối đầu vào",
  "Chất thải trong hoạt động",
  "Công tác",
  "Đi lại của nhân viên",
  "Tài sản đi thuê",
  "Vận chuyển và phân phối đầu ra",
  "Gia công sản phẩm đã bán",
  "Sử dụng sản phẩm đã bán",
  "Xử lý cuối vòng đời",
  "Tài sản cho thuê",
  "Nhượng quyền",
  "Đầu tư",
];
const scope = Object.fromEntries(
  categories.map((v, i) => [String(i + 1), i + 1 + ". " + v]),
);
const movement = {
  OPEN: "Đầu kỳ",
  IN: "Nhận / mua",
  OUT: "Chuyển / bán",
  USE: "Sử dụng / nộp",
  CANCEL: "Hủy",
};
export const units: Record<string, string> = {
  ENERGY: "MWh",
  WATER: "m3",
  EFFLUENT: "m3",
  WASTE: "t",
  RECYCLED: "t",
  STAFF: "person",
  WOMEN: "person",
  TRAINING: "h",
  INJURY: "case",
  BOARD: "person",
  INDEPENDENT: "person",
  ETHICS: "case",
  AUDIT: "case",
};
export const options: Record<string, Record<string, string>> = {
  DIRECT: {
    WATER: "Nước thải tại cơ sở",
    WASTE: "Xử lý chất thải tại chỗ",
    PROCESS: "Quá trình sản xuất",
  },
  S3: scope,
  EXCLUDED: scope,
  CREDIT: movement,
  QUOTA: movement,
  PRODUCT: { OUTPUT: "Sản lượng làm mẫu số" },
  LCA: {
    RAW: "Nguyên liệu",
    MAKE: "Sản xuất",
    SHIP: "Phân phối",
    USE: "Sử dụng",
    END: "Cuối vòng đời",
  },
  ESG: {
    ENERGY: "E · Năng lượng",
    WATER: "E · Nước khai thác",
    EFFLUENT: "E · Nước xả",
    WASTE: "E · Chất thải",
    RECYCLED: "E · Tái chế",
    STAFF: "S · Lao động",
    WOMEN: "S · Lao động nữ",
    TRAINING: "S · Đào tạo",
    INJURY: "S · Tai nạn",
    BOARD: "G · Hội đồng quản trị",
    INDEPENDENT: "G · Thành viên độc lập",
    ETHICS: "G · Vụ việc đạo đức",
    AUDIT: "G · Cuộc kiểm toán",
    WOMEN_PCT: "Tỷ lệ lao động nữ",
    INDEPENDENT_PCT: "Tỷ lệ thành viên độc lập",
    RECYCLED_PCT: "Tỷ lệ tái chế",
  },
  CBAM: {
    OUTPUT: "Sản xuất · mã CN",
    DIRECT: "Trực tiếp tại cơ sở",
    INDIRECT: "Gián tiếp",
    PRECURSOR: "Trực tiếp của tiền chất",
    IMPORT: "Lượng nhập khẩu",
  },
};
export const labels: Record<string, string> = {
  DRAFT: "Nháp",
  REVIEW: "Chờ duyệt",
  ACCEPTED: "Đã duyệt",
  RETURNED: "Trả lại",
};
export type Line = {
  kind: string;
  code: string;
  date: string;
  reference: string;
  name: string;
  quantity: string;
  unit: string;
  factor: string;
  basis: string;
  gas: string;
  gwp: string;
  captured: string;
  product: string;
  note: string;
};
export type Rate = Pick<
  Line,
  "kind" | "code" | "unit" | "factor" | "gas" | "gwp"
> & { from: string; until: string; source: string };
export type Feed = { revision: number; hash: string; rates: Rate[] };
export type Summary = {
  rows: { item: Line; tonnes: string; balance: string }[];
  direct: string;
  valueChain: string;
  combined: string | null;
  additional: string;
  scope3: Record<string, string>;
  balances: Record<string, string>;
  metrics: Record<string, string>;
  warnings: string[];
  products: {
    code: string;
    output: string;
    unit: string;
    total: string;
    intensity: string;
    missing: string[];
  }[];
  goods: {
    code: string;
    cn: string;
    tonnes: string;
    directPerTonne: string;
    indirectPerTonne: string;
    imported: string;
  }[];
};
export type Version = {
  state: string;
  revision: number;
  reason: string;
  digest: string;
  created_at: string;
  actor: string;
  snapshot: {
    report: Summary;
    input: { items: Line[] };
    core: { total: string; checksum: string };
  };
};
export type Book = {
  current: Version | null;
  history: Version[];
  core: { total: string; checksum: string; year: string };
};
export function fixed(kind: string, code: string) {
  if (kind === "ESG") return units[code];
  if (kind === "CREDIT" || kind === "QUOTA") return "tCO2e";
  if (kind === "CBAM")
    return code === "OUTPUT" || code === "IMPORT" ? "t" : "tCO2e";
  if (kind === "EXCLUDED") return "N/A";
  return "";
}
export function blank(
  start: string,
  kind = "DIRECT",
  code = Object.keys(options[kind])[0],
): Line {
  return {
    kind,
    code,
    date: start,
    reference: "",
    name: "",
    quantity: kind === "EXCLUDED" ? "0" : "",
    unit: fixed(kind, code) || "",
    factor: "",
    basis: "",
    gas: "CO2e",
    gwp: "1",
    captured: "0",
    product: "",
    note: "",
  };
}
export const errors: Record<string, string> = {
  MISSING_EVIDENCE: "Điền tên, đơn vị và số chứng từ.",
  INVALID_FIELDS: "Kiểm tra độ dài và ký tự xuống dòng.",
  INVALID_MOVEMENT: "Số lượng giao dịch phải dương, đơn vị tCO2e.",
  INVALID_INDICATOR: "Kiểm tra chỉ tiêu và đơn vị ESG.",
  INVALID_CATEGORY: "Nhóm Scope 3 từ 1 đến 15.",
  INVALID_SOURCE: "Kiểm tra nguồn phát thải.",
  INVALID_STAGE: "Kiểm tra giai đoạn vòng đời.",
  INVALID_KIND: "Loại nghiệp vụ không được hỗ trợ.",
  PRODUCT_REQUIRED: "Cần mã sản phẩm hoặc lô.",
  INVALID_GAS: "Khí không được hỗ trợ.",
  INVALID_EXCLUSION: "Nhóm đã có số liệu hoặc thiếu lý do loại trừ.",
  INVALID_OPENING: "Lô này đã có giao dịch.",
  LOT_MISMATCH: "Tên lô phải nhất quán.",
  INVALID_COUNT: "Số người và số vụ phải là số nguyên.",
  ONE_CENSUS: "Mỗi chỉ tiêu nhân sự dùng một số chốt cuối kỳ.",
  INVALID_SUBTOTAL: "Số thành phần lớn hơn tổng.",
  INVALID_OUTPUT: "Kiểm tra sản lượng và đơn vị.",
  INVALID_CN: "Cần sản lượng dương và mã CN 8 hoặc 10 số.",
  CBAM_BASIS: "Nhập căn cứ và ghi chú cho từng dòng CBAM.",
  INVALID_CBAM: "Kiểm tra đơn vị và loại dữ liệu CBAM.",
  FACTOR_SOURCE_REQUIRED: "Cần căn cứ, phiên bản và nguồn hệ số.",
  INVALID_GWP: "CO₂ và CO₂e dùng GWP 1. Khí khác cần GWP lớn hơn 1.",
  INVALID_RECOVERY: "Kiểm tra hệ số dương, lượng CH₄ thu hồi và căn cứ.",
  DECIMAL_REQUIRED:
    "Dùng số không âm, tối đa 12 chữ số thập phân, không phân cách hàng nghìn.",
  DUPLICATE_REFERENCE: "Trùng tham chiếu. Thêm số dòng chứng từ để phân biệt.",
  OUTSIDE_PERIOD: "Ngày nằm ngoài kỳ.",
  INSUFFICIENT_BALANCE: "Không đủ số dư tại ngày giao dịch.",
  PRODUCT_OUTPUT_REQUIRED: "Khai đúng một dòng sản lượng cho mỗi sản phẩm.",
  CBAM_OUTPUT_REQUIRED: "Khai đúng một dòng sản xuất cho mỗi mã hàng CBAM.",
  FREIGHT_OVERLAP:
    "Đã có vận tải trong sổ gốc. Giải thích phần không trùng trong ghi chú.",
  STALE_VERSION: "Có bản mới hơn. Tải lại trước khi ghi.",
  SHARE_CONFLICT: "Máy khác đã cập nhật hoặc tệp đang bận. Đọc lại bản mạng.",
  INVALID_PACKET: "Bản mạng không đúng khóa, sai cơ sở hoặc bị hỏng.",
  CORE_CHANGED: "Sổ gốc đã thay đổi. Trả lại để lập lại bản đối chiếu.",
  MISSING_ROWS: "Chưa có dữ liệu.",
  REASON_REQUIRED: "Ghi lý do ít nhất 3 ký tự.",
  DUPLICATE_FILE: "Chứng từ đã có trong kho.",
  INVALID_PDF: "Nhà cung cấp không trả về tệp PDF hợp lệ.",
  PROVIDER_ERROR: "Không lấy được dữ liệu nhà cung cấp.",
  RATE_OVERLAP: "Khoảng hiệu lực hệ số chồng lấn.",
  SHARE_UNAVAILABLE: "Kiểm tra thư mục chia sẻ, mã số thuế và khóa LAN.",
  BAD_CONNECTION: "Cấu hình kết nối không hợp lệ.",
  BOOK_INTEGRITY: "Dữ liệu sai mã đối chiếu. Cần kiểm tra sổ.",
  BOOK_REPLAY: "Kết quả tính lại không khớp.",
  FORBIDDEN: "Tài khoản không có quyền.",
  INVALID_DOCUMENT: "Mã chứng từ chỉ dùng chữ, số, gạch ngang hoặc gạch dưới.",
  UNSUPPORTED_FILE: "Định dạng tệp không được hỗ trợ.",
};
export function explain(err: unknown) {
  const key = err instanceof Error ? err.message : "";
  return errors[key] || "Không xử lý được dữ liệu. " + key;
}
const fields = Object.keys(blank("")) as (keyof Line)[];
export const header = fields.join(",");
const maps: Record<string, string[]> = {
  date: ["Ngày hạch toán", "Ngày chứng từ", "PostingDate", "BUDAT"],
  reference: ["Số chứng từ", "Số hóa đơn", "DocumentNumber", "BELNR"],
  name: ["Diễn giải", "Tên hàng", "MaterialDocumentItemText", "SGTXT"],
  quantity: ["Số lượng", "Quantity", "MENGE"],
  unit: ["Đơn vị tính", "ĐVT", "MaterialBaseUnit", "MEINS"],
};
export function emits(kind: string) {
  return ["S3", "DIRECT", "LCA"].includes(kind);
}
export function rateBasis(rate: Rate, feed: Feed) {
  return rate.source + " · v" + feed.revision + " · " + feed.hash;
}
export function citesRate(basis: string) {
  return / · v\d+ · [0-9a-f]{64}$/.test(basis);
}
// Rates seen in this session, by the basis text written on a row.
export type Known = Map<string, Rate[]>;
export function remember(known: Known, feed: Feed) {
  const seen: Known = new Map();
  for (const rate of feed.rates) {
    const basis = rateBasis(rate, feed);
    seen.set(basis, [...(seen.get(basis) || []), rate]);
  }
  seen.forEach((rates, basis) => known.set(basis, rates));
}
// A row may cite a published rate only while it still is that rate.
export function rateApplies(line: Line, known: Known) {
  return (known.get(line.basis) || []).some(
    (r) =>
      r.kind === line.kind &&
      r.code === line.code &&
      r.unit === line.unit &&
      r.gas === line.gas &&
      r.factor === line.factor &&
      r.gwp === line.gwp &&
      r.from <= line.date &&
      r.until >= line.date,
  );
}
// A row that is saved unchanged may cite a feed this session has not seen.
export function staleRate(
  line: Line,
  original: Line | undefined,
  known: Known,
) {
  const touched = (
    ["date", "kind", "code", "unit", "gas", "factor", "gwp", "basis"] as const
  ).some((k) => line[k] !== original?.[k]);
  return (
    touched &&
    emits(line.kind) &&
    citesRate(line.basis) &&
    !rateApplies(line, known)
  );
}
export type NumberStyle = "auto" | "dot" | "comma";
const numeric = ["quantity", "factor", "gwp", "captured"];
// "dot" is 1,234.5 and "comma" is 1.234,5. "ask" can be read both ways.
function numberStyle(text: string) {
  if (/^[1-9]\d{0,2}[.,]\d{3}$/.test(text)) return "ask";
  if (/^\d{1,3}(\.\d{3})+,\d+$|^\d+,\d+$|^\d{1,3}(\.\d{3}){2,}$/.test(text))
    return "comma";
  if (/^\d{1,3}(,\d{3})+\.\d+$|^\d+\.\d+$|^\d{1,3}(,\d{3}){2,}$/.test(text))
    return "dot";
  return "";
}
function plainNumber(text: string, style: NumberStyle) {
  if (style === "comma" && /^(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/.test(text))
    return text.replaceAll(".", "").replace(",", ".");
  if (style !== "comma" && /^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(text))
    return text.replaceAll(",", "");
  return undefined;
}
// Excel stores binary numbers. Fifteen significant digits is what it shows and keeps,
// and the ledger accepts twelve decimals.
export function cellNumber(value: number) {
  const exact = Number(value.toPrecision(15));
  if (!(exact >= 0 && exact < 1e15)) return undefined;
  const magnitude = exact ? Math.floor(Math.log10(exact)) : 0;
  const decimals = Math.min(12, Math.max(0, 14 - magnitude));
  const text = decimals
    ? exact.toFixed(decimals).replace(/\.?0+$/, "")
    : exact.toFixed(0);
  return exact > 0 && text === "0" ? undefined : text;
}
export async function importRows(
  file: File,
  defaults: Line,
  style: NumberStyle = "auto",
  known: Known = new Map(),
) {
  if (file.size > 4_000_000) throw Error("Tệp vượt 4 MB.");
  let table: unknown[][];
  if (file.name.toLowerCase().endsWith(".xlsx")) {
    table = await (
      await import("read-excel-file")
    ).default(await file.arrayBuffer());
  } else {
    const text = (await file.text()).replace(/^\uFEFF/, "").trimEnd();
    const separator = text.split(/\r?\n/)[0].includes("\t")
      ? "\t"
      : text.split(/\r?\n/)[0].includes(";")
        ? ";"
        : ",";
    table = text
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const row: string[] = [];
        let field = "",
          quoted = false;
        for (let j = 0; j < line.length; j++) {
          const c = line[j];
          if (c === '"') {
            if (quoted && line[j + 1] === '"') {
              field += '"';
              j++;
            } else quoted = !quoted;
          } else if (!quoted && c === separator) {
            row.push(field);
            field = "";
          } else field += c;
        }
        if (quoted) throw Error("Kiểm tra dấu nháy trong CSV.");
        return [...row, field];
      });
  }
  if (table.length < 2 || table.length > 10001)
    throw Error("Cần tiêu đề và 1–10.000 dòng.");
  const columns = table[0].map((c) =>
    String(c ?? "")
      .trim()
      .toLowerCase(),
  );
  const indexes = fields.map((f) =>
    columns.findIndex((c) =>
      [f, ...(maps[f] || [])].some((n) => n.toLowerCase() === c),
    ),
  );
  if (
    ["date", "reference", "name", "quantity", "unit"].some(
      (f) => indexes[fields.indexOf(f as keyof Line)] === -1,
    )
  )
    throw Error("Thiếu cột ngày, chứng từ, diễn giải, số lượng hoặc đơn vị.");
  if (style === "auto") {
    const found = new Set<string>();
    for (const values of table.slice(1))
      fields.forEach((f, j) => {
        const raw = values[indexes[j]];
        if (numeric.includes(f) && typeof raw === "string")
          found.add(numberStyle(raw.trim()));
      });
    if (found.has("dot") && found.has("comma"))
      throw Error(
        "Tệp dùng lẫn dấu chấm và dấu phẩy thập phân. Sửa tệp trước.",
      );
    if (found.has("ask") && !found.has("dot") && !found.has("comma"))
      throw Error(
        "Chưa rõ số như 1.234 là một nghìn hai trăm ba mươi tư hay một phẩy hai ba tư. Chọn Kiểu số trong tệp rồi nhập lại.",
      );
    style = found.has("comma") ? "comma" : "dot";
  }
  return table.slice(1).map((values, r) => {
    if (values.length > columns.length) throw Error("Thừa cột dòng " + (r + 2));
    const item = {
      ...defaults,
      reference: "",
      name: "",
      date: "",
      quantity: "",
      unit: "",
    };
    fields.forEach((f, j) => {
      if (indexes[j] < 0) return;
      const raw = values[indexes[j]];
      const value =
        raw instanceof Date
          ? raw.toISOString().slice(0, 10)
          : String(raw ?? "").trim();
      if (value && numeric.includes(f)) {
        const text =
          typeof raw === "number" ? cellNumber(raw) : plainNumber(value, style);
        if (text === undefined)
          throw Error("Số “" + value + "” không hợp lệ ở dòng " + (r + 2));
        item[f] = text;
      } else if (
        value ||
        ["date", "reference", "name", "quantity", "unit"].includes(f)
      )
        item[f] = value;
    });
    item.date = item.date.replace(/^(\d\d)\/(\d\d)\/(\d{4})$/, "$3-$2-$1");
    if (
      !Object.hasOwn(kinds, item.kind) ||
      !Object.hasOwn(options[item.kind], item.code)
    )
      throw Error("Mã nghiệp vụ không hợp lệ ở dòng " + (r + 2));
    if (!emits(item.kind)) item.factor = "";
    else if (!columns.includes("factor") && item.factor) {
      if (item.unit !== defaults.unit)
        throw Error("Đơn vị không khớp với hệ số ở dòng " + (r + 2));
      if (item.kind !== defaults.kind || item.code !== defaults.code)
        throw Error(
          "Hệ số đang chọn không thuộc nhóm của dòng " +
            (r + 2) +
            ". Thêm cột factor vào tệp.",
        );
    }
    if (
      emits(item.kind) &&
      citesRate(item.basis) &&
      (known.has(item.basis) || item.basis === defaults.basis) &&
      !rateApplies(item, known)
    )
      throw Error(
        "Hệ số kết nối không áp dụng cho ngày hoặc đơn vị ở dòng " +
          (r + 2) +
          ". Tách tệp theo thời hạn hệ số hoặc thêm cột factor và basis.",
      );
    return item;
  });
}
