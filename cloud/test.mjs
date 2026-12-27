import worker from "./dist/worker.js";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { timingSafeEqual, createHash } from "node:crypto";
import assert from "node:assert/strict";
crypto.subtle.timingSafeEqual = timingSafeEqual;
const sqlite = new DatabaseSync(":memory:");
for (const file of ["migrations/db/0001_schema.sql", "migrations/db/0002_auth.sql"])
  sqlite.exec(readFileSync(file, "utf8"));
const exams = new DatabaseSync(":memory:");
exams.exec(readFileSync("migrations/exams/0001_exams.sql", "utf8"));
function prepareFor(db, sql, ...args) {
  const s = db.prepare(sql);
  return {
    bind: (...a) => prepareFor(db, sql, ...a),
    first: () => s.get(...args),
    all: () => ({ results: s.all(...args) }),
    run: () => ({ meta: s.run(...args) }),
  };
}
const env = {
  HOST: "example.org",
  ACTIVATION_HASH: createHash("sha256").update("test").digest("hex"),
  DB: { prepare: (sql) => prepareFor(sqlite, sql), batch: (items) => items.map((i) => i.run()) },
  EXAMS: { prepare: (sql) => prepareFor(exams, sql) },
};
const origin = "https://example.org";
let cookie = "";
async function call(path, method = "GET", data) {
  const body = data instanceof URLSearchParams ? data : JSON.stringify(data);
  const headers = {cookie, origin};
  if (typeof body === "string") headers["content-type"] = "application/json";
  return worker.fetch(
    new Request(origin + path, { method, headers, body }),
    env,
  );
}
// Test a fresh public deployment with no private hostname or digest binding.
const publicDb = new DatabaseSync(":memory:");
for (const file of ["migrations/db/0001_schema.sql", "migrations/db/0002_auth.sql"])
  publicDb.exec(readFileSync(file, "utf8"));
const publicBinding = {
  prepare: sql => prepareFor(publicDb, sql),
  batch: items => items.map(item => item.run()),
};
const publicCode = "a".repeat(64);
const publicOrigin = "https://self-hosted.example";
const publicEnv = { DB: publicBinding, EXAMS: env.EXAMS, ACTIVATION_CODE: publicCode };
async function publicCall(path, method = "GET", code = publicCode, bindings = publicEnv) {
  const body = method === "POST" ? new URLSearchParams({
    username: "public-owner", password: "a long test password", code,
  }) : undefined;
  return worker.fetch(new Request(publicOrigin + path, {
    method, headers: { origin: publicOrigin }, body,
  }), bindings);
}
assert.equal((await publicCall("/login")).status, 200);
assert.equal((await publicCall("/api/records")).status, 401);
assert.equal((await publicCall("/login", "GET", publicCode, {...publicEnv, HOST: "another.example"})).status, 403);
assert.match((await publicCall("/setup", "POST", publicCode, { ...publicEnv, ACTIVATION_CODE: "" })).headers.get("location"), /invalid/);
assert.match((await publicCall("/setup", "POST", "REPLACE_WITH_YOUR_RANDOM_64_HEX_CHARACTER_CODE", {...publicEnv, ACTIVATION_CODE: "REPLACE_WITH_YOUR_RANDOM_64_HEX_CHARACTER_CODE"})).headers.get("location"), /invalid/);
assert.match((await publicCall("/setup", "POST", "b".repeat(64))).headers.get("location"), /invalid/);
const createdPublic = await publicCall("/setup", "POST");
assert.equal(createdPublic.headers.get("location"), "/");
assert.match(createdPublic.headers.get("set-cookie"), /Secure; HttpOnly; SameSite=Lax/);
assert.match((await publicCall("/setup", "POST")).headers.get("location"), /invalid/);
const publicCookie = createdPublic.headers.get("set-cookie").split(";")[0];
assert.equal((await worker.fetch(new Request(publicOrigin + "/api/health", { headers: { cookie: publicCookie } }), publicEnv)).status, 200);
publicDb.close();

const form = new URLSearchParams({
  username: "专注时光",
  password: "test password only",
  code: "test",
});
assert.equal((await call("/api/records")).status, 401);
assert.equal((await call("/api/exams")).status, 401);
assert.equal((await call("/api/exams/e", "PUT", {})).status, 401);
assert.equal((await call("/api/focus_summary")).status, 401);
assert.equal((await call("/static/valley.png")).status, 401);
assert.equal((await call("/static/timing.js")).status, 401);
const loginPage = await (await call("/login")).text();
assert.match(loginPage, /登录/);
assert.match(loginPage, /prefers-color-scheme: dark/);
assert.equal(loginPage.split("data:image/png;base64,").length,3);
assert.doesNotMatch(loginPage, /NIGHT_ART|DAY_ART|BRAND_MARK/);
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
assert.match((await call("/")).headers.get("content-security-policy"), /script-src 'self'/);
const head = await call("/api/records","HEAD");
assert.deepEqual((await (await call("/api/exams")).json()).data, []);
const simulation = {name:" 英语 <一> ",duration:5400000,used:490,alerts:[10,30,10],revision:0,generation:"a",operation:"first"};
const put = changes => call("/api/exams/ex", "PUT", { ...simulation, ...changes });
for(const invalid of [{name: null}, {name:" "}, {name:"a".repeat(101)}, {duration:5400001}, {used:5400001},
    {used:-1}, {used:true}, {alerts:[90]}, {alerts:[-5]}, {alerts:""}, {alerts:[false]}, {revision:"1"},
    {operation:"a/b"},{generation:[]},{revision:2147483648}])
  assert.equal((await put(invalid)).status, 400);
