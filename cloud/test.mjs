import worker from "./dist/worker.js";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { timingSafeEqual, createHash } from "node:crypto";
import assert from "node:assert/strict";
crypto.subtle.timingSafeEqual = timingSafeEqual;
const sqlite = new DatabaseSync(":memory:");
for (const file of ["schema.sql", "auth.sql"])
  sqlite.exec(readFileSync(file, "utf8"));
function prepare(sql, ...args) {
  const s = sqlite.prepare(sql);
  return {
    bind: (...a) => prepare(sql, ...a),
    first: () => s.get(...args),
    all: () => ({ results: s.all(...args) }),
    run: () => ({ meta: s.run(...args) }),
  };
}
const env = {
  HOST: "example.org",
  ACTIVATION_HASH: createHash("sha256").update("test").digest("hex"),
  DB: { prepare, batch: (items) => items.map((i) => i.run()) },
};
const origin = "https://example.org";
let cookie = "";
async function call(path, method = "GET", data) {
  const body = data instanceof URLSearchParams ? data : JSON.stringify(data);
  return worker.fetch(
    new Request(origin + path, { method, headers: { cookie, origin }, body }),
    env,
  );
}
const form = new URLSearchParams({
  username: "专注时光",
  password: "test password only",
  code: "test",
});
assert.equal((await call("/api/records")).status, 401);
assert.match(await (await call("/login")).text(), /登录/);
assert.equal((await call("/setup", "POST", form)).headers.get("location"), "/");
assert.match(
  (await call("/setup", "POST", form)).headers.get("location"),
  /invalid/,
);
const wrong = new URLSearchParams(form);
wrong.set("username", "owner");
assert.match(
  (await call("/login", "POST", wrong)).headers.get("location"),
  /invalid/,
);
const login = await call("/login", "POST", form);
cookie = login.headers.get("set-cookie").split(";")[0];
assert.match(await (await call("/")).text(), /注销/);
const t = new Date().toISOString().slice(0, 19).replace("T", " ");
for (const [path, method, data] of [
  [
    "records",
    "POST",
    {
      session_id: "a",
      kind: "done",
      planned_minutes: 25,
      start_at: t,
      end_at: t,
    },
  ],
  ["records/1", "PATCH", { task: "study" }],
  ["tasks", "PUT", { name: "study", target_pomos: 2 }],
  ["quit", "POST", { quit_at: t }],
  ["quit_logs/1", "PATCH", { reason: "test" }],
  ...[
    "health",
    "records",
    "stats",
    "tasks",
    "insights",
    "session_meta",
    "quit_logs",
    "export",
    "export?format=csv",
  ].map((x) => [x]),
  ["quit_logs/1", "DELETE", { reason: "test" }],
  ["records/1", "DELETE"],
  ["tasks", "DELETE", { name: "study" }],
]) {
  const r = await call("/api/" + path, method, data);
  assert.equal(r.status, 200, path);
  if (path === "stats") assert.equal((await r.json()).data.alltime_minutes, 25);
}
await call("/logout", "POST");
assert.equal((await call("/api/tasks")).status, 401);
console.log("Worker tests passed");
