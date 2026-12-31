import { summarize } from "../scripts/evals/coding/report.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { bank } from "../scripts/evals/coding/bank.ts";
import { judge } from "../scripts/evals/coding/judge.ts";
import { trial } from "../scripts/evals/coding/trial.ts";

// Independent reference solutions, available to offline tests only.
const solutions: Record<string, string> = {
  evidence: `export function solve(required,tree,events){
const used=[];let verdict=required.length?"pass":"review";
for(const key of new Set(required)){
const xs=events.filter(e=>e[0]===key&&e[1]===tree);
const max=Math.max(...xs.map(e=>e[2]));
const latest=xs.filter(e=>e[2]===max);
if(!latest.length||latest.some(e=>e[3]!==latest[0][3]||e[4]!==latest[0][4])){
if(verdict==="pass")verdict="review";continue}
used.push(latest[0][3]);
if(latest[0][4]==="fail")verdict="fail";else if(latest[0][4]==="error"&&verdict==="pass")verdict="review";
}
return [verdict,used]}`,
  trace: `export function solve(lo,hi,events){
let result=[0,0,0,0];if(lo>=hi)return result;
const cuts=[...new Set([lo,hi,...events.map(e=>e[0]).filter(t=>t>lo&&t<hi)])].sort((x,y)=>x-y);
for(let i=1;i<cuts.length;i++){
const latest=new Map();
for(const e of events)if(e[0]<=cuts[i-1]&&(!latest.has(e[1])||latest.get(e[1])[0]<=e[0]))latest.set(e[1],e);
const states=[...latest.values()].map(e=>e[2]),n=states.filter(s=>s==="run").length;
result[3]=Math.max(result[3],n);result[n?0:states.includes("wait")?1:2]+=cuts[i]-cuts[i-1];
}return result}`,
  duration: `export function solve(s){let pad=n=>String(n).padStart(2,'0');return [Math.floor(s/3600),pad(Math.floor(s/60)%60),pad(s%60)].join(':')}`,
  suffix: `export function solve(p,e){let i=p.lastIndexOf('.');return (i>p.lastIndexOf('/')+1?p.slice(0,i):p)+'.'+e}`,
  slots: `export function solve(b,l,h){let r=[];for(let [a,z] of b.slice().sort((x,y)=>x[0]-y[0])){if(a>=z||z<=l||a>=h)continue;if(l<a)r.push([l,a]);l=Math.max(l,z)}if(l<h)r.push([l,h]);return r}`,
  paths: String.raw`export function solve(obj,p){let keys=[''];for(let i=0;i<p.length;i++){if(p[i]==='.'){keys.push('');continue}if(p[i]==='\\'&&++i===p.length)return [false];keys[keys.length-1]+=p[i]}for(const k of keys){if(obj==null||!Object.prototype.hasOwnProperty.call(obj,k))return [false];obj=obj[k]}return [true,obj]}`,
  queue: `export function solve(events){const q=[],l=new Map;for(const [op,k] of events){if(op==='put'&&!q.includes(k)&&![...l.values()].includes(k))q.push(k);if(op==='take'&&q.length&&!l.has(k))l.set(k,q.shift());if(op==='retry'&&l.has(k))q.push(l.get(k));if(op==='ack'||op==='retry')l.delete(k)}return [q,[...l]]}`,
  versions: String.raw`export function solve(a,b){
function parts(s){let v=s.split('+')[0],i=v.indexOf('-');return [(i<0?v:v.slice(0,i)).split('.'),i<0?null:v.slice(i+1).split('.')]}
let [x,p]=parts(a),[y,q]=parts(b);let cmp=(a,b)=>a<b?-1:a>b?1:0;
for(let i=0;i<Math.max(x.length,y.length);i++){let d=cmp(BigInt(x[i]||0),BigInt(y[i]||0));if(d)return d}
if(!p||!q)return cmp(!p,!q);
for(let i=0;i<Math.min(p.length,q.length);i++){let u=p[i],v=q[i],m=/^\d+$/.test(u),n=/^\d+$/.test(v);let d=m!==n?cmp(n,m):m?cmp(BigInt(u),BigInt(v)):cmp(u,v);if(d)return d}
return cmp(p.length,q.length)}`,
};
for (const t of bank) {
  test("bank calibration " + t.id, async () => {
    for (const kind of ["visible", "hidden"] as const) {
      const check = await judge(t, solutions[t.id], kind);
      assert.equal(check.passed, true, JSON.stringify(check));
    }
    assert.equal((await judge(t, t.source, "visible")).passed, false);
  });
}
test("public success never leaks hidden results or buys a retry", async () => {
  const t = bank[0];
  const result = await trial(t, "direct", async (prompt) => {
    assert.ok(!prompt.includes("90061"));
    return JSON.stringify({
      source: 'export function solve(n){return n===61?"0:01:01":"1:00:00"}',
    });
  });
  assert.equal(result.accepted, true);
  assert.equal(result.solved, false);
  assert.equal(result.scores.length, 1);
});
test("FlowAgent actually dispatches, checks and reviews without hidden inputs", async () => {
  const t = bank[0],
    plan = ["dispatch:bot-002", "check:verifier", "dispatch:bot-003", "finish"];
  const result = await trial(t, "flow", async (prompt, _, role) => {
    assert.ok(!prompt.includes("25:01:01"));
    if (role === "plan")
      return JSON.stringify({
        action: plan.shift(),
        assignment: "repair module",
        reason: "fixture",
      });
    if (role === "fix") return JSON.stringify({ source: solutions.duration });
    return JSON.stringify({
      outcome: "pass",
      criteria: [{ id: "AC-1", status: "pass", reason: "verified" }],
      findings: [],
      detour: null,
    });
  });
  assert.equal(result.accepted, true);
  assert.equal(result.solved, true);
  assert.equal(plan.length, 0);
});

test("paired comparison rejects missing, duplicate and mismatched samples", () => {
  const base = {
    id: "duration",
    model: "test",
    effort: "low",
    revision: "fixture",
    ms: 1000,
    actions: [],
    diagnostics: [],
    scores: [],
    accepted: false,
    solved: false,
    stats: { calls: 1, measured: 1, input: 1, cached: 0, output: 1 },
  };
  const direct = { ...base, arm: "direct" as const },
    flow = { ...base, arm: "flow" as const, solved: true };
  assert.throws(() => summarize([direct]), /Missing/);
  assert.throws(() => summarize([direct, flow, flow]), /duplicate/);
  assert.throws(
    () => summarize([direct, { ...flow, model: "other" }]),
    /identical/,
  );
  assert.match(summarize([direct, flow]), /100 个百分点/);
  assert.match(
    summarize([
      { ...direct, solved: true },
      { ...flow, solved: false },
    ]),
    /-100 个百分点/,
  );
});
test("direct gets one public-feedback retry, not an oracle", async () => {
  const t = bank[0];
  let calls = 0;
  const result = await trial(t, "direct", async (prompt) => {
    calls++;
    if (calls === 2) assert.match(prompt, /Public test failed/);
    return JSON.stringify({
      source: calls === 1 ? t.source : solutions.duration,
    });
  });
  assert.equal(calls, 2);
  assert.deepEqual(
    result.scores.map((s) => s.solved),
    [false, true],
  );
});
