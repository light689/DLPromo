function check(condition, error = "参数无效", status = 400) {
  if (!condition) throw Response.json({ ok: false, error }, { status });
}
const ok = (data, extra) => Response.json({ ok: true, data, ...extra });
const iso = (t) => new Date(t).toISOString().slice(0, 10);
function valid(t) {
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(t)) return false;
  const d = Date.parse(t.replace(" ", "T") + "Z");
  return (
    Number.isFinite(d) &&
    new Date(d).toISOString().slice(0, 19).replace("T", " ") === t
  );
}
const trim = (x, n = 500) =>
  String(x ?? "")
    .trim()
    .slice(0, n);
const kinds = ["done", "skip", "abandon"];
export async function api(req, db) {
  const { pathname, searchParams: q } = new URL(req.url);
  const route = req.method + " " + pathname.slice(5);
  const stmt = (sql, ...args) =>
    args.length ? db.prepare(sql).bind(...args) : db.prepare(sql);
  const all = async (...a) => (await stmt(...a).all()).results;
  const first = (...a) => stmt(...a).first();
  const num = (key, d, min, max) =>
    Math.max(min, Math.min(max, parseInt(q.get(key), 10) || d));
  const now = Date.now() + num("tz_offset", 0, -1440, 1440) * 60000;
  const date = (i) => iso(now + i * 86400000);
  const days = num(
    "days",
    route === "GET stats" ? 365 : route === "GET insights" ? 30 : 1,
    route === "GET stats" ? 7 : 1,
    730,
  );
  const since = date(1 - days),
    until = date(1);
  const series = (fn) =>
    Array.from({ length: days }, (_, i) => fn(date(i - days + 1)));
  let b = {};
  if (req.method !== "GET") {
    check(
      !req.headers.has("origin") ||
        req.headers.get("origin") === new URL(req.url).origin,
      "来源无效",
      403,
    );
    check(Number(req.headers.get("content-length")) <= 65536, "请求过大", 413);
    if (req.body) b = await req.json().catch(() => null);
    check(b && typeof b === "object" && !Array.isArray(b));
  }
  const id = Number(pathname.split("/").pop());
  const reason = trim(b.reason);
  const found = (row) => {
    check(row, "记录不存在", 404);
    return ok(row);
  };
  for (const key of ["event_id", "session_id"])
    if (b[key] != null)
      check(typeof b[key] === "string" && /^[\w-]{1,128}$/.test(b[key]));
  if (route === "GET health")
    return ok(undefined, { db: !!(await first("SELECT 1")) });
  if (route === "GET records" || route === "GET quit_logs") {
    const rec = route === "GET records";
    const table = rec ? "records" : "quit_logs";
    const conditions = ["1"],
      args = [];
    function filter(sql, key) {
      if (q.get(key)) {
        conditions.push(sql);
        args.push(q.get(key));
      }
    }
    if (rec) {
      if (kinds.includes(q.get("kind"))) filter("kind=?", "kind");
      filter("end_at>=?", "from");
      filter("end_at<=?", "to");
    } else filter("substr(quit_at,1,10)=?", "date");
    const where = " FROM " + table + " WHERE " + conditions.join(" AND ");
    const { total } = await first("SELECT count(*) total" + where, ...args);
    return ok(
      await all(
        "SELECT *" +
          where +
          " ORDER BY " +
          (rec ? "end_at" : "quit_at") +
          " DESC,id DESC LIMIT ? OFFSET ?",
        ...args,
        num("limit", rec ? 100 : 50, 1, rec ? 1000 : 500),
        num("offset", 0, 0, 2147483647),
      ),
      { total },
    );
  }
  if (route === "POST records" || /^PATCH records\/\d+$/.test(route)) {
    const edit = req.method === "PATCH";
    const old = edit ? await first("SELECT * FROM records WHERE id=?", id) : {};
    check(old, "记录不存在", 404);
    const p = { ...old, ...b };
    const { kind, start_at, end_at } = p;
    const planned = Number(p.planned_minutes),
      actual =
        p.actual_minutes === undefined || p.actual_minutes === ""
          ? kind === "abandon"
            ? 0
            : planned
          : Number(p.actual_minutes);
    check(
      kinds.includes(kind) &&
        Number.isInteger(planned) &&
        planned >= 1 &&
        planned <= 600 &&
        Number.isInteger(actual) &&
        actual >= 0 &&
        actual <= 600,
    );
    check(valid(start_at) && valid(end_at) && end_at >= start_at, "时间无效");
    check(kind !== "abandon" || trim(p.reason), "放弃记录必须填写原因");
    const args = [
      kind,
      trim(p.task, 200),
      planned,
      actual,
      trim(p.reason),
      start_at,
      end_at,
    ];
    return found(
      edit
        ? await first(
            "UPDATE records SET kind=?,task=?,planned_minutes=?,actual_minutes=?,reason=?,start_at=?,end_at=? WHERE id=? RETURNING *",
            ...args,
            id,
          )
        : await first(
            "INSERT INTO records(kind,task,planned_minutes,actual_minutes,reason,start_at,end_at,session_id) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(session_id) DO UPDATE SET session_id=excluded.session_id RETURNING *",
            ...args,
            p.session_id ?? null,
          ),
    );
  }
  if (/^DELETE records\/\d+$/.test(route))
    return found(
      await first("DELETE FROM records WHERE id=? RETURNING id", id),
    );
  if (route === "POST quit") {
    const t =
      b.quit_at || new Date().toISOString().slice(0, 19).replace("T", " ");
    check(valid(t));
    return found(
      await first(
        "INSERT INTO quit_logs(quit_at,reason,event_id) VALUES(?,?,?) ON CONFLICT(event_id) DO UPDATE SET reason=coalesce(nullif(excluded.reason,''),quit_logs.reason) RETURNING *",
        t,
        reason,
        b.event_id ?? null,
      ),
    );
  }
  if (/^PATCH quit_logs\/\d+$/.test(route)) {
    check((b.quit_at || "reason" in b) && (!b.quit_at || valid(b.quit_at)));
    return found(
      await first(
        "UPDATE quit_logs SET quit_at=coalesce(?,quit_at),reason=coalesce(?,reason) WHERE id=? RETURNING *",
        b.quit_at || null,
        "reason" in b ? reason : null,
        id,
      ),
    );
  }
  if (/^DELETE quit_logs\/\d+$/.test(route)) {
    check(reason, "请填写删除理由");
    const [log, del] = await db.batch([
      stmt(
        "INSERT INTO quit_deletes(quit_log_id,reason,date) SELECT id,?,date('now') FROM quit_logs WHERE id=? AND (SELECT count(*) FROM quit_deletes WHERE date=date('now'))<3",
        reason,
        id,
      ),
      stmt(
        "DELETE FROM quit_logs WHERE id=? AND EXISTS(SELECT 1 FROM quit_deletes WHERE quit_log_id=?)",
        id,
        id,
      ),
    ]);
    check(
      del.meta.changes ||
        !(await first("SELECT 1 FROM quit_logs WHERE id=?", id)),
      "今日删除次数已达上限（3次）",
      429,
    );
    check(log.meta.changes, "记录不存在", 404);
    return ok();
  }
  if (route === "GET tasks") return ok(await all(TASK_SQL, until));
  if (["PUT tasks", "DELETE tasks"].includes(route)) {
    check(
      typeof b.name === "string" &&
        b.name.trim() &&
        b.name.trim().length <= 200,
    );
    if (req.method === "PUT") {
      const target = Number(b.target_pomos);
      check(Number.isInteger(target) && target > 0 && target <= 10000);
      await stmt(
        "INSERT OR REPLACE INTO task_goals(name,target_pomos) VALUES(?,?)",
        b.name.trim(),
        target,
      ).run();
    } else
      await stmt("DELETE FROM task_goals WHERE name=?", b.name.trim()).run();
    return ok();
  }
  if (route === "GET export") {
    const rows = await all("SELECT * FROM records ORDER BY end_at DESC");
    const csv = q.get("format") === "csv";
    const keys =
      "id kind task planned_minutes actual_minutes reason start_at end_at created_at".split(
        " ",
      );
    const escape = (v) =>
      '"' +
      String(v)
        .replace(/^([=+@\-\t\r])/, "'$1")
        .replaceAll('"', '""') +
      '"';
    const out = csv
      ? "\ufeff" +
        [
          keys.join(","),
          ...rows.map((r) => keys.map((k) => escape(r[k])).join(",")),
        ].join("\r\n")
      : JSON.stringify(rows);
    return new Response(out, {
      headers: {
        "content-type": csv ? "text/csv;charset=utf-8" : "application/json",
        "content-disposition":
          "attachment; filename=pomodoro." + (csv ? "csv" : "json"),
      },
    });
  }
  if (route === "GET insights" || route === "GET session_meta") {
    const rows = await all(
      "SELECT quit_at,reason FROM quit_logs WHERE quit_at>=? AND quit_at<?",
      since,
      until,
    );
    const daily = {},
      reasons = new Map(),
      hours = Array(24).fill(0);
    let unlabelled = 0;
    for (const { quit_at, reason } of rows) {
      const d = quit_at.slice(0, 10);
      daily[d] = (daily[d] || 0) + 1;
      hours[+quit_at.slice(11, 13)]++;
      if (reason) reasons.set(reason, (reasons.get(reason) || 0) + 1);
      else unlabelled++;
    }
    if (route === "GET session_meta")
      return ok({
        days,
        items: series((date) => ({ date, quit_count: daily[date] || 0 })),
      });
    return ok({
      days,
      total: rows.length,
      unlabelled,
      reasons: Array.from(reasons, ([reason, count]) => ({ reason, count }))
        .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason))
        .slice(0, 5),
      hours: hours.map((count, hour) => ({ hour, count })),
      peak_hour: rows.length ? hours.indexOf(Math.max(...hours)) : null,
      active_days: Object.keys(daily).length,
      average_per_day: +(rows.length / days).toFixed(1),
    });
  }
  if (route === "GET stats") {
    const rows = await all(
      "SELECT substr(end_at,1,10) date,sum(CASE WHEN kind!='abandon' THEN planned_minutes ELSE 0 END) minutes,sum(actual_minutes) actual_minutes,count(*) count,sum(kind='abandon') abandons,sum(kind='done') done,sum(kind='skip') skip FROM records WHERE end_at<? GROUP BY 1 ORDER BY 1",
      until,
    );
    const byDate = new Map(rows.map((r) => [r.date, r]));
    const daily = series(
      (date) =>
        byDate.get(date) || {
          date,
          minutes: 0,
          count: 0,
          abandons: 0,
          actual_minutes: 0,
        },
    );
    const sum = (key, start = "") =>
      rows.reduce((n, r) => n + (r.date >= start ? r[key] : 0), 0);
    let current_streak = 0,
      streak = 0,
      run = 0,
      last;
    for (const r of rows)
      if (r.minutes) {
        run = Date.parse(r.date) - last === 86400000 ? run + 1 : 1;
        last = Date.parse(r.date);
        streak = Math.max(run, streak);
      }
    if (last >= Date.parse(date(-1))) current_streak = run;
    const counts = {
      done: sum("done", since),
      skip: sum("skip", since),
      abandon: sum("abandons", since),
    };
    const data = {
      daily,
      days,
      counts,
      current_streak,
      streak,
      longest_streak: streak,
    };
    for (const k of ["minutes", "actual_minutes"]) {
      data[k === "minutes" ? "total_minutes" : k] = sum(k, since);
      data["today_" + k] = sum(k, date(0));
      data["week_" + k] = sum(k, date(-((new Date(now).getUTCDay() + 6) % 7)));
      data["alltime_" + k] = sum(k);
      data[k === "minutes" ? "avg30" : "avg30_actual"] = +(
        sum(k, date(-29)) / 30
      ).toFixed(1);
    }
    return ok(data);
  }
  check(false, "接口不存在", 404);
}
const TASK_SQL = `WITH totals AS (
            SELECT task AS name,
                   SUM(CASE WHEN kind IN ('done','skip') THEN 1 ELSE 0 END) AS completed_pomos,
                   SUM(CASE WHEN kind IN ('done','skip') THEN planned_minutes ELSE 0 END) AS credited_minutes,
                   SUM(actual_minutes) AS actual_minutes,
                   SUM(CASE WHEN kind='abandon' THEN 1 ELSE 0 END) AS abandons
            FROM records WHERE task != '' AND end_at < ? GROUP BY task
        ), names AS (SELECT name FROM task_goals UNION SELECT name FROM totals)
        SELECT names.name, goals.target_pomos,
               COALESCE(t.completed_pomos,0) AS completed_pomos,
               COALESCE(t.credited_minutes,0) AS credited_minutes,
               COALESCE(t.actual_minutes,0) AS actual_minutes,
               COALESCE(t.abandons,0) AS abandons
        FROM names LEFT JOIN task_goals goals ON goals.name=names.name
                   LEFT JOIN totals t ON t.name=names.name
        ORDER BY goals.target_pomos IS NULL, names.name`;
