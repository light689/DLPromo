import { api } from "./api.mjs";
import { readBody } from "./body.mjs";
const encode = (s) => new TextEncoder().encode(s);
const hex = (b) =>
  Array.from(new Uint8Array(b), (v) => v.toString(16).padStart(2, "0")).join(
    "",
  );
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const hash = async (s) => hex(await crypto.subtle.digest("SHA-256", encode(s)));
async function derive(password, salt) {
  const key = await crypto.subtle.importKey(
    "raw",
    encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: encode(salt), iterations: 100000 },
    key,
    256,
  );
  return hex(bits);
}
const equal = (a, b) => crypto.subtle.timingSafeEqual(encode(a), encode(b));
const cookie = (token, age) =>
  "__Host-dlpromo=" +
  token +
  "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=" +
  age;
const redirect = (path, headers = {}) =>
  new Response(null, { status: 303, headers: { location: path, ...headers } });
const fail = (status = 401) =>
  Response.json({ ok: false, error: "请先登录" }, { status });
async function handle(req, env) {
  const url = new URL(req.url),
    path = url.pathname,
    db = env.DB;
  // HOST is optional for a self-hosted deployment, and remains enforced when configured.
  if (env.HOST && url.hostname !== env.HOST) return fail(403);
  if (
    !["GET", "HEAD"].includes(req.method) &&
    req.headers.get("origin") !== url.origin
  )
    return fail(403);
  const now = Math.floor(Date.now() / 1000);
  const sid = req.headers
    .get("cookie")
    ?.match(/(?:^|;\s*)__Host-dlpromo=([a-f0-9]{64})(?:;|$)/)?.[1];
  const digest = sid ? await hash(sid) : null;
  if (path === "/logout" && req.method === "POST") {
    if (digest)
      await db
        .prepare("DELETE FROM sessions WHERE digest=?")
        .bind(digest)
        .run();
    return redirect("/login", {
      "Set-Cookie": cookie("", 0),
      "Clear-Site-Data": '"cache", "storage"',
    });
  }
  if (path === "/login" || path === "/setup") {
    const setup = path === "/setup";
    if (req.method === "GET" || req.method === "HEAD") {
      const errors = {
        invalid: "账号、密码或激活码有误，或已完成激活。",
        limit: "尝试次数过多，请在 10 分钟后重试。",
      };
      const type = url.searchParams.get("error");
      const error = Object.hasOwn(errors, type) ? errors[type] : "";
      return new Response(
        LOGIN.replaceAll("TITLE", setup ? "设置用户名和密码" : "登录")
          .replace("MESSAGE", String(error))
          .replace(
            "EXTRA",
            setup
              ? '<label>一次性激活码<input required name="code" autocomplete="off"></label>'
              : "",
          )
          .replace("MODE", setup ? "new" : "current")
          .replace(
            "LINK",
            setup
              ? '<a href="/login">返回登录</a>'
              : '<a href="/setup">首次使用，设置用户名和密码</a>',
          )
          .replace("BRAND_MARK", FILES["/static/mark.svg"][1])
          .replace("DAY_ART", FILES["/static/valley.png"][1])
          .replace("NIGHT_ART", FILES["/static/valley-night.png"][1]),
        { headers: { "content-type": "text/html;charset=utf-8" } },
      );
    }
    if (
      req.method !== "POST" ||
      req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
        "application/x-www-form-urlencoded" ||
      Number(req.headers.get("content-length")) > 4096
    )
      return fail(400);
    const ip = await hash(req.headers.get("cf-connecting-ip") || "local");
    const { n } = await db
      .prepare(
        "INSERT INTO attempts VALUES (?,1,?) ON CONFLICT(ip) DO UPDATE SET n=CASE WHEN until_at<=? THEN 1 ELSE n+1 END,until_at=CASE WHEN until_at<=? THEN excluded.until_at ELSE until_at END RETURNING n",
      )
      .bind(ip, now + 600, now, now)
      .first();
    if (n > 10) return redirect(path + "?error=limit");
    const form = new URLSearchParams(await readBody(req, 4096)),
      username = (form.get("username") || "").trim().normalize("NFC"),
      pw = form.get("password"),
      invalid = () => redirect(path + "?error=invalid");
    if (
      !username ||
      username.length > 64 ||
      !pw ||
      pw.length < 12 ||
      pw.length > 128
    )
      return invalid();
    if (setup) {
      // Public deployments use an encrypted activation secret; the digest
      // binding remains supported for existing, separately configured instances.
      const configuredHash = typeof env.ACTIVATION_HASH === "string" &&
        /^[a-f0-9]{64}$/.test(env.ACTIVATION_HASH) ? env.ACTIVATION_HASH : null;
      const configuredCode = typeof env.ACTIVATION_CODE === "string" &&
        /^[a-fA-F0-9]{64}$/.test(env.ACTIVATION_CODE) ? env.ACTIVATION_CODE : null;
      const expected = configuredHash || (configuredCode ? await hash(configuredCode) : null);
      if (!expected || !equal(await hash((form.get("code") || "").trim()), expected))
        return invalid();
      const salt = random(),
        verifier = await derive(pw, salt);
      const result = await db
        .prepare(
          "INSERT OR IGNORE INTO owner(id,salt,verifier,username) VALUES (1,?,?,?)",
        )
        .bind(salt, verifier, username)
        .run();
      if (!result.meta.changes) return invalid();
    } else {
      const owner = await db.prepare("SELECT * FROM owner WHERE id=1").first();
      if (
        !owner ||
        owner.username !== username ||
        !equal(await derive(pw, owner.salt), owner.verifier)
      )
        return invalid();
    }
    const token = random(),
      age = 7 * 86400;
    await db.batch([
      db
        .prepare("DELETE FROM attempts WHERE ip=? OR until_at<=?")
        .bind(ip, now),
      db.prepare("DELETE FROM sessions WHERE expires<=?").bind(now),
      db
        .prepare("INSERT INTO sessions VALUES (?,?)")
        .bind(await hash(token), now + age),
    ]);
    return redirect("/", { "Set-Cookie": cookie(token, age) });
  }
  if (
    !digest ||
    !(await db
      .prepare("SELECT 1 FROM sessions WHERE digest=? AND expires>?")
      .bind(digest, now)
      .first())
  )
    return path === "/" ? redirect("/login") : fail();
  if (path.startsWith("/api/")) return api(req, db, env.EXAMS);
  if (req.method !== "GET" && req.method !== "HEAD") return fail(405);
  const file = FILES[path];
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(
    Uint8Array.from(atob(file[1]), (c) => c.charCodeAt(0)),
    { headers: { "content-type": file[0] } },
  );
}
export default {
  async fetch(req, env) {
    let response;
    try {
      response = await handle(req, env);
    } catch (e) {
      response =
        e instanceof Response
          ? e
          : Response.json({ ok: false, error: "服务错误" }, { status: 500 });
    }
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set("X-Frame-Options", "DENY");
    response.headers.set("Referrer-Policy", "same-origin");
    response.headers.set(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    return req.method === "HEAD" ? new Response(null, response) : response;
  },
};
