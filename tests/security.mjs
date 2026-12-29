import { session, url } from "./client.mjs";
import { enroll, otp, env } from "./mfa.mjs";
import assert from "node:assert/strict";
const password = crypto.randomUUID();
const { a, secret, code } = await enroll("auditor", env.AUDITOR_PASS, password);
await a.call("/security/start", { password }, 409);
const cookie = a.cookie();
await a.call("/logout", {});
assert.equal((await fetch(url + "/me", { headers: { cookie } })).status, 401);
const login = { name: "auditor", password };
assert.equal((await a.call("/login", login, 401)).code, "MFA_REQUIRED");
assert.equal(
  (await a.call("/login", { ...login, code }, 401)).code,
  "INVALID_OTP",
);
const fresh = await session("auditor", password, otp(secret));
assert.equal((await fresh.call("/me")).strong, true);
for (let i = 0; i < 8; i++)
  await a.call("/login", { name: "no-user", password: "invalid" }, 401);
await a.call("/login", { name: "no-user", password: "invalid" }, 429);
console.log(
  "PASS session revocation, second factor, OTP single use, throttling",
);
