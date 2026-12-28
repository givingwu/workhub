import { checkArchitecture } from "./architecture.ts";
const { workspaces, modules } = checkArchitecture(process.cwd());
console.log(`Checked ${workspaces} workspaces and ${modules} source modules.`);
