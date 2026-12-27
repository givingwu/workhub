import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import { openSqlite, type Connection } from "./sqlite.mts";
import { plannedChecks } from "@workhub/contracts/acceptance.mts";
import type {
  Artifact,
  Event,
  RunState,
} from "@workhub/contracts/contracts.mts";
import { digest } from "@workhub/contracts/digest.mts";
export class Storage {
  readonly root: string;
  private readonly db: Connection;
  private lock: string;
  private lease: Connection;
  private subscribers = new Set<(e: Event) => void>();
  constructor(
    root = process.env.FLOWTORY_DATA_DIR ||
      join(homedir(), ".local", "share", "flowtory"),
    open: (file: string) => Connection = openSqlite,
  ) {
    this.root = resolve(root);
    mkdirSync(this.root, { recursive: true, mode: 0o700 });
    this.lock = join(this.root, "service.lock");
    const leaseFile = join(this.root, "service-lease.sqlite");
    // Migrate from the former PID file without trusting reused container PIDs.
    if (!existsSync(leaseFile) && existsSync(this.lock)) {
      const pid = Number(readFileSync(this.lock, "utf8"));
      if (Number.isSafeInteger(pid) && pid > 0 && pid !== process.pid) {
        let active = false;
        try {
          process.kill(pid, 0);
          active = true;
        } catch {
          /* Previous owner exited. */
        }
        if (active)
          throw Error("Another Flowtory service owns this data directory");
      }
    }
    this.lease = open(leaseFile);
    try {
      // The busy timeout lets simultaneous first-open claims resolve before the loser fails.
      // SQLite owns the cross-process/container lease and releases it on close or SIGKILL.
      this.lease.exec(
        "PRAGMA busy_timeout=1000; PRAGMA journal_mode=DELETE; BEGIN EXCLUSIVE; CREATE TABLE IF NOT EXISTS owner(id INTEGER)",
      );
    } catch {
      this.lease.close();
      throw Error("Another Flowtory service owns this data directory");
    }
    writeFileSync(this.lock, String(process.pid), { mode: 0o600 });
    try {
      this.db = open(join(this.root, "flowtory.sqlite"));
      this.db
        .exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,status TEXT NOT NULL,revision INTEGER NOT NULL,input_hash TEXT NOT NULL,input_json TEXT NOT NULL,state_json TEXT NOT NULL,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS events(run_id TEXT NOT NULL,seq INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(run_id,seq),FOREIGN KEY(run_id) REFERENCES runs(id));
 CREATE TABLE IF NOT EXISTS requests(key TEXT PRIMARY KEY,hash TEXT NOT NULL,result_json TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL,revision INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS workflow_revisions(workflow_id TEXT NOT NULL,revision INTEGER NOT NULL,hash TEXT NOT NULL,definition TEXT NOT NULL,PRIMARY KEY(workflow_id,revision));
 CREATE TABLE IF NOT EXISTS imports(source TEXT PRIMARY KEY,imported_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS run_batches(id TEXT PRIMARY KEY,payload TEXT NOT NULL);
 CREATE TRIGGER IF NOT EXISTS immutable_input BEFORE UPDATE OF input_json ON runs WHEN NEW.input_json != OLD.input_json BEGIN SELECT RAISE(ABORT,'Run input is immutable'); END;
 CREATE TRIGGER IF NOT EXISTS immutable_workflow BEFORE UPDATE ON workflow_revisions BEGIN SELECT RAISE(ABORT,'Workflow revisions are immutable'); END;`);
      for (const name of [
        "projects",
        "checkouts",
        "step_attempts",
        "approvals",
        "artifacts",
        "verifications",
        "verification_checks",
        "evidence",
        "assessments",
        "snapshots",
        "environments",
        "remote_jobs",
        "deployments",
        "releases",
        "observations",
      ])
        this.db.exec(
          `CREATE TABLE IF NOT EXISTS ${name}(id TEXT PRIMARY KEY,run_id TEXT,payload TEXT NOT NULL)`,
        );
      this.db
        .prepare("INSERT OR IGNORE INTO migrations VALUES(1,?)")
        .run(new Date().toISOString());
    } catch (e) {
      this.lease.close();
      unlinkSync(this.lock);
      throw e;
    }
  }
  private inTransaction = false;
  private committedEvents: Event[] = [];
  transaction<T>(fn: () => T): T {
    if (this.inTransaction) return fn();
    this.inTransaction = true;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      this.inTransaction = false;
      const events = this.committedEvents.splice(0);
      for (const event of events)
        for (const listener of this.subscribers) {
          try {
            listener(event);
          } catch {
            /* A closed event stream cannot roll back persisted state. */
          }
        }
      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      this.inTransaction = false;
      this.committedEvents = [];
      throw e;
    }
  }
  // Fast replay before preview/approval checks. The write path checks again
  // inside its transaction, since another request may have finished meanwhile.
  replay<T>(key: string, request: unknown): T | undefined {
    return this.previous<T>(key, digest(request));
  }
  private previous<T>(key: string, hash: string): T | undefined {
    const row = this.db
      .prepare("SELECT hash,result_json FROM requests WHERE key=?")
      .get(key) as { hash: string; result_json: string } | undefined;
    if (!row) return undefined;
    if (row.hash !== hash)
      throw Object.assign(Error("Idempotency conflict"), { status: 409 });
    return JSON.parse(row.result_json) as T;
  }
  idempotent<T>(key: string, request: unknown, fn: () => T): T {
    return this.transaction(() => {
      const hash = digest(request);
      const prior = this.previous<T>(key, hash);
      if (prior !== undefined) return prior;
      const value = fn();
      this.db
        .prepare("INSERT INTO requests VALUES(?,?,?)")
        .run(key, hash, JSON.stringify(value));
      return value;
    });
  }
  put(state: RunState, expected?: number) {
    const existing = this.get(state.id);
    if (expected !== undefined && existing?.revision !== expected)
      throw Object.assign(Error("Run revision conflict"), { status: 409 });
    if (existing && digest(existing.input) !== digest(state.input))
      throw Error("Run input snapshot is immutable");
    const input = JSON.stringify(state.input);
    this.db
      .prepare(
        `INSERT INTO runs VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,revision=excluded.revision,state_json=excluded.state_json`,
      )
      .run(
        state.id,
        state.status,
        state.revision,
        state.inputHash,
        input,
        JSON.stringify(state),
        state.createdAt,
      );
    for (const e of state.events)
      this.db
        .prepare("INSERT OR IGNORE INTO events VALUES(?,?,?)")
        .run(state.id, e.seq, JSON.stringify(e));
    const put = (table: string, id: string, payload: unknown) =>
      this.db
        .prepare(
          `INSERT INTO ${table} VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload`,
        )
        .run(id, state.id, JSON.stringify(payload));
    put("projects", state.projectId, state.input.project);
    if (state.checkout) put("checkouts", state.checkout.id, state.checkout);
    for (const a of state.attempts) put("step_attempts", a.id, a);
    for (const a of state.approvals) put("approvals", a.id, a);
    for (const snapshotId of new Set([
      ...state.approvals.map((a) => a.snapshotId),
      ...(state.operations || []).map((op) => op.snapshotId),
      ...[state.checkSnapshot, state.verifiedSnapshot].filter(
        (id): id is string => !!id,
      ),
    ]))
      put("snapshots", snapshotId, {
        id: snapshotId,
        contentDigest: snapshotId,
        baseCommit: state.baseCommit,
        algorithmVersion: 1,
        scope: "tracked diff and non-ignored untracked contents",
        exclusions: ["ignored files", "external services"],
      });
    for (const a of state.artifacts) put("artifacts", a.id, a);
    for (const a of state.evidence) {
      put("evidence", a.id, a);
      put("snapshots", a.snapshotId, {
        id: a.snapshotId,
        contentDigest: a.snapshotId,
        baseCommit: state.baseCommit,
        algorithmVersion: 1,
        scope: "tracked diff and non-ignored untracked contents",
        exclusions: ["ignored files", "external services"],
      });
    }
    for (const op of state.operations || []) {
      const table = {
        "remote.job": "remote_jobs",
        "deployment.apply": "deployments",
        "release.apply": "releases",
        "observation.check": "observations",
      }[op.type];
      put(table, op.id, op);
      put("environments", op.environment.id, op.environment);
    }
    for (const a of state.assessments) put("assessments", a.id, a);
    put("verifications", "verification-" + state.id, {
      id: "verification-" + state.id,
      runId: state.id,
      status: state.status,
      planSnapshot: state.input.criteria,
      scope: state.limitations,
    });
    for (const c of plannedChecks(state.input))
      put("verification_checks", state.id + "-" + c.id, {
        criterionIds: c.criterionIds,
        kind: c.kind,
        spec: c.command,
      });
  }
  commit(state: RunState, event: Omit<Event, "runId" | "seq" | "at">) {
    const e: Event = {
      ...event,
      payloadVersion: 1,
      runId: state.id,
      seq: (state.events.at(-1)?.seq || 0) + 1,
      at: new Date().toISOString(),
    };
    state.events.push(e);
    state.revision++;
    this.transaction(() => {
      this.put(state);
      this.committedEvents.push(e);
    });
    return e;
  }
  get(id: string): RunState | null {
    const row = this.db
      .prepare("SELECT state_json FROM runs WHERE id=?")
      .get(id) as { state_json: string } | undefined;
    return row ? JSON.parse(row.state_json) : null;
  }
  list(): RunState[] {
    return (
      this.db
        .prepare("SELECT state_json FROM runs ORDER BY created_at DESC")
        .all() as {
        state_json: string;
      }[]
    ).map((r) => JSON.parse(r.state_json));
  }
  events(id: string, after = 0): Event[] {
    return (
      this.db
        .prepare(
          "SELECT payload FROM events WHERE run_id=? AND seq>? ORDER BY seq",
        )
        .all(id, after) as { payload: string }[]
    ).map((r) => JSON.parse(r.payload));
  }
  subscribe(fn: (e: Event) => void) {
    this.subscribers.add(fn);
    return () => this.subscribers.delete(fn);
  }
  setting<T>(key: string): { value: T; revision: number } | null {
    const row = this.db
      .prepare("SELECT value,revision FROM settings WHERE key=?")
      .get(key) as { value: string; revision: number } | undefined;
    return row
      ? { value: JSON.parse(row.value), revision: row.revision }
      : null;
  }
  saveSetting(key: string, value: unknown, expected: number) {
    return this.transaction(() => {
      const current = this.setting(key);
      if ((current?.revision || 0) !== expected)
        throw Object.assign(
          Error(
            "Configuration changed in another client; reload before saving",
          ),
          { status: 409 },
        );
      const revision = expected + 1;
      this.db
        .prepare(
          "INSERT INTO settings VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,revision=excluded.revision",
        )
        .run(key, JSON.stringify(value), revision);
      return { value, revision };
    });
  }
  /** Preview must detect revision collisions without reserving or changing a revision. */
  assertWorkflowRevision(id: string, revision: number, definition: unknown) {
    const hash = digest(definition),
      row = this.db
        .prepare(
          "SELECT hash FROM workflow_revisions WHERE workflow_id=? AND revision=?",
        )
        .get(id, revision) as { hash: string } | undefined;
    if (row && row.hash !== hash)
      throw Object.assign(
        Error("This workflow revision is immutable; save a new version"),
        {
          status: 409,
        },
      );
  }
  workflow(id: string, revision: number, definition: unknown) {
    this.assertWorkflowRevision(id, revision, definition);
    const hash = digest(definition);
    this.db
      .prepare("INSERT OR IGNORE INTO workflow_revisions VALUES(?,?,?,?)")
      .run(id, revision, hash, JSON.stringify(definition));
  }
  artifact(
    runId: string,
    attemptId: string | undefined,
    kind: string,
    content: string | Buffer,
  ): Artifact {
    const id = "artifact-" + randomUUID(),
      relativePath = join(
        "runs",
        runId,
        "artifacts",
        id +
          "." +
          (kind === "diff"
            ? "patch"
            : ["delivery", "report"].includes(kind)
              ? "md"
              : "log"),
      ),
      dest = join(this.root, relativePath);
    mkdirSync(join(this.root, "runs", runId, "artifacts"), {
      recursive: true,
      mode: 0o700,
    });
    writeFileSync(dest + ".tmp", content, { mode: 0o600 });
    renameSync(dest + ".tmp", dest);
    return {
      id,
      relativePath,
      digest: createHash("sha256").update(content).digest("hex"),
      size: Buffer.byteLength(content),
      kind,
      attemptId,
      createdAt: new Date().toISOString(),
    };
  }
  registerProcessLog(
    runId: string,
    attemptId: string | undefined,
    log: { relativePath: string; digest: string; size: number },
  ): Artifact {
    const expected = join("runs", runId, "processes") + sep;
    if (!log.relativePath.startsWith(expected))
      throw Error("Process log does not belong to this Run");
    const artifact: Artifact = {
      id: "artifact-" + randomUUID(),
      relativePath: log.relativePath,
      digest: log.digest,
      size: log.size,
      kind: "process-log",
      attemptId,
      createdAt: new Date().toISOString(),
    };
    const content = this.readArtifact(artifact);
    if (content.length !== artifact.size)
      throw Error("Process log size mismatch");
    return artifact;
  }
  readArtifact(a: Artifact) {
    const root = realpathSync(this.root),
      target = resolve(root, a.relativePath);
    if (
      !target.startsWith(root + sep) ||
      !realpathSync(target).startsWith(root + sep) ||
      !statSync(target).isFile()
    )
      throw Error("Invalid artifact reference");
    const content = readFileSync(target);
    if (createHash("sha256").update(content).digest("hex") !== a.digest)
      throw Error("Artifact integrity check failed");
    return content;
  }
  close() {
    this.db.close();
    this.lease.close();
    try {
      if (readFileSync(this.lock, "utf8") === String(process.pid))
        unlinkSync(this.lock);
    } catch {}
  }
}
