import { build } from "esbuild";
import { readFileSync, readdirSync } from "node:fs";
const files = {};
const types = {
  html: "text/html;charset=utf-8",
  css: "text/css",
  js: "text/javascript",
  woff2: "font/woff2",
  png: "image/png",
  svg: "image/svg+xml",
  txt: "text/plain;charset=utf-8",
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
  if (key === "/") {
    const logout = `<form method="post" action="/logout" id="logoutForm"><button class="pref danger">注销账号<span>清除本机缓存</span></button></form>`;
    source = Buffer.from(source.toString().replace("<!-- cloud-account -->", logout));
  }
  if (key === "/sw.js")
    source = Buffer.from(source.toString().replace("dlpromo-shell-v", "dlpromo-cloud-v"));
  files[key] = [type, source.toString("base64")];
}
await build({
  entryPoints: ["worker.mjs"],
  bundle: true,
  format: "esm",
  outfile: "dist/worker.js",
  define: {
    LOGIN: JSON.stringify(readFileSync("login.html", "utf8")
      .replace("CAPE_ART", files["/static/cape.png"][1])
      .replace("BRAND_MARK", files["/static/mark.svg"][1])),
    FILES: JSON.stringify(files),
  },
  minify: true,
});
