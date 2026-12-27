const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const source = (file) =>
  fs
    .readFileSync("src/" + file + ".js", "utf8")
    .replace(/^import .*$/gm, "")
    .replace(/^export /gm, "");
const code = [
  "utils/app",
  "utils/route",
  "core/router/is-unmatchable-route",
  "core/register-hook",
]
  .map(source)
  .join("\n");
const out = vm.runInNewContext(
  `
const isObject=o=>o&&typeof o==='object',isString=o=>typeof o==='string'
const pathExists=p=>p==='/'||p==='/known',nameExists=n=>n==='Known.Page'
const isInstalled=()=>false,isInstalling=()=>false
let hook
const install=({name})=>name
${code}
registerHook({beforeEach(fn){hook=fn}})
const visit=(route)=>hook({matched:[],...route},{},()=>'next')
;[getPrefix({name:'Store.Home',path:'/',fullPath:'/'}),visit({name:'Store.Home',path:'/',fullPath:'/'}),visit({name:'Known.Page',path:'/'}),visit({path:'/known'}),visit({path:'/Cart/detail'})]
`,
  {},
  { timeout: 1500, contextCodeGeneration: { strings: false, wasm: false } },
);
assert.deepEqual(Array.from(out), ["Store", "Store", "next", "next", "Cart"]);
console.log(
  "PASS prefix, named install, known name and path, ordinary path install",
);
