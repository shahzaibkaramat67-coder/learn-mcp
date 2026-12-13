import { readFile } from "node:fs/promises";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

const root = process.cwd();
const mainConfig = await readFile(join(root, "wrangler.jsonc"), "utf8");
const required = [
  "learn-mcp-step-09",
  "STEP_09_AUTH_DB",
  "HYPERDRIVE",
  "HYPERDRIVE_ENTERPRISE",
  "NOTES",
];
const oldIds = [
  "c7199d2034a446d9b44fb135cb856d58",
  "30305ff6-3a6f-464d-ac8e-5131e6e9cadb",
  "003802b5f056490fad598e75dc7f9fcd",
  "7bd4a9199b354cbdb529c780a2e10f8e",
];
const missing = required.filter((value) => !mainConfig.includes(value));
const configs = (await readdir(root)).filter((name) => /^wrangler.*\.jsonc$/.test(name));
const allConfigs = await Promise.all(configs.map((name) => readFile(join(root, name), "utf8")));
const combined = allConfigs.join("\n");
const reused = oldIds.filter((id) => combined.includes(id));
const placeholders = [
  "REPLACE_WITH_STEP_09_KV_ID",
  "REPLACE_WITH_STEP_09_D1_ID",
  "REPLACE_WITH_STEP_09_SHARED_HYPERDRIVE_ID",
  "REPLACE_WITH_STEP_09_ENTERPRISE_HYPERDRIVE_ID",
].filter((id) => mainConfig.includes(id));
if (missing.length || reused.length || placeholders.length) {
  console.error("Step 09 deployment isolation check failed.");
  if (missing.length) console.error("Missing config markers:", missing.join(", "));
  if (reused.length) console.error("Step 08 resource IDs still present:", reused.join(", "));
  if (placeholders.length) console.error("Replace these Step 09 resource placeholders:", placeholders.join(", "));
  process.exit(1);
}
console.log("PASS: Worker config uses Step 09 bindings and no Step 08 resource IDs.");
