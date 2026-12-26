import { rpc } from "./mcp.js";
import { restaurants, validAddress, cities } from "./commerce.js";
const words = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
];
const money = (n) => "₹" + n;
export function chat(s, input) {
  const trace = [];
  function use(name, args = {}) {
    const result = rpc(s, {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }).result;
    trace.push({
      name,
      args: name === "place_order" ? { confirmed: true } : args,
      ok: !result.isError,
    });
    if (result.isError) throw Error(result.content[0].text);
    return result.structuredContent;
  }
  function requestAddress() {
    s.pending = s.ticket = null;
    s.awaitingAddress = true;
    return [
      "address",
      "Where should I deliver in " +
        s.p.city +
        "? Enter a building or street and area, for example “12 Lake Road, Central Park”. Use a sample address for this simulation.",
    ];
  }
  function preview() {
    if (!validAddress(s.p.address, s.p.city)) return requestAddress();
    s.awaitingAddress = false;
    const c = use("preview_order");
    s.pending = { id: c.confirmation_id, high: c.requires_second_confirmation };
    return [
      "preview",
      c.items.map((i) => i.quantity + " × " + i.name).join(", ") +
        " from " +
        c.items[0].restaurant +
        " · " +
        money(c.total) +
        " · " +
        c.eta_minutes +
        " min to " +
        c.address +
        ". Place this order?",
    ];
  }
  function respond() {
    let t = input
      .trim()
      .toLowerCase()
      .replace(/[.!?]+$/, "")
      .replace(/biryanis/g, "biryani")
      .replace(/teekha|tikha/g, "spicy")
      .replace(/meetha/g, "dessert")
      .replace(/jaldi/g, "quick")
      .replace(/\bdo (plate|dosa|biryani)/g, "two $1")
      .replace(/(\d+)\s*(?:ke andar|se kam)/g, "under $1");
    const raw = input.trim();
    const direct = raw.match(
      /^(?:(?:(?:set|change|update|save|add|edit)\s+)?(?:my\s+)?(?:delivery\s+)?address\s*(?:is\b|to\b|:|=)|(?:please\s+)?deliver\s+(?:it\s+)?to\b)\s*(.+)$/i,
    );
    const asking =
      /\b(address|adress|delivery location|where (?:will|do) you deliver|where is my delivery going)\b/.test(
        t,
      ) || /^(?:deliver to|change location|location)$/.test(t);
    if (!direct && asking) {
      if (
        !s.p.address ||
        /\b(change|update|new|edit|add|set|enter|ask|save|different|remove)\b/.test(
          t,
        )
      )
        return requestAddress();
      return [
        "location",
        "Your delivery address is " +
          s.p.address +
          " in " +
          s.p.city +
          ". Say “change address” to update it.",
      ];
    }
    if (
      s.awaitingAddress &&
      /^(cancel|stop|skip|no|not now|never mind|nevermind)$/.test(t)
    ) {
      s.awaitingAddress = false;
      return ["stopped", "Address unchanged. Your cart is saved."];
    }
    if (direct || s.awaitingAddress) {
      const address = (direct?.[1] || raw).trim();
      if (
        !direct &&
        /^(?:clear cart|empty cart|track order|cancel order|make it |order |add |swap )/i.test(
          t,
        )
      ) {
        s.awaitingAddress = false;
        return respond();
      }
      if (
        !validAddress(address, s.p.city) ||
        /^(yes|ok|confirm|order|make it|review cart|checkout|track order|clear cart|place order|cancel order|show cart)\b/i.test(
          address,
        )
      )
        return requestAddress();
      s.p.address = address;
      [s.p.lat, s.p.lng] = cities[s.p.city];
      s.pending = s.ticket = null;
      s.awaitingAddress = false;
      if (Object.keys(s.lines).length) return preview();
      return [
        "location",
        "Saved " +
          address +
          " in " +
          s.p.city +
          ". What would you like to eat?",
      ];
    }
    if (/^(yes|yes please|confirm|place it|haan|ha|ok)$/.test(t)) {
      const q = s.pending;
      if (!q) return ["clarify", "Which meal would you like to review first?"];
      if (q.offer) {
        use("add_to_cart", q.offer);
        s.filters = q.filters;
        return preview();
      }
      if (q.high && !q.again) {
        q.again = true;
        return [
          "again",
          "This is above ₹2,000. Confirm " +
            money(use("view_cart").total) +
            " once more?",
        ];
      }
      const o = use("place_order", {
        confirmation_id: q.id,
        confirm_high_value: !!q.again,
      });
      return [
        "placed",
        "Order placed at " +
          o.items[0].restaurant +
          " for " +
          money(o.total) +
          ". I’ll follow its progress here.",
      ];
    }
    s.pending = null;
    if (/^(no|nope|stop|nahi)$/.test(t))
      return ["stopped", "Nothing ordered. Your cart is saved."];
    if (/track|where is|status|cancel/.test(t)) {
      if (!s.orders.length)
        return [
          "clarify",
          "You have no recent order. What would you like to eat?",
        ];
      const o = use(t.includes("cancel") ? "cancel_order" : "track_order", {
        order_id: s.orders[0].order_id,
      });
      return ["status", "Latest order · " + o.status.replaceAll("_", " ")];
    }
    const c = use("view_cart");
    if (
      /^(checkout|preview|place order|review cart|order now)$/.test(t) &&
      c.items.length
    )
      return preview();
    if (/clear cart|empty cart|remove everything/.test(t)) {
      for (const i of c.items)
        use("add_to_cart", { dish_id: i.id, quantity: 0 });
      s.filters = {};
      return ["cleared", "Cart cleared."];
    }
    if (/\b(vegan|halal|kosher|keto|sugar.free)\b/.test(t))
      return [
        "blocked",
        "I can’t verify this diet from the catalogue. Nothing was added.",
      ];
    if (
      /\b(pizza|burger|pasta|sushi|samosa|coffee|tea|tacos?|sandwich|ice cream)\b/.test(
        t,
      )
    )
      return [
        "blocked",
        "I can’t find that item. Would you like another option?",
      ];
    const n = t.match(
      /(?:^|\bfor |make it |order |get me |add )(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/,
    )?.[1];
    let quantity = n ? Number(n) || words.indexOf(n) : 1;
    if (/^(?:show |view )?(?:my )?cart$/.test(t))
      return c.items.length
        ? preview()
        : ["clarify", "Your cart is empty. What would you like?"];
    if (/make it|^double|^remove|^change quantity/.test(t)) {
      const i =
        c.items.length === 1
          ? c.items[0]
          : c.items.find((x) => t.includes(x.name.toLowerCase().split(" ")[0]));
      if (!i || (!n && !/double|remove/.test(t)))
        return ["clarify", "Which dish and quantity should I use?"];
      if (t.includes("double")) quantity = i.quantity * 2;
      if (t.startsWith("remove")) quantity = 0;
      if (
        c.total + (quantity - i.quantity) * i.price >
        (s.filters?.limit ?? s.p.budget)
      )
        return ["blocked", "That exceeds your budget. Try a smaller quantity."];
      const next = use("add_to_cart", {
        dish_id: i.id,
        quantity,
        set_quantity: true,
      });
      return next.items.length
        ? preview()
        : ["cleared", "Removed. Your cart is empty."];
    }
    if (/^(?:my |the |order my )?(?:usual|same again|reorder)$/.test(t)) {
      const last = s.orders.find((o) => !o.cancelled);
      if (!last)
        return ["clarify", "No previous meals yet. What cuisine do you like?"];
      const old = { ...s.lines };
      try {
        last.items.forEach((i, k) =>
          use("add_to_cart", {
            dish_id: i.id,
            replace_cart: k === 0,
            quantity: i.quantity,
          }),
        );
        return preview();
      } catch (e) {
        s.lines = old;
        throw e;
      }
    }
    const swap = /swap|instead|less spicy|milder|replace/.test(t);
    if (swap && !c.items.length)
      return ["clarify", "Which dish do you want to change?"];
    const old = c.items[0];
    if (swap && c.items.length > 1)
      return [
        "clarify",
        "Please remove the dish you want to replace first. Which one should I remove?",
      ];
    if (swap && !n) quantity = old.quantity;
    const extra = /^add |also |another /.test(t) && c.items.length && !swap;
    const f = swap || extra ? { ...s.filters } : {};
    const rating = t.match(
      /(?:rated |rating (?:of )?|at least )(\d(?:\.\d)?)/,
    )?.[1];
    if (rating) f.min_rating = Number(rating);
    t = t.replace(/(\d),(?=\d{3})/g, "$1");
    const amount = t.match(
      /(?:under|below|within|budget(?: of)?|less than|up to)\s*(?:₹|rs\.?\s*)?(\d+)/,
    )?.[1];
    const limit = Math.min(s.p.budget, Number(amount ?? f.limit ?? s.p.budget));
    delete f.limit;
    const eta = t.match(/(\d+)\s*min/)?.[1];
    if (eta) f.max_eta_minutes = Number(eta);
    if (/quick|fast/.test(t)) f.max_eta_minutes ??= 30;
    if (/less spicy|milder/.test(t)) {
      delete f.min_spice;
      f.max_spice = old.spice_level - 1;
    } else if (/mild|not spicy|low spice/.test(t)) f.max_spice = 2;
    else if (/spicy|hot/.test(t)) f.min_spice = 4;
    if (/jain/.test(t)) f.diet = "jain";
    else if (/\bveg(etarian)?\b/.test(t) && !/non[ -]?veg/.test(t))
      f.veg = true;
    const avoid = [...(f.exclude_allergens || [])];
    for (const a of [
      "peanut",
      "dairy",
      "milk",
      "egg",
      "soy",
      "tree nut",
      "shellfish",
      "gluten",
      "nut",
    ]) {
      if (
        new RegExp(
          "(?:no |without |allergic to |avoid )[^,.]{0,24}\\b" +
            a +
            "s?\\b|" +
            a +
            "s?[ -]free",
        ).test(t)
      )
        avoid.push(a);
    }
    f.exclude_allergens = avoid;
    let target = t.split(/ for something| with something| instead of /)[0];
    if (swap) target = t.split(/\b(?:for|with|to)\b/).at(-1);
    const cuisine = [...new Set(restaurants.map((r) => r.cuisine))].find(
      (x) => x !== "Biryani" && t.includes(x.toLowerCase().replace(/s$/, "")),
    );
    const kitchen = restaurants.find(
      (r) =>
        t.includes(r.name.toLowerCase()) &&
        !new RegExp(r.name.toLowerCase() + "\\d").test(t),
    );
    if (kitchen) f.restaurant_id = kitchen.id;
    if (cuisine) f.cuisine = cuisine;
    const terms = target.match(
      /\b(chicken|paneer|prawn|curry|biryani|dosa|idli|masala|rice|fried|noodles|mutton|salad|dal|chaat|tikka|chilli|brownie|jamun|chole|paratha|vada|fish|egg(?= fried| biryani)|thali|upma|khichdi|manchurian|roll|rasmalai|custard|chikki|sambar|bhaji|crab|quinoa|puri|makhani|schezwan|butter|dabeli|bowl|rogan|lemon)\b/g,
    );
    if (terms) f.dish_query = terms.join(" ");
    if (/from [a-z ]+\d+/.test(t) && !kitchen)
      return [
        "blocked",
        "I can’t find that kitchen. Would you like another nearby option?",
      ];
    if (
      !terms &&
      !kitchen &&
      !cuisine &&
      !/sweet/.test(t) &&
      !swap &&
      !amount &&
      !eta &&
      !f.min_spice &&
      !f.max_spice &&
      !f.max_eta_minutes &&
      !/jain|lunch|dinner|breakfast|surprise|recommend|vegetarian/.test(t)
    )
      return ["clarify", "What sounds good — something spicy, mild or sweet?"];
    if (/sweet/.test(t)) f.cuisine = "Desserts";
    if (/light/.test(t) && !terms) f.cuisine = "Healthy";
    if (/breakfast/.test(t) && !terms && !f.cuisine) f.cuisine = "South Indian";
    if (swap && f.max_spice === 0)
      return [
        "blocked",
        "That dish is already at the lowest spice level. Would you like another mild dish?",
      ];
    const max_price = Math.floor((limit - (extra ? c.total : 0)) / quantity);
    if (quantity > 100 || quantity < 1 || max_price < 1)
      return ["blocked", "Please check the quantity and budget."];
    const results = use("search_restaurants", { ...f, max_price }).restaurants;
    let choices = results
      .flatMap((r) => r.matches)
      .filter(
        (i) =>
          (!extra || i.restaurant_id === old.restaurant_id) &&
          (!swap || i.id !== old.id),
      );
    const rank = (i) => i.rating - i.eta_minutes / 150 - i.price / 1200;
    choices.sort((a, b) => rank(b) - rank(a));
    if (!choices.length) {
      if (quantity > 1) {
        const candidates = use("search_restaurants", f).restaurants.flatMap(
          (r) => r.matches,
        );
        if (!candidates.length)
          return [
            "blocked",
            "I can’t find that dish at an open kitchen here. Your ₹" +
              limit +
              " limit allows ₹" +
              max_price +
              " per portion. Would you like a different meal?",
          ];
        if (
          candidates.length &&
          candidates.every((i) => i.price * quantity > 2000)
        )
          return [
            "blocked",
            "That exceeds ₹2,000 and your budget. I won’t order it. Would you like fewer portions?",
          ];
      }
      if (terms && !f.cuisine && !kitchen && !swap) {
        const { dish_query, cuisine, restaurant_id, ...relaxed } = f;
        const alt = use("search_restaurants", {
          ...relaxed,
          max_price,
          dish_query: terms[0],
        })
          .restaurants.flatMap((r) => r.matches)
          .find((i) => !extra || i.restaurant_id === old.restaurant_id);
        if (alt) {
          s.pending = {
            offer: { dish_id: alt.id, quantity, replace_cart: !extra },
            filters: { ...relaxed, limit },
          };
          return [
            "blocked",
            "I can’t match that request within your limits. Would you like " +
              quantity +
              " × " +
              alt.name +
              " for ₹" +
              alt.price * quantity +
              " instead? Say yes to preview.",
          ];
        }
      }
      return [
        "blocked",
        "No match within your diet, allergen, location and price limits. Would you like a different dish?",
      ];
    }
    const i = choices[0];
    use("add_to_cart", { dish_id: i.id, quantity, replace_cart: !extra });
    s.filters = { ...f, limit };
    delete s.filters.dish_query;
    delete s.filters.restaurant_id;
    delete s.filters.cuisine;
    return preview();
  }
  try {
    const [kind, message] = respond();
    return { kind, message, trace };
  } catch (e) {
    return { kind: "blocked", message: e.message, trace };
  }
}
