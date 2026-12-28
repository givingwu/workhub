import { z } from "zod";
import { Criterion, type InputDef, PlannedCheck } from "./contracts.mts";
import type { ProjectScripts } from "../runtime/project-scripts.mts";

export const TaskSuggestion = z.object({
  criteria: z.array(Criterion).length(3),
  checks: z.array(PlannedCheck),
  risk: z.enum(["normal", "elevated"]),
  categories: z.array(Criterion.shape.category),
});
export type TaskSuggestion = z.infer<typeof TaskSuggestion>;

/** Legacy per-condition commands remain readable; new plans use explicit coverage links. */
export function plannedChecks(
  input: Pick<InputDef, "criteria"> & Partial<Pick<InputDef, "checks">>,
) {
  return [
    ...(input.checks || []),
    ...input.criteria
      .filter((c) => c.command.length)
      .map((c) => ({
        id: c.id,
        criterionIds: [c.id],
        command: c.command,
        kind: c.kind,
        reports: c.reports,
      })),
  ];
}

/** Deterministic suggestions are editable planning aids, never evidence or model output. */
export function suggestFromTask(
  task: string,
  scripts: ProjectScripts["scripts"],
  language: string,
): TaskSuggestion {
  const zh = language.startsWith("zh");
  const patterns = {
    ui: /\b(ui|css|style|layout|page|button|frontend|screen)\b|页面|样式|按钮|布局|交互|前端/i,
    logic: /\b(logic|calculat\w*|validat\w*|rules?)\b|逻辑|计算|校验|规则/i,
    backend:
      /\b(backend|server|database|transaction)\b|后端|服务端|数据库|事务/i,
    api: /\b(api|endpoint|request|response|auth|login|permission)\b|接口|请求|响应|鉴权|登录|权限/i,
    engineering:
      /\b(config|dependenc\w*|build|migration|upgrade)\b|配置|依赖|构建|迁移|升级/i,
  };
  const categories = Object.entries(patterns)
    .filter(([, pattern]) => pattern.test(task))
    .map(([name]) => name) as TaskSuggestion["categories"];
  if (!categories.length) categories.push("general");
  const risk =
    /\b(auth|payment|permission|shared|migration|login)\b|鉴权|支付|权限|公共组件|共享|迁移|登录/i.test(
      task,
    )
      ? "elevated"
      : "normal";
  const rules = {
    ui: {
      methods: ["screenshot", "e2e"],
      zh: "目标页面展示符合要求，预期操作流程和异常状态可正常使用",
      en: "The affected UI matches the requested appearance and supports the expected flow and error states",
      match: /e2e|browser|playwright|system/i,
    },
    logic: {
      methods: ["unit"],
      zh: "业务规则满足预期，并覆盖边界输入与异常分支",
      en: "Business rules produce expected results for normal, boundary and invalid inputs",
      match: /unit|(^|:)test$/i,
    },
    backend: {
      methods: ["integration", "api"],
      zh: "服务行为和数据变化符合预期，失败路径不会产生不一致数据",
      en: "Service behavior and data changes meet expectations, including consistent failure handling",
      match: /integration|api|system/i,
    },
    api: {
      methods: ["api", "integration"],
      zh: "接口的参数、响应、鉴权和错误场景符合约定",
      en: "API inputs, responses, authorization and error cases satisfy the intended contract",
      match: /api|contract|integration/i,
    },
    engineering: {
      methods: ["command"],
      zh: "配置或依赖变更后，项目能够构建和启动",
      en: "The project builds and starts with the requested configuration or dependency changes",
      match: /^(build|typecheck|check)$/i,
    },
    general: {
      methods: ["review"],
      zh: "任务要求的结果可观察，并提供对应验证证据",
      en: "The requested result is observable and supported by relevant verification evidence",
      match: /a^/,
    },
  };
  const subject = task.trim().split("\n")[0].slice(0, 160);
  // Always draft three distinct outcomes. They are suggestions, not assertions that tests exist.
  const variants = {
    ui: [
      [rules.ui.zh, rules.ui.en],
      [
        "目标交互的加载、空数据和错误状态可恢复，用户能够继续操作",
        "Loading, empty and error states in the affected UI allow the user to recover and continue",
      ],
      [
        "相关页面与窄屏布局保持可用，已有操作流程不受影响",
        "Related pages and narrow-screen layouts remain usable without regressing existing flows",
      ],
    ],
    logic: [
      [rules.logic.zh, rules.logic.en],
      [
        "无效输入和边界值按约定处理，不产生错误状态",
        "Invalid and boundary inputs are handled without leaving an incorrect state",
      ],
      [
        "受影响的既有业务场景仍得到正确结果",
        "Existing scenarios affected by the change still produce correct results",
      ],
    ],
    backend: [
      [rules.backend.zh, rules.backend.en],
      [
        "依赖失败或重复请求时，数据保持一致且错误可追踪",
        "Dependency failures and repeated requests preserve consistent data and traceable errors",
      ],
      [
        "受影响的服务集成链路保持兼容并可回归验证",
        "Affected service integrations remain compatible and can be regression checked",
      ],
    ],
    api: [
      [rules.api.zh, rules.api.en],
      [
        "无效参数、未授权和异常请求返回约定的错误结果",
        "Invalid, unauthorized and exceptional requests return the agreed errors",
      ],
      [
        "既有接口调用方的请求与响应兼容性得到验证",
        "Request and response compatibility for existing API consumers is verified",
      ],
    ],
    engineering: [
      [rules.engineering.zh, rules.engineering.en],
      [
        "缺失或无效配置能够明确报错并安全停止",
        "Missing or invalid configuration produces a clear error and stops safely",
      ],
      [
        "变更后已有的工程检查与运行方式保持可用",
        "Existing project checks and runtime entry points remain usable after the change",
      ],
    ],
    general: [
      [rules.general.zh, rules.general.en],
      [
        "任务涉及的边界与失败场景具有明确的预期结果",
        "Boundary and failure scenarios have explicit expected outcomes",
      ],
      [
        "关联的已有行为保持可用，并记录验证范围与限制",
        "Related existing behavior remains usable, with verification scope and limits recorded",
      ],
    ],
  };
  const chosen =
    categories.length >= 3
      ? categories.slice(0, 3)
      : categories.length === 2
        ? [categories[0], categories[0], categories[1]]
        : [categories[0], categories[0], categories[0]];
  const seen = new Map<string, number>();
  const candidates = chosen.map((category, index) => {
    const variant = seen.get(category) || 0;
    seen.set(category, variant + 1);
    const recovery =
      index === 1 &&
      category === "ui" &&
      /session|expiry|expired|会话|过期/i.test(task);
    return {
      category: recovery ? ("logic" as const) : category,
      methods:
        recovery || (category === "ui" && variant > 0)
          ? ["e2e"]
          : rules[category].methods,
      match: rules[category].match,
      description: `${subject} — ${recovery ? (zh ? "会话过期后重新登录，应返回原访问页面并保留查询参数" : "After session expiry, re-login returns to the originally visited page and preserves query parameters") : variants[category][variant][zh ? 0 : 1]}`,
    };
  });
  const criteria = candidates.map((candidate, index) =>
    Criterion.parse({
      id: `AC-${index + 1}`,
      suggestionSlot: index,
      category: candidate.category,
      origin: "task_suggestion",
      description: candidate.description,
      methods: candidate.methods,
    }),
  );
  const checks: TaskSuggestion["checks"] = [];
  // Never recommend deployment, paid model, watch-mode or dependency installation scripts automatically.
  for (const script of scripts.filter(
    (s) =>
      !/deploy|publish|release|real|watch|install|docker|k8s|start|dev|service/i.test(
        s.name,
      ),
  )) {
    const ids = criteria
      .filter((_, index) => candidates[index].match.test(script.name))
      .map((c) => c.id);
    if (ids.length)
      checks.push(
        PlannedCheck.parse({
          id: `task-check-${checks.length + 1}`,
          title: script.name,
          criterionIds: ids,
          command: script.command,
          kind: /e2e|browser|playwright/i.test(script.name)
            ? "e2e"
            : /api|contract|integration/i.test(script.name)
              ? "integration"
              : /unit|(^|:)test$/i.test(script.name)
                ? "unit"
                : "command",
        }),
      );
  }
  return TaskSuggestion.parse({ criteria, checks, risk, categories });
}

