import { strToU8, zipSync } from "fflate";

export type PrintRow = [string, string, string];
export type ReportPrint = {
  title: string;
  company: string;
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
export function word(d: ReportPrint) {
  const p = (v: string, size = 20, bold = false, color = "1D3650") =>
    '<w:p><w:pPr><w:spacing w:before="55" w:after="55"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>' +
    (bold ? "<w:b/>" : "") +
    '<w:color w:val="' +
    color +
    '"/><w:sz w:val="' +
    size +
    '"/></w:rPr><w:t xml:space="preserve">' +
    esc(v) +
    "</w:t></w:r></w:p>";
  const widths = [2700, 4300, 2600];
  const tr = (row: PrintRow, n: number) =>
    "<w:tr>" +
    (n === 0 ? "<w:trPr><w:tblHeader/></w:trPr>" : "") +
    row
      .map(
        (cell, i) =>
          '<w:tc><w:tcPr><w:tcW w:w="' +
          widths[i] +
          '" w:type="dxa"/><w:shd w:fill="' +
          (!n ? "164D76" : n % 2 ? "FFFFFF" : "EFF5F9") +
          '"/></w:tcPr>' +
          p(cell, 19, !n, !n ? "FFFFFF" : "1D3650") +
          "</w:tc>",
      )
      .join("") +
    "</w:tr>";
  const file = "word/document.xml";
  const xml =
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    p(d.company, 22, true) +
    p(d.title, 32, true, "14567C") +
    p(d.site) +
    p(d.status, 19, true) +
    '<w:tbl><w:tblPr><w:tblW w:w="9600" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>' +
    widths.map((w) => '<w:gridCol w:w="' + w + '"/>').join("") +
    "</w:tblGrid>" +
    [d.head, ...d.rows].map(tr).join("") +
    "</w:tbl>" +
    p("CarbonLedger VN · Đối chiếu nội bộ", 18) +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="1153" w:bottom="1000" w:left="1153" w:header="480" w:footer="480" w:gutter="0"/></w:sectPr></w:body></w:document>';
  return pack(file, { [file]: ["wordprocessingml.document.main", xml] });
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
    '"><fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF164D76"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  const rows = [
    [d.title],
    [d.company],
    [d.site],
    [d.status],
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
                  18 * Math.ceil(v.length / (j < 4 ? 90 : [23, 41, 24][c])) + 6,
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
    '</mergeCells><pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/></worksheet>';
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
