// Short role-neutral summaries of the pinned procedures. The full document
// remains authoritative, particularly for prerequisites and exceptions.
const procedures = new Map([
  [
    "how",
    "Start at the entry point. Trace the call chain to the owner of the behavior. Cite concrete files and distinguish observed facts from inference.",
  ],
  [
    "why",
    "Find the decision in history or documentation. Check competing explanations against evidence. Identify any unresolved assumptions.",
  ],
  [
    "technical-writing",
    "Choose one reader goal. Use the exact exported names and runnable commands. Give the expected result after each step and separate reference material from the walkthrough.",
  ],
  [
    "unslop",
    "Locate vague claims and redundant phrasing. Replace them with concrete statements, preserving the original meaning and tone.",
  ],
  [
    "blast-radius",
    "Follow consumers beyond the diff. Identify the invariant each relies on. Exercise the riskiest path and state which consumers remain unchecked.",
  ],
  [
    "principle-experience-first",
    "Trace a user task end to end. Identify friction, narrow the scope and verify the user-visible result.",
  ],
  [
    "principle-test-behavior-not-implementation",
    "Exercise the public entry point. Assert an observable result. Check that the test fails on the broken behavior and survives internal refactoring.",
  ],
  [
    "principle-prove-it-works",
    "Run the real artifact. Inspect the observed output against the acceptance criteria. Report any untested paths separately.",
  ],
  [
    "principle-sequence-verifiable-units",
    "Split the change into small steps with an observable result. Verify each step before building on it.",
  ],
  [
    "principle-fix-root-causes",
    "Reproduce the symptom. Trace back to the first invalid transition. Fix the owner and rerun the original reproduction.",
  ],
  [
    "principle-attack-the-premise",
    "Identify the assumption shared by failed fixes. Test it independently and discard the approach if contradicted.",
  ],
  [
    "principle-boundary-discipline",
    "Locate the external boundary. Validate incoming values once there. Keep internal contracts consistent.",
  ],
  [
    "principle-minimize-reader-load",
    "Trace one question through the code. Identify hidden state and unnecessary layers. Simplify the path and recheck behavior.",
  ],
  [
    "tdd",
    "Start with one failing behavioral test. Make the smallest change that passes it. Refactor while keeping the test green.",
  ],
  [
    "architect",
    "Sketch ownership, types and signatures. Validate the design against implementation.",
  ],
  [
    "arena",
    "Compare candidates under shared criteria. Verify the combined result.",
  ],
  ["automate-me", "Isolate recurring tasks and extract repeatable decisions."],
  [
    "benchmark-checklist",
    "Identify bottlenecks and limits. Repeat measurements with equivalent inputs.",
  ],
  ["bro", "Restate the main point plainly. Preserve important qualifications."],
  [
    "correct",
    "Identify repeated mistakes. Prevent them at the source and test the prevention.",
  ],
  [
    "create-formal-verification-skill",
    "Map critical invariants to code. Define a reproducible proof check.",
  ],
  [
    "create-verification-skill",
    "Map actions to visible results. Specify how to exercise and reset each path.",
  ],
  [
    "figure-it-out",
    "Define constraints and goals. Split work into independently verifiable stages.",
  ],
  [
    "in-your-own-words",
    "Restate the intended result. Separate confirmed constraints from assumptions.",
  ],
  [
    "interrogate",
    "Challenge assumptions with counterexamples. Resolve claims against evidence.",
  ],
  [
    "ketchup-video",
    "Identify recent changes. Outline short slides and check caption timing.",
  ],
  [
    "ketchup",
    "Compare the current state with the last update. Highlight changes and decisions.",
  ],
  [
    "maintain-formal-verification-skill",
    "Compare proof assumptions to code. Recheck changed properties.",
  ],
  [
    "maintain-verification-skill",
    "Compare the feature map with current entry points. Exercise changed paths.",
  ],
  [
    "make-bot-ui",
    "Map controls to server-side events. Keep sender credentials off the client.",
  ],
  [
    "no-comments",
    "Check each comment for essential facts. Encode testable constraints in code.",
  ],
  [
    "no-prose",
    "Locate repeated rules. Encode enforceable constraints while preserving necessary context.",
  ],
  [
    "poteto-help",
    "Match the task to a playbook. Check prerequisites and available tools.",
  ],
  [
    "poteto-mode",
    "Identify the applicable playbook. Plan evidence and verify outcomes.",
  ],
  [
    "principle-build-the-lever",
    "Identify repeated effort. Test a reusable operation on a small case.",
  ],
  [
    "principle-encode-lessons-in-structure",
    "Locate the repeated instruction. Encode its invariant and test a violation.",
  ],
  [
    "principle-exhaust-the-design-space",
    "Enumerate alternatives. Compare them against consistent constraints.",
  ],
  [
    "principle-explain-the-number",
    "Define the metric and predict its scale. Reconcile unexpected values.",
  ],
  [
    "principle-foundational-thinking",
    "Identify core operations and invariants. Choose a representation that supports them directly.",
  ],
  [
    "principle-guard-the-context-window",
    "Narrow the question. Retain relevant excerpts and summarize prior work.",
  ],
  [
    "principle-laziness-protocol",
    "Consolidate repeated decisions. Verify the smallest sufficient change.",
  ],
  [
    "principle-make-operations-idempotent",
    "Define the end state. Repeat the operation and check for duplicate effects.",
  ],
  [
    "principle-migrate-callers-then-delete-legacy-apis",
    "Inventory and migrate consumers. Check for remaining references before retirement.",
  ],
  [
    "principle-model-the-domain",
    "List states and transitions. Encode constraints and test invalid transitions.",
  ],
  [
    "principle-never-block-on-the-human",
    "Separate authorized reversible steps from unresolved decisions. Continue independent work.",
  ],
  [
    "principle-outcome-oriented-execution",
    "Define each phase by its observable result. Verify it before moving on.",
  ],
  [
    "principle-redesign-from-first-principles",
    "Restate combined requirements. Sketch a fresh design and compare migration costs.",
  ],
  [
    "principle-separate-before-serializing-shared-state",
    "Identify conflicting writers. Isolate resources and coordinate remaining shared operations.",
  ],
  [
    "principle-subtract-before-you-add",
    "Identify obsolete behavior. Verify what can be removed before adding replacements.",
  ],
  [
    "principle-type-system-discipline",
    "Define domain types at boundaries. Represent valid states and check exhaustive handling.",
  ],
  [
    "recall",
    "Reconstruct the timeline from authorized records. Verify current state.",
  ],
  [
    "reflect",
    "Identify durable lessons. Separate them from temporary facts and identify their owners.",
  ],
  [
    "reframe",
    "Identify the core concept. Compare established terms and explain tradeoffs.",
  ],
  [
    "setup-pstack",
    "Inventory available models and roles. Check compatibility before suggesting changes.",
  ],
  [
    "sharpen",
    "Identify the main ambiguity. Clarify acceptance while preserving scope.",
  ],
  [
    "show-me-your-work",
    "Record decisions and supporting evidence. Link results to artifacts.",
  ],
  [
    "statechart",
    "Identify states and transitions. Verify the model before drawing relationships.",
  ],
  [
    "swarm",
    "Identify independent tasks and constraints. Reconcile returned evidence.",
  ],
  [
    "teach",
    "Start with the learner's goal. Trace a concrete example and check understanding.",
  ],
  [
    "typescript-best-practices",
    "Narrow unknown inputs. Preserve inference and verify contracts with the compiler.",
  ],
]);
export function skillSteps(path: string) {
  const name = path.split("/");
  return name.length === 3 && name[0] === "skills" && name[2] === "SKILL.md"
    ? procedures.get(name[1])
    : undefined;
}
