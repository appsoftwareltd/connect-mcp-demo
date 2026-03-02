import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { sql, type Kysely } from "kysely";
import type { Database } from "./database.js";
import { logger } from "../services/index.js";

const MIGRATIONS_DIR = "migrations";

export async function runMigrations(db: Kysely<Database>): Promise<void> {
    // Ensure the migration history table exists (idempotent)
    await sql`
    CREATE TABLE IF NOT EXISTS migration_history (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      applied_utc TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `.execute(db);

    // Read all migration files sorted by name
    const migrationsPath = join(process.cwd(), MIGRATIONS_DIR);
    let files: string[];
    try {
        files = await readdir(migrationsPath);
    } catch {
        logger.info("No migrations directory found — skipping migrations");
        return;
    }

    const sqlFiles = files.filter((f) => f.endsWith(".sql")).sort();

    if (sqlFiles.length === 0) {
        logger.info("No migration files found");
        return;
    }

    // Get already-applied migrations
    const applied = await db
        .selectFrom("migration_history")
        .select("name")
        .execute();
    const appliedNames = new Set(applied.map((r) => r.name));

    for (const file of sqlFiles) {
        if (appliedNames.has(file)) {
            continue;
        }

        logger.info("Applying migration", { file });
        const content = await readFile(join(migrationsPath, file), "utf-8");

        await db.transaction().execute(async (trx) => {
            await sql.raw(content).execute(trx);
            await trx
                .insertInto("migration_history")
                .values({ name: file })
                .execute();
        });

        logger.info("Migration applied", { file });
    }
}
