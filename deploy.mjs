// Publish an independent Worker under your own account with its own D1 database.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import "./build.js";
function wrangler(...args) {
  return execFileSync(
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["--yes", "wrangler@4", ...args],
    {
      encoding: "utf8",
      stdio: ["inherit", "pipe", "inherit"],
      shell: process.platform === "win32",
    },
  );
}
const config = "wrangler.local.json";
if (!fs.existsSync(config)) {
  const settings = JSON.parse(fs.readFileSync("wrangler.jsonc", "utf8"));
  const db = settings.d1_databases[0];
  const output = wrangler("d1", "create", db.database_name);
  const id = output.match(/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/i)?.[0];
  if (!id)
    throw Error(
      "Read the D1 ID from your Cloudflare dashboard and set database_id in wrangler.local.json",
    );
  db.database_id = id;
  settings.name += "-" + id.slice(0, 8);
  fs.writeFileSync(config, JSON.stringify(settings, null, 2));
}
console.log(
  wrangler("d1", "migrations", "apply", "DB", "--remote", "--config", config),
);
console.log(wrangler("deploy", "--config", config));
