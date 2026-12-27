import { readFileSync } from "node:fs";

const config = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
const ids = [...config.matchAll(/^\s*database_id\s*=\s*(["'])([^"']+)\1\s*(?:#.*)?$/gm)].map(([_, quote, id]) => id);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
if (ids.length !== 2 || ids.some(id => !uuid.test(id) || id.startsWith("00000000-0000-0000-0000-00000000000")) ||
    new Set(ids).size !== 2) {
  console.error("Configure two distinct D1 database IDs in your own account before deploying. Use the Deploy to Cloudflare button or follow the CLI guide.");
  process.exit(1);
}
