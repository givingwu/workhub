import { mkdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { homedir } from "node:os";
import { FlowService } from "@workhub/runner/flow";
import { LocalRunner } from "@workhub/runner";
import { Demo, DemoStore } from "../demo/demo.ts";
import { restoreAccounts } from "../services/workspaces.ts";
import { createDispatch } from "../services/service.ts";

process.umask(0o077);
const demo = process.argv.includes("--demo");
const root = resolve(process.env.WORKHUB_HOME || join(homedir(), ".workhub"));
export const port = Number(process.env.PORT || (demo ? 4318 : 4317));
const adapter = demo ? new Demo(root) : new LocalRunner(root);

if (!demo) mkdirSync(root, { recursive: true });
export const engine = demo ? new DemoStore() : new FlowService(root, adapter);
if (engine instanceof FlowService) restoreAccounts(engine.db);
export const dispatch = createDispatch(engine, adapter);
