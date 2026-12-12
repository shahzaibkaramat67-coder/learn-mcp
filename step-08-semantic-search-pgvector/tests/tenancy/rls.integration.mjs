import postgres from "postgres";
import { after, test } from "node:test";
import assert from "node:assert/strict";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required. Load it from .dev.vars.");
}

const sql = postgres(databaseUrl, {
  max: 1,
  prepare: false,
});

after(async () => {
  await sql.end();
});

const adminDatabaseUrl = process.env.ADMIN_DATABASE_URL;

if (!adminDatabaseUrl) {
  throw new Error("ADMIN_DATABASE_URL is required for the cross-tenant fixture.");
}

const adminSql = postgres(adminDatabaseUrl, {
  max: 1,
  prepare: false,
});

after(async () => {
  await adminSql.end();
});

test("shared database isolates Alpha and Beta with RLS", async () => {
  const companies = [
    "test-company-alpha",
    "test-company-beta",
  ];

  for (const orgId of companies) {
    const rows = await sql.begin(async (tx) => {
      await tx`
        SELECT set_config('app.current_org_id', ${orgId}, true)
      `;

      return tx`
        SELECT
          COUNT(*)::INTEGER AS visible_rows,
          COUNT(DISTINCT org_id)::INTEGER AS visible_companies,
          MIN(org_id) AS visible_org_id
        FROM staging.flat_sales
      `;
    });

    assert.ok(
      rows[0].visible_rows > 0,
      `${orgId} should have its own sales records`,
    );

    assert.equal(
      rows[0].visible_companies,
      1,
      `${orgId} must see records from only one company`,
    );

    assert.equal(
      rows[0].visible_org_id,
      orgId,
      `${orgId} must not see another company's records`,
    );
  }
});

test("Alpha cannot retrieve Beta records using an explicit organization filter", async () => {
  const rows = await sql.begin(async (tx) => {
    await tx`
      SELECT set_config('app.current_org_id', 'test-company-alpha', true)
    `;

    return tx`
      SELECT COUNT(*)::INTEGER AS visible_rows
      FROM staging.flat_sales
      WHERE org_id = 'test-company-beta'
    `;
  });

  assert.equal(
    rows[0].visible_rows,
    0,
    "Alpha must not retrieve Beta records",
  );
});

test("RLS blocks other tenants when the query has no WHERE filter", async () => {
  const rows = await sql.begin(async (tx) => {
    await tx`
      SELECT set_config('app.current_org_id', 'test-company-alpha', true)
    `;

    return tx`
      SELECT
        COUNT(*)::INTEGER AS visible_rows,
        COUNT(DISTINCT org_id)::INTEGER AS visible_companies,
        MIN(org_id) AS visible_org_id
      FROM staging.flat_sales
    `;
  });

  assert.ok(rows[0].visible_rows > 0);
  assert.equal(rows[0].visible_companies, 1);
  assert.equal(rows[0].visible_org_id, "test-company-alpha");
});

test("database denies access when no tenant context is set", async () => {
  const rows = await sql.begin(async (tx) => {
    return tx`
      SELECT COUNT(*)::INTEGER AS visible_rows
      FROM staging.flat_sales
    `;
  });

  assert.equal(
    rows[0].visible_rows,
    0,
    "Queries without an authenticated tenant context must see no sales records",
  );
});

test("tenant context is cleared after a transaction ends", async () => {
  await sql.begin(async (tx) => {
    await tx`
      SELECT set_config('app.current_org_id', 'test-company-alpha', true)
    `;
  });

  const rows = await sql.begin(async (tx) => {
    return tx`
      SELECT
        COALESCE(
          NULLIF(current_setting('app.current_org_id', true), ''),
          ''
        ) AS tenant_context,
        COUNT(*)::INTEGER AS visible_rows
      FROM staging.flat_sales
    `;
  });

  assert.equal(rows[0].tenant_context, "");
  assert.equal(rows[0].visible_rows, 0);

});

test("company settings are isolated between tenants", async () => {
  const companies = [
    {
      orgId: "test-company-alpha",
      currency: "USD",
      month: 1,
      threshold: 1000,
    },
    {
      orgId: "test-company-beta",
      currency: "EUR",
      month: 4,
      threshold: 2000,
    },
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

  const noContextRows = await sql.begin(async (tx) => {
    return tx`
      SELECT org_id
      FROM public.company_settings
    `;
  });

  assert.equal(noContextRows.length, 0);
});

test("Alpha cannot retrieve a real Beta order ID", async () => {
  const betaOrderId = "BETA-CROSS-TENANT-ORDER-001";

  await adminSql`
    DELETE FROM staging.flat_sales
    WHERE org_id = 'test-company-beta'
      AND order_id = ${betaOrderId}
  `;

  await adminSql`
    INSERT INTO staging.flat_sales (
      org_id,
      order_id,
      order_date,
      customer_id,
      customer_name,
      customer_city,
      product_names,
      product_categories,
      quantities,
      unit_prices,
      total_amount
    )
    VALUES (
      'test-company-beta',
      ${betaOrderId},
      '2026-12-08',
      'BETA-GUEST-CUSTOMER',
      'Beta Guest',
      'Beta City',
      'Tenant Test Product',
      'Tenant Test',
      '1',
      '100.00',
      '100.00'
    )
  `;

  let alphaGuess;

  try {
    alphaGuess = await sql.begin(async (tx) => {
      await tx`
        SELECT set_config('app.current_org_id', 'test-company-alpha', true)
      `;

      return tx`
        SELECT COUNT(*)::INTEGER AS visible_rows
        FROM staging.flat_sales
        WHERE order_id = ${betaOrderId}
      `;
    });
  } finally {
    await adminSql`
      DELETE FROM staging.flat_sales
      WHERE org_id = 'test-company-beta'
        AND order_id = ${betaOrderId}
    `;
  }

  assert.equal(
    alphaGuess[0].visible_rows,
    0,
    "A guessed order ID must not cross the tenant boundary",
  );
});
