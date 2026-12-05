import { mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import * as schema from "./schema";

/** Reads a variable by its exact name, or with a prefix, like the ones the Vercel Turso integration adds. */
function fromEnv(name: string): string | undefined {
  if (process.env[name]) return process.env[name];
  const key = Object.keys(process.env).find((k) => k.endsWith(`_${name}`) && process.env[k]);
  return key ? process.env[key] : undefined;
}

function resolveUrl(): string {
  const url = process.env.DATABASE_URL || fromEnv("TURSO_DATABASE_URL") || "file:.data/launch-agent.db";
  if (url.startsWith("file:") && !url.includes(":memory:")) {
    const file = url.slice("file:".length);
    mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  }
  return url;
}

function create() {
  const client = createClient({
    url: resolveUrl(),
    authToken: process.env.DATABASE_AUTH_TOKEN || fromEnv("TURSO_AUTH_TOKEN") || undefined,
  });
  return drizzle(client, { schema });
}

export type Db = ReturnType<typeof create>;

const cache = globalThis as unknown as {
  __launchAgentDb?: Db;
  __launchAgentMigrated?: Promise<void>;
  __launchAgentMigratedKey?: string;
};

const MIGRATIONS = path.join(process.cwd(), "drizzle");

/** Changes whenever a migration is added, so a running dev server applies it without a restart. */
function migrationsKey(): string {
  try {
    return String(statSync(path.join(MIGRATIONS, "meta", "_journal.json")).mtimeMs);
  } catch {
    return "none";
  }
}

/** Returns the database, running migrations once per process and again whenever new ones appear. */
export async function getDb(): Promise<Db> {
  const db = (cache.__launchAgentDb ??= create());
  const key = migrationsKey();
  if (!cache.__launchAgentMigrated || cache.__launchAgentMigratedKey !== key) {
    cache.__launchAgentMigratedKey = key;
    cache.__launchAgentMigrated = migrate(db, { migrationsFolder: MIGRATIONS });
  }
  await cache.__launchAgentMigrated;
  return db;
}

export { schema };
