import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
export const url = process.env.API || "http://127.0.0.1:5186";
const secrets = Object.fromEntries(
  readFileSync(".env", "utf8")
    .trim()
    .split("\n")
    .map((line) => line.split("=")),
);
export async function session(
  name,
  password = secrets[name.toUpperCase() + "_PASS"],
  code,
) {
  let cookie = "";
  async function call(path, body, status = 200, extra = {}) {
    const file = body instanceof FormData;
    const response = await fetch(url + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        cookie,
        "X-Carbon": "1",
        ...(!file ? { "Content-Type": "application/json" } : {}),
        ...extra,
      },
      body: file ? body : JSON.stringify(body),
    });
    if (response.headers.has("set-cookie"))
      cookie = response.headers.get("set-cookie").split(";")[0];
    const content = response.headers.get("content-type") || "";
    const value = content.includes("json")
      ? await response.json()
      : Buffer.from(await response.arrayBuffer());
    assert.ok(
      [status].flat().includes(response.status),
      path + " " + response.status + " " + JSON.stringify(value).slice(0, 300),
    );
    return value;
  }
  await call("/login", {
    name,
    password,
    code,
  });
  const { clients, user } = await call("/me");
  return {
    call,
    clients,
    user,
    cookie: () => cookie,
    org: (i = 0) => "/v1/orgs/" + clients[i].id,
  };
}
export function file(name, data) {
  const form = new FormData();
  form.append("file", new Blob([data]), name);
  return form;
}
export function invoice(
  q = 100,
  number = randomUUID(),
  month = "01",
  unit = "kWh",
  category = "GRID",
) {
  return (
    "<HDon><DLHDon><TTChung><KHHDon>C26TEST</KHHDon><SHDon>" +
    number +
    "</SHDon><NLap>2026-" +
    month +
    "-01</NLap></TTChung><NDHDon><NBan><MST>TEST001</MST></NBan><DSHHDVu><HHDVu><THHDVu>" +
    category +
    "</THHDVu><SLuong>" +
    q +
    "</SLuong><DVTinh>" +
    unit +
    "</DVTinh></HHDVu></DSHHDVu></NDHDon></DLHDon></HDon>"
  );
}
