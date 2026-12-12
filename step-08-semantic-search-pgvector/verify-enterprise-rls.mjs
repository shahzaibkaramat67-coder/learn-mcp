import { neon } from "@neondatabase/serverless";
import { readFile } from "node:fs/promises";

const connectionString = process.env.ENTERPRISE_DATABASE_URL;

if (!connectionString) {
  throw new Error("ENTERPRISE_DATABASE_URL is missing.");
}

const sql = neon(connectionString);

const rlsQuery = await readFile("./inspect-rls.sql", "utf8");
const policyQuery = await readFile("./inspect-policies.sql", "utf8");

const tables = await sql.query(rlsQuery);
const policies = await sql.query(policyQuery);

const salesTables = tables.filter(
  (row) =>
    row.tablename !== "tenants" &&
    row.tablename !== "company_settings"
);

const settingsTable = tables.find(
  (row) =>
    row.schemaname === "public" &&
    row.tablename === "company_settings"
);

const settingsPolicies = policies.filter(
  (row) =>
    row.schemaname === "public" &&
    row.tablename === "company_settings"
);

const tablesMissingRls = salesTables.filter(
  (row) => !row.rowsecurity || !row.forcerowsecurity
);

const policiesNeedingReview = policies.filter(
  (row) =>
    row.tablename !== "company_settings" &&
    row.policyname !== "tenant_isolation" ||
    (
      row.tablename !== "company_settings" &&
      (
        !String(row.qual).includes("app.current_org_id") ||
        !String(row.with_check).includes("app.current_org_id")
      )
    )
);

const settingsPolicyValid =
  settingsPolicies.length === 1 &&
  settingsPolicies[0].policyname === "company_settings_tenant_isolation" &&
  String(settingsPolicies[0].qual).includes("app.current_org_id") &&
  String(settingsPolicies[0].with_check).includes("app.current_org_id");

console.log("===== ENTERPRISE RLS TABLES =====");
console.table(tables);

console.log("===== ENTERPRISE RLS POLICIES =====");
console.table(
  policies.map((row) => ({
    schemaname: row.schemaname,
    tablename: row.tablename,
    policyname: row.policyname,
    cmd: row.cmd,
    usesTenantContext:
      String(row.qual).includes("app.current_org_id") &&
      String(row.with_check).includes("app.current_org_id"),
  }))
);

console.log(`Sales tables checked: ${salesTables.length}`);
console.log(`Tables missing forced RLS: ${tablesMissingRls.length}`);
console.log(`Sales policies found: ${policies.filter((row) => row.tablename !== "company_settings").length}`);
console.log(`Sales policies needing review: ${policiesNeedingReview.length}`);
console.log(`Company settings table found: ${Boolean(settingsTable)}`);
console.log(`Company settings RLS enabled: ${Boolean(settingsTable?.rowsecurity)}`);
console.log(`Company settings forced RLS: ${Boolean(settingsTable?.forcerowsecurity)}`);
console.log(`Company settings policies found: ${settingsPolicies.length}`);
console.log(`Company settings policy valid: ${settingsPolicyValid}`);

if (
  salesTables.length !== 11 ||
  policies.filter((row) => row.tablename !== "company_settings").length !== 11 ||
  tablesMissingRls.length > 0 ||
  policiesNeedingReview.length > 0 ||
  !settingsTable?.rowsecurity ||
  !settingsTable?.forcerowsecurity ||
  !settingsPolicyValid
) {
  throw new Error("Enterprise RLS verification failed.");
}

console.log("PASS: Enterprise sales and company settings RLS are enabled, forced, and tenant-scoped.");
