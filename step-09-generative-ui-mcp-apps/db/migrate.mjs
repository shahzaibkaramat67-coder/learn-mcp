
import { neon } from "@neondatabase/serverless";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Use the Neon owner connection for database migrations.
const isEnterprise = process.argv.includes("--enterprise");

const connectionString = isEnterprise
    ? process.env.ENTERPRISE_ADMIN_DATABASE_URL
    : process.env.ADMIN_DATABASE_URL;

if (!connectionString) {
    throw new Error("ADMIN_DATABASE_URL is missing.");
}

const sql = neon(connectionString);

function splitSqlStatements(sql) {
    const statements = [];
    let current = "";
    let singleQuote = false;
    let doubleQuote = false;
    let dollarTag = null;
    let lineComment = false;
    let blockComment = false;

    for (let i = 0; i < sql.length; i++) {
        const char = sql[i];
        const next = sql[i + 1];

        if (lineComment) {
            current += char;
            if (char === "\n") lineComment = false;
            continue;
        }

        if (blockComment) {
            current += char;
            if (char === "*" && next === "/") {
                current += next;
                i++;
                blockComment = false;
            }
            continue;
        }

        if (dollarTag) {
            if (sql.startsWith(dollarTag, i)) {
                current += dollarTag;
                i += dollarTag.length - 1;
                dollarTag = null;
            } else {
                current += char;
            }
            continue;
        }

        if (singleQuote) {
            current += char;
            if (char === "'" && next === "'") {
                current += next;
                i++;
            } else if (char === "'") {
                singleQuote = false;
            }
            continue;
        }

        if (doubleQuote) {
            current += char;
            if (char === '"' && next === '"') {
                current += next;
                i++;
            } else if (char === '"') {
                doubleQuote = false;
            }
            continue;
        }

        if (char === "-" && next === "-") {
            current += "--";
            i++;
            lineComment = true;
            continue;
        }

        if (char === "/" && next === "*") {
            current += "/*";
            i++;
            blockComment = true;
            continue;
        }

        if (char === "'") {
            singleQuote = true;
            current += char;
            continue;
        }

        if (char === '"') {
            doubleQuote = true;
            current += char;
            continue;
        }

        if (char === "$") {
            const match = sql.slice(i).match(/^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/);
            if (match) {
                dollarTag = match[0];
                current += dollarTag;
                i += dollarTag.length - 1;
                continue;
            }
        }

        if (char === ";") {
            if (current.trim()) statements.push(current.trim());
            current = "";
            continue;
        }

        current += char;
    }

    if (current.trim()) statements.push(current.trim());

    if (singleQuote || doubleQuote || dollarTag || blockComment) {
        throw new Error("Unterminated SQL string, identifier, comment, or dollar quote.");
    }

    return statements;
}


async function runMigrations() {
    console.log("Connecting to Neon...");

    await sql.query(`
    CREATE TABLE IF NOT EXISTS public.schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

    const directory = path.join(__dirname, "migrations");

    const files = (await readdir(directory))
        .filter((file) => /^\d+_.+\.sql$/.test(file))
        .sort();

    for (const file of files) {
        const existing = await sql.query(
            "SELECT name FROM public.schema_migrations WHERE name = $1",
            [file],
        );

        if (existing.length > 0) {
            console.log(`Skipping already applied: ${file}`);
            continue;
        }

        console.log(`Applying: ${file}`);

        const migration = await readFile(
            path.join(directory, file),
            "utf8",
        );

        const statements = splitSqlStatements(migration);

        const queries = statements.map((statement) =>
            sql.query(statement),
        );

        queries.push(
            sql.query(
                "INSERT INTO public.schema_migrations (name) VALUES ($1)",
                [file],
            ),
        );

        await sql.transaction(queries);

        console.log(`Applied successfully: ${file}`);
    }

    console.log("All migrations completed.");
}

runMigrations().catch((error) => {
    console.error("Migration failed:", error.message);
    process.exitCode = 1;
});