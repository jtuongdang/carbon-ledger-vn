import assert from "node:assert/strict";
import { enroll, env, otp } from "./mfa.mjs";
import { url } from "./client.mjs";
const password = crypto.randomUUID();
const { a } = await enroll("hse", env.HSE_PASS, password);
const old = a.cookie();
const issue = async () => (await a.call("/security/codes", { password })).codes;
const obsolete = await issue();
const codes = await issue();
assert.equal(new Set(codes).size, 10);
const login = { name: "hse", password, recovery: codes[0] };
await a.call("/login", { ...login, recovery: obsolete[0] }, 401);
await a.call("/login", { ...login, password: "invalid" }, 401);
const { secret, ticket } = await a.call("/login", login);
assert(secret && ticket);
assert.equal(a.cookie(), old);
await a.call("/login", { ...login, ticket, code: "bad" }, 401);
if (Date.now() % 30000 > 27000)
  await new Promise((resolve) => setTimeout(resolve, 3100));
await a.call("/login", { ...login, ticket, code: otp(secret, -1) });
assert.equal(
  (await fetch(url + "/me", { headers: { cookie: old } })).status,
  401,
);
assert.equal((await a.call("/me")).strong, true);
await a.call("/login", login, 401);
const reset = {
  name: "hse",
  password: crypto.randomUUID(),
  recovery: codes[1],
  resetPassword: true,
};
await a.call("/login", reset, 401);
await a.call("/login", { ...reset, code: otp(secret) });
await a.call("/login", { ...reset, code: otp(secret) }, 401);
assert.equal((await a.call("/me")).strong, true);
await a.call("/security/codes", { password }, 403);
console.log(
  "PASS recovery codes rotated, required two factors, invalidated prior sessions, replaced device, reset password, rejected reuse",
);
