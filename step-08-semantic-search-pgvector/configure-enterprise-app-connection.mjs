import { readFile, writeFile } from "node:fs/promises";

const file = ".dev.vars";
const content = await readFile(file, "utf8");

const baseUrl = process.env.ENTERPRISE_DATABASE_URL;
const password = process.env.APP_DB_PASSWORD;

if (!baseUrl || !password) {
  throw new Error("Required enterprise connection variables are missing.");
}

const appUrl = new URL(baseUrl);
appUrl.username = "learn_mcp_app";
appUrl.password = password;

const updated = content.replace(
  /^ENTERPRISE_DATABASE_URL=.*$/m,
  `ENTERPRISE_DATABASE_URL=${appUrl.toString()}`
);

if (updated === content) {
  throw new Error("Enterprise URL was not updated. No changes made.");
}

await writeFile(file, updated, "utf8");

console.log("Enterprise application connection saved securely.");
console.log("Enterprise administrative connection preserved.");
