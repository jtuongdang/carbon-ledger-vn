import { strToU8, zipSync } from "fflate";

export type PrintRow = [string, string, string];
export type Administration = {
  number: string;
  place: string;
  date: string;
  signer: string;
  role: string;
  recipients: string;
};
export function dateLine(meta: Administration) {
  const [year, month, day] = meta.date.split("-");
  return (
    meta.place +
    ", ngày " +
    day +
    " tháng " +
    (Number(month) > 2 ? Number(month) : month) +
    " năm " +
    year
  );
}
export const nationalTitle = "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM";
export const motto = "Độc lập - Tự do - Hạnh phúc";
export type ReportPrint = {
  administration?: Administration;
  title: string;
  company: string;
  test: boolean;
  site: string;
  status: string;
  head: PrintRow;
  rows: PrintRow[];
};
const esc = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const pkg = "http://schemas.openxmlformats.org/package/2006/",
  off = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const rel = (targets: [string, string][]) =>
  '<Relationships xmlns="' +
  pkg +
  'relationships">' +
  targets
    .map(
      ([type, path], i) =>
        '<Relationship Id="rId' +
        (i + 1) +
        '" Type="' +
        off +
        "/" +
        type +
        '" Target="' +
        path +
        '"/>',
    )
    .join("") +
  "</Relationships>";
