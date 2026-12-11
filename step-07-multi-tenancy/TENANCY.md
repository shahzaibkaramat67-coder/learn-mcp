# Step 07 — Multi-Tenancy

## 1. Overview

Stockroom supports multiple distributor companies through a multi-tenant architecture. Shared-tier companies use a common Neon PostgreSQL database and schema, with tenant isolation enforced through Row-Level Security (RLS). Enterprise-tier companies can use a dedicated PostgreSQL database.

The Step 07 Worker is deployed and uses its own Better Auth configuration and dedicated D1 authentication database. This document distinguishes between production functionality verified through Claude and ChatGPT, local enterprise integration evidence, and functionality that has not been live-tested.

## 2. Database Architecture

Three common approaches to multi-tenancy are:

1. **Shared database and shared schema:** Tenants share database tables, with access isolated through tenant-aware queries and RLS.
2. **Separate schema per tenant:** Each tenant has its own database schema.
3. **Separate database per tenant:** Each tenant uses an independent database.

This project implements two database isolation models:

- **Shared tenants:** Share a PostgreSQL database and schema, with tenant isolation enforced through RLS.
- **Enterprise tenants:** Use a dedicated PostgreSQL database.
- **Tenant registry:** Stores each organization's tier and database binding information, allowing the application to select the correct database destination.

The application uses Cloudflare Hyperdrive bindings:

- `HYPERDRIVE` for shared tenants.
- `HYPERDRIVE_ENTERPRISE` for enterprise tenants.

## 3. Tenant Context

Each authenticated request establishes a tenant context containing:

- `orgId` — the active organization identifier.
- `userId` — the authenticated user identifier.
- `role` — the user's validated organization role.
- `tier` — the organization's shared or enterprise database tier.

The application derives tenant identity from verified authentication claims and checks the user's organization membership before allowing tenant-specific operations.

Membership and the current role are checked on authenticated requests. Administrator-only operations require the appropriate role.

MCP tool inputs do not allow callers to supply arbitrary organization or user identifiers to override the authenticated tenant context.

## 4. Tenant Routing

The tenant registry determines the database destination for each organization:

- Shared tenants use the `HYPERDRIVE` binding.
- Enterprise tenants use the `HYPERDRIVE_ENTERPRISE` binding.
- Unknown tenants and invalid tiers are rejected.
- A mismatch between the tenant tier and configured database binding is rejected.
- Enterprise tenants do not silently fall back to the shared database.

The routing implementation is covered by focused unit tests and local Worker integration verification.

### Production shared-tenant verification

The deployed Step 07 Worker successfully authenticated requests through Better Auth and served MCP requests.

The active organization was registered in the shared Neon tenant registry with:

- Tier: `shared`
- Database binding: `HYPERDRIVE`

A protected tenant reconciliation endpoint was used to register the existing organization after the organization-creation hook was corrected.

Both Claude and ChatGPT successfully accessed the deployed MCP endpoint and executed tenant-scoped tools for the active organization.

### Local enterprise verification

On 2026-12-10, an authenticated local enterprise organization, `local-enterprise-test-20261210`, was selected through the OAuth organization flow and used through MCP Inspector. The Worker resolved its enterprise registry entry and successfully executed the `monthly_revenue` query through the `HYPERDRIVE_ENTERPRISE` binding, returning 12 monthly records.

An independent read-only query against the local enterprise database, using the required RLS tenant context, returned 12 orders belonging to the same organization, covering January through December 2026.

This verifies the local enterprise routing path. Production enterprise routing has not yet been independently verified through the live Claude or ChatGPT connectors.

## 5. Row-Level Security

Tenant-owned PostgreSQL tables use enabled and forced RLS policies. Database transactions establish tenant context through the transaction-local setting `app.current_org_id`.

RLS policies restrict database access to records belonging to the active organization.

The existing shared-database integration tests cover:

