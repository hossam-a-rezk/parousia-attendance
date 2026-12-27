import type { RiskResult } from "./risk";
import { num, pct } from "./format.ts";

export type Level = "low" | "medium" | "high";
export const levelOf = (risk: number): Level => risk >= 0.5 ? "high" : risk >= 0.25 ? "medium" : "low";
export const riskText = (risk: number) => risk < 0.01 ? "under 1%" : risk > 0.99 ? "over 99%" : pct(risk);
const OUTCOME = { low: "expected to pass", medium: "may struggle to pass", high: "at risk of failing" } as const;

export type PredictInput = {
  name: string;
  grades: { title: string; score: number; max: number }[];
  attendance: { attended: number; total: number; score?: number; marks?: number } | null;
  expected?: number | null;
  byGrade: RiskResult; byAttendance: RiskResult;
};

/** Turns the two model results into short sentences a lecturer can read or print. */
export function explain(p: PredictInput) {
  const part = (r: RiskResult) => r ? { level: levelOf(r.risk), outcome: `${p.name} is ${OUTCOME[levelOf(r.risk)]}.`.replace("is may", "may"), risk: `The chance of failing is ${riskText(r.risk)}.` } : null;
  const g = part(p.byGrade), a = part(p.byAttendance);
  const score = p.grades.reduce((n, x) => n + x.score, 0), max = p.grades.reduce((n, x) => n + x.max, 0);
  const gradeFacts = max ? `Grades so far: ${num(score, 2)} out of ${num(max, 2)} (${pct(score / max)}) in ${p.grades.map((x) => x.title).join(", ")}.` : "There are no academic grades for this student yet.";
  const at = p.attendance;
  const attendanceFacts = !at || !at.total ? "There is no recorded attendance for this student yet." : `Attended ${at.attended} of ${at.total} sessions (${pct(at.attended / at.total)}).${at.marks != null ? ` Attendance grade: ${num(at.score!, 2)} out of ${num(at.marks, 2)} (${pct(at.score! / at.marks)}).` : ""}`;
  const expected = p.expected != null ? `In this subject, similar attendance goes with a grade of about ${pct(p.expected)}.` : "";
  let summary: string;
  if (g && a) summary = g.level === a.level ? `Both predictions agree: ${g.outcome}` : `The two predictions differ. By grades, ${g.outcome} By attendance, ${a.outcome} Give more weight to grades, because that model learned from real school records.`;
  else if (g || a) summary = `${(g ?? a)!.outcome} This uses ${g ? "grades" : "attendance"} only.`;
  else summary = "There is not enough data to predict this student's result. Add a grade, or wait for 3 finished sessions.";
  const worst = g?.level === "high" || a?.level === "high" ? "high" : g?.level === "medium" || a?.level === "medium" ? "medium" : g || a ? "low" : null;
  const advice = worst === "high" ? "Suggested step: talk to the student soon." : worst === "medium" ? "Suggested step: check in with the student and watch the next sessions." : worst ? "Suggested step: no action needed now." : "";
  return { grade: { ...g, facts: gradeFacts }, attendance: { ...a, facts: attendanceFacts, expected }, summary, advice };
}
