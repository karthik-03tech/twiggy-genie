import { build } from "esbuild";
import fs from "node:fs";
await build({
  entryPoints: ["worker.js"],
  bundle: true,
  format: "esm",
  outfile: "dist/server/index.js",
  loader: { ".html": "text" },
  minify: true,
});
fs.mkdirSync("dist/.openai", { recursive: true });
if (fs.existsSync(".openai/hosting.json"))
  fs.copyFileSync(".openai/hosting.json", "dist/.openai/hosting.json");
