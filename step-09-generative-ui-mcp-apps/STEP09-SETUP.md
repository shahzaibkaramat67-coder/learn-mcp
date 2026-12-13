# Step 09 setup after integration

Run these steps only in the Step 09 folder. Do not run them from Step 08.

## 1. Copy and patch source

1. Copy Step 08 source/config into the official `step-09-generative-ui-mcp-apps` folder. Skip Step 08 `README.md`, `NOTES.md`, `.dev.vars`, `node_modules`, `.wrangler`, and `dist`.
2. Extract this overlay into the Step 09 folder.
3. Run:

```powershell
.\apply-step09.ps1
npm install
```

The script deliberately leaves the official Step 09 README unchanged and replaces Step 08 live resource IDs with placeholders. Do not deploy until every placeholder in `wrangler*.jsonc` is replaced with a new Step 09 resource ID.

## 2. Create independent resources

Create a Neon branch named `step-09` from the Step 08 Neon branch in the Neon dashboard. Copy its application and admin connection strings into Step 09 `.dev.vars`. If using enterprise tenant routing, create a separate Step 09 enterprise branch from the Step 08 enterprise branch as well.

Create new Cloudflare resources (do not reuse Step 08 IDs):

```powershell
npx wrangler d1 create learn-mcp-step-09-auth
npx wrangler kv namespace create NOTES
```

Create two Hyperdrive configurations using the Step 09 Neon application connection strings:

```powershell
npx wrangler hyperdrive create learn-mcp-step-09-shared --connection-string="$env:DATABASE_URL"
npx wrangler hyperdrive create learn-mcp-step-09-enterprise --connection-string="$env:ENTERPRISE_DATABASE_URL"
```

Copy the returned D1, KV, and Hyperdrive IDs into `wrangler.jsonc` and `wrangler.eval.jsonc` where applicable. Keep the local test D1 ID in `wrangler.test.jsonc`; it is a local test fixture, not a live Step 08 resource.

Set the Step 09 Worker URL in `wrangler.jsonc`:

- `BETTER_AUTH_URL`: `https://learn-mcp-step-09.shahzaibkaramat67.workers.dev`
- `APPLICATION_URL`: same Worker origin
- `MCP_RESOURCE_URL`: `https://learn-mcp-step-09.shahzaibkaramat67.workers.dev/mcp`

## 3. Configure local secrets

Copy `.dev.vars.example` to `.dev.vars` and set fresh Step 09 values:

- `BETTER_AUTH_SECRET`
- `DATABASE_URL` and `ADMIN_DATABASE_URL` for the Step 09 shared Neon branch
- `ENTERPRISE_DATABASE_URL` and `ENTERPRISE_ADMIN_DATABASE_URL` for the separate Step 09 enterprise branch
- `AUTH_MIGRATION_DIAGNOSTIC_SECRET`
- `AUTH_MIGRATION_EXECUTION_SECRET`
- `TENANT_RECONCILIATION_SECRET`

Never copy Step 08 credentials into Step 09 and never commit `.dev.vars`.

For the deployed Worker, set fresh secrets interactively (paste the Step 09 value at each prompt):

```powershell
npx wrangler secret put BETTER_AUTH_SECRET
npx wrangler secret put DATABASE_URL
npx wrangler secret put ADMIN_DATABASE_URL
npx wrangler secret put ENTERPRISE_DATABASE_URL
npx wrangler secret put ENTERPRISE_ADMIN_DATABASE_URL
npx wrangler secret put AUTH_MIGRATION_DIAGNOSTIC_SECRET
npx wrangler secret put AUTH_MIGRATION_EXECUTION_SECRET
npx wrangler secret put TENANT_RECONCILIATION_SECRET
```

The Worker uses the Step 09 Hyperdrive bindings for runtime database access. The database URL secrets are retained for the step's documented connection-string configuration and operational scripts.

## 4. Apply the new database migration

The Step 09 Neon branch inherits the Step 08 schema and migrations. Apply only the new Step 09 migration to that branch:

```powershell
node --env-file=.dev.vars db/migrate.mjs
```

If enterprise routing is enabled, apply the corresponding migration to the Step 09 enterprise branch using the existing enterprise migration command. Confirm the migration runner targets Step 09 connection strings before running it.

The order form writes only through `public.create_company_order`, which checks transaction-local tenant context, customer/product ownership, item quantities, and idempotency. Do not test order submission against Step 08.

## 5. Build and test

```powershell
npm run build
npm test
```

Then run the existing tenancy tests against the Step 09 branch only. Any test that creates data must use a dedicated Step 09 test organization and must be explicitly approved before running.

## 6. Deploy

After all resource IDs and secrets are Step 09-specific:

```powershell
npm run deploy
```

Expected endpoint:

```text
https://learn-mcp-step-09.shahzaibkaramat67.workers.dev/mcp
```

Register that endpoint independently in Claude and ChatGPT. Complete the authentication flow using a Step 09 user account.

## 7. Client prompts

Use separate prompts so the model has a clear intent for each widget:

- Orders table: `Show me the 20 most recent orders in an interactive table.`
- Sales chart: `Show my company's monthly revenue trend as a chart for the last 12 months.`
- Order form: `Open the order entry form so I can create a new order for one of our customers.`

Verify each widget in Claude web, Claude Desktop, and ChatGPT. Test the order form with a non-production Step 09 test organization and confirm the created order appears only in that organization's orders table.
