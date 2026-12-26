import html from "./index.html";
import { profile, uuid, check, cart, status } from "./commerce.js";
import { rpc, call, tools } from "./mcp.js";
import { chat } from "./agent.js";
const bytes = (x) => new TextEncoder().encode(x);
const hex = (b) =>
  Array.from(new Uint8Array(b), (i) => i.toString(16).padStart(2, "0")).join(
    "",
  );
const digest = async (x) =>
  hex(await crypto.subtle.digest("SHA-256", bytes(x)));
async function derive(password, id) {
  const key = await crypto.subtle.importKey(
    "raw",
    bytes(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  return hex(
    await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: bytes(id), iterations: 100000 },
      key,
      256,
    ),
  );
}
function events(generator) {
  const iter = generator();
  return new Response(
    new ReadableStream({
      async pull(c) {
        const x = await iter.next();
        if (x.done) c.close();
        else c.enqueue(bytes("data: " + JSON.stringify(x.value) + "\n\n"));
      },
      cancel() {
        return iter.return();
      },
    }),
    {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store, no-transform",
      },
    },
  );
}
const wait = (n) => new Promise((r) => setTimeout(r, n));
const json = (data, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
async function handle(req, { DB }) {
  // Allow installations under a path prefix as well as the domain root.
  const route =
    new URL(req.url).pathname.replace(/^\/genie(?=\/|$)/, "") || "/";
  const path = route.replace(/^\/api\/mcp$/, "/mcp");
  if (path === "/")
    return new Response(html, {
      headers: {
        "Content-Type": "text/html;charset=utf-8",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
      },
    });
  if (path === "/health") return json({ ok: true, storage: !!DB });
  if (path === "/mcp" && req.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  const sql = (q, ...args) => DB.prepare(q).bind(...args);
  const post = req.method === "POST";
  if (!post && req.method !== "GET")
    return json({ error: "Method not allowed" }, 405);
  const body = post ? await req.text() : "";
  check(body.length < 32768, "Too large");
  const b = body ? JSON.parse(body) : {};
  if (post && ["/api/eval/token", "/api/signup", "/api/login"].includes(path)) {
    const guest = path === "/api/eval/token";
    const token = uuid() + uuid(),
      key = await digest(token),
      expiry = Date.now() + 86400000;
    const email = guest ? null : String(b.email).trim().toLowerCase();
    if (!guest)
      check(
        /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) &&
          typeof b.password === "string" &&
          b.password.length >= 10 &&
          b.password.length <= 256,
        "Use a valid email and at least 10 password characters",
      );
    if (path === "/api/login") {
      const row = await sql(
        "SELECT id,password FROM accounts WHERE email=?",
        email,
      ).first();
      const pass = await derive(b.password, row?.id || uuid());
      check(
        row && (await digest(pass)) === (await digest(row.password)),
        "Invalid credentials",
      );
      await sql(
        "UPDATE accounts SET token=?, expires=?, revision=revision+1 WHERE id=?",
        key,
        expiry,
        row.id,
      ).run();
    } else {
      const id = uuid(),
        state = { p: profile(b), lines: {}, orders: [] };
      if (guest && !state.p.address)
        state.p.address = "Demo address, " + state.p.city;
      const result = await sql(
        "INSERT OR IGNORE INTO accounts (id,email,password,token,expires,state) VALUES (?,?,?,?,?,?)",
        id,
        email,
        guest ? null : await derive(b.password, id),
        key,
        expiry,
        JSON.stringify(state),
      ).run();
      check(result.meta.changes, "Email unavailable");
    }
    return json({ token });
  }
  const auth =
    req.headers.get("authorization") || req.headers.get("x-twiggy-token") || "";
  const key = await digest(auth.replace(/^Bearer /i, ""));
  async function read() {
    return sql(
      "SELECT id,state,revision,email FROM accounts WHERE token=? AND expires>?",
      key,
      Date.now(),
    ).first();
  }
  const row = auth && (await read());
  if (!row) return json({ error: "Sign in again" }, 401);
  const s = JSON.parse(row.state);
  // Older accounts used a synthetic city-centre label. Never treat it as a delivery address.
  if (s.p.address === s.p.city + " centre") {
    s.p.address = row.email ? "" : "Demo address, " + s.p.city;
    s.ticket = s.pending = null;
  }
  function summary() {
    return {
      profile: s.p,
      member: !!row.email,
      cart: cart(s),
      order: s.orders[0]
        ? { ...s.orders[0], status: status(s.orders[0]) }
        : null,
    };
  }
  if (path === "/api/state") return json(summary());
  if (path === "/api/events")
    return events(async function* () {
      const id = s.orders[0]?.order_id;
      if (!id) return;
      let prev;
      for (let k = 0; k < 36; k++) {
        const current = k ? await read() : row;
        if (!current) return;
        const o = JSON.parse(current.state).orders.find(
          (x) => x.order_id === id,
        );
        if (!o) return;
        const next = status(o);
        if (prev !== next) yield { order_id: id, status: next };
        if (["DELIVERED", "CANCELLED"].includes(next)) return;
        prev = next;
        await wait(2000);
      }
    });
  if (!post) return json({ error: "POST required" }, 405);
  let result;
  if (path === "/api/logout") {
    await sql(
      "UPDATE accounts SET token=NULL,revision=revision+1 WHERE token=?",
      key,
    ).run();
    return json({ ok: true });
  } else if (path === "/api/profile") {
    const next = profile(b);
    const addressOnly = [
      "city",
      "diet",
      "budget",
      "allergens",
      "lat",
      "lng",
    ].every((k) => JSON.stringify(next[k]) === JSON.stringify(s.p[k]));
    s.p = next;
    if (!addressOnly) {
      s.lines = {};
      s.filters = {};
    }
    s.awaitingAddress = false;
    s.pending = s.ticket = null;
    result = summary();
  } else if (path === "/mcp") result = rpc(s, b);
  else if (path === "/api/chat") {
    check(
      typeof b.message === "string" && b.message.length <= 500,
      "Invalid message",
    );
    result = chat(s, b.message);
  } else if (
    path.startsWith("/api/") &&
    tools.some((t) => t.name === path.slice(5))
  )
    result = call(s, path.slice(5), b);
  else return json({ error: "Unknown route" }, 404);
  const state = JSON.stringify(s);
  if (state !== row.state) {
    const saved = await sql(
      "UPDATE accounts SET state=?,revision=revision+1 WHERE id=? AND revision=?",
      state,
      row.id,
      row.revision,
    ).run();
    if (!saved.meta.changes)
      return json({ error: "Cart changed. Refresh and try again." }, 409);
  }
  if (path === "/api/chat")
    return events(async function* () {
      for (const step of result.trace) yield { step };
      for (const part of result.message.match(/.{1,18}/gu) || []) {
        yield { part };
        await wait(12);
      }
      yield { kind: result.kind, ...summary() };
    });
  return result === null ? new Response(null, { status: 202 }) : json(result);
}
export default {
  async fetch(req, env) {
    try {
      return await handle(req, env);
    } catch (e) {
      if (/D1|SQLITE|undefined|database/i.test(e.message)) {
        console.error(e.message);
        return json({ error: "Storage unavailable" }, 503);
      }
      return json({ error: e.message }, 400);
    }
  },
};
