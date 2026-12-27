import assert from "node:assert/strict";
import { test } from "node:test";
import { failRisk, riskModel } from "../lib/risk.ts";
import { fromMinutes, minutes, parseDelay, parseTime, rules } from "../lib/time.ts";

test("site reproduces the trained model's own predictions", () => {
  for (const [x, p] of riskModel.grade.check) assert.ok(Math.abs(failRisk({ grade: x, absence: 0 })!.risk - p) < 1e-9);
  for (const [x, p] of riskModel.absence.check) assert.ok(Math.abs(failRisk({ grade: null, absence: x })!.risk - p) < 1e-9);
  assert.equal(failRisk({ grade: null, absence: null }), null);
});
test("shipped models beat 80% accuracy and the majority guess on held-out students", () => {
  for (const m of [riskModel.grade.metrics, riskModel.absence.metrics]) assert.ok(m.accuracy > 0.8 && m.cv5_accuracy > 0.8 && m.accuracy > m.majority_baseline);
});
test("typed times and delays", () => {
  for (const [i, o] of [["3", "15:00"], ["3:00 PM", "15:00"], ["3pm", "15:00"], ["3 a.m.", "03:00"], ["9", "09:00"], ["12", "12:00"], ["12:30 am", "00:30"], ["15:45", "15:45"], ["8.30", "08:30"]]) assert.equal(parseTime(i), o, i);
  for (const i of ["", "25", "3:75", "13 pm", "0 am", "abc", "3 m", "-3"]) assert.equal(parseTime(i), null, i);
  assert.equal(parseDelay("15 min"), 15); assert.equal(parseDelay("0"), 0); assert.equal(parseDelay("soon"), null);
  assert.equal(fromMinutes(minutes("23:30") + 120), "23:59");
  assert.equal(rules({ start_time: "15:00", open_before_min: 15, late_after_min: 10, absent_after_min: 25 }).replace(/\u202f/g, " "), "Check-in opens 2:45 PM, present until 3:10 PM, late until 3:25 PM, then absent.");
});