function pack(
  main: string,
  parts: Record<string, [string, string]>,
  extras: Record<string, string> = {},
) {
  const files: Record<string, Uint8Array> = {
    "_rels/.rels": strToU8(rel([["officeDocument", main]])),
  };
  let types =
    '<Types xmlns="' +
    pkg +
    'content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>';
  for (const [path, [type, xml]] of Object.entries(parts)) {
    types +=
      '<Override PartName="/' +
      path +
      '" ContentType="application/vnd.openxmlformats-officedocument.' +
      type +
      '+xml"/>';
    files[path] = strToU8(xml);
  }
  for (const [path, text] of Object.entries(extras))
    files[path] = strToU8(text);
  files["[Content_Types].xml"] = strToU8(types + "</Types>");
  return zipSync(files, { level: 5 });
}
export function internalLabel(d: ReportPrint) {
  return (
    (d.test ? "DỮ LIỆU THỬ · " : "") +
    (d.administration ? "DỰ THẢO NỘI BỘ" : "ĐỐI CHIẾU NỘI BỘ")
  );
}
export function word(d: ReportPrint) {
  const p = (v: string, size = 26, bold = false) =>
    '<w:p><w:pPr><w:spacing w:before="55" w:after="55"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/>' +
    (bold ? "<w:b/>" : "") +
    '<w:color w:val="000000"/><w:sz w:val="' +
    size +
    '"/></w:rPr><w:t xml:space="preserve">' +
    esc(v) +
    "</w:t></w:r></w:p>";
  const widths = [2490, 4100, 2510];
  const tr = (row: PrintRow, n: number) =>
    "<w:tr>" +
    (n === 0 ? "<w:trPr><w:tblHeader/></w:trPr>" : "") +
    row
      .map(
        (cell, i) =>
          '<w:tc><w:tcPr><w:tcW w:w="' +
          widths[i] +
          '" w:type="dxa"/></w:tcPr>' +
          p(cell, 24, !n) +
          "</w:tc>",
      )
      .join("") +
    "</w:tr>";
  const file = "word/document.xml";
  const ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const header =
    '<w:hdr xmlns:w="' +
    ns +
    '"><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:fldSimple w:instr="PAGE"><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="26"/></w:rPr><w:t>2</w:t></w:r></w:fldSimple></w:p></w:hdr>';
  const footer =
    '<w:ftr xmlns:w="' +
    ns +
    '">' +
    p(internalLabel(d) + " · " + d.site, 20) +
    "</w:ftr>";
  const meta = d.administration;
  const center = (text: string, size = 26, bold = false) =>
    p(text, size, bold).replace("<w:pPr>", '<w:pPr><w:jc w:val="center"/>');
  const columns = (left: string, right: string) =>
    '<w:tbl><w:tblPr><w:tblW w:w="9100" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="3050"/><w:gridCol w:w="6050"/></w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc>' +
    left +
    "</w:tc><w:tc>" +
    right +
    "</w:tc></w:tr></w:tbl>";
  const masthead = meta
    ? columns(
        center(d.company.toUpperCase(), 24, true) +
          center("Số: " + meta.number),
        center(nationalTitle, 24, true) +
          center(motto, 26, true) +
          center(dateLine(meta)).replace("<w:rPr>", "<w:rPr><w:i/>"),
      ) +
      center("BÁO CÁO", 28, true) +
      center(d.title, 28, true)
    : p(d.company, 26, true) + p(d.title, 28, true);
  const signature = meta
    ? p("") +
      columns(
        p("Nơi nhận:", 24, true) + p(meta.recipients, 22),
        center(meta.role.toUpperCase(), 26, true) +
          p("") +
          p("") +
          center(meta.signer, 26, true),
      )
    : "";
  const xml =
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    masthead +
    p(d.site) +
    p(internalLabel(d) + " · " + d.status, 24) +
    '<w:tbl><w:tblPr><w:tblW w:w="9100" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders>' +
    ["top", "bottom", "left", "right", "insideH", "insideV"]
      .map(
        (edge) => "<w:" + edge + ' w:val="single" w:sz="4" w:color="000000"/>',
      )
      .join("") +
    "</w:tblBorders></w:tblPr><w:tblGrid>" +
    widths.map((w) => '<w:gridCol w:w="' + w + '"/>').join("") +
    "</w:tblGrid>" +
    [d.head, ...d.rows].map(tr).join("") +
    "</w:tbl>" +
    signature +
    '<w:sectPr xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:headerReference w:type="default" r:id="rId1"/><w:footerReference w:type="default" r:id="rId2"/><w:footerReference w:type="first" r:id="rId2"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1191" w:right="1021" w:bottom="1191" w:left="1758" w:header="480" w:footer="480" w:gutter="0"/><w:titlePg/></w:sectPr></w:body></w:document>';
  return pack(
    file,
    {
      [file]: ["wordprocessingml.document.main", xml],
      "word/header1.xml": ["wordprocessingml.header", header],
      "word/footer1.xml": ["wordprocessingml.footer", footer],
    },
    {
      "word/_rels/document.xml.rels": rel([
        ["header", "header1.xml"],
        ["footer", "footer1.xml"],
      ]),
    },
  );
}
export function excel(d: ReportPrint) {
  const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    file = "xl/workbook.xml";
  const book =
    '<workbook xmlns="' +
    ns +
    '" xmlns:r="' +
    off +
    '"><sheets><sheet name="Báo cáo" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">\'Báo cáo\'!$1:$5</definedName></definedNames></workbook>';
  const styles =
    '<styleSheet xmlns="' +
    ns +
    '"><fonts count="2"><font><color rgb="FF000000"/><sz val="13"/><name val="Times New Roman"/></font><font><b/><sz val="13"/><color rgb="FF000000"/><name val="Times New Roman"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="2"><border/><border>' +
    ["left", "right", "top", "bottom"]
      .map(
        (edge) =>
          "<" + edge + ' style="thin"><color rgb="FF000000"/></' + edge + ">",
      )
      .join("") +
    '</border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  const rows = [
    [
      d.administration
        ? "Bảng số liệu kèm báo cáo " +
          d.administration.number +
          " · " +
          d.title
        : d.title,
    ],
    [d.company],
    [d.site],
    [internalLabel(d) + " · " + d.status],
    d.head,
    ...d.rows,
  ];
  // Store exact decimal strings and untrusted references as text. Never interpret a cell as a formula.
  const sheet =
    '<worksheet xmlns="' +
    ns +
    '"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0"><pane ySplit="5" topLeftCell="A6" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
    [31, 53, 32]
      .map(
        (w, i) =>
          '<col min="' +
          (i + 1) +
          '" max="' +
          (i + 1) +
          '" width="' +
          w +
          '" customWidth="1"/>',
      )
      .join("") +
    "</cols><sheetData>" +
    rows
      .map(
        (r, j) =>
          '<row r="' +
          (j + 1) +
          '" ht="' +
          Math.min(
            405,
            Math.max(
              24,
              ...r.map(
                (v, c) =>
                  21 * Math.ceil(v.length / (j < 4 ? 66 : [23, 41, 24][c])) + 6,
              ),
            ),
          ) +
          '" customHeight="1">' +
          r
            .map(
              (v, c) =>
                '<c r="' +
                "ABC"[c] +
                (j + 1) +
                '" s="' +
                (j === 0 || j === 4 ? 1 : 0) +
                '" t="inlineStr"><is><t xml:space="preserve">' +
                esc(v) +
                "</t></is></c>",
            )
            .join("") +
          "</row>",
      )
      .join("") +
    '</sheetData><autoFilter ref="A5:C' +
    rows.length +
    '"/><mergeCells count="4">' +
    [1, 2, 3, 4]
      .map((n) => '<mergeCell ref="A' + n + ":C" + n + '"/>')
      .join("") +
    '</mergeCells><pageMargins left="1.22" right="0.71" top="0.83" bottom="0.83" header="0.33" footer="0.33"/><pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/><headerFooter differentFirst="1"><oddHeader>&amp;C&amp;"Times New Roman,Regular"&amp;13&amp;P</oddHeader><firstHeader/></headerFooter></worksheet>';
  return pack(
    file,
    {
      [file]: ["spreadsheetml.sheet.main", book],
      "xl/styles.xml": ["spreadsheetml.styles", styles],
      "xl/worksheets/sheet1.xml": ["spreadsheetml.worksheet", sheet],
    },
    {
      "xl/_rels/workbook.xml.rels": rel([
        ["worksheet", "worksheets/sheet1.xml"],
        ["styles", "styles.xml"],
      ]),
    },
  );
}
