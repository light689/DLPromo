// Per-exam optimistic concurrency. A checkpoint is elapsed time, never a live
// deadline. Only an explicit reset (new generation) can move progress backwards.
const identifier = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(s);

function unpack({ id, revision, operation, name, generation, duration, used, alerts }) {
  const keys = { id, revision, operation };
  return name === null
    ? { ...keys, deleted: true }
    : { ...keys, generation, name, duration, used, alerts: JSON.parse(alerts) };
}

export async function exams(req, db, body) {
  const error = (message, status = 400) => Response.json({ ok: false, error: message }, { status });
  if (!db) return error("考试同步暂不可用", 503);
  const path = new URL(req.url).pathname;
  if (path === "/api/exams" && ["GET", "HEAD"].includes(req.method)) {
    const rows = await db.prepare("SELECT * FROM exams ORDER BY rowid").all();
    return Response.json({ ok: true, data: rows.results.map(unpack) });
  }
  const id = path.slice("/api/exams/".length);
  if (!identifier(id) || !["PUT", "DELETE"].includes(req.method)) return error("考试不存在", 404);
  const { revision, operation } = body;
  if (!identifier(operation) || !Number.isSafeInteger(revision) || revision < 0 || revision > 2147483647)
    return error("考试版本无效");
  let fields = [null, null, null, null, null];
  if (req.method === "PUT") {
    const { generation, duration, used, alerts } = body;
    const name = body.name?.trim();
    if (!name || name.length > 100 || /[\x00-\x1f\ud800-\udfff]/u.test(name) || !identifier(generation))
      return error("考试名称或轮次无效");
    if (!Number.isInteger(duration) || duration < 60000 || duration > 86400000 || duration % 60000 ||
        !Number.isInteger(used) || used < 0 || used > duration)
      return error("考试时长或进度无效");
    if (!Array.isArray(alerts) || alerts.length > 8 || alerts.some(
      (v) => !Number.isInteger(v) || v < 1 || v * 60000 >= duration))
      return error("考试提醒无效");
    fields = [generation, name, duration, used, JSON.stringify([...new Set(alerts)].sort((a, b) => b - a))];
  }
  // Each decision is one atomic write, including concurrent first uploads.
  const result = revision === 0
    ? await db.prepare(`INSERT INTO exams (id,revision,operation,generation,name,duration,used,alerts)
        VALUES (?,1,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING RETURNING *`)
        .bind(id,operation,...fields).first()
    : await db.prepare(`UPDATE exams SET revision=revision+1,operation=?,generation=?,name=?,duration=?,used=?,alerts=?
        WHERE id=? AND revision=? AND name IS NOT NULL AND (generation IS NOT ? OR used<=?) RETURNING *`)
        .bind(operation,...fields,id,revision,fields[0],fields[3]).first();
  if (result) return Response.json({ ok: true, data: unpack(result) });
  const current = await db.prepare("SELECT * FROM exams WHERE id=?").bind(id).first();
  // A lost response is safe to retry even after a delete.
  if (current && current.operation === operation && current.revision === revision + 1)
    return Response.json({ ok: true, data: unpack(current) });
  return Response.json({ ok: false, conflict: true, error: "考试已在其他设备更新",
    data: current ? unpack(current) : null }, { status: 409 });
}