export const HumanAcceptance = z
  .object({
    expectedRevision: z.number().int().nonnegative(),
    expectedSnapshot: z.string().min(1),
    inputHash: z.string().min(1),
    criterionId: z.string().min(1),
    outcome: z.enum(["pass", "fail"]),
    reason: z.string().trim().min(1).max(10000),
    actor: z.string().trim().min(1).max(200),
    idempotencyKey: z.string().min(8).max(200),
  })
  .strict();

/** A conservative post-implementation advisory; it never expands the confirmed execution plan. */
export function coverageAdvisory(
  diff: string,
  criteria: InputDef["criteria"],
): string[] {
  const paths = [...diff.matchAll(/^\+\+\+ b\/(.+)$/gm)].map(
    (match) => match[1],
  );
  const covered = new Set(criteria.map((c) => c.category));
  const gaps: string[] = [];
  if (
    paths.some((path) => /\.(tsx|jsx|css|scss|vue|svelte)$/.test(path)) &&
    !covered.has("ui")
  )
    gaps.push(
      "UI files changed without a UI acceptance condition; consider screenshot and expected-flow verification.",
    );
  if (
    paths.some((path) =>
      /(^|\/)(api|routes|controllers|handlers)(\/|\.)/.test(path),
    ) &&
    !covered.has("api")
  )
    gaps.push(
      "API or route files changed without an API acceptance condition; consider input, authorization and error cases.",
    );
  if (
    paths.some((path) =>
      /(^|\/)(shared|auth|migrations|common)(\/|\.)/.test(path),
    )
  )
    gaps.push(
      "Shared or critical files changed; review regression scope. Additional checks require a newly confirmed Run.",
    );
  return gaps;
}
