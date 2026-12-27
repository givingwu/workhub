const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const source = fs.readFileSync("index.js", "utf8");
const context = vm.createContext(
  {},
  { codeGeneration: { strings: true, wasm: false } },
);
const actual = vm.runInContext(
  `
const process={env:{}},module={},require=()=>()=>Object.assign(()=>{},{property(){}})
${source}
;[morgan.protocol({protocol:'https'},{}),morgan.protocol({socket:{encrypted:true}},{}),morgan.protocol({socket:{},headers:{'x-forwarded-proto':'https'}},{})]`,
  context,
  { timeout: 1500 },
);
assert.deepEqual(Array.from(actual), ["https", "https", "http"]);
console.log("PASS protocol");
