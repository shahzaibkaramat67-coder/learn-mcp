# Step 09 integration overlay

This overlay is designed to be applied **after** copying the Step 08 source/config files into the official Step 09 folder. The official Step 09 `README.md` must remain untouched. Do not copy Step 08 `README.md`, `NOTES.md`, `.dev.vars`, `node_modules`, `.wrangler`, or `dist`.

## Reused from Step 08
- Better Auth + OAuth/JWT authentication and organization membership checks.
- `routeTenantDatabase` and shared/enterprise tenant routing.
- The normalized `customers`, `products`, `orders`, and `order_items` schema.
- Existing sales, policy, product, and company MCP tools.
- Cloudflare static asset binding for login/auth pages and built widget HTML.

## Added for Step 09
- `src/lib/sales-app-tools.ts`: registers `list_orders`, `get_sales_summary`, and `create_order` as MCP Apps tools and registers three `ui://` resources.
- Three React widgets under `src/widgets/` and three HTML build entries under `widgets/`.
- `vite.widgets.config.ts`: builds each widget as a self-contained HTML file under `public/widgets/` without clearing existing auth assets.
- `db/migrations/0018_create_company_orders.sql`: creates an idempotency table and a SECURITY DEFINER function that validates the authenticated organization, customer, and products before inserting an order.
- `apply-step09.ps1`: adds the MCP Apps registration to Step 08's existing Worker entry point, updates package scripts/dependencies, enables TSX, and renames Step 08 resource bindings to Step 09 placeholders.

## Security boundaries
- The organization ID comes only from the authenticated `TenantContext` closure; no widget argument can select a tenant.
- The Worker authenticates and rechecks D1 membership on every MCP request before creating the server and resolving the tenant database.
- Every sales query sets transaction-local `app.current_org_id` and filters by the verified organization.
- Order writes go through a restricted database function; the widget cannot provide a unit price. The function uses the latest recorded sale price and enforces tenant context, customer/product ownership, item limits, and idempotency.
- The database migration must be applied only to the Step 09 Neon branch.

## Required local steps after extraction
1. Copy Step 08 source/config into the Step 09 folder, preserving the official Step 09 README.
2. Extract this overlay into the Step 09 folder and run `./apply-step09.ps1` from that folder.
3. Create a separate Step 09 D1 database, KV namespace, Neon branch, shared Hyperdrive, and enterprise Hyperdrive. Replace all `REPLACE_WITH_STEP_09_*` IDs in every `wrangler*.jsonc` file. Never reuse Step 08 resource IDs.
4. Copy `.dev.vars.example` to `.dev.vars`, set fresh Step 09 secrets and Step 09 Neon connection strings, and set the Step 09 URLs.
5. Run `npm install` to regenerate `package-lock.json`.
6. Apply migration `0018_create_company_orders.sql` to the Step 09 Neon branch using the admin connection. Existing Step 08 migrations must already be present because the branch is created from Step 08.
7. Run `npm run build`, then the focused tests and existing test suite. Do not claim passing results until they have run.
8. Deploy only after all Step 09 binding placeholders have been replaced and the Step 09 secrets are configured.

## Verification status
The source was reviewed against the Step 08 `step-08-done` tag and the official MCP Apps API/React patterns. This overlay has **not** been installed or executed against the user's local Windows environment, Step 09 Neon branch, Cloudflare account, Claude, or ChatGPT. Those runtime checks remain required.
