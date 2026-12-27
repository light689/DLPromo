// Bound both declared and streamed bodies before parsing login or API data.
export async function readBody(request, limit) {
  function oversized() {
    throw Response.json({ ok: false, error: "请求体过大" }, { status: 413 });
  }
  if (Number(request.headers.get("content-length")) > limit) oversized();
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, text = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel().catch(() => {});
        oversized();
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}
