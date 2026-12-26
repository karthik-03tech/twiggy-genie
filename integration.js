// Uses only demo accounts. Run against your own instance.
import assert from "node:assert/strict";
const base = process.argv[2] || "http://127.0.0.1:3000";
async function send(path, body, token) {
  return fetch(base + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}
const identity = {
  email: crypto.randomUUID() + "@example.invalid",
  password: crypto.randomUUID(),
  city: "Bengaluru",
  diet: "veg",
  budget: 500,
};
const first = (await (await send("signup", identity)).json()).token;
assert.ok(first);
assert.equal(
  (await send("login", { ...identity, password: "wrong-password" })).status,
  400,
);
const key = (await (await send("login", identity)).json()).token;
assert.ok(key && first !== key);
assert.equal((await send("state", null, first)).status, 401);
assert.equal((await send("state")).status, 401);
const second = (await (await send("eval/token", {})).json()).token;
assert.equal(
  (await send("add_to_cart", { dish_id: "D0001" }, key)).status,
  200,
);
assert.equal((await (await send("view_cart", {}, second)).json()).total, 0);
assert.equal((await send("preview_order", {}, key)).status, 400);
async function chatTurn(message) {
  const r = await send("chat", { message }, key);
  assert.equal(r.status, 200);
  return JSON.parse((await r.text()).trim().split("\n\n").at(-1).slice(6));
}
assert.equal((await chatTurn("review cart")).kind, "address");
assert.equal((await chatTurn("yes")).kind, "address");
const updated = await chatTurn("45 Rose Road, Lakeside");
assert.equal(updated.kind, "preview");
assert.equal(updated.cart.total, 343);
assert.equal(updated.order, null);
assert.equal(
  (await (await send("state", null, key)).json()).profile.address,
  "45 Rose Road, Lakeside",
);
assert.notEqual(
  (await (await send("state", null, second)).json()).profile.address,
  updated.profile.address,
);
const { confirmation_id } = await (await send("preview_order", {}, key)).json();
assert.equal(
  (await send("place_order", { confirmation_id }, second)).status,
  400,
);
const requests = await Promise.all(
  Array.from({ length: 4 }, () =>
    send("place_order", { confirmation_id }, key),
  ),
);
assert.equal(requests.filter((r) => r.ok).length, 1);
const order = await requests.find((r) => r.ok).json();
assert.equal(
  (await send("track_order", { order_id: order.order_id }, second)).status,
  400,
);
const events = (await send("events", null, key)).body.getReader();
assert.match(
  new TextDecoder().decode((await events.read()).value),
  /PLACED|ACCEPTED/,
);
await events.cancel();
assert.equal(
  (await send("cancel_order", { order_id: order.order_id }, key)).status,
  200,
);
await send("logout", {}, key);
assert.equal((await send("state", null, key)).status, 401);
console.log(
  "PASS • login rotation, access control, concurrent checkout, stream, cancellation, logout",
);
