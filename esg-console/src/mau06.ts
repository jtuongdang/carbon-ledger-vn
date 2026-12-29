import { strFromU8, unzipSync } from "fflate";

const word = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

export type FormBlock = {
  style: "heading" | "text" | "signature" | "row" | "table-head" | "break";
  cells: string[];
  lead?: string;
};
export type Mau06 = {
  number: string;
  header: string[][];
  title: string;
  subtitle: string;
  status: string;
  blocks: FormBlock[];
};

function children(element: Element | undefined, tag: string) {
  return Array.from(element?.children ?? []).filter(
    (node) => node.namespaceURI === word && node.localName === tag,
  );
}
function text(element: Element) {
  return Array.from(element.getElementsByTagNameNS(word, "*"))
    .filter((item) => ["t", "br"].includes(item.localName))
    .map((item) => (item.localName === "br" ? "\n" : (item.textContent ?? "")))
    .join("");
}
function row(element: Element) {
  return children(element, "tc").map((cell) =>
    children(cell, "p").map(text).join("\n"),
  );
}

export function readMau06(bytes: Uint8Array): Mau06 {
  const file = unzipSync(bytes, {
    filter: (entry) =>
      entry.name === "word/document.xml" && entry.originalSize <= 24_000_000,
  })["word/document.xml"];
  if (!file) throw Error("Thiếu nội dung Word.");
  const doc = new DOMParser().parseFromString(strFromU8(file), "text/xml");
  const body = doc.getElementsByTagNameNS(word, "body")[0];
  if (!body) throw Error("Không đọc được nội dung Word.");
  const [number, table, title, subtitle, status, ...rest] = Array.from(
    body.children,
  );
  const header = children(children(table, "tr")[0], "tc").map((cell) =>
    children(cell, "p")
      .map(text)
      .filter((line) => line && !/^─+$/.test(line)),
  );
  if (
    ![
      "Mẫu số 06",
      "Mẫu số 02 · Phụ lục III",
      "Mẫu số 02 · Phụ lục IV",
    ].includes(text(number)) ||
    header.length !== 2 ||
    !["BÁO CÁO", "KẾ HOẠCH"].includes(text(title))
  ) {
    throw Error("Tệp này dùng bố cục cũ. Hãy tạo dự thảo mới.");
  }
  const blocks: FormBlock[] = [];
  for (let index = 0; index < rest.length; index++) {
    const element = rest[index];
    if (element.localName === "tbl") {
      children(element, "tr").forEach((item, n) => {
        blocks.push({ style: n ? "row" : "table-head", cells: row(item) });
      });
      continue;
    }
    if (element.localName !== "p") continue;
    if (
      Array.from(element.getElementsByTagNameNS(word, "br")).some(
        (node) => node.getAttributeNS(word, "type") === "page",
      )
    ) {
      blocks.push({ style: "break", cells: [] });
      continue;
    }
    const value = text(element);
    if (!value) continue;
    if (value === "ĐẠI DIỆN CỦA CƠ SỞ" || value === "TM. TỔ CHỨC") {
      blocks.push({ style: "signature", cells: [value, text(rest[++index])] });
      continue;
    }
    const style = element
      .getElementsByTagNameNS(word, "pStyle")[0]
      ?.getAttributeNS(word, "val");
    if (style === "Heading1" || style === "Heading2") {
      blocks.push({ style: "heading", cells: [value] });
      continue;
    }
    const first = children(element, "r")[0];
    const lead =
      first && first.getElementsByTagNameNS(word, "b").length
        ? text(first)
        : "";
    const content = Array.from(value.slice(lead.length).replace(/\s+/g, " "));
    let firstChunk = true;
    do {
      blocks.push({
        style: "text",
        cells: [content.splice(0, 680).join("")],
        lead: firstChunk ? lead : undefined,
      });
      firstChunk = false;
    } while (content.length);
  }
  return {
    number: text(number),
    header,
    title: text(title),
    subtitle: text(subtitle),
    status: text(status),
    blocks,
  };
}
