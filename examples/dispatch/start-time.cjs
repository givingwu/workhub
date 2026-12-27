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
const time=new Date('2001-02-03T04:05:06.789Z'),req={_startTime:time}
if(typeof morgan.startTime!=='function')throw Error('Missing startTime token in index.js')
;[morgan.startTime(req,{},'iso'),morgan.startTime(req,{}),morgan.startTime({}, {},'iso'),morgan.date(req,{},'iso')!==time.toISOString()]
`,
  context,
  { timeout: 1500 },
);
assert.deepEqual(Array.from(actual), [
  "2001-02-03T04:05:06.789Z",
  "Sat, 03 Feb 2001 04:05:06 GMT",
  undefined,
  true,
]);
console.log(
  "PASS request start ISO and default web, absent time, date still uses current time",
);
