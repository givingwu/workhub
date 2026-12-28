import type { Artifact } from "@workhub/contracts/contracts.mts";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve, sep } from "node:path";
export function createArtifacts(directory: string) {
  function artifact(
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
      dest = join(directory, relativePath);
    mkdirSync(join(directory, "runs", runId, "artifacts"), {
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
  function registerProcessLog(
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
    const content = readArtifact(artifact);
    if (content.length !== artifact.size)
      throw Error("Process log size mismatch");
    return artifact;
  }
  function readArtifact(a: Artifact) {
    const root = realpathSync(directory),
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
  return { artifact, registerProcessLog, readArtifact };
}
