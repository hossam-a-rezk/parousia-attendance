// Runs the trained fail-risk weights from lib/risk-model.json (see ml/train.py).
import model from "./risk-model.json" with { type: "json" };

export type RiskInput = { grade: number | null; absence: number | null };
export type RiskResult = { risk: number; from: "grade" | "absence" } | null;
export const riskModel = model;

const score = (m: { weight: number; bias: number }, x: number) => 1 / (1 + Math.exp(-(m.weight * x + m.bias)));
/** Grades come from real school records and win when they exist; absences give the early signal. */
export function failRisk({ grade, absence }: RiskInput): RiskResult {
  if (grade != null) return { risk: score(model.grade, grade), from: "grade" };
  if (absence != null) return { risk: score(model.absence, absence), from: "absence" };
  return null;
}
