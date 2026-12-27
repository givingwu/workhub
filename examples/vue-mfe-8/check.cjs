const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const source = (file) =>
  fs
    .readFileSync(file, "utf8")
    .replace(/^import .*$/gm, "")
    .replace(/^export /gm, "");
const context = vm.createContext(
  {},
  { codeGeneration: { strings: false, wasm: false } },
);
const code =
  source("src/utils/app.js") +
  "\n" +
  source("src/core/lazy.js") +
  `
const getConfig=()=>true, resolveModule=m=>m, isFunction=v=>typeof v==='function'
const load=async name=>{if(name!=='a')throw Error('wrong app');return {b:{c:()=>42,d:'value'}}}
;(async()=>[await Lazy('a/b/c','/'),await Lazy('a.b.c'),await Lazy('a::b::d','::')])()
`;
vm.runInContext(code, context, { timeout: 1500 })
  .then((values) => {
    assert.deepEqual(Array.from(values), [42, 42, "value"]);
    console.log(
      "PASS Lazy slash nested factory, default dot factory and multi-character separator direct value",
    );
  })
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
