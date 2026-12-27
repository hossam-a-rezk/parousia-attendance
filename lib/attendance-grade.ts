import type { Obs } from "./analysis";

export type Plan = { id: string; course_id: string; from_date: string; to_date: string; sessions: number; marks: number };
export type Adjustment = { plan_id: string; student_id: string; attended: number };
export type Dated = Obs & { date: string };

/** Marks one student gets for a period. If more sessions were held than the lecturer counts, the first ones count. */
export function attendanceGrade(plan: Pick<Plan, "from_date" | "to_date" | "sessions" | "marks">, obs: Dated[], adjusted?: number) {
  const counted = obs.filter((o) => o.date >= plan.from_date && o.date <= plan.to_date).sort((a, b) => a.at - b.at).slice(0, plan.sessions);
  const recorded = counted.filter((o) => o.status !== "absent").length, attended = Math.max(0, Math.min(plan.sessions, adjusted ?? recorded)), marks = Number(plan.marks);
  return { attended, missed: plan.sessions - attended, recorded, held: counted.length, adjusted: adjusted != null, marks, perSession: marks / plan.sessions, score: (marks * attended) / plan.sessions, ratio: attended / plan.sessions };
}

const sunday = (date: string) => { const d = new Date(date + "T00:00Z"); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return d.toISOString().slice(0, 10); };
/** Splits a period into weeks, or months when it is longer than 12 weeks. */
export function buckets(dates: string[]) {
  const weeks = [...new Set(dates.map(sunday))].sort(), monthly = weeks.length > 12;
  const key = (date: string) => monthly ? date.slice(0, 7) + "-01" : sunday(date);
  return { monthly, key, keys: monthly ? [...new Set(dates.map(key))].sort() : weeks };
}
