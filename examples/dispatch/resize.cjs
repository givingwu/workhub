const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const source = fs.readFileSync("src/index.jsx", "utf8");
const methods = ["onScroll", "triggerOnScroll", "onFullTableResize"].map(
  (name) =>
    source.match(new RegExp("^    " + name + "\\([\\s\\S]*?^    },", "m"))[0],
);
const actual = vm.runInNewContext(
  `
const updates=[],events=[],sync=[],body={scrollLeft:8,scrollTop:54,scrollWidth:180,clientWidth:80}
const forceScroll=left=>sync.push(left),isNumber=n=>typeof n==="number"
const table={${methods.join("\n")}
 $refs:{scrollBodyRef:body,scrollHeaderRef:{}},
 $emit:name=>events.push(name),setScrollTarget(){},updateVirtualizedData:top=>updates.push(top)}
table.onFullTableResize({width:540})
JSON.stringify({events,updates,sync,width:table.componentWidth})
`,
  {},
  { timeout: 1200, contextCodeGeneration: { strings: false, wasm: false } },
);
console.log(actual);
assert.deepEqual(JSON.parse(actual), {
  events: [],
  updates: [54, true],
  sync: [8, 8],
  width: 540,
});
