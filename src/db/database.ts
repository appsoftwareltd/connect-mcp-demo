import { Generated, Kysely, PostgresDialect } from "kysely";
import pg from "pg";

export interface OAuthTokenTable {
    id: Generated<number>;
    api_key_id: string;
    provider: string;
    access_token: string;
    refresh_token: string;
    expires_utc: Date;
    created_utc: Generated<Date>;
    updated_utc: Generated<Date>;
}

export interface MigrationHistoryTable {
    id: Generated<number>;
    name: string;
    applied_utc: Generated<Date>;
}

export interface Database {
    oauth_token: OAuthTokenTable;
    migration_history: MigrationHistoryTable;
}

let db: Kysely<Database> | null = null;

export function createDatabase(connectionString: string): Kysely<Database> {
    if (db) return db;

    db = new Kysely<Database>({
        dialect: new PostgresDialect({
            pool: new pg.Pool({
                connectionString,
                max: 10,
            }),
        }),
    });

    return db;
}

export function getDatabase(): Kysely<Database> {
    if (!db) {
        throw new Error("Database not initialised. Call createDatabase() first.");
    }
    return db;
}

export async function closeDatabase(): Promise<void> {
    if (db) {
        await db.destroy();
        db = null;
    }
}