- Access to a tenant's own records.
- Rejection of another tenant's records.
- Queries without an explicit tenant `WHERE` clause.
- Queries without an established tenant context.
- Transaction-local tenant-context cleanup.
- Cross-tenant order access attempts.
- Company settings isolation.

An enterprise settings integration test also checks tenant isolation within the enterprise database.

These database-level tests provide evidence of RLS behavior. They do not independently prove that a deployed Worker selects the correct database binding for every production enterprise request.

## 6. Company Settings and Members

Company settings are stored in PostgreSQL and isolated by tenant. Updating company settings requires administrator privileges.

The application provides the following company and membership operations:

- Listing the authenticated user's companies.
- Listing members of the current company.
- Inviting members.
- Removing members.
- Reading company settings.
- Updating company settings.

The authenticated organization context determines the active company. Administrator safety checks protect against removing or demoting the last administrator. Step 07 D1 migration `0002_member_administrator_guards.sql` contains database triggers for these protections.

### Live tool verification

Both Claude and ChatGPT successfully executed:

- `list_my_companies`
- `list_company_members`
- `get_company_settings`
- `update_company_settings`

The settings update was tested reversibly in both applications. The sales threshold was changed from `0.00` to `123.45`, read back successfully, and restored to `0.00`. Final verification confirmed currency `USD`, fiscal year start month `1`, and sales threshold `0.00`.

`invite_member` and `remove_member` were discovered in both applications but were not live-tested. The company has one administrator, so removing that sole administrator was deliberately avoided. No test invitation was required.

Company closure is not currently documented as an implemented capability. It must be evaluated separately before claiming that the complete company lifecycle is implemented.

## 7. Tenant-Specific Resource Helpers

The tenant context module (`src/lib/tenant-context.ts`) provides helpers for tenant-aware application data:

- `tenantKey()` generates organization-scoped KV keys. It is currently used by the company settings cache.
- `tenantObjectName()` generates tenant-specific object names.
- `createTenantEnvelope()` creates an envelope carrying tenant context for asynchronous work.
- `tenantResourceUri()` generates tenant-specific resource URIs.

Focused unit tests cover these helper functions.

**Implementation boundary:** These helpers provide building blocks for tenant-aware storage and resource naming. They do not currently constitute registered MCP resources or prompts. `src/index.ts` registers MCP tools; the tenant resource URI and envelope helpers are not integrated into MCP resource or prompt registrations.

Any future tenant-specific resource access must derive organization identity from authenticated request context rather than trusting caller-supplied organization identifiers.

## 8. Provisioning Security

Sales provisioning uses a transaction-local organization context.

Migration `0015_secure_sales_provisioning_context.sql` defines a restricted `SECURITY DEFINER` wrapper that validates the transaction context before invoking the underlying provisioning function. It also revokes the application's direct access to the unchecked function.

Read-only verification of `public.schema_migrations` confirmed that migration 0015 is recorded as applied on both the shared and enterprise Step 07 Neon branches.

This confirms the migration-ledger entries. It does not independently verify every aspect of runtime behavior, function ownership, or database permissions.

## 9. Database Migrations

Read-only verification confirmed that all 15 Neon migrations (`0001`–`0015`) are recorded in `public.schema_migrations` on both Step 07 branches:

- **Shared branch (`step-07`):** All 15 migration entries are present.
- **Enterprise branch (`step-07-enterprise`):** All 15 migration entries are present.

These records confirm migration history, not every migration's runtime behavior.

### Step 07 D1 authentication database

The deployed Worker uses its own dedicated D1 database, `learn-mcp-step-07-auth`, through the `STEP_07_AUTH_DB` binding. It is separate from the earlier Step 04 authentication database.

The Better Auth migration workflow initialized and verified 16 Better Auth tables, including:

- `account`
- `invitation`
- `jwks`
- `member`
- `organization`
- `session`
- `ssoProvider`
- `user`
- OAuth client, resource, consent, token, and verification tables.

The installed Better Auth SSO plugin owns the `ssoProvider` schema. Wrangler migration `0001_add_sso_provider.sql` remains a no-op to preserve migration history and avoid duplicate schema ownership.

