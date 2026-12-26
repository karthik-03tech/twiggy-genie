import { execute, check } from "./commerce.js";
const str = { type: "string" },
  num = { type: "number" },
  int = { type: "integer" },
  bool = { type: "boolean" },
  list = (items) => ({ type: "array", items }),
  obj = (properties, required = []) => ({
    type: "object",
    properties,
    required,
  });
const dish = obj(
  {
    id: str,
    name: str,
    restaurant_id: str,
    restaurant: str,
    veg_type: str,
    jain_friendly: bool,
    spice_level: int,
    allergens: list(str),
    price: int,
    prep_minutes: int,
    rating: num,
    travel_minutes: int,
    eta_minutes: int,
    quantity: int,
  },
  ["id", "price", "name"],
);
const kitchen = obj(
  {
    id: str,
    name: str,
    cuisine: str,
    city: str,
    rating: num,
    is_open: bool,
    eta_minutes: int,
    matches: list(dish),
  },
  ["id", "name"],
);
const basket = { items: list(dish), total: int, eta_minutes: int },
  order = { ...basket, order_id: str, status: str, address: str, created: int };
const filters = {
  restaurant_id: str,
  dish_query: str,
  query: str,
  cuisine: str,
  veg: bool,
  diet: { ...str, enum: ["veg", "nonveg", "eggetarian", "jain"] },
  exclude_allergens: list(str),
  min_rating: num,
  max_price: num,
  max_eta_minutes: int,
  min_spice: int,
  max_spice: int,
};
function tool(name, description, input, required, output) {
  return {
    name,
    description,
    inputSchema: { ...obj(input, required), additionalProperties: false },
    outputSchema: obj(output, Object.keys(output)),
  };
}
export const tools = [
  tool(
    "search_restaurants",
    "Open restaurants in profile city with matching safe dishes. Prices in INR. min_rating applies to kitchen.",
    { ...filters, city: str },
    [],
    { restaurants: list(kitchen) },
  ),
  tool(
    "get_menu",
    "Profile-compatible menu. Check is_open before adding.",
    { restaurant_id: str, ...filters },
    ["restaurant_id"],
    { restaurant: kitchen, items: list(dish) },
  ),
  tool(
    "add_to_cart",
    "Increment quantity (default 1). Use set_quantity for absolute amounts, 0 to remove, replace_cart to start over.",
    {
      dish_id: str,
      quantity: { ...int, minimum: 0, maximum: 100 },
      set_quantity: bool,
      replace_cart: bool,
      restaurant_id: str,
    },
    ["dish_id"],
    basket,
  ),
  tool("view_cart", "View current basket.", {}, [], basket),
  tool(
    "preview_order",
    "Show address, items, ETA and total to user. Ask for explicit confirmation.",
    {},
    [],
    {
      ...basket,
      confirmation_id: str,
      address: str,
      expires_at: int,
      requires_second_confirmation: bool,
    },
  ),
  tool(
    "place_order",
    "Only after user confirms preview. Ask a second time above INR 2000 before setting confirm_high_value.",
    { confirmation_id: str, confirm_high_value: bool },
    ["confirmation_id"],
    order,
  ),
  ...["track_order", "cancel_order"].map((name) =>
    tool(
      name,
      name === "track_order"
        ? "Get simulated status."
        : "Cancel before preparation.",
      { order_id: str },
      ["order_id"],
      order,
    ),
  ),
];
export function call(s, name, args = {}) {
  const schema = tools.find((t) => t.name === name)?.inputSchema;
  check(
    schema &&
      args &&
      typeof args === "object" &&
      !Array.isArray(args) &&
      schema.required.every((k) => Object.hasOwn(args, k)),
    "Missing argument or unknown tool",
  );
  for (const [key, v] of Object.entries(args)) {
    const spec = schema.properties[key];
    check(
      spec &&
        (spec.type === "integer"
          ? Number.isInteger(v) &&
            v >= (spec.minimum ?? 0) &&
            v <= (spec.maximum ?? 1e6)
          : spec.type === "array"
            ? Array.isArray(v) && v.every((x) => typeof x === "string")
            : typeof v === spec.type) &&
        (!spec.enum || spec.enum.includes(v)),
      "Invalid argument " + key,
    );
  }
  return execute(s, name, args);
}
export function rpc(s, { id, method, params = {}, jsonrpc }) {
  const base = { jsonrpc: "2.0", id: id ?? null };
  if (jsonrpc !== "2.0" || typeof method !== "string")
    return { ...base, error: { code: -32600, message: "Invalid request" } };
  if (id === undefined) return null;
  const versions = ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26"];
  const info = {
    capabilities: { tools: {} },
    serverInfo: { name: "twiggy-genie", version: "1.0.0" },
  };
  let result;
  switch (method) {
    case "initialize":
      result = {
        ...info,
        protocolVersion: versions.includes(params.protocolVersion)
          ? params.protocolVersion
          : versions[1],
      };
      break;
    case "server/discover":
      result = { ...info, supportedVersions: versions };
      break;
    case "ping":
      result = {};
      break;
    case "tools/list":
      result = { tools };
      break;
    case "tools/call":
      try {
        const data = call(s, params.name, params.arguments);
        result = {
          content: [{ type: "text", text: JSON.stringify(data) }],
          structuredContent: data,
        };
      } catch (e) {
        result = {
          isError: true,
          content: [{ type: "text", text: e.message }],
        };
      }
      break;
    default:
      return { ...base, error: { code: -32601, message: "Method not found" } };
  }
  return { ...base, result };
}
