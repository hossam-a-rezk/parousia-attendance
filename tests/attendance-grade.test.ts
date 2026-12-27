import assert from "node:assert/strict";
import { test } from "node:test";
import { attendanceGrade, buckets, type Dated } from "../lib/attendance-grade.ts";
import { explain } from "../lib/predict.ts";
import { failRisk } from "../lib/risk.ts";

const obs = (s: string, start = 1): Dated[] => [...s].map((c, i) => ({ student: "a", at: i, weekday: 0, delay: 0, date: `2027-01-${String(start + i).padStart(2, "0")}`, status: c === "p" ? "present" : c === "l" ? "late" : "absent" }));
const plan = { from_date: "2027-01-01", to_date: "2027-01-30", sessions: 5, marks: 30 };

test("the example in the requirements: 4 of 5 sessions is 24 out of 30, 80%", () => {
  const g = attendanceGrade(plan, obs("plpap"));
  assert.deepEqual([g.perSession, g.attended, g.missed, g.score, g.ratio], [6, 4, 1, 24, 0.8]);
});
test("extra sessions never raise the grade, dates outside the period are ignored", () => {
  assert.equal(attendanceGrade(plan, obs("aaaaappp")).score, 0);
  assert.equal(attendanceGrade({ ...plan, from_date: "2027-01-03" }, obs("ppaap")).attended, 1);
  assert.equal(attendanceGrade(plan, obs("pp")).score, 12);
});
test("a lecturer's adjustment wins and stays within the session count", () => {
  assert.equal(attendanceGrade(plan, obs("aaaaa"), 3).score, 18);
  assert.equal(attendanceGrade(plan, obs("ppppp"), 0).score, 0);
  assert.equal(attendanceGrade(plan, [], 9).score, 30);
});
test("charts use weeks, then months for long periods", () => {
  assert.deepEqual(buckets(["2027-01-05", "2027-01-03", "2027-01-11"]).keys, ["2027-01-03", "2027-01-10"]);
  const long = buckets(Array.from({ length: 20 }, (_, i) => new Date(Date.UTC(2027, 0, 1 + 7 * i)).toISOString().slice(0, 10)));
  assert.ok(long.monthly); assert.equal(long.keys[0], "2027-01-01");
});
test("written predictions cover agreement, conflict and missing data", () => {
  const run = (grade: number | null, absence: number | null) => explain({ name: "Sara", grades: grade == null ? [] : [{ title: "Midterm", score: grade * 30, max: 30 }], attendance: absence == null ? null : { attended: 10 * (1 - absence), total: 10 }, byGrade: failRisk({ grade, absence: null }), byAttendance: failRisk({ grade: null, absence }) });
  assert.match(run(0.9, 0).summary, /agree: Sara is expected to pass\./);
  assert.match(run(0.9, 0.8).summary, /differ/); assert.match(run(0.9, 0.8).advice, /talk/);
  assert.match(run(null, 0.4).summary, /Sara may struggle to pass\. This uses attendance only/);
  assert.match(run(null, null).summary, /not enough data/);
});
