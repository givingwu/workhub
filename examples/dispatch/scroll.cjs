const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const source = fs.readFileSync("src/index.jsx", "utf8");
const method = source.match(/^    onScroll\([\s\S]*?^    },/m);
assert.ok(method, "onScroll method is missing");
const actual = vm.runInNewContext(
  `
const events=[],updates=[],sync=[]
const isNumber=n=>typeof n==="number"
const forceScroll=(left,ref)=>sync.push(left)
const body={scrollLeft:12,scrollTop:64,scrollWidth:200,clientWidth:80},header={...body}
const table={${method[0]}
 $refs:{scrollBodyRef:body,scrollHeaderRef:header},
 $emit:(name,data)=>events.push([name,data.scrollLeft,data.scrollTop]),
 setScrollTarget(){},updateVirtualizedData:top=>updates.push(top)}
table.onScroll({currentTarget:body,type:'scroll'})
table.onScroll({currentTarget:header,type:'scroll'})
table.onScroll({currentTarget:body,type:'scroll',scrollLeft:0,scrollTop:0})
JSON.stringify({events,updates,sync})
`,
  {},
  { timeout: 1200, contextCodeGeneration: { strings: false, wasm: false } },
);
console.log(actual);
assert.deepEqual(JSON.parse(actual), {
  events: [
    ["scroll", 12, 64],
    ["scroll", 0, 0],
  ],
  updates: [64, 0],
  sync: [12, 12, 12, 12, 0, 0],
});
