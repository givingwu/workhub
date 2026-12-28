import assert from "node:assert/strict";
import { runBrowser } from "../apps/runner/src/verification/component-check.mts";
import { bundleComponent } from "../apps/runner/src/verification/component-bundle.mts";
import { validateProposal } from "../apps/runner/src/verification/automatic-plan.mts";

export async function verifyBrowserPlans() {
  const fixtures = {
    react: {
      path: "src/Counter.tsx",
      source: `import {useState} from 'react';export default function Counter(){const [n,set]=useState<number>(0);return <button onClick={()=>set(n-1)}>{n}</button>}`,
      mount: `import Counter from './src/Counter';import {createRoot} from 'react-dom/client';createRoot(document.querySelector('#app')!).render(<Counter/>)`,
    },
    vue3: {
      path: "src/Counter.vue",
      source: `<script setup lang="ts">import {ref} from "vue";const n=ref<number>(0);function increment(){n.value=n.value-1}</script><template><button @click="increment">{{n}}</button></template><style scoped>button {color: blue}</style>`,
      mount: `import Counter from './src/Counter.vue';import {createApp} from "vue";createApp(Counter).mount("#app")`,
    },
    vue2: {
      path: "src/Counter.jsx",
      source: `export default {data:()=>({n:0}),render(){return <button onClick={()=>this.n=this.n-1}>{this.n}</button>}}`,
      mount: `import Vue from 'vue';import Counter from './src/Counter';new Vue({render:h=>h(Counter)}).$mount('#app')`,
    },
  };
  for (const key of ["react", "vue3", "vue2"] as const) {
    const { path, source, mount } = fixtures[key];
    const example = {
      test: mount,
      clicks: ["button"],
      observe: [{ selector: "button", property: "text" as const }],
      expected: '["1"]',
      criterion: "Increment on click",
      step: "Click button",
    };
    const control = {
      ...example,
      clicks: [],
      expected: '["0"]',
      criterion: "Initial count",
    };
    const file = new Map([[path, source]]);
    const plan = await validateProposal(
      {
        title: "Fix increment",
        scope: "Browser execution remains unverified.",
        files: [path],
        rehearsal: [{ path, before: "-1", after: "+1" }],
        cases: [example, control],
      },
      file,
      key,
    );
    assert.equal(
      plan.scope,
      `Chromium · ${key} · 2 component scenarios with screenshots · ${path}`,
    );
    assert.ok(
      plan.checks.every((c) => c.kind === "e2e" && c.requireScreenshot),
    );
    assert.equal(
      plan.checks[0].command.at(-1),
      JSON.stringify({
        ...example,
        criterion: undefined,
        step: undefined,
        framework: key,
      }),
    );
    const absent = await runBrowser(
      { ...control, clicks: [".missing"] },
      key,
      (p) => file.get(p),
    );
    assert.equal(absent.passed, false);
    console.log(
      key,
      "real click, broken baseline, passing control and in-memory repair verified",
    );
  }
  await assert.rejects(
    bundleComponent("import 'node:fs'", "dom", () => undefined),
    /Unavailable dependency/,
  );
  await assert.rejects(
    bundleComponent("import '../private.ts'", "dom", () => "export default 1"),
    /Missing source/,
  );
}
if (import.meta.main) await verifyBrowserPlans();
