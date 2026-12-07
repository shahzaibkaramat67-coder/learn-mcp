
import { neon } from "@neondatabase/serverless";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Use the Neon owner connection for database migrations.
const connectionString = process.env.ADMIN_DATABASE_URL;

if (!connectionString) {
    throw new Error("ADMIN_DATABASE_URL is missing.");
}

const sql = neon(connectionString);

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

        const statements = migration
            .split(";")
            .map((statement) => statement.trim())
            .filter(Boolean);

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
