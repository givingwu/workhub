import { it, expect } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openIndex } from "./index.mts";

it("reads legacy entries and persists a disconnect without losing historical runs", () => {
  const dir = mkdtempSync(join(tmpdir(), "workhub-index-"));
  const file = join(dir, "workhub.sqlite");
  try {
    const legacy = new DatabaseSync(file);
    legacy.exec(
      "CREATE TABLE entries (key TEXT PRIMARY KEY,value TEXT NOT NULL)",
    );
    const write = legacy.prepare("INSERT INTO entries VALUES (?,?)");
    write.run("account", JSON.stringify({ login: "fixture" }));
    write.run("run:original", JSON.stringify({ id: "original" }));
    legacy.close();
    const index = openIndex(file);
    expect(index.get("account")).toEqual({ login: "fixture" });
    index.put("account", null);
    index.close();
    const reopened = openIndex(file);
    expect(reopened.get("account")).toBeNull();
    expect(reopened.runs()).toEqual([{ id: "original" }]);
    reopened.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