const exam = (await (await put({})).json()).data;
assert.deepEqual(exam,{...simulation,id:"ex",revision:1,name:"英语 <一>",alerts:[30,10]});
assert.deepEqual((await (await put({})).json()).data,exam);
assert.equal((await put({operation:"other"})).status,409);
assert.equal((await put({operation:"rewind",revision:1,used:0})).status,409);
assert.equal((await put({operation:"advance",revision:1,used:3500})).status,200);
const stale=await put({operation:"lost",revision:1,used:3604});
assert.equal(stale.status,409);
assert.equal((await stale.json()).data.used,3500);
assert.equal((await put({operation:"restart",revision:2,used:0,generation:"b"})).status,200);
const remove = (revision) => call("/api/exams/ex","DELETE",{revision,operation:"delete"});
assert.equal((await remove(2)).status,409);
assert.equal((await remove(3)).status,200);
assert.equal((await remove(3)).status,200);
assert.equal((await put({revision:4,operation:"revive"})).status,409);
assert.deepEqual((await (await call("/api/exams")).json()).data,[{id:"ex",revision:4,operation:"delete",deleted:true}]);
assert.equal(sqlite.prepare("SELECT count(*) n FROM sqlite_master WHERE name='exams'").get().n,0);
assert.equal(head.status,200);
assert.equal(await head.text(),"");
for (const path of ["/static/study-night.png", "/static/scenes.js", "/static/garden.svg",
  "/static/timing.js", "/static/timer-tools.js", "/static/timers.css",
  "/static/exam.svg", "/static/archive.js", "/static/ticket.js", "/static/report.js","/static/backup.js"]) {
  assert.equal((await call(path)).status, 200, path);
}
for (const [headers,status] of [[{origin},415],[{origin:"https://other.test","content-type":"application/json"},403]]) {
  const r = await worker.fetch(new Request(origin+"/api/quit",{method:"POST",headers:{cookie,...headers},body:"{}"}),env);
  assert.equal(r.status,status);
}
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
const day = t.slice(0, 10);
const payload = { kind:"done", task:"=A%_读书", planned_minutes:20, actual_minutes:18,
  start_at:day+" 09:01:03", end_at:day+" 09:20:03" };
for (const row of [payload, {...payload,kind:"abandon",reason:"@A%_读书",task:"其他",actual_minutes:2},
                   {...payload, task:"=AB读书",kind:"skip",actual_minutes:3}]) {
  assert.equal((await call("/api/records","POST",row)).status,200);
}
const taskList=await (await call("/api/tasks")).json();
assert.equal(taskList.date,day);
assert.equal(taskList.data.find(row=>row.name===payload.task).today_pomos,1);
assert.equal(taskList.data.find(row=>row.name==="其他").today_pomos,0);
const q = new URLSearchParams({from:day,to:day,hour:9,q:"a%_",limit:1});
const matches = await (await call("/api/records?"+q)).json();
assert.equal(matches.data.length,1);
assert.deepEqual(matches.summary,{count:2,minutes:20,actual_minutes:20,abandons:1});
const exported = await (await call("/api/export?"+q)).json();
assert.equal(exported.length,2);
assert.equal(exported[1].task,payload.task);
q.set("task",payload.task);
const csv = await (await call("/api/export?format=csv&"+q)).text();
assert.match(csv,/"'=A%_读书"/);
assert.equal(csv.split("\r\n").length,2);
const report = await (await call("/api/focus_summary?days=7")).json();
assert.equal(report.data.rows.length,3);
assert.deepEqual(report.data.rows.find(r=>r.task==="其他"),
  {task:"其他",hour:9,minutes:0,actual_minutes:2,abandons:1,count:1});
for (const arg of ["hour=24","to=2026-02-30","from=2025-12-31&to=2025-12-30"]) {
  assert.equal((await call("/api/export?"+arg)).status,400);
}
for (const planned_minutes of [false,true,1.5,[],null,"1.0","1e2"]) {
  assert.equal((await call("/api/records","POST",{...payload,planned_minutes})).status,400);
}
assert.equal((await call("/api/records","POST",{...payload,task:"x".repeat(65536)})).status,413);
await call("/logout", "POST");
assert.equal((await call("/api/tasks")).status, 401);
console.log("Worker tests passed");
