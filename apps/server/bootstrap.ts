import { mkdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { homedir } from "node:os";
import { FlowService } from "@workhub/runner/flow.ts";
import { LocalRunner } from "@workhub/runner/runner.ts";
import { Demo, DemoStore } from "./demo.ts";
import { restoreAccounts } from "./workspaces.ts";
import { createDispatch } from "./service.ts";

process.umask(0o077);
const demo = process.argv.includes("--demo");
const root = resolve(process.env.WORKHUB_HOME || join(homedir(), ".workhub"));
export const port = Number(process.env.PORT || (demo ? 4318 : 4317));
const adapter = demo ? new Demo(root) : new LocalRunner(root);

if (!demo) mkdirSync(root, { recursive: true });
export const engine = demo ? new DemoStore() : new FlowService(root, adapter);
if (engine instanceof FlowService) restoreAccounts(engine.db);
export const dispatch = createDispatch(engine, adapter);
