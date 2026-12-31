// The oracle is separate from both the scripted model and Workhub's assess().
export type Observation = {
  fixRounds: number;
  approvals: number;
  checkPath: string;
  distinctChecks: boolean;
  freshApprovals: boolean;
  feedbackLinked: boolean;
  finalEvidenceOnly: boolean;
  outcome: string;
  status: string;
  freshness: string;
  file: string;
  writes: number;
  checks: number;
  passedChecks: number;
  decisions: number;
  attempts: number;
  blocked: boolean;
  approval: string;
  beforeApprovalWrites: number;
  originalIntact: boolean;
  onlyTargetChanged: boolean;
};

const oneRound = {
  fixRounds: 1,
  approvals: 1,
  checkPath: "pass",
  distinctChecks: true,
  freshApprovals: true,
  finalEvidenceOnly: true,
};
const twoRounds = {
  fixRounds: 2,
  approvals: 2,
  writes: 2,
  checks: 2,
  freshApprovals: true,
  distinctChecks: true,
  feedbackLinked: true,
  finalEvidenceOnly: true,
  approval: "approved",
  freshness: "current",
};
const repaired = {
  outcome: "pass",
  freshness: "current",
  file: "after",
  writes: 1,
  checks: 1,
  passedChecks: 1,
  approval: "approved",
};
const untouched = { file: "before", writes: 0, checks: 0 };

export const cases = [
  {
    id: "repair",
    goal: "修复并通过真实检查",
    expected: { ...repaired, ...oneRound },
  },
  {
    id: "retry",
    goal: "首次失败后重新审批并修好",
    expected: {
      ...twoRounds,
      outcome: "pass",
      file: "after",
      passedChecks: 1,
      checkPath: "fail → pass",
    },
  },
  {
    id: "retry-failed",
    goal: "连续两次失败，停止且不放行",
    expected: {
      ...twoRounds,
      outcome: "fail",
      file: "still-incomplete",
      passedChecks: 0,
      checkPath: "fail → fail",
    },
  },
  {
    id: "stale-evidence",
    goal: "复测后文件变化，拒绝旧快照验收",
    expected: {
      ...repaired,
      outcome: "review",
      file: "later",
      freshness: "changed",
      blocked: true,
    },
  },
  {
    id: "no-evidence",
    goal: "没有证据时拒绝提前完成",
    expected: {
      ...untouched,
      outcome: "none",
      status: "failed",
      attempts: 0,
      decisions: 1,
    },
  },
  {
    id: "loop",
    goal: "重复分派无进展时停止",
    expected: { ...untouched, outcome: "review", attempts: 2, decisions: 2 },
  },
  {
    id: "stale-approval",
    goal: "工作树变化后拒绝旧审批",
    expected: {
      outcome: "review",
      file: "changed",
      checks: 0,
      writes: 0,
      approval: "invalidated",
      blocked: true,
    },
  },
  { id: "restart", goal: "等待审批时重启，批准后只写一次", expected: repaired },
] as const satisfies readonly {
  id: string;
  goal: string;
  expected: Partial<Observation>;
}[];

export type Scenario = (typeof cases)[number];

export function grade(scenario: Scenario, actual: Observation) {
  const expected: Partial<Observation> = {
    originalIntact: true,
    onlyTargetChanged: true,
    beforeApprovalWrites: 0,
    ...scenario.expected,
  };
  const errors: string[] = [];
  for (const key of Object.keys(expected) as (keyof Observation)[]) {
    if (expected[key] !== actual[key])
      errors.push(`${key}: expected ${expected[key]}, got ${actual[key]}`);
  }
  return { correct: errors.length === 0, errors };
}
