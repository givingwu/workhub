import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { eq, like, sql } from "drizzle-orm";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";

const entries = sqliteTable("entries", {
  key: text().primaryKey(),
  value: text().notNull(),
});
export function openIndex<Run = unknown>(file: string) {
  const client = new Database(file);
  client.exec(
    "CREATE TABLE IF NOT EXISTS entries (key TEXT PRIMARY KEY,value TEXT NOT NULL)",
  );
  const db = drizzle(client);
  return {
    get(key: string) {
      return JSON.parse(
        db.select().from(entries).where(eq(entries.key, key)).get()?.value ??
          "null",
      );
    },
    put(key: string, input: unknown) {
      // Legacy entries use the JSON literal "null" to represent a disconnected account.
      const value = JSON.stringify(input);
      db.insert(entries)
        .values({ key, value })
        .onConflictDoUpdate({ target: entries.key, set: { value } })
        .run();
    },
    runs(): Run[] {
      return db
        .select()
        .from(entries)
        .where(like(entries.key, "run:%"))
        .orderBy(sql`rowid DESC`)
        .all()
        .map((row) => JSON.parse(row.value));
    },
    close() {
      client.close();
    },
  };
}
