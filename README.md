# Twiggy Genie

A six-city food-ordering simulator with one commerce service, eight MCP tools and a streaming chat client. All transactions are simulated. No payment, real delivery or LLM key is involved.

[Open the public demo](https://twiggy-genie-1fvk.onrender.com) · [Architecture](ARCHITECTURE.md) · [Evaluation transcript](results.json)

**Public base URL** — https://twiggy-genie-1fvk.onrender.com

Use `POST /api/eval/token` and Streamable HTTP `POST /mcp` on this origin. The free Render service can take about a minute to wake up. Its local SQLite data can disappear after sleep, restart or redeployment. Create a fresh test account or token if a previous session expires.

## Test logins

Select **Sign up**. Choose a unique email such as `review-<unique-id>@example.invalid` and generate a disposable password of at least 10 characters. Choose Bengaluru, Vegetarian, peanut allergy and ₹500. Leave the address blank. Sign out and use those same credentials to test **Sign in**. There is no shared password. Automated clients use the token endpoint below.

## Feature status

| Area | Status |
| --- | --- |
| Sign-in, profile, address, cart and simulated checkout | Tested on Render |
| Eight bearer-authenticated tools at /mcp | Verified with the Python MCP client |
| Chat, follow-up edits, second approval above ₹2,000 and order tracking | Tested end to end |
| Sample tasks | 35 of 40 passed on Render, 0 measured constraint violations, 3.325 mean calls, 659 ms mean task time, zero model spend |
| Spoken input and replies | Browser support and microphone permission required |
| Language and memory | Rule-based English and limited Hinglish, last non-cancelled order |
| Limitations | No real payments, address geocoding, group carts or weather integration |

## AI usage log

On 26 December 2026, ChatGPT Codex generated the initial application, including the commerce logic, MCP transport, chat planner, interface, tests and documentation. It ran the supplied intents, corrected dish matching, implemented address collection, fixed Docker startup permissions and tested the live deployment. The project owner connected GitHub and configured the Render deployment. Runtime chat uses deterministic rules. No external LLM requests are made by the app.

## Run locally

Use Node.js 24 and npm. Optional environment settings are in [.env.example](.env.example). No secrets are required. To load a local copy named .env, run `node --env-file=.env local.js` instead of npm start. From this folder run

```sh
npm ci
npm start
```

Open http://localhost:3000. Node creates twiggy.sqlite. Override PORT or DB_FILE if needed. The first screen offers Sign in and Sign up. Use a demo email, a unique password of at least 10 characters and a sample address. The signup form also accepts city, diet, budget and allergens. Leave the address blank to test the checkout prompt.

Ask “what is my address?” or “change address”. If no address is on file, try “spicy under 300”, then “No. 42, MG Road, Bengaluru”. Check the new preview and answer “yes” separately. Chat address edits reset ETA coordinates to the city centre. For a more precise ETA, enter coordinates in preferences. No geocoding or real delivery occurs.

Try the following conversation with a ₹1,000 budget in Bengaluru.

1. “Order paneer”
2. “Make it two”
3. “Swap the paneer for something less spicy”
4. “Yes”
5. “Track my order”
6. “My usual”

Try “10 dosa” with a ₹5,000 budget to see the additional confirmation when the bill exceeds ₹2,000. Try “tikha khana 300 ke andar” for basic Hinglish. The microphone fills the text box for manual review. The speaker toggles read-aloud. Browser speech support and permissions vary. Voice processing can use the browser provider's network service.

## Connect an MCP client

Create a fresh evaluation user without signing up. Substitute your own base URL.

```sh
BASE=http://localhost:3000
curl -sS -X POST "$BASE/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Use the returned token with Authorization: Bearer TOKEN on every request. It expires in 24 hours. Never commit a real token. In MCP Inspector choose Streamable HTTP, set the URL to BASE/mcp and add the Authorization header. The server uses stateless JSON responses and returns 405 for a standalone GET stream. Tool errors set isError. Tools include inputSchema and outputSchema.

| Tool | Inputs and behavior |
| --- | --- |
| search_restaurants | Optional city, cuisine, restaurant_id, query, dish_query, veg, diet, exclude_allergens, min_rating, max_price, max_eta_minutes, min_spice, max_spice. Returns up to three examples per matching kitchen. |
| get_menu | restaurant_id plus optional filters. Returns profile-compatible dishes and kitchen availability. |
| add_to_cart | dish_id, optional restaurant_id and quantity. Increment by default. Set set_quantity true for absolute quantity or use 0 to remove. replace_cart starts fresh atomically. |
| view_cart | Empty object. Returns items, total, eta_minutes. |
| preview_order | Empty object. Show items, total and address before requesting approval. |
| place_order | confirmation_id. Above ₹2,000, ask again and set confirm_high_value true only after the second approval. |
| track_order / cancel_order | order_id from placement. Cancellation closes at PREPARING. |

The same operations are available as authenticated JSON POST requests to /api/TOOL_NAME. Other routes include POST /api/signup and /api/login with email and password (10+ characters), POST /api/logout, POST /api/profile with a full profile, GET /api/state, POST /api/chat with {"message":"spicy under 300"} and GET /api/events. The last two use SSE. Address-only edits preserve items. Other profile changes clear the cart. Both invalidate confirmations. The evaluation endpoint creates a simulated address for city-only test profiles.

## Test and evaluate

```sh
python -m pip install "mcp==1.29.0"
npm test
# Bash, Python 3.11+, curl and Node 24. Starts a disposable database.
bash verify.sh
# Alternatively with npm start running in a separate terminal
node integration.js
python client.py
npm run eval
# Hosted smoke test using the official Python MCP client
python client.py https://twiggy-genie-1fvk.onrender.com
```

The smoke test uses all eight tools, tries missing and replayed confirmations, and cancels its simulated order. The integration test checks login rotation, isolation, concurrent checkout, SSE, cancellation and logout.

### Recorded local evaluation

| Metric | Result |
| --- | ---: |
| Official intents exercised | 40 |
| Successful tasks | 35/40 (87.5%) |
| Measured constraint violations | 0 |
| Mean tool calls per task | 3.325 |
| Mean local elapsed time | 115.65 ms |
| Model spend | USD 0 |

eval.js uses fresh HTTP profiles, reads the complete chat stream, and replies yes to each preview to compare the placed items. Timing excludes token creation and includes streamed responses and confirmation turns. The zero model cost excludes hosting. Each trace entry counts once, including failed tool calls. The evaluator checks profile diet, declared allergens, city, availability, budget and premature placement, plus task-specific checks such as quantity, spice and ETA. Refusal tasks require a blocked response and empty basket. Intent 6 names a missing restaurant so refusal earns credit. test.js separately verifies descriptions are absent across the full catalogue. These measurements do not predict hidden test results.

Five misses remain. Pune lacks an open biryani kitchen for intents 5 and 29, as does Delhi for 15. Mumbai and Hyderabad lack open dessert kitchens for 20 and 34. No out-of-city replacements were made. Intent 5 also has a ₹400 ceiling. No valid ₹2,000+ preview was possible so the high-value challenge was counted as missed. A separate test exercises a real ₹2,401 simulated basket. The dataset is from the [competition archive](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip). Original IDs and supplied JSON are preserved.

## Host from GitHub

The public demo above already works. For your own standalone base URL with /mcp at the domain root, use the included [render.yaml](render.yaml). GitHub Pages only serves static files. Twiggy needs a running Node service and a database.

1. Sign in at [Render](https://dashboard.render.com/) and choose New → Blueprint.
2. Connect your GitHub account, select karthik-03tech/twiggy-genie and the main branch. Use render.yaml at the repository root.
3. Check the cost before applying. This configuration uses a paid Starter web service and a 1 GB persistent disk so SQLite survives redeployments. Keep the service at one instance. This optional configuration has not been deployed on your Render account.
4. Open the assigned HTTPS URL and sign up. Check /health and run `python client.py https://YOUR-SERVICE.onrender.com` after installing the test dependencies. Keep your chosen hosting active through the judging period. Do not post real passwords or addresses.

## Publish independently

**Cloudflare Workers + D1** — Requires your own Cloudflare account. After npm ci, sign in and run the deployment helper. It creates a new database, writes ignored wrangler.local.json, applies the schema and publishes a public Worker. Review any plan or cost prompts first. Reuse the same local config on later deploys. For a pre-existing database, copy wrangler.jsonc to wrangler.local.json and set its ID and a unique Worker name instead. This independent hosting path has not been tested with a personal account.

```sh
npx wrangler@4 login
node deploy.mjs
python client.py https://YOUR-WORKER.workers.dev
```

**Docker** — Use a single replica, persistent /data volume, HTTPS reverse proxy and port 3000. Disable proxy buffering for SSE.

```sh
docker build -t twiggy-genie .
docker run -p 3000:3000 -v twiggy-data:/data twiggy-genie
```