Custom migration `0002_member_administrator_guards.sql` was applied to the Step 07 D1 database. Verification confirmed the administrator-protection triggers and the supporting `tenant_provisioning_pending` and `member_removal_audit` tables.

The earlier Step 04 database is not the active Step 07 authentication database.

## 10. Verification

The following verification evidence has been recorded for Step 07.

### Automated and local verification

- **Latest recorded `npm test`:** 91 tests passed — 83 unit tests across 10 files and 8 Cloudflare Worker tests.
- **TypeScript:** `npm run typecheck` passed.
- **Local Worker:** Started successfully at `http://127.0.0.1:8787`.
- **Authentication discovery:** The local OpenID configuration endpoint returned HTTP 200.
- **MCP Inspector:** Successfully authenticated and connected; registered MCP tools appeared.
- **Shared database routing:** The authenticated `monthly_revenue` query succeeded through the shared route.
- **Enterprise database credentials:** The local enterprise database accepted the application-role credentials.
- **Enterprise settings isolation:** The local enterprise settings isolation integration test passed.
- **Enterprise Worker routing:** The authenticated local enterprise organization `local-enterprise-test-20261210` successfully executed `monthly_revenue` through MCP Inspector and returned 12 monthly records.
- **Enterprise RLS verification:** An independent read-only query using the correct tenant context returned 12 orders for the same organization.
- **Neon migration ledger:** Read-only checks confirmed all 15 migrations, including migration 0015, on both Neon branches.
- **Step 07 D1:** Better Auth tables and custom administrator-protection objects were verified remotely.

The local enterprise integration tests used local PostgreSQL and local test organization data. They did not modify either Neon database.

The shared and enterprise database integration tests are separate from the default `npm test` command. The default test runner does not automatically execute all database integration tests.

The 91 passing tests include company-tool unit tests. Those tests use mocks and do not constitute live database or Better Auth integration tests.

### Live Claude and ChatGPT verification

The deployed MCP endpoint is:

`https://learn-mcp-step-07.shahzaibkaramat67.workers.dev/mcp`

Both applications completed OAuth authentication and discovered the available MCP tools.

The following six read-only tools were successfully tested in both applications:

- `list_my_companies`
- `list_company_members`
- `get_company_settings`
- `describe_schema`
- `answer_business_question`
- `compare_designs`

The business-data comparison returned matching results between the flat staging and normalized public schema:

- Total orders: 12
- Total revenue: 852,000.00
- Monthly revenue records: 12

The `update_company_settings` tool was also tested in both applications. The temporary change was read back successfully and restored. Final settings were verified as currency `USD`, fiscal year start month `1`, and sales threshold `0.00`.

These live tests verify the active shared-tier organization. They do not constitute production enterprise-routing tests or live invitation/removal tests.

## 11. Deployment Evidence and Remaining Work

The Step 07 Worker is deployed and live MCP access has been verified through Claude and ChatGPT.

The following boundaries remain:

- Production enterprise routing has not been independently tested through the live Claude or ChatGPT connectors. Enterprise routing evidence is from local integration testing.
- `invite_member` and `remove_member` have not been live-tested.
- Genuine screenshots of successful live Claude and ChatGPT MCP testing are saved in:
  - `screenshots/claude.png`
  - `screenshots/chatgpt.png`
- Password rotation has been deferred as a separate security follow-up.

The evidence in this document distinguishes deployed shared-tenant functionality, local enterprise integration tests, migration records, and operations that have not been live-tested.

## 12. Conclusion

Step 07's dedicated authentication database, Better Auth OAuth flow, shared tenant registration, deployed MCP endpoint, and live Claude and ChatGPT tool access have been verified.

Both applications successfully executed the six read-only tools and the reversible company-settings update-and-restore test. Local enterprise routing and RLS tests also passed.

The report does not claim that production enterprise routing or live invitation and removal operations have been verified.