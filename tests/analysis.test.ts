import assert from "node:assert/strict";
import { test } from "node:test";
import { absenceRisk, gradeForecast, summarize, type Obs } from "../lib/analysis.ts";

let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const make = (students: number, lectures: number, p: (s: number) => number) => {
  const out: Obs[] = [];
  for (let l = 0; l < lectures; l++) for (let s = 0; s < students; s++) out.push({ student: `s${s}`, at: l, weekday: l % 2, status: rnd() < p(s) ? "absent" : "present", delay: 0 });
  return out;
};
const ids = (n: number) => Array.from({ length: n }, (_, i) => `s${i}`);

test("summary counts lates as attended and ignores absentees in delay", () => {
  const o = (status: Obs["status"], delay: number): Obs => ({ student: "a", at: 1, weekday: 1, status, delay });
  const s = summarize([o("present", 0), o("late", 12), o("absent", 50), o("absent", 0)]);
  assert.equal(s.rate, 0.5); assert.equal(s.avgDelay, 6); assert.equal(summarize([]).rate, null);
});
test("model learns who tends to be absent and beats the baseline", () => {
  const r = absenceRisk(make(20, 24, (s) => (s < 6 ? 0.8 : 0.08)), ids(20), () => 0);
  assert.equal(r.method, "model"); assert.ok(r.error! < r.baseError! * 0.8);
  assert.ok(r.probability.get("s0")! > 0.5 && r.probability.get("s15")! < 0.25);
});
test("too little data falls back to a smoothed average", () => {
  const r = absenceRisk(make(5, 3, () => 0.4), ids(6), () => 0);
  assert.equal(r.reason, "few"); for (const p of r.probability.values()) assert.ok(p >= 0 && p <= 1);
  assert.equal(absenceRisk([], ["a"], () => 0).probability.get("a"), 0);
});
test("grade forecast appears only when attendance explains grades", () => {
  const good = gradeForecast(Array.from({ length: 20 }, (_, i) => ({ student: `s${i}`, x: [i / 20, 0], grade: i === 19 ? null : 0.95 - 0.5 * (i / 20) })));
  assert.ok(good.ok && Math.abs(good.grade.get("s19")! - 0.475) < 0.08);
  assert.equal(gradeForecast(Array.from({ length: 30 }, (_, i) => ({ student: `s${i}`, x: [rnd(), 0], grade: i % 2 ? 0.9 : 0.4 }))).ok, false);
  assert.equal(gradeForecast([{ student: "a", x: [0, 0], grade: 1 }]).reason, "few");
});
