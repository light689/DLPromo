import { build } from "esbuild";
import { readFileSync, readdirSync } from "node:fs";
const files = {};
const types = {
  html: "text/html;charset=utf-8",
  css: "text/css",
  js: "text/javascript",
  woff2: "font/woff2",
  png: "image/png",
  webmanifest: "application/manifest+json",
};
for (const path of [
  "index.html",
  ...readdirSync("../static").map((f) => "static/" + f),
]) {
  const type = types[path.split(".").pop()];
  if (!type) continue;
  const key =
    path === "index.html"
      ? "/"
      : path === "static/sw.js"
        ? "/sw.js"
        : "/" + path;
  let source = readFileSync("../" + path);
  if (key === "/")
    source = Buffer.from(
      source
        .toString()
        .replace(
          "</header>",
          `<form method="post" action="/logout" onsubmit="return confirm('注销将清除本机离线数据和未同步记录，确定继续？')"><button class="btn btn-sm">注销</button></form></header>`,
        ),
    );
  if (key === "/sw.js")
    source = Buffer.from(
      source
        .toString()
        .replace("dlpromo-shell-v4", "dlpromo-cloud-v5")
        .replace(
          "url.pathname.startsWith('/api/')",
          "url.pathname.startsWith('/api/') || ['/login','/setup','/logout'].includes(url.pathname)",
        )
        .replace(
          "if (!response.ok)",
          "if (response.redirected || response.status === 401) return response; if (!response.ok)",
        ),
    );
  files[key] = [type, source.toString("base64")];
}
await build({
  entryPoints: ["worker.mjs"],
  bundle: true,
  format: "esm",
  outfile: "dist/worker.js",
  define: {
    LOGIN: JSON.stringify(readFileSync("login.html", "utf8")),
    FILES: JSON.stringify(files),
  },
  minify: true,
});
