import { mkdirSync } from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import * as schema from "./schema";

function resolveUrl(): string {
  const url = process.env.DATABASE_URL || "file:.data/launch-agent.db";
  if (url.startsWith("file:") && !url.includes(":memory:")) {
    const file = url.slice("file:".length);
    mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  }
  return url;
}

function create() {
  const client = createClient({
    url: resolveUrl(),
    authToken: process.env.DATABASE_AUTH_TOKEN || undefined,
  });
  return drizzle(client, { schema });
}

export type Db = ReturnType<typeof create>;

const cache = globalThis as unknown as {
  __launchAgentDb?: Db;
  __launchAgentMigrated?: Promise<void>;
};

/** Returns the database, running migrations once per process. */
export async function getDb(): Promise<Db> {
  const db = (cache.__launchAgentDb ??= create());
  cache.__launchAgentMigrated ??= migrate(db, {
    migrationsFolder: path.join(process.cwd(), "drizzle"),
  });
  await cache.__launchAgentMigrated;
  return db;
}

export { schema };
