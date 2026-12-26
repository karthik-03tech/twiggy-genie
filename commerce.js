import raw from "./data/restaurants.json" with { type: "json" };
import dishes from "./data/dishes.json" with { type: "json" };
export const restaurants = raw.map(({ description, ...r }) => r);
export const cities = {
  Bengaluru: [12.972, 77.595],
  Mumbai: [19.076, 72.878],
  Delhi: [28.614, 77.209],
  Hyderabad: [17.385, 78.487],
  Chennai: [13.083, 80.271],
  Pune: [18.52, 73.857],
};
export const uuid = () => crypto.randomUUID();
export function check(condition, message) {
  if (!condition) throw new Error(message);
}
export function normalize(a) {
  check(typeof a === "string", "Invalid allergen");
  return a
    .toLowerCase()
    .trim()
    .replace(/[ -]/g, "_")
    .replace(/s$/, "")
    .replace(/^milk$/, "dairy")
    .replace(/^groundnut$/, "peanut");
}
export function validAddress(value, city) {
  if (typeof value !== "string") return false;
  const a = value.trim().replace(/\s+/g, " ");
  if (a.length < 6 || a.length > 240 || !/[\p{L}]/u.test(a) || !/[ ,]/.test(a))
    return false;
  if (
    /^(?:yes|no(?![. ]+\d)|cancel|confirm|address|change address|my address|place order|deliver here|my home|city centre|not now|skip|no thanks|current location|where am i|what is|show my|i don.t know)\b/i.test(
      a,
    ) ||
    a.endsWith("?")
  )
    return false;
  return (
    !Object.keys(cities).some(
      (c) => c !== city && new RegExp("\\b" + c + "\\b", "i").test(a),
    ) && a.toLowerCase() !== city.toLowerCase() + " centre"
  );
}
export function profile({
  city = "Bengaluru",
  diet = "veg",
  address = "",
  budget = 500,
  allergens = [],
  lat,
  lng,
}) {
  city = Object.keys(cities).find(
    (c) =>
      c.toLowerCase() ===
      String(city).toLowerCase().replace("bangalore", "bengaluru"),
  );
  check(
    city &&
      ["veg", "jain", "nonveg", "eggetarian"].includes(diet) &&
      Number.isInteger(budget) &&
      budget > 0 &&
      typeof address === "string" &&
      address.length <= 240 &&
      Array.isArray(allergens),
    "Invalid profile",
  );
  if (lat == null && lng == null) [lat, lng] = cities[city];
  check(
    Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180,
    "Invalid location",
  );
  address = address.trim();
  check(
    !address || validAddress(address, city),
    "Enter a building or street and area in " + city + ".",
  );
  return {
    city,
    diet,
    address,
    budget,
    lat,
    lng,
    allergens: allergens.map(normalize),
  };
}
const menu = new Map(dishes.map((d) => [d.id, d]));
const kitchens = new Map(restaurants.map((r) => [r.id, r]));
function safe(d, p) {
  const tags = new Set(d.allergens);
  if (/paneer|rasmalai|butter|custard/i.test(d.name)) tags.add("dairy");
  if (/prawn|crab/i.test(d.name)) tags.add("shellfish");
  if (/peanut/i.test(d.name)) tags.add("peanut");
  if (d.veg_type === "egg") tags.add("egg");
  return (
    (p.diet === "nonveg" ||
      d.veg_type === "veg" ||
      (p.diet === "eggetarian" && d.veg_type === "egg")) &&
    (p.diet !== "jain" || d.jain_friendly) &&
    !p.allergens.some((a) =>
      a === "nut"
        ? tags.has("peanut") || tags.has("tree_nut")
        : ![
            "peanut",
            "soy",
            "dairy",
            "egg",
            "shellfish",
            "tree_nut",
            "gluten",
          ].includes(a) || tags.has(a),
    )
  );
}
function detail(d, p) {
  const r = kitchens.get(d.restaurant_id),
    rad = Math.PI / 180;
  const km =
    12742 *
    Math.asin(
      Math.min(
        1,
        Math.sqrt(
          Math.sin(((r.lat - p.lat) * rad) / 2) ** 2 +
            Math.cos(p.lat * rad) *
              Math.cos(r.lat * rad) *
              Math.sin(((r.lng - p.lng) * rad) / 2) ** 2,
        ),
      ),
    );
  const travel_minutes = Math.ceil(km * 3);
  return {
    ...d,
    restaurant: r.name,
    travel_minutes,
    eta_minutes: d.prep_minutes + travel_minutes,
  };
}
export function cart(s, lines = s.lines) {
  const items = Object.entries(lines).map(([id, quantity]) => {
    const d = menu.get(id);
    check(d, "Unknown dish");
    const r = kitchens.get(d.restaurant_id);
    check(
      r.city === s.p.city && r.is_open,
      "Restaurant closed or outside your city",
    );
    check(safe(d, s.p), "Blocked by diet or allergen restrictions");
    check(
      Number.isInteger(quantity) && quantity > 0 && quantity <= 100,
      "Quantity must be 1–100",
    );
    return { ...detail(d, s.p), quantity };
  });
  check(
    new Set(items.map((i) => i.restaurant_id)).size <= 1,
    "Choose one kitchen per order",
  );
  return {
    items,
    total: items.reduce((n, i) => n + i.price * i.quantity, 0),
    eta_minutes: Math.max(0, ...items.map((i) => i.eta_minutes)),
  };
}
const stages = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];
export function status(o) {
  return o.cancelled
    ? "CANCELLED"
    : stages[Math.min(4, Math.floor((Date.now() - o.created) / 15000))];
}
export function execute(s, name, a) {
  const p = s.p;
  switch (name) {
    case "search_restaurants":
    case "get_menu": {
      const results = [];
      if (name === "get_menu")
        check(kitchens.has(a.restaurant_id), "Unknown restaurant");
      for (const r of restaurants) {
        if (
          r.city !== p.city ||
          (a.city && a.city.toLowerCase() !== r.city.toLowerCase()) ||
          (a.restaurant_id && r.id !== a.restaurant_id) ||
          (!r.is_open && name === "search_restaurants") ||
          (a.cuisine &&
            !r.cuisine.toLowerCase().includes(a.cuisine.toLowerCase())) ||
          r.rating < (a.min_rating || 0)
        )
          continue;
        const items = dishes
          .filter(
            (d) =>
              d.restaurant_id === r.id &&
              safe(d, p) &&
              safe(d, {
                diet: a.diet || (a.veg ? "veg" : "nonveg"),
                allergens: (a.exclude_allergens || []).map(normalize),
              }) &&
              (!a.veg || d.veg_type === "veg") &&
              d.price <= (a.max_price ?? Infinity) &&
              d.spice_level >= (a.min_spice || 0) &&
              d.spice_level <= (a.max_spice ?? 5) &&
              (!a.dish_query ||
                a.dish_query
                  .toLowerCase()
                  .split(/\s+/)
                  .every((w) => d.name.toLowerCase().includes(w))) &&
              (!a.query ||
                a.query
                  .toLowerCase()
                  .split(/\s+/)
                  .every((w) =>
                    (r.name + " " + d.name + " " + r.cuisine)
                      .toLowerCase()
                      .includes(w),
                  )),
          )
          .map((d) => detail(d, p))
          .filter((i) => i.eta_minutes <= (a.max_eta_minutes ?? Infinity))
          .sort((x, y) => y.rating - x.rating || x.price - y.price);
        if (name === "get_menu") return { restaurant: r, items };
        if (items.length)
          results.push({
            ...r,
            eta_minutes: Math.min(...items.map((i) => i.eta_minutes)),
            matches: items.slice(0, 3),
          });
      }
      if (name === "get_menu") throw Error("Outside your city");
      return { restaurants: results.sort((x, y) => y.rating - x.rating) };
    }
    case "view_cart":
      return cart(s);
    case "add_to_cart": {
      const lines = a.replace_cart ? {} : { ...s.lines };
      check(menu.has(a.dish_id), "Unknown dish");
      if (a.restaurant_id)
        check(
          menu.get(a.dish_id).restaurant_id === a.restaurant_id,
          "Restaurant mismatch",
        );
      if (a.quantity === 0) delete lines[a.dish_id];
      else
        lines[a.dish_id] =
          (a.set_quantity ? 0 : lines[a.dish_id] || 0) + (a.quantity ?? 1);
      const c = cart(s, lines);
      check(
        c.total <= p.budget,
        "Above your ₹" + p.budget + " budget. Change your profile to raise it.",
      );
      s.lines = lines;
      s.ticket = s.pending = null;
      return c;
    }
    case "preview_order": {
      check(
        validAddress(p.address, p.city),
        "Add a delivery address before checkout.",
      );
      const c = cart(s);
      check(c.total > 0 && c.total <= p.budget, "Empty or over budget");
      const t = {
        confirmation_id: uuid(),
        expires_at: Date.now() + 300000,
        requires_second_confirmation: c.total > 2000,
      };
      s.ticket = { ...t, snapshot: JSON.stringify([p, c]) };
      s.pending = null;
      return { ...c, ...t, address: p.address };
    }
    case "place_order": {
      check(
        validAddress(p.address, p.city),
        "Add a delivery address before checkout.",
      );
      const t = s.ticket,
        c = cart(s);
      check(
        t &&
          t.confirmation_id === a.confirmation_id &&
          t.expires_at > Date.now() &&
          t.snapshot === JSON.stringify([p, c]) &&
          c.total <= p.budget,
        "Preview again. Confirmation invalid or expired.",
      );
      check(
        !t.requires_second_confirmation || a.confirm_high_value === true,
        "Ask again above ₹2,000 and pass confirm_high_value",
      );
      const o = {
        ...c,
        order_id: uuid(),
        created: Date.now(),
        address: p.address,
      };
      s.orders.unshift(o);
      s.orders.length = Math.min(50, s.orders.length);
      s.lines = {};
      s.ticket = s.pending = null;
      s.filters = {};
      return { ...o, status: "PLACED" };
    }
    case "track_order":
    case "cancel_order": {
      const o = s.orders.find((x) => x.order_id === a.order_id);
      check(o, "Order not found");
      if (name === "cancel_order") {
        check(
          ["PLACED", "ACCEPTED"].includes(status(o)),
          "Cancellation window closed",
        );
        o.cancelled = true;
      }
      return { ...o, status: status(o) };
    }
    default:
      throw Error("Unknown tool");
  }
}
