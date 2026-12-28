import { DatabaseSync } from "node:sqlite";

// The run store only uses positional text and integer parameters.
type Value = string | number;
export interface Connection {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...values: Value[]): void;
    get(...values: Value[]): Record<string, unknown> | undefined;
    all(...values: Value[]): Record<string, unknown>[];
  };
  close(): void;
}
export function openSqlite(file: string): Connection {
  return new DatabaseSync(file);
}
