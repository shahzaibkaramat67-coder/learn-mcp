import postgres from "postgres";
import { after, test } from "node:test";
import assert from "node:assert/strict";

const databaseUrl = process.env.ENTERPRISE_DATABASE_URL;

if (!databaseUrl) {
  throw new Error("ENTERPRISE_DATABASE_URL is required.");
}

const sql = postgres(databaseUrl, {
  max: 1,
  prepare: false,
});

after(async () => {
  await sql.end();
});

test("enterprise database isolates company settings between tenants", async () => {
  const role = await sql`SELECT current_user`;
  assert.equal(role[0].current_user, "learn_mcp_app");

  const companies = [
    { orgId: "test-company-alpha", currency: "USD", month: 1, threshold: 1000 },
    { orgId: "test-company-beta", currency: "EUR", month: 4, threshold: 2000 },
  ];

  for (const company of companies) {
    await sql.begin(async (tx) => {
      await tx`
        SELECT set_config('app.current_org_id', ${company.orgId}, true)
      `;

      await tx`
        SELECT * FROM public.update_company_settings(
          ${company.orgId}::text,
          ${company.currency}::varchar(3),
          ${company.month}::smallint,
          ${company.threshold}::numeric(14, 2)
        )
      `;
    });
  }

  const alphaRows = await sql.begin(async (tx) => {
    await tx`
      SELECT set_config('app.current_org_id', 'test-company-alpha', true)
    `;

    return tx`
      SELECT org_id, currency
      FROM public.company_settings
    `;
  });

  assert.equal(alphaRows.length, 1);
  assert.equal(alphaRows[0].org_id, "test-company-alpha");
  assert.equal(alphaRows[0].currency, "USD");

  const betaFilterRows = await sql.begin(async (tx) => {
    await tx`
      SELECT set_config('app.current_org_id', 'test-company-alpha', true)
    `;

    return tx`
      SELECT org_id
      FROM public.company_settings
      WHERE org_id = 'test-company-beta'
    `;
  });

  assert.equal(betaFilterRows.length, 0);

  const noContextRows = await sql.begin(async (tx) => {
    return tx`
      SELECT org_id
      FROM public.company_settings
    `;
  });

  assert.equal(noContextRows.length, 0);
});
