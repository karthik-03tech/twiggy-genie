import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
// Docker ships a prebuilt bundle. Local development builds from source.
if (process.env.TWIGGY_PREBUILT !== "1") await import("./build.js");
const { default: worker } = await import("./dist/server/index.js");
const db = new DatabaseSync(process.env.DB_FILE || "twiggy.sqlite");
db.exec(
  readFileSync("drizzle/0000_accounts.sql", "utf8").replace(
    "CREATE TABLE",
    "CREATE TABLE IF NOT EXISTS",
  ),
);
const DB = {
  prepare: (sql) => ({
    bind: (...args) => ({
      first: () => db.prepare(sql).get(...args),
      run: () => ({ meta: db.prepare(sql).run(...args) }),
    }),
  }),
};
createServer(async (req, res) => {
  try {
    let chunks = [],
      size = 0;
    for await (const c of req) {
      if ((size += c.length) > 32768) {
        res.writeHead(413).end();
        return;
      }
      chunks.push(c);
    }
    const response = await worker.fetch(
      new Request("http://localhost" + req.url, {
        method: req.method,
        headers: req.headers,
        body: size ? Buffer.concat(chunks) : undefined,
      }),
      { DB },
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body)
      for await (const chunk of response.body) {
        if (res.destroyed) break;
        res.write(chunk);
      }
    res.end();
  } catch (e) {
    console.error(e);
    res.end();
  }
}).listen(Number(process.env.PORT || 3000), "0.0.0.0");
