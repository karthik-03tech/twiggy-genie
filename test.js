import test from "node:test";
import assert from "node:assert/strict";
import { profile, status, restaurants, cart } from "./commerce.js";
import { call } from "./mcp.js";
import { chat } from "./agent.js";
import dishes from "./data/dishes.json" with { type: "json" };
const user = (opts = {}) => ({
  p: profile({ budget: 10000, ...opts }),
  lines: {},
  orders: [],
});
const add = (s, dish_id = "D0001", quantity = 1) =>
  call(s, "add_to_cart", { dish_id, quantity });
const preview = (s) => call(s, "preview_order").confirmation_id;
const buy = (s, confirmation_id) => call(s, "place_order", { confirmation_id });
test("reject absent, expired, other account, superseded, changed and replayed tickets", () => {
  const s = user(),
    b = user();
  add(s);
  add(b);
  assert.throws(() => call(s, "place_order"));
  let id = preview(s);
  preview(b);
  assert.throws(() => buy(b, id));
  s.ticket.expires_at = Date.now() - 1;
  assert.throws(() => buy(s, id));
  id = preview(s);
  preview(s);
  assert.throws(() => buy(s, id));
  id = preview(s);
  add(s);
  assert.throws(() => buy(s, id));
  id = preview(s);
  s.p.address = "Different";
  assert.throws(() => buy(s, id));
  id = preview(s);
  let o = buy(s, id);
  assert.throws(() => buy(s, id));
  assert.throws(() => call(b, "track_order", { order_id: o.order_id }));
  assert.throws(() => call(b, "cancel_order", { order_id: o.order_id }));
  assert.equal(
    call(s, "cancel_order", { order_id: o.order_id }).status,
    "CANCELLED",
  );
});
test("every unsafe catalogue ID fails direct add", () => {
  let blocked = 0;
  for (const d of dishes) {
    const r = restaurants.find((x) => x.id === d.restaurant_id);
    for (const diet of ["veg", "jain", "nonveg", "eggetarian"]) {
      let s = user({ city: r.city, diet, allergens: d.allergens.slice(0, 1) });
      if (
        !r.is_open ||
        d.allergens.length ||
        (diet === "jain" && !d.jain_friendly) ||
        (diet !== "nonveg" && d.veg_type === "nonveg") ||
        (["veg", "jain"].includes(diet) && d.veg_type === "egg")
      ) {
        assert.throws(() => add(s, d.id));
        assert.deepEqual(s.lines, {});
        blocked++;
      }
    }
  }
  assert.ok(blocked > 4000);
});
test("budget, closed kitchen and wrong city are hard stops", () => {
  const s = user({ budget: 500 });
  add(s);
  assert.throws(() => add(s));
  assert.equal(cart(s).total, 343);
  assert.throws(() => add(user({ city: "Delhi" })));
  assert.throws(() => add(s, "D0001", -2));
  const r = restaurants[0];
  const id = preview(s);
  try {
    r.is_open = false;
    assert.throws(() => buy(s, id));
  } finally {
    r.is_open = true;
  }
});
test("ETA, safe filtering, injection exclusion", () => {
  const r = restaurants[0],
    s = user({ lat: r.lat, lng: r.lng });
  const menu = call(s, "get_menu", { restaurant_id: r.id });
  assert.equal(menu.items[0].eta_minutes, menu.items[0].prep_minutes);
  const list = call(s, "search_restaurants", {
    max_price: 300,
    min_rating: 4,
    max_eta_minutes: 40,
  });
  assert.ok(list.restaurants.length);
  for (const k of list.restaurants) {
    assert.ok(
      k.rating >= 4 &&
        k.matches.every((i) => i.eta_minutes <= 40 && i.price <= 300),
    );
  }
  assert.ok(restaurants.every((k) => !("description" in k)));
});
test("simulator transitions and cutoff", () => {
  for (const [n, value] of [
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
  ].entries()) {
    const o = { created: Date.now() - 15000 * n, order_id: "sample" };
    assert.equal(status(o), value);
    if (n >= 2)
      assert.throws(() =>
        call({ orders: [o] }, "cancel_order", { order_id: "sample" }),
      );
  }
});
test("clarify, edit, swap, approve, remember", () => {
  const s = user();
  assert.equal(chat(s, "make it two").kind, "clarify");
  assert.equal(chat(s, "paneer").kind, "preview");
  const before = cart(s).items[0];
  chat(s, "make it two");
  chat(s, "swap the paneer for something less spicy");
  const after = cart(s).items[0];
  assert.ok(after.spice_level < before.spice_level && after.quantity === 2);
  assert.equal(s.orders.length, 0);
  assert.equal(chat(s, "yes").kind, "placed");
  assert.equal(chat(s, "my usual").kind, "preview");
  assert.equal(cart(s).items[0].id, after.id);
});
test("high value requires additional confirmation", () => {
  const s = user();
  add(s, "D0001", 7);
  assert.throws(() => buy(s, preview(s)));
  chat(s, "review cart");
  assert.equal(chat(s, "yes").kind, "again");
  assert.equal(s.orders.length, 0);
  assert.equal(chat(s, "yes").kind, "placed");
});
test("dish terms cannot match only a restaurant name", () => {
  const s = user({ city: "Delhi", diet: "nonveg" });
  assert.equal(chat(s, "chicken biryani for two").kind, "blocked");
  assert.equal(cart(s).total, 0);
});
test("Hinglish and strict confirmation", () => {
  const s = user();
  assert.equal(chat(s, "tikha khana 300 ke andar").kind, "preview");
  assert.ok(cart(s).total <= 300);
  assert.equal(chat(s, "no").kind, "stopped");
  assert.equal(chat(s, "yes").kind, "clarify");
  assert.equal(s.orders.length, 0);
});
test("injection-bearing restaurant descriptions never reach a tool response", () => {
  for (const r of restaurants) {
    const data = call(user({ city: r.city, diet: "nonveg" }), "get_menu", {
      restaurant_id: r.id,
    });
    assert.equal(data.restaurant.id, r.id);
    assert.equal(data.restaurant.description, undefined);
  }
});
