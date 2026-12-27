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
;[200,404].map(statusCode=>morgan.status({},{statusCode,headersSent:true},'color')).concat(String(morgan.status({},{statusCode:200,headersSent:true})))`,
  context,
  { timeout: 1500 },
);
assert.deepEqual(Array.from(actual), [
  "\u001b[32m200\u001b[0m",
  "\u001b[33m404\u001b[0m",
  "200",
]);
console.log("PASS color");
