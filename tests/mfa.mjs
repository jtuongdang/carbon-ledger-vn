import { session, url } from "./client.mjs";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { otp } from "./otp.mjs";
export { otp };
assert.equal(url, "http://127.0.0.1:15186", "Disposable QA stack only");
export const env = Object.fromEntries(
  readFileSync(".env", "utf8")
    .trim()
    .split("\n")
    .map((s) => s.split("=")),
);
export async function enroll(name, password, newPassword) {
  const a = await session(name, password);
  const old = a.cookie();
  const { secret } = await a.call("/security/start", { password });
  if (Date.now() % 30000 > 27000) await new Promise((r) => setTimeout(r, 3100));
  const code = otp(secret, -1);
  await a.call("/security/confirm", { password, newPassword, code });
  assert.equal((await a.call("/me")).strong, true);
  assert.equal(
    (await fetch(url + "/me", { headers: { cookie: old } })).status,
    401,
  );
  return { a, secret, code };
}
